export type SessionType =
  | 'pool'
  | 'open_water'
  | 'bike'
  | 'run'
  | 'brick_run'
  | 'strength'
  | 'marathon'
  | 'triathlon';

export type SessionSlot = 'morning' | 'evening' | 'flexible' | 'after_bike';

export type SessionStatus =
  | 'pending'
  | 'completed'
  | 'partial'
  | 'skipped'
  | 'rescheduled';

export type DisciplineGroup = 'swim' | 'bike' | 'run' | 'strength' | 'race';

export type ReviewStatus = 'keep' | 'reduce' | 'rest' | 'need_data' | 'finished';

export type ReviewSource = 'ai' | 'rule_fallback';

export type ProposalStatus = 'none' | 'pending' | 'accepted' | 'kept' | 'reverted';

export type ActivitySource = 'coros_mcp' | 'csv' | 'manual';

export type ConfirmationStatus = 'pending_confirm' | 'confirmed' | 'ignored';

export type MatchType =
  | 'exact'
  | 'candidate'
  | 'manual_linked'
  | 'unmatched_load'
  | 'commute_offset';

export interface WeekMeta {
  week: number;
  title: string;
  note: string;
  minutes: number;
  limit: number;
}

export interface DayMeta {
  week: number;
  eveningClass: boolean;
  rest: boolean;
}

export interface RawPlanSession {
  id: string;
  type: SessionType;
  minutes: number | null;
  description: string;
  slot: SessionSlot;
  optional: boolean;
}

export interface RawPlanDay {
  date: string;
  week: number;
  eveningClass: boolean;
  rest: boolean;
  sessions: RawPlanSession[];
}

export interface RawPlanJson {
  timezone: string;
  weeks: WeekMeta[];
  days: RawPlanDay[];
}

export interface TrainingZonesGuide {
  run?: string;
  bike?: string;
  swim?: string;
  openWater?: string;
  strength?: string;
  adjustmentRules?: string;
  raceNotes?: Array<{
    date: string;
    title: string;
    summary: string;
  }>;
  generalNote?: string;
}

export interface RaceTarget {
  id: string;
  name: string;
  date: string;
  type: 'marathon' | 'triathlon' | 'other';
  goalText?: string;
}

export interface UserProfile {
  owner_id: string;
  email: string;
  display_name: string;
  timezone: string;
  context_md: string | null;
  training_zones: TrainingZonesGuide;
  race_targets: RaceTarget[];
  schedule_time: string;
  ai_consent: boolean;
  ai_consent_at: string | null;
  weekly_limit_default: number;
}

export interface PlanRecord {
  id: string;
  owner_id: string;
  name: string;
  timezone: string;
  start_date: string;
  end_date: string;
  weeks_meta: WeekMeta[];
  days_meta: Record<string, DayMeta>;
  source_hash: string;
  is_active: boolean;
  imported_at: string;
}

export interface SessionRecord {
  id: string;
  owner_id: string;
  plan_id: string;
  external_session_id: string;
  date: string;
  original_date: string;
  week: number;
  original_week: number;
  type: SessionType;
  minutes: number | null;
  original_minutes: number | null;
  description: string;
  original_description: string;
  slot: SessionSlot;
  optional: boolean;
  status: SessionStatus;
  status_reason: string | null;
  completed_at: string | null;
  actual_minutes: number | null;
  actual_distance_m: number | null;
  rpe: number | null;
  avg_hr: number | null;
  avg_power: number | null;
  fueling: string | null;
  notes: string | null;
  sort_order: number;
  has_manual_adjustment: boolean;
}

export interface ActivityLogRecord {
  id: string;
  owner_id: string;
  source: ActivitySource;
  external_id: string;
  parent_external_id: string | null;
  is_multisport_parent: boolean;
  activity_date: string;
  started_at: string | null;
  ended_at: string | null;
  crosses_midnight: boolean;
  sport_type: string;
  title: string | null;
  minutes: number | null;
  distance_m: number | null;
  avg_hr: number | null;
  avg_power: number | null;
  rpe: number | null;
  raw_summary: Record<string, unknown>;
  confirmation_status: ConfirmationStatus;
  multisport_count_mode: 'split' | 'whole';
  created_at: string;
}

export interface MatchRecord {
  id: string;
  owner_id: string;
  activity_log_id: string;
  session_id: string | null;
  match_type: MatchType;
  status: 'pending' | 'confirmed' | 'rejected';
  count_in_actual: boolean;
  notes: string | null;
}

export interface DailyCheckinRecord {
  id: string;
  owner_id: string;
  date: string;
  rest_checked: boolean;
  sleep_hours: number | null;
  fatigue: number | null;
  pain_area: string | null;
  pain_affects_form: boolean | null;
  notes: string | null;
}

export interface CoachProposal {
  sessionId: string;
  minutes: number;
  description: string;
  reason: string;
}

export interface CoachOutput {
  status: ReviewStatus;
  summary: string;
  evidence: string[];
  missing: string[];
  tomorrow: string;
  proposal: CoachProposal | null;
}

export interface ReviewRecord {
  id: string;
  owner_id: string;
  review_date: string;
  version: number;
  source: ReviewSource;
  input_hash: string;
  data_cutoff_at: string;
  status: ReviewStatus;
  summary: string;
  evidence: string[];
  missing: string[];
  tomorrow: string;
  proposal: CoachProposal | null;
  proposal_status: ProposalStatus;
  model_name: string | null;
  created_at: string;
}

export interface ChangeRecord {
  id: string;
  owner_id: string;
  session_id: string;
  review_id: string | null;
  change_type: string;
  before_snapshot: Record<string, unknown>;
  after_snapshot: Record<string, unknown>;
  reason: string | null;
  created_at: string;
  reverted_at: string | null;
}

export interface JobRunRecord {
  id: string;
  owner_id: string;
  job_type: string;
  target_date: string;
  input_version: string;
  lock_key: string;
  status: 'running' | 'success' | 'failed' | 'skipped';
  attempt: number;
  max_attempts: number;
  data_cutoff_at: string;
  sync_status: string | null;
  analysis_status: string | null;
  error_message: string | null;
  started_at: string;
  finished_at: string | null;
}

export interface OAuthConnectionSummary {
  provider: string;
  status: 'disconnected' | 'connected' | 'expired' | 'error';
  scopes: string | null;
  available_tools: string[];
  token_expires_at: string | null;
  last_sync_at: string | null;
  last_error: string | null;
  oauth_configured: boolean;
  mcp_endpoint: string;
}

export function getDisciplineGroup(type: string): DisciplineGroup {
  switch (type) {
    case 'pool':
    case 'open_water':
    case 'swim':
      return 'swim';
    case 'bike':
    case 'cycling':
      return 'bike';
    case 'run':
    case 'brick_run':
      return 'run';
    case 'strength':
      return 'strength';
    case 'marathon':
    case 'triathlon':
      return 'race';
    default:
      return 'run';
  }
}

export function isOfficialRace(session: Pick<SessionRecord, 'type' | 'minutes'>): boolean {
  return session.minutes === null || session.type === 'marathon' || session.type === 'triathlon';
}
