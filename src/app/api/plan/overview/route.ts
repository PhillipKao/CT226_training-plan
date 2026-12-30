import { NextResponse } from 'next/server';
import { getUserProfile, requireSessionUser } from '@/lib/auth';
import { handleApiError } from '@/lib/api-utils';
import { dbQuery, dbQueryOne } from '@/lib/db';
import {
  diffDays,
  findClosestDateInRange,
  getTaipeiDate,
  isValidYmd,
} from '@/lib/timezone';
import { computeWeekStats } from '@/lib/stats';
import { getCorosConnectionSummary } from '@/lib/coros-mcp';
import type {
  ActivityLogRecord,
  DailyCheckinRecord,
  MatchRecord,
  PlanRecord,
  ReviewRecord,
  SessionRecord,
} from '@/lib/types';

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser();
    const url = new URL(request.url);
    const requestedDate = url.searchParams.get('date');
    const testDateParam = url.searchParams.get('testDate');
    const weekParam = url.searchParams.get('week');

    const profile = await getUserProfile(user.id);
    const plan = await dbQueryOne<PlanRecord>(
      `SELECT * FROM plans WHERE owner_id = $1 AND is_active = TRUE ORDER BY imported_at DESC LIMIT 1`,
      [user.id]
    );
    const coros = await getCorosConnectionSummary(user.id);

    const actualToday = getTaipeiDate();
    const referenceToday =
      testDateParam && isValidYmd(testDateParam) ? testDateParam : actualToday;
    const isTestDateMode = Boolean(testDateParam && isValidYmd(testDateParam));

    if (!plan) {
      return NextResponse.json({
        hasPlan: false,
        profile,
        actualToday,
        referenceToday,
        isTestDateMode,
        coros,
      });
    }

    // Resolve viewed date without ever auto-shifting schedule dates!
    const rawTarget =
      requestedDate && isValidYmd(requestedDate) ? requestedDate : referenceToday;
    const rangeInfo = findClosestDateInRange(rawTarget, plan.start_date, plan.end_date);
    const activeDate = rangeInfo.resolvedDate;
    const activeDayMeta = plan.days_meta[activeDate] ?? {
      week: plan.weeks_meta[0]?.week ?? 1,
      eveningClass: false,
      rest: false,
    };

    const selectedWeekNum =
      weekParam && Number.isInteger(Number(weekParam))
        ? Number(weekParam)
        : activeDayMeta.week;

    const [sessionsRes, activitiesRes, matchesRes, checkinsRes, reviewsRes] = await Promise.all([
      dbQuery<SessionRecord>(
        `SELECT * FROM sessions WHERE owner_id = $1 AND plan_id = $2 ORDER BY date, sort_order`,
        [user.id, plan.id]
      ),
      dbQuery<ActivityLogRecord>(
        `SELECT * FROM activity_logs WHERE owner_id = $1 ORDER BY activity_date DESC, created_at DESC`,
        [user.id]
      ),
      dbQuery<MatchRecord>(`SELECT * FROM matches WHERE owner_id = $1`, [user.id]),
      dbQuery<DailyCheckinRecord>(
        `SELECT * FROM daily_checkins WHERE owner_id = $1 ORDER BY date DESC`,
        [user.id]
      ),
      dbQuery<ReviewRecord>(
        `SELECT * FROM reviews WHERE owner_id = $1 ORDER BY review_date DESC, version DESC LIMIT 30`,
        [user.id]
      ),
    ]);

    const allSessions = sessionsRes.rows;
    const allActivities = activitiesRes.rows;
    const allMatches = matchesRes.rows;

    const todaySessions = allSessions.filter((s) => s.date === activeDate);
    const todayCheckin = checkinsRes.rows.find((c) => c.date === activeDate) ?? null;
    const todayActivities = allActivities.filter((a) => a.activity_date === activeDate);
    const pendingActivitiesCount = allActivities.filter(
      (a) => a.confirmation_status === 'pending_confirm'
    ).length;

    const todayLatestReview =
      reviewsRes.rows.find((r) => r.review_date === activeDate) ?? null;

    // Next race countdown based on referenceToday
    const upcomingRaces = (profile?.race_targets ?? [])
      .filter((r) => r.date >= activeDate)
      .sort((a, b) => a.date.localeCompare(b.date));
    const nextRace = upcomingRaces[0]
      ? {
          ...upcomingRaces[0],
          daysUntil: diffDays(activeDate, upcomingRaces[0].date),
        }
      : null;

    // Compute stats for ALL weeks (for 17-week trend chart + selected week detail)
    const weekSummaries = plan.weeks_meta.map((wm) => {
      const weekDates = new Set(
        Object.entries(plan.days_meta)
          .filter(([, meta]) => meta.week === wm.week)
          .map(([d]) => d)
      );
      const weekSessions = allSessions.filter((s) => s.week === wm.week);
      const weekActivities = allActivities.filter((a) => weekDates.has(a.activity_date));
      return computeWeekStats({
        plan,
        weekMeta: wm,
        weekSessions,
        allSessions,
        weekActivities,
        matches: allMatches,
        referenceDate: referenceToday,
      });
    });

    const selectedWeekSummary =
      weekSummaries.find((w) => w.week === selectedWeekNum) ?? weekSummaries[0];

    const selectedWeekDays = Object.entries(plan.days_meta)
      .filter(([, meta]) => meta.week === selectedWeekSummary.week)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, meta]) => ({
        date,
        ...meta,
        sessions: allSessions.filter((s) => s.date === date),
        checkin: checkinsRes.rows.find((c) => c.date === date) ?? null,
      }));

    return NextResponse.json({
      hasPlan: true,
      profile,
      plan: {
        id: plan.id,
        name: plan.name,
        timezone: plan.timezone,
        start_date: plan.start_date,
        end_date: plan.end_date,
        imported_at: plan.imported_at,
        weeks_meta: plan.weeks_meta,
      },
      actualToday,
      referenceToday,
      isTestDateMode,
      requestedDate: rawTarget,
      activeDate,
      outOfRange: rangeInfo.outOfRange,
      outOfRangeDirection: rangeInfo.direction,
      activeDayMeta,
      nextRace,
      todaySessions,
      todayCheckin,
      todayActivities,
      pendingActivitiesCount,
      todayLatestReview,
      selectedWeekSummary,
      selectedWeekDays,
      allWeeksSummary: weekSummaries,
      matches: allMatches,
      coros,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
