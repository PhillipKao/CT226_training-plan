import type {
  ActivityLogRecord,
  DisciplineGroup,
  MatchRecord,
  PlanRecord,
  SessionRecord,
  WeekMeta,
} from './types';
import { getDisciplineGroup, isOfficialRace } from './types';

export interface DisciplineVolume {
  swim: number;
  bike: number;
  run: number;
  strength: number;
  other: number;
  total: number;
}

export interface WeekStatsSummary {
  week: number;
  title: string;
  note: string;
  startDate: string;
  endDate: string;
  limitMinutes: number;
  planned: DisciplineVolume;
  actual: DisciplineVolume;
  dueRequiredCount: number;
  completedRequiredCount: number;
  partialRequiredCount: number;
  skippedRequiredCount: number;
  optionalCompletedCount: number;
  completionRate: number | null; // null => UI displays 「尚無課程」
  missingDataCount: number;
  plannedCompletenessPct: number; // % of non-race sessions having valid planned minutes
  actualCompletenessPct: number | null; // % of completed/partial sessions having actual minutes recorded
  unmatchedActualMinutes: number;
  pendingConfirmActivities: number;
  nextMilestone: { date: string; description: string; daysUntil: number } | null;
}

function emptyVolume(): DisciplineVolume {
  return { swim: 0, bike: 0, run: 0, strength: 0, other: 0, total: 0 };
}

function addVolume(vol: DisciplineVolume, group: DisciplineGroup | 'other', minutes: number): void {
  if (minutes <= 0) return;
  if (group === 'swim' || group === 'bike' || group === 'run' || group === 'strength') {
    vol[group] += minutes;
  } else {
    vol.other += minutes;
  }
  vol.total += minutes;
}

/**
 * Determines which activity logs should contribute to actual volume without double-counting:
 * 1. Never double-count manual session.actual_minutes and a confirmed matched activity_log.
 * 2. Never double-count multisport parent + splits: honor multisport_count_mode ('split' vs 'whole').
 * 3. Only count recorded actual minutes (checked-off session with actual_minutes === null contributes 0!).
 * 4. Unmatched confirmed activities (count_in_actual = true) add to actual load without offsetting planned sessions.
 */
export function computeActualVolumeForPeriod(
  sessions: SessionRecord[],
  activities: ActivityLogRecord[],
  matches: MatchRecord[]
): {
  actual: DisciplineVolume;
  unmatchedActualMinutes: number;
  pendingConfirmCount: number;
  sessionResolvedActualMap: Map<string, number | null>;
} {
  const actual = emptyVolume();
  let unmatchedActualMinutes = 0;
  let pendingConfirmCount = 0;

  const matchByActivityId = new Map<string, MatchRecord>();
  const confirmedActivityBySessionId = new Map<string, ActivityLogRecord[]>();

  // Identify multisport parent external_ids that have splits
  const splitsByParent = new Map<string, ActivityLogRecord[]>();
  for (const act of activities) {
    if (act.parent_external_id) {
      const list = splitsByParent.get(act.parent_external_id) ?? [];
      list.push(act);
      splitsByParent.set(act.parent_external_id, list);
    }
  }

  for (const m of matches) {
    matchByActivityId.set(m.activity_log_id, m);
  }

  // Filter eligible activities (respect multisport parent vs split deduplication)
  const eligibleActivities = activities.filter((act) => {
    if (act.confirmation_status === 'ignored') return false;
    if (act.confirmation_status === 'pending_confirm') {
      pendingConfirmCount += 1;
      return false;
    }
    // Multisport deduplication: if this is a parent and mode is 'split' and splits exist, skip parent
    if (act.is_multisport_parent && act.multisport_count_mode === 'split') {
      if ((splitsByParent.get(act.external_id)?.length ?? 0) > 0) {
        return false;
      }
    }
    // If this is a split and its parent exists with mode 'whole', skip split
    if (act.parent_external_id) {
      const parent = activities.find((p) => p.external_id === act.parent_external_id);
      if (parent && parent.multisport_count_mode === 'whole') {
        return false;
      }
    }
    return true;
  });

  for (const act of eligibleActivities) {
    const match = matchByActivityId.get(act.id);
    if (match && match.status === 'confirmed' && match.session_id) {
      const list = confirmedActivityBySessionId.get(match.session_id) ?? [];
      list.push(act);
      confirmedActivityBySessionId.set(match.session_id, list);
    } else if (
      (!match || (match.status === 'confirmed' && !match.session_id && match.count_in_actual)) &&
      act.minutes !== null &&
      act.minutes > 0
    ) {
      const group = getDisciplineGroup(act.sport_type);
      addVolume(actual, group === 'race' ? 'other' : group, act.minutes);
      unmatchedActualMinutes += act.minutes;
    }
  }

  // Resolve each session's actual minutes once (manual actual_minutes takes precedence if entered,
  // otherwise sum of confirmed matched activities — NEVER adding both!)
  const sessionResolvedActualMap = new Map<string, number | null>();
  for (const s of sessions) {
    let resolvedMinutes: number | null = null;
    if (s.actual_minutes !== null && s.actual_minutes > 0) {
      resolvedMinutes = s.actual_minutes;
    } else {
      const linked = confirmedActivityBySessionId.get(s.id) ?? [];
      const linkedSum = linked.reduce((acc, a) => acc + (a.minutes ?? 0), 0);
      if (linkedSum > 0) {
        resolvedMinutes = linkedSum;
      }
    }
    sessionResolvedActualMap.set(s.id, resolvedMinutes);
    if (resolvedMinutes !== null && resolvedMinutes > 0) {
      const group = getDisciplineGroup(s.type);
      addVolume(actual, group === 'race' ? 'other' : group, resolvedMinutes);
    }
  }

  return {
    actual,
    unmatchedActualMinutes,
    pendingConfirmCount,
    sessionResolvedActualMap,
  };
}

export function findNextMilestone(
  allSessions: SessionRecord[],
  referenceDate: string
): { date: string; description: string; daysUntil: number } | null {
  const milestones = allSessions
    .filter((s) => {
      if (s.date < referenceDate) return false;
      return (
        isOfficialRace(s) ||
        s.description.includes('連游') ||
        s.description.includes('最多30 km') ||
        (s.minutes !== null && s.minutes >= 240)
      );
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  const next = milestones[0];
  if (!next) return null;

  const [y1, m1, d1] = referenceDate.split('-').map(Number);
  const [y2, m2, d2] = next.date.split('-').map(Number);
  const daysUntil = Math.round(
    (Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / (24 * 60 * 60 * 1000)
  );

  return {
    date: next.date,
    description: next.description,
    daysUntil,
  };
}

export function computeWeekStats(params: {
  plan: PlanRecord;
  weekMeta: WeekMeta;
  weekSessions: SessionRecord[];
  allSessions: SessionRecord[];
  weekActivities: ActivityLogRecord[];
  matches: MatchRecord[];
  referenceDate: string; // "today" in Asia/Taipei (or testDate)
}): WeekStatsSummary {
  const { plan, weekMeta, weekSessions, allSessions, weekActivities, matches, referenceDate } =
    params;

  const weekDates = Object.entries(plan.days_meta)
    .filter(([, meta]) => meta.week === weekMeta.week)
    .map(([d]) => d)
    .sort();

  const startDate = weekDates[0] ?? '';
  const endDate = weekDates[weekDates.length - 1] ?? '';

  const planned = emptyVolume();
  let nonRaceTotal = 0;
  let nonRaceWithMinutes = 0;

  let dueRequiredCount = 0;
  let completedRequiredCount = 0;
  let partialRequiredCount = 0;
  let skippedRequiredCount = 0;
  let optionalCompletedCount = 0;

  for (const s of weekSessions) {
    const race = isOfficialRace(s);
    if (!race) {
      nonRaceTotal += 1;
      if (s.minutes !== null && s.minutes > 0) {
        nonRaceWithMinutes += 1;
        const grp = getDisciplineGroup(s.type);
        addVolume(planned, grp === 'race' ? 'other' : grp, s.minutes);
      }
    }

    if (s.optional) {
      if (s.status === 'completed') optionalCompletedCount += 1;
      continue;
    }

    // Completion rate excludes: rest days (no sessions), future dates (> referenceDate), optional, official races
    if (!race && s.date <= referenceDate) {
      dueRequiredCount += 1;
      if (s.status === 'completed') {
        completedRequiredCount += 1;
      } else if (s.status === 'partial') {
        partialRequiredCount += 1;
      } else if (s.status === 'skipped') {
        skippedRequiredCount += 1;
      }
    }
  }

  const { actual, unmatchedActualMinutes, pendingConfirmCount, sessionResolvedActualMap } =
    computeActualVolumeForPeriod(weekSessions, weekActivities, matches);

  // Missing data count: sessions marked completed or partial that have NO recorded actual minutes
  let completedOrPartialCount = 0;
  let completedOrPartialWithActual = 0;
  let missingDataCount = 0;

  for (const s of weekSessions) {
    if (s.status === 'completed' || s.status === 'partial') {
      completedOrPartialCount += 1;
      const resolvedMin = sessionResolvedActualMap.get(s.id) ?? null;
      if (resolvedMin !== null && resolvedMin > 0) {
        completedOrPartialWithActual += 1;
      } else {
        missingDataCount += 1;
      }
    }
  }

  const completionRate =
    dueRequiredCount === 0 ? null : Math.round((completedRequiredCount / dueRequiredCount) * 100);

  const plannedCompletenessPct =
    nonRaceTotal === 0 ? 100 : Math.round((nonRaceWithMinutes / nonRaceTotal) * 100);

  const actualCompletenessPct =
    completedOrPartialCount === 0
      ? null
      : Math.round((completedOrPartialWithActual / completedOrPartialCount) * 100);

  return {
    week: weekMeta.week,
    title: weekMeta.title,
    note: weekMeta.note,
    startDate,
    endDate,
    limitMinutes: weekMeta.limit,
    planned,
    actual,
    dueRequiredCount,
    completedRequiredCount,
    partialRequiredCount,
    skippedRequiredCount,
    optionalCompletedCount,
    completionRate,
    missingDataCount,
    plannedCompletenessPct,
    actualCompletenessPct,
    unmatchedActualMinutes,
    pendingConfirmActivities: pendingConfirmCount,
    nextMilestone: findNextMilestone(allSessions, referenceDate),
  };
}
