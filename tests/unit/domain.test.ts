import { beforeEach, describe, expect, it } from 'vitest';
import { dbQuery, dbQueryOne, resetDbForTests } from '@/lib/db';
import {
  decryptToken,
  encryptToken,
  hashPassword,
  randomId,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from '@/lib/crypto';
import { buildSyntheticDemoPlan } from '@/lib/demo-data';
import { commitPlanImport, previewPlanImport, validatePlanJson } from '@/lib/plan-importer';
import { computeWeekStats } from '@/lib/stats';
import {
  confirmActivityAction,
  ingestActivities,
  parseActivityCsv,
} from '@/lib/activity-sync';
import {
  addExtraSessionForDate,
  deleteCustomSession,
  editSessionPlanContent,
  validateAndRescheduleSession,
  revertChange,
} from '@/lib/reschedule';
import {
  buildDeidentifiedCoachInput,
  decideCoachProposal,
  generateDailyReview,
  validateAiCoachJson,
} from '@/lib/coach-engine';
import { runOwnerDailyCheck, runScheduledDailyChecks } from '@/lib/daily-job';
import { detectCrossTaipeiMidnight, findClosestDateInRange, toTaipeiDateFromIso } from '@/lib/timezone';
import { isReadOnlyCorosTool, parseCorosSportRecordsText } from '@/lib/coros-mcp';
import type { ActivityLogRecord, MatchRecord, PlanRecord, SessionRecord } from '@/lib/types';

async function createTestUser(email: string): Promise<string> {
  const id = randomId('usr');
  await dbQuery(
    `INSERT INTO users (id, email, password_hash, display_name) VALUES ($1, $2, $3, '測試運動員')`,
    [id, email, hashPassword('test-pass-123')]
  );
  await dbQuery(
    `INSERT INTO profiles (owner_id, email, display_name, timezone, schedule_time, ai_consent, weekly_limit_default)
     VALUES ($1, $2, '測試運動員', 'Asia/Taipei', '21:30', FALSE, 600)`,
    [id, email]
  );
  return id;
}

describe('Triathlon Training Log — Core Domain & Security Suite', () => {
  beforeEach(async () => {
    process.env.VITEST = 'true';
    process.env.PGLITE_MEMORY = '1';
    delete process.env.AI_API_KEY;
    await resetDbForTests();
  });

  it('encrypts OAuth tokens with AES-256-GCM and verifies password & session JWT', () => {
    const secret = 'coros_access_token_sample_999';
    const enc = encryptToken(secret);
    expect(enc).not.toContain(secret);
    expect(decryptToken(enc)).toBe(secret);

    const pwHash = hashPassword('MyStrongPass!1');
    expect(verifyPassword('MyStrongPass!1', pwHash)).toBe(true);
    expect(verifyPassword('wrong', pwHash)).toBe(false);

    const tok = signSessionToken('usr_1', 'demo@example.com');
    const verified = verifySessionToken(tok);
    expect(verified?.sub).toBe('usr_1');
    expect(verifySessionToken(tok + 'tamper')).toBeNull();
  });

  it('enforces COROS MCP read-only tool allow-list (never allows write/push tools)', () => {
    expect(isReadOnlyCorosTool('get_workouts')).toBe(true);
    expect(isReadOnlyCorosTool('list_activities')).toBe(true);
    expect(isReadOnlyCorosTool('push_workout_plan')).toBe(false);
    expect(isReadOnlyCorosTool('create_training_plan')).toBe(false);
    expect(isReadOnlyCorosTool('delete_activity')).toBe(false);
  });

  it('handles Asia/Taipei timezone conversion, cross-midnight detection, and out-of-range dates without shifting', () => {
    // 2027-03-27T15:50:00Z is 2027-03-27 23:50 Asia/Taipei; 30 mins later is 2027-03-28 00:20
    expect(toTaipeiDateFromIso('2027-03-27T15:50:00Z')).toBe('2027-03-27');
    expect(toTaipeiDateFromIso('2027-03-27T16:20:00Z')).toBe('2027-03-28');
    expect(detectCrossTaipeiMidnight('2027-03-27T15:50:00Z', '2027-03-27T16:20:00Z')).toBe(true);
    expect(detectCrossTaipeiMidnight('2027-03-27T01:00:00Z', '2027-03-27T02:00:00Z')).toBe(false);

    const range = findClosestDateInRange('2026-12-29', '2026-12-30', '2027-04-24');
    expect(range.outOfRange).toBe(true);
    expect(range.resolvedDate).toBe('2026-12-30');
    expect(range.direction).toBe('before');
  });

  it('validates plan import, preserves completed status on re-import, and keeps brick_run independent', async () => {
    const ownerId = await createTestUser('owner1@example.com');
    const demoPlan = buildSyntheticDemoPlan('2027-01-04');
    const validation = validatePlanJson(demoPlan);
    expect(validation.valid).toBe(true);
    expect(validation.stats.contiguousDays).toBe(true);

    await commitPlanImport(ownerId, demoPlan, '示範課表');

    // Day 2027-01-09 has bike (2027-01-09-1) + brick_run (2027-01-09-2)
    const bike = await dbQueryOne<SessionRecord>(
      `SELECT * FROM sessions WHERE owner_id = $1 AND external_session_id = '2027-01-09-1'`,
      [ownerId]
    );
    const brick = await dbQueryOne<SessionRecord>(
      `SELECT * FROM sessions WHERE owner_id = $1 AND external_session_id = '2027-01-09-2'`,
      [ownerId]
    );
    expect(bike?.type).toBe('bike');
    expect(brick?.type).toBe('brick_run');

    // Complete ONLY bike without filling actual_minutes
    await dbQuery(
      `UPDATE sessions SET status = 'completed', completed_at = NOW() WHERE id = $1 AND owner_id = $2`,
      [bike!.id, ownerId]
    );

    // Preview second import -> bike must be marked protected
    const preview2 = await previewPlanImport(ownerId, demoPlan);
    expect(preview2.diff.protected).toBe(1);

    // Commit second import -> bike stays completed, actual_minutes stays null, brick stays pending
    await commitPlanImport(ownerId, demoPlan, '示範課表');
    const bikeAfter = await dbQueryOne<SessionRecord>(
      `SELECT * FROM sessions WHERE id = $1`,
      [bike!.id]
    );
    const brickAfter = await dbQueryOne<SessionRecord>(
      `SELECT * FROM sessions WHERE id = $1`,
      [brick!.id]
    );
    expect(bikeAfter?.status).toBe('completed');
    expect(bikeAfter?.actual_minutes).toBeNull();
    expect(brickAfter?.status).toBe('pending');
  });

  it('computes weekly completion rate accurately (excludes rest/future/optional/race, 0 denom => null, no double counting)', async () => {
    const ownerId = await createTestUser('stats@example.com');
    const demoPlan = buildSyntheticDemoPlan('2027-01-04');
    const { plan } = await commitPlanImport(ownerId, demoPlan);

    const sessions = (
      await dbQuery<SessionRecord>(`SELECT * FROM sessions WHERE owner_id = $1`, [ownerId])
    ).rows;
    const w1Sessions = sessions.filter((s) => s.week === 1);

    // Before start date -> denominator is 0 -> completionRate must be null ("尚無課程")
    const beforeStats = computeWeekStats({
      plan: plan as PlanRecord,
      weekMeta: plan.weeks_meta[0],
      weekSessions: w1Sessions,
      allSessions: sessions,
      weekActivities: [],
      matches: [],
      referenceDate: '2027-01-03',
    });
    expect(beforeStats.dueRequiredCount).toBe(0);
    expect(beforeStats.completionRate).toBeNull();

    // Mark Monday swim completed with manual 42 min AND link a confirmed 40 min synced activity
    // Must NOT double count (42 + 40 = 82 is forbidden; should count 42 only!)
    const monSwim = w1Sessions.find((s) => s.external_session_id === '2027-01-04-1')!;
    await dbQuery(
      `UPDATE sessions SET status = 'completed', actual_minutes = 42 WHERE id = $1`,
      [monSwim.id]
    );
    const ingested = await ingestActivities(ownerId, 'csv', [
      {
        external_id: 'act-mon-1',
        date: '2027-01-04',
        type: 'pool',
        minutes: 40,
        distance_m: 1600,
        avg_hr: 138,
        avg_power: null,
        rpe: 6,
      },
      {
        external_id: 'act-mon-extra',
        date: '2027-01-04',
        type: 'bike',
        minutes: 25,
        distance_m: 8000,
        avg_hr: 120,
        avg_power: 105,
        rpe: 3,
      },
    ]);
    expect(ingested.inserted).toBe(2);

    // Duplicate import of same external_id must be skipped!
    const dupIngest = await ingestActivities(ownerId, 'csv', [
      {
        external_id: 'act-mon-1',
        date: '2027-01-04',
        type: 'pool',
        minutes: 40,
        distance_m: 1600,
        avg_hr: 138,
        avg_power: null,
        rpe: 6,
      },
    ]);
    expect(dupIngest.inserted).toBe(0);
    expect(dupIngest.skippedDuplicates).toBe(1);

    await confirmActivityAction({
      ownerId,
      activityId: ingested.createdIds[0],
      action: 'link_session',
      sessionId: monSwim.id,
      markSessionCompleted: true,
    });
    await confirmActivityAction({
      ownerId,
      activityId: ingested.createdIds[1],
      action: 'unmatched_load',
    });

    const refreshedSessions = (
      await dbQuery<SessionRecord>(`SELECT * FROM sessions WHERE owner_id = $1`, [ownerId])
    ).rows;
    const acts = (
      await dbQuery<ActivityLogRecord>(`SELECT * FROM activity_logs WHERE owner_id = $1`, [ownerId])
    ).rows;
    const matches = (
      await dbQuery<MatchRecord>(`SELECT * FROM matches WHERE owner_id = $1`, [ownerId])
    ).rows;

    const monStats = computeWeekStats({
      plan: plan as PlanRecord,
      weekMeta: plan.weeks_meta[0],
      weekSessions: refreshedSessions.filter((s) => s.week === 1),
      allSessions: refreshedSessions,
      weekActivities: acts,
      matches,
      referenceDate: '2027-01-04',
    });
    expect(monStats.dueRequiredCount).toBe(1);
    expect(monStats.completedRequiredCount).toBe(1);
    expect(monStats.completionRate).toBe(100);
    // Swim actual is 42 (not 82!), plus 25 unmatched bike load = 67 total
    expect(monStats.actual.swim).toBe(42);
    expect(monStats.actual.bike).toBe(25);
    expect(monStats.actual.total).toBe(67);
    expect(monStats.unmatchedActualMinutes).toBe(25);
  });

  it('enforces eveningClass conflict, volume cap, and 1-click revert on reschedule', async () => {
    const ownerId = await createTestUser('resched@example.com');
    const demoPlan = buildSyntheticDemoPlan('2027-01-04');
    await commitPlanImport(ownerId, demoPlan);

    // 2027-01-11 (W2 Mon, eveningClass: false) has evening strength (2027-01-11-2, slot: 'evening')
    const eveStrength = await dbQueryOne<SessionRecord>(
      `SELECT * FROM sessions WHERE owner_id = $1 AND external_session_id = '2027-01-11-2'`,
      [ownerId]
    );
    expect(eveStrength?.slot).toBe('evening');

    // Moving evening session onto 2027-01-13 (eveningClass: true) MUST fail!
    await expect(
      validateAndRescheduleSession({
        ownerId,
        sessionId: eveStrength!.id,
        targetDate: '2027-01-13',
      })
    ).rejects.toThrow(/晚上有課/);

    // Moving onto 2027-01-12 (eveningClass: false) succeeds and can be reverted!
    const moved = await validateAndRescheduleSession({
      ownerId,
      sessionId: eveStrength!.id,
      targetDate: '2027-01-12',
      reason: '週一晚間加班改週二',
    });
    expect(moved.session.date).toBe('2027-01-12');

    const reverted = await revertChange(ownerId, moved.change.id);
    expect(reverted.session.date).toBe('2027-01-11');

    // Same-day content edit preserves original_* and can be reverted cleanly
    const edited = await editSessionPlanContent({
      ownerId,
      sessionId: eveStrength!.id,
      minutes: 25,
      description: '晚間核心＋伸展 25 分',
      slot: 'flexible',
      reason: '加強核心穩定',
    });
    expect(edited.session.minutes).toBe(25);
    expect(edited.session.original_minutes).toBe(15);
    expect(edited.session.description).toBe('晚間核心＋伸展 25 分');
    expect(edited.session.slot).toBe('flexible');

    const revertedEdit = await revertChange(ownerId, edited.change.id);
    expect(revertedEdit.session.minutes).toBe(15);
    expect(revertedEdit.session.slot).toBe('evening');

    // Extra custom session: respects eveningClass, survives plan re-import, and can be deleted cleanly
    await expect(
      addExtraSessionForDate({
        ownerId,
        date: '2027-01-13', // eveningClass: true
        type: 'strength',
        minutes: 20,
        description: '晚間加練核心 20 分',
        slot: 'evening',
      })
    ).rejects.toThrow(/晚上有課/);

    const extra = await addExtraSessionForDate({
      ownerId,
      date: '2027-01-11',
      type: 'strength',
      minutes: 20,
      description: '額外核心伸展 20 分',
      slot: 'flexible',
      optional: true,
    });
    expect(extra.session.external_session_id).toMatch(/^custom-2027-01-11-/);

    // Re-importing plan must keep custom session intact
    await commitPlanImport(ownerId, demoPlan);
    const customStillThere = await dbQueryOne<SessionRecord>(
      `SELECT * FROM sessions WHERE id = $1`,
      [extra.session.id]
    );
    expect(customStillThere?.description).toBe('額外核心伸展 20 分');

    // Deleting custom session works; deleting original plan session is blocked
    await deleteCustomSession(ownerId, extra.session.id);
    await expect(deleteCustomSession(ownerId, eveStrength!.id)).rejects.toThrow(/原課表項目不可直接刪除/);
  });

  it('respects AI consent refusal, malformed LLM JSON fallback, pain safety, proposal accept/revert, and final day review', async () => {
    const ownerId = await createTestUser('coach@example.com');
    const demoPlan = buildSyntheticDemoPlan('2027-01-04');
    await commitPlanImport(ownerId, demoPlan);

    // 1. Refuse AI consent -> mock LLM MUST NOT be called!
    let llmCalled = false;
    const noConsentRes = await generateDailyReview({
      ownerId,
      targetDate: '2027-01-04',
      mockLlmCaller: async () => {
        llmCalled = true;
        return { text: '{}', modelName: 'mock' };
      },
    });
    expect(llmCalled).toBe(false);
    expect(noConsentRes.review.source).toBe('rule_fallback');
    expect(noConsentRes.review.status).toBe('need_data');

    // 2. Grant AI consent, inject malformed JSON -> must fall back safely to rule_fallback!
    await dbQuery(`UPDATE profiles SET ai_consent = TRUE WHERE owner_id = $1`, [ownerId]);
    const malformedRes = await generateDailyReview({
      ownerId,
      targetDate: '2027-01-04',
      mockLlmCaller: async () => ({
        text: 'NOT VALID JSON {{{',
        modelName: 'mock-broken',
      }),
    });
    expect(malformedRes.review.source).toBe('rule_fallback');
    expect(malformedRes.review.version).toBe(2); // Same day re-analysis increments version!

    // 3. Report pain affecting form on 2027-01-04 -> status 'rest' with proposal for tomorrow, accept & revert!
    await dbQuery(
      `INSERT INTO daily_checkins (id, owner_id, date, fatigue, pain_area, pain_affects_form)
       VALUES ($1, $2, '2027-01-04', 4, '左膝外側', TRUE)`,
      [randomId('chk'), ownerId]
    );
    const painRes = await generateDailyReview({
      ownerId,
      targetDate: '2027-01-04',
    });
    expect(painRes.review.status).toBe('rest');
    expect(painRes.review.tomorrow).toContain('專業評估');
    expect(painRes.review.proposal).not.toBeNull();

    // Verify de-identified payload excludes email, display_name, and private notes!
    const { input } = await buildDeidentifiedCoachInput(ownerId, '2027-01-04');
    const serialized = JSON.stringify(input);
    expect(serialized).not.toContain('coach@example.com');
    expect(serialized).not.toContain('測試運動員');

    // Accept proposal -> writes to session and creates change; revert restores original!
    const accepted = await decideCoachProposal({
      ownerId,
      reviewId: painRes.review.id,
      decision: 'accept',
    });
    expect(accepted.review.proposal_status).toBe('accepted');
    expect(accepted.change).toBeDefined();

    const reverted = await revertChange(ownerId, accepted.change!.id);
    expect(reverted.change.reverted_at).not.toBeNull();

    // 4. Final race day (2027-01-31) -> status 'finished', proposal null
    const finalRes = await generateDailyReview({
      ownerId,
      targetDate: '2027-01-31',
    });
    expect(finalRes.review.status).toBe('finished');
    expect(finalRes.review.proposal).toBeNull();

    // Validate AI proposal cannot modify official race
    const { input: finalInput, upcomingSessionsMap } = await buildDeidentifiedCoachInput(
      ownerId,
      '2027-01-30'
    );
    const raceSess = await dbQueryOne<SessionRecord>(
      `SELECT * FROM sessions WHERE owner_id = $1 AND type = 'triathlon'`,
      [ownerId]
    );
    const badRaceProposal = validateAiCoachJson(
      JSON.stringify({
        status: 'reduce',
        summary: '測試',
        evidence: ['1/30'],
        missing: [],
        tomorrow: '測試',
        proposal: {
          sessionId: raceSess!.id,
          minutes: 30,
          description: '改比賽',
          reason: '不合法',
        },
      }),
      finalInput,
      upcomingSessionsMap
    );
    expect(badRaceProposal.valid).toBe(false);
  });

  it('handles sync failure, rapid repeated cron triggers (deduplication), stop-after-endDate, and cross-account isolation', async () => {
    const userA = await createTestUser('userA@example.com');
    const userB = await createTestUser('userB@example.com');
    const demoPlan = buildSyntheticDemoPlan('2027-01-04');
    await commitPlanImport(userA, demoPlan);

    // Sync failure simulation -> still produces review!
    const run1 = await runOwnerDailyCheck({
      ownerId: userA,
      targetDate: '2027-01-04',
      simulateSyncFailure: true,
    });
    expect(run1.outcome).toBe('executed');
    expect(run1.syncStatus).toBe('failed');
    expect(run1.reviewId).toBeDefined();

    // Rapid repeated trigger on same date & same input -> locked/skipped!
    const run2 = await runOwnerDailyCheck({
      ownerId: userA,
      targetDate: '2027-01-04',
    });
    expect(run2.outcome).toBe('skipped_locked');

    // After plan end_date (2027-02-02 > 2027-01-31) -> stops scheduling!
    const afterEnd = await runScheduledDailyChecks(new Date('2027-02-02T14:00:00Z'));
    expect(afterEnd.some((r) => r.ownerId === userA && r.outcome === 'skipped_plan_ended')).toBe(true);

    // Cross-account isolation: User B cannot accept User A's review or reschedule User A's session!
    const userASession = await dbQueryOne<SessionRecord>(
      `SELECT * FROM sessions WHERE owner_id = $1 LIMIT 1`,
      [userA]
    );
    await expect(
      validateAndRescheduleSession({
        ownerId: userB,
        sessionId: userASession!.id,
        targetDate: '2027-01-05',
      })
    ).rejects.toThrow(/找不到/);

    await expect(
      decideCoachProposal({
        ownerId: userB,
        reviewId: run1.reviewId!,
        decision: 'keep',
      })
    ).rejects.toThrow(/找不到/);
  });

  it('parses COROS querySportRecords text while stripping GPS coordinates and locations', () => {
    const syntheticCorosOutput = JSON.stringify(
      [
        'Sport Records — 2027-01-01 to 2027-01-05 (2 records)',
        '========================',
        '',
        '1. Pool Swim — 2027-01-04',
        '   Location: Synthetic City Pool',
        '   Start Coordinates: 25.000000, 121.500000',
        '   Time Window: startTimestamp=1799015400 | endTimestamp=1799017800',
        '   Duration: 40:00 | Distance: 1600 m',
        '   Avg HR: 138 bpm',
        '   LabelId: syn_swim_001 | SportType: 300',
        '',
        '2. Cycling — 2027-01-05',
        '   Location: Synthetic Highway',
        '   Start Coordinates: 25.010000, 121.510000',
        '   Time Window: startTimestamp=1799100000 | endTimestamp=1799107200',
        '   Duration: 2:00:00 | Distance: 60.50 km',
        '   Average Speed: 30.2 km/h | Avg HR: 142 bpm | Avg Power: 135 W',
        '   LabelId: syn_bike_002 | SportType: 200',
      ].join('\n')
    );

    const parsed = parseCorosSportRecordsText(syntheticCorosOutput, '2027-01-05');
    expect(parsed).toHaveLength(2);
    expect(parsed[0].external_id).toBe('syn_swim_001');
    expect(parsed[0].type).toBe('pool');
    expect(parsed[0].minutes).toBe(40);
    expect(parsed[0].distance_m).toBe(1600);
    expect(parsed[0].avg_hr).toBe(138);
    expect(JSON.stringify(parsed[0])).not.toContain('Synthetic City Pool');
    expect(JSON.stringify(parsed[0])).not.toContain('25.000000');

    expect(parsed[1].external_id).toBe('syn_bike_002');
    expect(parsed[1].type).toBe('bike');
    expect(parsed[1].minutes).toBe(120);
    expect(parsed[1].distance_m).toBe(60500);
    expect(parsed[1].avg_power).toBe(135);
  });

  it('parses CSV with required columns and rejects missing headers', () => {
    const good = parseActivityCsv(
      'external_id,date,type,minutes,distance_m,avg_hr,avg_power,rpe\nc-1,2027-01-04,run,45,9000,145,,6'
    );
    expect(good.errors).toHaveLength(0);
    expect(good.rows).toHaveLength(1);
    expect(good.rows[0].distance_m).toBe(9000);

    const bad = parseActivityCsv('id,date,minutes\n1,2027-01-04,30');
    expect(bad.errors.length).toBeGreaterThan(0);
  });
});
