'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  AlertTriangle,
  Bot,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Coffee,
  MoreHorizontal,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Trophy,
  Upload,
} from 'lucide-react';
import { AppShell } from './AppShell';
import { DisciplineBadge } from './DisciplineBadge';
import {
  addDays,
  formatBikeSpeed,
  formatDisplayDateZh,
  formatMinutesZh,
  formatRunPace,
  formatSwimPace,
} from '@/lib/timezone';
import { parseWorkoutDetail } from '@/lib/workout-parser';
import type {
  ActivityLogRecord,
  DailyCheckinRecord,
  MatchRecord,
  OAuthConnectionSummary,
  ReviewRecord,
  SessionRecord,
  UserProfile,
} from '@/lib/types';
import { getDisciplineGroup, isOfficialRace } from '@/lib/types';

interface OverviewPayload {
  hasPlan: boolean;
  profile: UserProfile | null;
  plan?: {
    id: string;
    name: string;
    start_date: string;
    end_date: string;
    imported_at: string;
    weeks_meta: Array<{ week: number; title: string; note: string; minutes: number; limit: number }>;
  };
  actualToday: string;
  referenceToday: string;
  isTestDateMode: boolean;
  requestedDate?: string;
  activeDate?: string;
  outOfRange?: boolean;
  outOfRangeDirection?: 'before' | 'after' | 'in_range';
  activeDayMeta?: { week: number; eveningClass: boolean; rest: boolean };
  nextRace?: { id: string; name: string; date: string; daysUntil: number } | null;
  todaySessions?: SessionRecord[];
  todayCheckin?: DailyCheckinRecord | null;
  todayActivities?: ActivityLogRecord[];
  pendingActivitiesCount?: number;
  todayLatestReview?: ReviewRecord | null;
  matches?: MatchRecord[];
  coros?: OAuthConnectionSummary;
}

const SLOT_LABELS: Record<string, string> = {
  morning: '建議早上',
  evening: '建議晚上',
  flexible: '彈性時段',
  after_bike: '接騎車後',
};

const STATUS_BADGES: Record<string, { text: string; cls: string }> = {
  pending: { text: '待完成', cls: 'bg-slate-100 text-slate-600' },
  completed: { text: '已完成', cls: 'bg-emerald-100 text-emerald-800' },
  partial: { text: '部分完成', cls: 'bg-amber-100 text-amber-800' },
  skipped: { text: '已跳過', cls: 'bg-rose-100 text-rose-700' },
  rescheduled: { text: '已改期', cls: 'bg-indigo-100 text-indigo-700' },
};

export function TodayClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlDate = searchParams.get('date');
  const urlTestDate = searchParams.get('testDate');

  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [expandedDetailId, setExpandedDetailId] = useState<string | null>(null);
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [menuSession, setMenuSession] = useState<SessionRecord | null>(null);
  const [menuAction, setMenuAction] = useState<'edit' | 'partial' | 'skipped' | 'rescheduled'>('edit');
  const [menuReason, setMenuReason] = useState('');
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [editMinutes, setEditMinutes] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editSlot, setEditSlot] = useState<SessionRecord['slot']>('flexible');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Add extra custom workout modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addType, setAddType] = useState<'pool' | 'open_water' | 'bike' | 'run' | 'brick_run' | 'strength'>('run');
  const [addMinutes, setAddMinutes] = useState('30');
  const [addDescription, setAddDescription] = useState('');
  const [addSlot, setAddSlot] = useState<SessionRecord['slot']>('flexible');
  const [addOptional, setAddOptional] = useState(false);
  const [addAllowOverLimit, setAddAllowOverLimit] = useState(false);
  const [addReason, setAddReason] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [addingSession, setAddingSession] = useState(false);

  // Daily check-in local form state
  const [sleepHours, setSleepHours] = useState<string>('');
  const [fatigue, setFatigue] = useState<number | null>(null);
  const [painArea, setPainArea] = useState<string>('');
  const [painAffectsForm, setPainAffectsForm] = useState<boolean>(false);
  const [checkinNotes, setCheckinNotes] = useState<string>('');
  const [savingCheckin, setSavingCheckin] = useState(false);

  // Per-session quick log form drafts
  const [logDrafts, setLogDrafts] = useState<
    Record<
      string,
      {
        actual_minutes: string;
        distance_display: string; // m for swim, km for run/bike
        rpe: number | null;
        avg_hr: string;
        avg_power: string;
        fueling: string;
        notes: string;
      }
    >
  >({});

  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 3200);
  }, []);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (urlDate) qs.set('date', urlDate);
      if (urlTestDate) qs.set('testDate', urlTestDate);
      const res = await fetch(`/api/plan/overview?${qs.toString()}`, { cache: 'no-store' });
      if (res.status === 401) {
        router.push('/login');
        return;
      }
      const json = (await res.json()) as OverviewPayload & { error?: string };
      if (!res.ok) {
        setError(json.error || '讀取今日課表失敗');
        return;
      }
      setData(json);

      // Sync checkin draft
      const c = json.todayCheckin;
      setSleepHours(c?.sleep_hours !== null && c?.sleep_hours !== undefined ? String(c.sleep_hours) : '');
      setFatigue(c?.fatigue ?? null);
      setPainArea(c?.pain_area ?? '');
      setPainAffectsForm(Boolean(c?.pain_affects_form));
      setCheckinNotes(c?.notes ?? '');

      // Sync session log drafts
      const drafts: typeof logDrafts = {};
      for (const s of json.todaySessions ?? []) {
        const isSwim = getDisciplineGroup(s.type) === 'swim';
        drafts[s.id] = {
          actual_minutes: s.actual_minutes !== null ? String(s.actual_minutes) : '',
          distance_display:
            s.actual_distance_m !== null
              ? isSwim
                ? String(s.actual_distance_m)
                : String(Number((s.actual_distance_m / 1000).toFixed(2)))
              : '',
          rpe: s.rpe,
          avg_hr: s.avg_hr !== null ? String(s.avg_hr) : '',
          avg_power: s.avg_power !== null ? String(s.avg_power) : '',
          fueling: s.fueling ?? '',
          notes: s.notes ?? '',
        };
      }
      setLogDrafts(drafts);
    } catch {
      setError('網路連線異常，無法讀取今日課表');
    } finally {
      setLoading(false);
    }
  }, [router, urlDate, urlTestDate]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  function navigateDate(nextDate: string) {
    const qs = new URLSearchParams();
    qs.set('date', nextDate);
    if (urlTestDate) qs.set('testDate', urlTestDate);
    router.push(`/?${qs.toString()}`);
  }

  function clearTestDate() {
    router.push('/');
  }

  async function handleToggleComplete(session: SessionRecord) {
    setBusyId(session.id);
    try {
      const nextStatus = session.status === 'completed' ? 'pending' : 'completed';
      const res = await fetch(`/api/sessions/${session.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) {
        const err = await res.json();
        showToast(err.error || '更新狀態失敗');
        return;
      }
      showToast(nextStatus === 'completed' ? '已標記完成（實際時長未自動填入）' : '已復原為待完成');
      await fetchOverview();
    } finally {
      setBusyId(null);
    }
  }

  function openSessionMenu(
    session: SessionRecord,
    defaultTab: 'edit' | 'partial' | 'skipped' | 'rescheduled' = 'edit'
  ) {
    setMenuSession(session);
    setMenuAction(isOfficialRace(session) && defaultTab === 'edit' ? 'partial' : defaultTab);
    setMenuReason(session.status_reason ?? '');
    setRescheduleDate(session.date);
    setEditMinutes(session.minutes !== null ? String(session.minutes) : '');
    setEditDescription(session.description);
    setEditSlot(session.slot);
  }

  async function handleMenuSubmit() {
    if (!menuSession) return;
    setBusyId(menuSession.id);
    try {
      if (menuAction === 'edit') {
        const mins = Number(editMinutes);
        if (!Number.isFinite(mins) || mins < 0) {
          showToast('請輸入有效的計畫分鐘數（0–720）');
          return;
        }
        if (!editDescription.trim()) {
          showToast('課表內容不可為空');
          return;
        }
        const res = await fetch(`/api/sessions/${menuSession.id}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'edit',
            minutes: Math.round(mins),
            description: editDescription.trim(),
            slot: editSlot,
            reason: menuReason.trim() || undefined,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          showToast(json.error || '調整課表失敗');
          return;
        }
        showToast('已更新當日課表內容（已保留原計畫快照，隨時可於教練頁復原）');
      } else if (menuAction === 'rescheduled') {
        const res = await fetch(`/api/sessions/${menuSession.id}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'reschedule',
            targetDate: rescheduleDate,
            reason: menuReason.trim() || undefined,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          showToast(json.error || '改期失敗');
          return;
        }
        showToast(`已改期至 ${rescheduleDate}，已重算週總量`);
      } else {
        const res = await fetch(`/api/sessions/${menuSession.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status: menuAction,
            status_reason: menuReason.trim() || null,
          }),
        });
        if (!res.ok) {
          const json = await res.json();
          showToast(json.error || '更新失敗');
          return;
        }
        showToast(menuAction === 'partial' ? '已標記為部分完成' : '已標記跳過');
      }
      setMenuSession(null);
      setMenuReason('');
      await fetchOverview();
    } finally {
      setBusyId(null);
    }
  }

  async function handleAddExtraSession(e: React.FormEvent) {
    e.preventDefault();
    if (!data?.activeDate) return;
    setAddError(null);
    const mins = Number(addMinutes);
    if (!Number.isFinite(mins) || mins < 1) {
      setAddError('請輸入至少 1 分鐘的計畫時長');
      return;
    }
    if (!addDescription.trim()) {
      setAddError('請輸入課表內容');
      return;
    }
    setAddingSession(true);
    try {
      const res = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: data.activeDate,
          type: addType,
          minutes: Math.round(mins),
          description: addDescription.trim(),
          slot: addSlot,
          optional: addOptional,
          allowOverLimit: addAllowOverLimit,
          reason: addReason.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setAddError(json.error || '新增訓練失敗');
        return;
      }
      setAddModalOpen(false);
      setAddDescription('');
      setAddReason('');
      setAddAllowOverLimit(false);
      showToast('已新增當日額外訓練（重匯課表時將保留）');
      await fetchOverview();
    } finally {
      setAddingSession(false);
    }
  }

  async function handleDeleteCustomSession(session: SessionRecord) {
    setBusyId(session.id);
    try {
      const res = await fetch(`/api/sessions/${session.id}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok) {
        showToast(json.error || '刪除失敗');
        return;
      }
      setMenuSession(null);
      showToast('已刪除自訂新增課程並重算本週時數');
      await fetchOverview();
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveSessionLog(session: SessionRecord) {
    const draft = logDrafts[session.id];
    if (!draft) return;
    setBusyId(session.id);
    try {
      const isSwim = getDisciplineGroup(session.type) === 'swim';
      const distNum = draft.distance_display.trim() === '' ? null : Number(draft.distance_display);
      const distanceMeters =
        distNum !== null && Number.isFinite(distNum)
          ? Math.round(isSwim ? distNum : distNum * 1000)
          : null;

      const parseNum = (v: string) => {
        if (v.trim() === '') return null;
        const n = Number(v);
        return Number.isFinite(n) ? Math.round(n) : null;
      };

      const res = await fetch(`/api/sessions/${session.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actual_minutes: parseNum(draft.actual_minutes),
          actual_distance_m: distanceMeters,
          rpe: draft.rpe,
          avg_hr: parseNum(draft.avg_hr),
          avg_power: parseNum(draft.avg_power),
          fueling: draft.fueling.trim() || null,
          notes: draft.notes.trim() || null,
        }),
      });
      if (!res.ok) {
        const json = await res.json();
        showToast(json.error || '儲存回報失敗');
        return;
      }
      showToast('已儲存本堂訓練數據');
      setExpandedLogId(null);
      await fetchOverview();
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleRestDay(checked: boolean) {
    if (!data?.activeDate) return;
    setSavingCheckin(true);
    try {
      const res = await fetch('/api/checkins', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: data.activeDate,
          rest_checked: checked,
        }),
      });
      if (res.ok) {
        showToast(checked ? '已勾選「有休息」，遵守休息也是成功！' : '已取消勾選休息');
        await fetchOverview();
      }
    } finally {
      setSavingCheckin(false);
    }
  }

  async function handleSaveDailyCheckin(e: React.FormEvent) {
    e.preventDefault();
    if (!data?.activeDate) return;
    setSavingCheckin(true);
    try {
      const sleepVal = sleepHours.trim() === '' ? null : Number(sleepHours);
      const res = await fetch('/api/checkins', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: data.activeDate,
          sleep_hours: sleepVal !== null && Number.isFinite(sleepVal) ? sleepVal : null,
          fatigue,
          pain_area: painArea.trim() || null,
          pain_affects_form: painArea.trim() ? painAffectsForm : null,
          notes: checkinNotes.trim() || null,
        }),
      });
      if (!res.ok) {
        const json = await res.json();
        showToast(json.error || '儲存每日狀態失敗');
        return;
      }
      showToast('已儲存今日身體狀態回報');
      await fetchOverview();
    } finally {
      setSavingCheckin(false);
    }
  }

  async function handleQuickConfirmActivity(
    activityId: string,
    action: 'link_session' | 'unmatched_load' | 'ignore',
    sessionId?: string | null
  ) {
    setBusyId(activityId);
    try {
      const res = await fetch(`/api/activities/${activityId}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          sessionId: sessionId ?? null,
          markSessionCompleted: action === 'link_session',
        }),
      });
      if (res.ok) {
        showToast(
          action === 'link_session'
            ? '已確認活動並連結課表'
            : action === 'unmatched_load'
              ? '已列為額外負荷（不抵消課表）'
              : '已忽略該活動'
        );
        await fetchOverview();
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleLoadDemo() {
    setLoading(true);
    try {
      const res = await fetch('/api/plan/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'load_demo' }),
      });
      if (res.ok) {
        showToast('已載入公開示範課表（合成資料）');
        await fetchOverview();
      }
    } finally {
      setLoading(false);
    }
  }

  function startLongPress(session: SessionRecord) {
    longPressTimerRef.current = setTimeout(() => {
      openSessionMenu(session, 'edit');
    }, 520);
  }

  function cancelLongPress() {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }

  const activeDate = data?.activeDate ?? data?.referenceToday ?? '';
  const todaySessions = data?.todaySessions ?? [];
  const totalPlannedToday = todaySessions.reduce(
    (sum, s) => sum + (isOfficialRace(s) ? 0 : (s.minutes ?? 0)),
    0
  );
  const hasRaceToday = todaySessions.some((s) => isOfficialRace(s));
  const activeWeekMeta = data?.plan?.weeks_meta.find((w) => w.week === data?.activeDayMeta?.week);
  const pendingTodayActs = (data?.todayActivities ?? []).filter(
    (a) => a.confirmation_status === 'pending_confirm'
  );
  const matchByActId = new Map((data?.matches ?? []).map((m) => [m.activity_log_id, m]));

  return (
    <AppShell
      userEmail={data?.profile?.email}
      pendingActivitiesCount={data?.pendingActivitiesCount ?? 0}
      testDate={data?.isTestDateMode ? data.referenceToday : null}
      onClearTestDate={clearTestDate}
    >
      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 bg-[#0F172A] text-white text-xs font-medium px-4 py-2.5 rounded-full shadow-lg border border-slate-700 max-w-[90vw] text-center"
        >
          {toast}
        </div>
      )}

      {loading && !data ? (
        <div className="space-y-3 animate-pulse">
          <div className="h-36 rounded-2xl bg-slate-200" />
          <div className="h-28 rounded-2xl bg-slate-200" />
          <div className="h-28 rounded-2xl bg-slate-200" />
        </div>
      ) : error ? (
        <div className="rounded-2xl bg-red-50 border border-red-200 p-5 text-sm text-red-700">
          {error}
        </div>
      ) : !data?.hasPlan ? (
        /* First-time Onboarding Empty State */
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-slate-900 text-white flex items-center justify-center">
            <Upload className="w-7 h-7" />
          </div>
          <div className="space-y-2 max-w-md mx-auto">
            <h1 className="text-xl font-bold text-slate-900">尚未匯入訓練課表</h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              為確保個人隱私，私人課表不會預先編譯於前端。請前往匯入頁面貼上或上傳您的{' '}
              <code className="px-1.5 py-0.5 rounded bg-slate-100 text-xs">plan.json</code> 與{' '}
              <code className="px-1.5 py-0.5 rounded bg-slate-100 text-xs">context.md</code>，或先載入合成示範課表體驗介面。
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <Link
              href="/sync#plan-import"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-sm font-semibold"
            >
              <Upload className="w-4 h-4" />
              <span>匯入私人課表（plan.json）</span>
            </Link>
            <button
              type="button"
              onClick={handleLoadDemo}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-sm font-semibold"
            >
              <Sparkles className="w-4 h-4 text-orange-600" />
              <span>載入公開示範課表（合成資料）</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Out of Range Banner (never auto-shifts dates!) */}
          {data.outOfRange && (
            <div className="rounded-xl bg-sky-50 border border-sky-200 px-4 py-3 text-xs text-sky-900 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold">
                  目前日期（{data.requestedDate}）不在課表區間（{data.plan?.start_date} 至{' '}
                  {data.plan?.end_date}）內。
                </span>{' '}
                已定位至最近課表日 <strong className="tabular-nums">{activeDate}</strong>（W
                {String(data.activeDayMeta?.week ?? 1).padStart(2, '0')}），課表日期維持原排程不自動平移。
              </div>
            </div>
          )}

          {/* Top Telemetry Hero Card */}
          <section className="rounded-2xl bg-[#0F172A] text-white p-4 sm:p-5 shadow-md space-y-4">
            {/* Date Switcher Row */}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => navigateDate(addDays(activeDate, -1))}
                disabled={activeDate <= (data.plan?.start_date ?? '')}
                className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 flex items-center justify-center"
                aria-label="前一天"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>

              <div className="flex flex-col items-center min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="text-base sm:text-lg font-bold tracking-tight tabular-nums">
                    {formatDisplayDateZh(activeDate)}
                  </h1>
                  <label className="relative cursor-pointer p-1 rounded-lg hover:bg-slate-800" title="選擇日期">
                    <Calendar className="w-4 h-4 text-slate-300" />
                    <input
                      type="date"
                      aria-label="選擇檢視日期"
                      value={activeDate}
                      min={data.plan?.start_date}
                      max={data.plan?.end_date}
                      onChange={(e) => {
                        if (e.target.value) navigateDate(e.target.value);
                      }}
                      className="absolute inset-0 opacity-0 cursor-pointer"
                    />
                  </label>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-1.5 mt-1">
                  <span className="text-xs font-semibold text-sky-300">
                    W{String(data.activeDayMeta?.week ?? 1).padStart(2, '0')} · {activeWeekMeta?.title}
                  </span>
                  {data.activeDayMeta?.eveningClass ? (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[11px] font-semibold">
                      晚上有課（不排晚練）
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 text-[11px]">
                      晚上沒課
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => navigateDate(addDays(activeDate, 1))}
                disabled={activeDate >= (data.plan?.end_date ?? '')}
                className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 flex items-center justify-center"
                aria-label="後一天"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>

            {/* 3 Telemetry Metrics Row */}
            <div className="grid grid-cols-3 gap-2 sm:gap-3 pt-1">
              <div className="rounded-xl bg-slate-800/80 border border-slate-700/80 p-2.5 sm:p-3">
                <div className="text-[11px] text-slate-400 flex items-center gap-1">
                  <Trophy className="w-3 h-3 text-orange-400" />
                  <span>下一場比賽</span>
                </div>
                {data.nextRace ? (
                  <div className="mt-1">
                    <div className="text-base sm:text-lg font-bold tabular-nums text-white leading-tight">
                      {data.nextRace.daysUntil === 0 ? '就是今天' : `${data.nextRace.daysUntil} 天`}
                    </div>
                    <div className="text-[11px] text-slate-300 truncate" title={data.nextRace.name}>
                      {data.nextRace.name}
                    </div>
                  </div>
                ) : (
                  <div className="mt-1 text-xs text-slate-300">已完成賽事週期</div>
                )}
              </div>

              <div className="rounded-xl bg-slate-800/80 border border-slate-700/80 p-2.5 sm:p-3">
                <div className="text-[11px] text-slate-400 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-emerald-400" />
                  <span>課表總分鐘</span>
                </div>
                <div className="mt-1">
                  <div className="text-base sm:text-lg font-bold tabular-nums text-white leading-tight">
                    {data.activeDayMeta?.rest
                      ? '休息日'
                      : hasRaceToday && totalPlannedToday === 0
                        ? '正賽日'
                        : `${totalPlannedToday} 分`}
                  </div>
                  <div className="text-[11px] text-slate-300">
                    {hasRaceToday ? '正賽不計入週時數' : formatMinutesZh(totalPlannedToday)}
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-slate-800/80 border border-slate-700/80 p-2.5 sm:p-3">
                <div className="text-[11px] text-slate-400 flex items-center gap-1">
                  <RefreshCw className="w-3 h-3 text-sky-400" />
                  <span>最後同步</span>
                </div>
                <div className="mt-1">
                  <div className="text-xs sm:text-sm font-semibold text-white leading-snug tabular-nums">
                    {data.coros?.last_sync_at
                      ? new Date(data.coros.last_sync_at).toLocaleString('zh-TW', {
                          timeZone: 'Asia/Taipei',
                          month: 'numeric',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : '尚未同步'}
                  </div>
                  <Link href="/sync" className="text-[11px] text-sky-300 hover:underline">
                    {data.coros?.status === 'connected' ? 'COROS 已連線' : 'CSV / 手動同步'}
                  </Link>
                </div>
              </div>
            </div>
          </section>

          {/* Pending Confirmation Synced Activities for Today */}
          {pendingTodayActs.length > 0 && (
            <section className="rounded-2xl bg-amber-50 border border-amber-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-amber-950 flex items-center gap-1.5">
                  <RefreshCw className="w-4 h-4 text-amber-700" />
                  <span>本日有 {pendingTodayActs.length} 筆同步活動「待確認」</span>
                </h2>
                <Link href="/sync" className="text-xs font-semibold text-amber-900 underline">
                  全部審核
                </Link>
              </div>
              {pendingTodayActs.map((act) => {
                const match = matchByActId.get(act.id);
                const candidate = todaySessions.find((s) => s.id === match?.session_id);
                return (
                  <div
                    key={act.id}
                    className="rounded-xl bg-white border border-amber-200/80 p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <DisciplineBadge type={act.sport_type} compact />
                        <span className="text-sm font-semibold text-slate-900">
                          {act.title || act.external_id}
                        </span>
                        <span className="text-xs text-slate-600 tabular-nums">
                          {act.minutes !== null ? `${act.minutes} 分` : '時長缺值'}
                          {act.distance_m !== null ? ` · ${(act.distance_m / 1000).toFixed(2)} km` : ''}
                          {act.avg_hr !== null ? ` · ${act.avg_hr} bpm` : ''}
                          {act.avg_power !== null ? ` · ${act.avg_power} W` : ''}
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-semibold">
                        待確認
                      </span>
                    </div>
                    {act.crosses_midnight && (
                      <div className="text-xs text-amber-800">提醒：此活動跨越台灣午夜，請確認日期歸屬。</div>
                    )}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {candidate && (
                        <button
                          type="button"
                          disabled={busyId === act.id}
                          onClick={() => handleQuickConfirmActivity(act.id, 'link_session', candidate.id)}
                          className="px-3 py-1.5 rounded-lg bg-[#0F172A] text-white text-xs font-semibold hover:bg-slate-800"
                        >
                          確認對應：{candidate.description.slice(0, 18)}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === act.id}
                        onClick={() => handleQuickConfirmActivity(act.id, 'unmatched_load')}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold"
                      >
                        計入額外負荷（不抵課）
                      </button>
                      <button
                        type="button"
                        disabled={busyId === act.id}
                        onClick={() => handleQuickConfirmActivity(act.id, 'ignore')}
                        className="px-3 py-1.5 rounded-lg text-slate-500 hover:bg-slate-100 text-xs font-medium"
                      >
                        忽略
                      </button>
                    </div>
                  </div>
                );
              })}
            </section>
          )}

          {/* Today's Sessions Checklist OR Rest Day Card */}
          <section className="space-y-3" aria-label="今日訓練課表">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div>
                <h2 className="text-sm font-bold text-slate-800">今日課表 Checklist</h2>
                <span className="text-[11px] text-slate-500">點一下完成／長按或點「調整課表」修改</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAddError(null);
                  setAddModalOpen(true);
                }}
                className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>新增訓練</span>
              </button>
            </div>

            {data.activeDayMeta?.rest && todaySessions.length === 0 ? (
              <div className="rounded-2xl bg-white border border-slate-200 shadow-sm p-5 flex items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                    <Coffee className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-base font-bold text-slate-900">今日為排定休息日</div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      遵守休息也是成功訓練的一環，身體修復有助於吸收本週負荷。
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={savingCheckin}
                  onClick={() => handleToggleRestDay(!(data.todayCheckin?.rest_checked ?? false))}
                  className={`shrink-0 flex items-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-bold transition-colors ${
                    data.todayCheckin?.rest_checked
                      ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Check className="w-4 h-4" />
                  <span>有休息</span>
                </button>
              </div>
            ) : (
              todaySessions.map((session) => {
                const isDone = session.status === 'completed';
                const detail = parseWorkoutDetail(session, data.profile?.training_zones ?? {});
                const isDetailOpen = expandedDetailId === session.id;
                const isLogOpen = expandedLogId === session.id;
                const draft = logDrafts[session.id];
                const isSwim = getDisciplineGroup(session.type) === 'swim';
                const isBike = getDisciplineGroup(session.type) === 'bike';
                const isRun = getDisciplineGroup(session.type) === 'run' || session.type === 'marathon';

                const livePace =
                  draft && Number(draft.actual_minutes) > 0 && Number(draft.distance_display) > 0
                    ? isSwim
                      ? formatSwimPace(Number(draft.actual_minutes), Number(draft.distance_display))
                      : isBike
                        ? formatBikeSpeed(
                            Number(draft.actual_minutes),
                            Number(draft.distance_display) * 1000
                          )
                        : formatRunPace(
                            Number(draft.actual_minutes),
                            Number(draft.distance_display) * 1000
                          )
                    : null;

                const statusInfo = STATUS_BADGES[session.status] ?? STATUS_BADGES.pending;

                return (
                  <article
                    key={session.id}
                    data-testid={`session-card-${session.external_session_id}`}
                    onTouchStart={() => startLongPress(session)}
                    onTouchEnd={cancelLongPress}
                    onTouchMove={cancelLongPress}
                    className={`rounded-2xl bg-white border transition-all shadow-sm overflow-hidden ${
                      isDone ? 'border-emerald-200 bg-emerald-50/20' : 'border-slate-200'
                    }`}
                  >
                    <div className="p-4 flex items-start gap-3.5">
                      {/* Large Single-Tap Completion Checkbox */}
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={isDone}
                        aria-label={`完成 ${session.description}`}
                        disabled={busyId === session.id}
                        onClick={() => handleToggleComplete(session)}
                        className={`mt-0.5 w-11 h-11 rounded-xl border-2 flex items-center justify-center shrink-0 transition-all active:scale-95 ${
                          isDone
                            ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm'
                            : 'bg-white border-slate-300 text-transparent hover:border-slate-500'
                        }`}
                      >
                        <Check className="w-6 h-6 stroke-[2.8]" />
                      </button>

                      {/* Main Info */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center flex-wrap gap-1.5 mb-1.5">
                          <DisciplineBadge type={session.type} />
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${statusInfo.cls}`}>
                            {statusInfo.text}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-medium">
                            {SLOT_LABELS[session.slot] ?? session.slot}
                          </span>
                          {session.optional && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-semibold">
                              可省
                            </span>
                          )}
                          {isOfficialRace(session) && (
                            <span className="px-2 py-0.5 rounded-full bg-orange-600 text-white text-[11px] font-bold">
                              正賽
                            </span>
                          )}
                          {session.external_session_id.startsWith('custom-') ? (
                            <span className="px-2 py-0.5 rounded-full bg-teal-100 text-teal-800 text-[11px] font-semibold">
                              自訂新增
                            </span>
                          ) : session.has_manual_adjustment ? (
                            <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[11px] font-semibold">
                              已調整
                            </span>
                          ) : null}
                        </div>

                        <h3
                          className={`text-base font-bold leading-snug ${
                            isDone ? 'text-slate-500 line-through' : 'text-slate-900'
                          }`}
                        >
                          {session.description}
                        </h3>

                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 tabular-nums">
                          <span>
                            計畫：
                            <strong className="text-slate-900">
                              {session.minutes !== null ? `${session.minutes} 分` : '正賽（不計週上限）'}
                            </strong>
                          </span>
                          <span>
                            實際：
                            <strong className={session.actual_minutes !== null ? 'text-emerald-700' : 'text-slate-400'}>
                              {session.actual_minutes !== null ? `${session.actual_minutes} 分` : '未填寫'}
                            </strong>
                          </span>
                          {session.actual_distance_m !== null && (
                            <span>
                              距離：
                              <strong>
                                {isSwim
                                  ? `${session.actual_distance_m} m`
                                  : `${(session.actual_distance_m / 1000).toFixed(2)} km`}
                              </strong>
                            </span>
                          )}
                          {session.avg_hr !== null && <span>HR {session.avg_hr}</span>}
                          {session.avg_power !== null && <span>{session.avg_power} W</span>}
                          {session.rpe !== null && <span>RPE {session.rpe}/10</span>}
                        </div>

                        {session.status_reason && (
                          <div className="mt-1.5 text-xs text-slate-500 bg-slate-50 rounded-lg px-2.5 py-1">
                            備註原因：{session.status_reason}
                          </div>
                        )}

                        {/* Action Bar */}
                        <div className="mt-3 flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setExpandedDetailId(isDetailOpen ? null : session.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
                          >
                            {isDetailOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            <span>課表細節</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setExpandedLogId(isLogOpen ? null : session.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 text-xs font-semibold"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                            <span>填寫數據</span>
                          </button>

                          {!isOfficialRace(session) && (
                            <button
                              type="button"
                              onClick={() => openSessionMenu(session, 'edit')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-semibold"
                            >
                              <span>調整課表</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* More Menu Button */}
                      <button
                        type="button"
                        onClick={() => openSessionMenu(session, 'edit')}
                        aria-label={`更多操作 ${session.description}`}
                        className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                      >
                        <MoreHorizontal className="w-5 h-5" />
                      </button>
                    </div>

                    {/* Expandable Workout Details */}
                    {isDetailOpen && (
                      <div className="border-t border-slate-100 bg-slate-50/80 px-4 py-3.5 space-y-2 text-xs text-slate-700">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div className="bg-white rounded-xl p-2.5 border border-slate-200/70">
                            <div className="text-[11px] font-bold text-slate-500">主課內容（原文保留）</div>
                            <div className="mt-0.5 font-semibold text-slate-900">{detail.mainSet}</div>
                          </div>
                          {detail.warmup && (
                            <div className="bg-white rounded-xl p-2.5 border border-slate-200/70">
                              <div className="text-[11px] font-bold text-slate-500">暖身</div>
                              <div className="mt-0.5">{detail.warmup}</div>
                            </div>
                          )}
                          {detail.restInterval && (
                            <div className="bg-white rounded-xl p-2.5 border border-slate-200/70">
                              <div className="text-[11px] font-bold text-slate-500">組間休息</div>
                              <div className="mt-0.5">{detail.restInterval}</div>
                            </div>
                          )}
                          {detail.cooldown && (
                            <div className="bg-white rounded-xl p-2.5 border border-slate-200/70">
                              <div className="text-[11px] font-bold text-slate-500">收操</div>
                              <div className="mt-0.5">{detail.cooldown}</div>
                            </div>
                          )}
                        </div>
                        {detail.intensityGuide && (
                          <div className="bg-white rounded-xl p-2.5 border border-slate-200/70">
                            <div className="text-[11px] font-bold text-slate-500">個人強度與配速／功率指引</div>
                            <div className="mt-0.5 leading-relaxed">{detail.intensityGuide}</div>
                          </div>
                        )}
                        {detail.fuelingNote && (
                          <div className="text-emerald-800 bg-emerald-50 rounded-lg px-2.5 py-1.5 border border-emerald-200/60">
                            <strong>補給提醒：</strong>
                            {detail.fuelingNote}
                          </div>
                        )}
                        {detail.safetyNote && (
                          <div className="text-amber-900 bg-amber-50 rounded-lg px-2.5 py-1.5 border border-amber-200/60">
                            <strong>注意事項：</strong>
                            {detail.safetyNote}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Expandable Quick Per-Session Data Entry */}
                    {isLogOpen && draft && (
                      <div className="border-t border-slate-100 bg-sky-50/40 px-4 py-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-800">
                            本堂數據回報（皆可留空，缺值維持 null）
                          </span>
                          {livePace && (
                            <span className="px-2 py-0.5 rounded-full bg-slate-900 text-white text-[11px] font-bold tabular-nums">
                              換算：{livePace}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              實際分鐘
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={1440}
                              placeholder="留空"
                              value={draft.actual_minutes}
                              onChange={(e) =>
                                setLogDrafts((prev) => ({
                                  ...prev,
                                  [session.id]: { ...prev[session.id], actual_minutes: e.target.value },
                                }))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm tabular-nums"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              {isSwim ? '距離 (m)' : '距離 (km)'}
                            </label>
                            <input
                              type="number"
                              step={isSwim ? '50' : '0.1'}
                              min={0}
                              placeholder={isSwim ? '例如 2000' : '例如 12.5'}
                              value={draft.distance_display}
                              onChange={(e) =>
                                setLogDrafts((prev) => ({
                                  ...prev,
                                  [session.id]: { ...prev[session.id], distance_display: e.target.value },
                                }))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm tabular-nums"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              平均心率 (bpm)
                            </label>
                            <input
                              type="number"
                              min={30}
                              max={240}
                              placeholder="留空"
                              value={draft.avg_hr}
                              onChange={(e) =>
                                setLogDrafts((prev) => ({
                                  ...prev,
                                  [session.id]: { ...prev[session.id], avg_hr: e.target.value },
                                }))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm tabular-nums"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              {isBike ? '平均功率 (W)' : '功率 (W，選填)'}
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={1500}
                              placeholder="留空"
                              value={draft.avg_power}
                              onChange={(e) =>
                                setLogDrafts((prev) => ({
                                  ...prev,
                                  [session.id]: { ...prev[session.id], avg_power: e.target.value },
                                }))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm tabular-nums"
                            />
                          </div>
                        </div>

                        {/* RPE 1-10 */}
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-[11px] font-semibold text-slate-600">主觀費力 RPE (1–10)</span>
                            {draft.rpe !== null && (
                              <button
                                type="button"
                                onClick={() =>
                                  setLogDrafts((prev) => ({
                                    ...prev,
                                    [session.id]: { ...prev[session.id], rpe: null },
                                  }))
                                }
                                className="text-[11px] text-slate-400 hover:text-slate-600"
                              >
                                清除
                              </button>
                            )}
                          </div>
                          <div className="grid grid-cols-10 gap-1">
                            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                              <button
                                key={n}
                                type="button"
                                onClick={() =>
                                  setLogDrafts((prev) => ({
                                    ...prev,
                                    [session.id]: {
                                      ...prev[session.id],
                                      rpe: prev[session.id].rpe === n ? null : n,
                                    },
                                  }))
                                }
                                className={`py-1.5 rounded-lg text-xs font-bold tabular-nums border ${
                                  draft.rpe === n
                                    ? 'bg-[#0F172A] text-white border-[#0F172A]'
                                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                }`}
                              >
                                {n}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              補給紀錄（碳水／水／電解質）
                            </label>
                            <input
                              type="text"
                              placeholder={isRun || isBike ? '例如 每小時 60g 碳水、胃部正常' : '選填'}
                              value={draft.fueling}
                              onChange={(e) =>
                                setLogDrafts((prev) => ({
                                  ...prev,
                                  [session.id]: { ...prev[session.id], fueling: e.target.value },
                                }))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              私人訓練備註（預設不送外部 AI）
                            </label>
                            <input
                              type="text"
                              placeholder="選填"
                              value={draft.notes}
                              onChange={(e) =>
                                setLogDrafts((prev) => ({
                                  ...prev,
                                  [session.id]: { ...prev[session.id], notes: e.target.value },
                                }))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                            />
                          </div>
                        </div>

                        <div className="flex justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setExpandedLogId(null)}
                            className="px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            disabled={busyId === session.id}
                            onClick={() => handleSaveSessionLog(session)}
                            className="px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold"
                          >
                            儲存本堂數據
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </section>

          {/* Daily Body Check-in Card (all optional) */}
          <section className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 sm:p-5">
            <h2 className="text-sm font-bold text-slate-900 mb-1">每日身體狀態快速回報</h2>
            <p className="text-xs text-slate-500 mb-4">
              全部欄位皆可留空，缺值將保留 null 不推估。供每日教練檢查評估恢復與疲勞。
            </p>
            <form onSubmit={handleSaveDailyCheckin} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="sleep-hours" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    昨晚睡眠（小時）
                  </label>
                  <input
                    id="sleep-hours"
                    type="number"
                    step="0.5"
                    min={0}
                    max={24}
                    placeholder="例如 7.5（可留空）"
                    value={sleepHours}
                    onChange={(e) => setSleepHours(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-semibold text-slate-700">疲勞程度（1 輕鬆 – 5 極累）</span>
                    {fatigue !== null && (
                      <button
                        type="button"
                        onClick={() => setFatigue(null)}
                        className="text-[11px] text-slate-400 hover:text-slate-600"
                      >
                        清除
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {[1, 2, 3, 4, 5].map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setFatigue(fatigue === lvl ? null : lvl)}
                        className={`py-2 rounded-xl text-sm font-bold tabular-nums border transition-colors ${
                          fatigue === lvl
                            ? lvl >= 4
                              ? 'bg-orange-600 border-orange-600 text-white'
                              : 'bg-[#0F172A] border-[#0F172A] text-white'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                <div>
                  <label htmlFor="pain-area" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    疼痛或不適部位（無則留空）
                  </label>
                  <input
                    id="pain-area"
                    type="text"
                    placeholder="例如 左膝外側、右小腿緊繃"
                    value={painArea}
                    onChange={(e) => setPainArea(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <label className="flex items-center gap-2.5 p-2.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={painAffectsForm}
                    disabled={!painArea.trim()}
                    onChange={(e) => setPainAffectsForm(e.target.checked)}
                    className="w-4 h-4 rounded text-orange-600"
                  />
                  <span className="text-xs font-semibold text-slate-700">
                    疼痛已影響正常動作／步態
                  </span>
                </label>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <input
                  type="text"
                  placeholder="今日備註（選填，預設不傳送至外部 AI）"
                  value={checkinNotes}
                  onChange={(e) => setCheckinNotes(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={savingCheckin}
                  className="shrink-0 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold"
                >
                  {savingCheckin ? '儲存中...' : '儲存回報'}
                </button>
              </div>
            </form>
          </section>

          {/* Latest Coach Review Snippet for Active Date */}
          <section className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 mb-2">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Bot className="w-4 h-4 text-sky-600" />
                <span>本日教練回饋</span>
              </h2>
              <Link href={`/coach?date=${activeDate}`} className="text-xs font-semibold text-sky-700 hover:underline">
                前往教練頁 →
              </Link>
            </div>
            {data.todayLatestReview ? (
              <div className="space-y-2 text-sm">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold">
                    {data.todayLatestReview.source === 'ai' ? 'AI 回饋' : '規則回饋'} · v
                    {data.todayLatestReview.version}
                  </span>
                  <span className="text-xs font-bold text-orange-700">
                    狀態：{data.todayLatestReview.status}
                  </span>
                </div>
                <p className="text-slate-800 leading-relaxed">{data.todayLatestReview.summary}</p>
                <p className="text-xs text-slate-600">
                  <strong>明日建議：</strong>
                  {data.todayLatestReview.tomorrow}
                </p>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                本日尚未產生回顧報告。排程將於台灣時間 {data.profile?.schedule_time || '21:30'} 自動執行，或您可隨時前往教練頁立即分析。
              </p>
            )}
          </section>
        </div>
      )}

      {/* More Action Modal (Partial / Skip / Reschedule) */}
      {menuSession && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="課程狀態與改期設定"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">調整本堂課程狀態</h3>
                <p className="text-xs text-slate-500 mt-0.5">{menuSession.description}</p>
              </div>
              <button
                type="button"
                onClick={() => setMenuSession(null)}
                className="text-xs text-slate-500 hover:text-slate-800 px-2 py-1"
              >
                關閉
              </button>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'edit', label: '調整內容', disabled: isOfficialRace(menuSession) },
                  { id: 'rescheduled', label: '改期', disabled: isOfficialRace(menuSession) },
                  { id: 'partial', label: '部分完成', disabled: false },
                  { id: 'skipped', label: '跳過', disabled: false },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={opt.disabled}
                  onClick={() => setMenuAction(opt.id)}
                  className={`py-2.5 rounded-xl text-xs font-bold border disabled:opacity-40 ${
                    menuAction === opt.id
                      ? 'bg-[#0F172A] text-white border-[#0F172A]'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {menuAction === 'edit' && (
              <div className="space-y-3">
                <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600">
                  原計畫：{menuSession.original_description}（{menuSession.original_minutes ?? '正賽'} 分）· 調整後仍保留原計畫快照並可隨時復原。
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    調整後課表內容
                  </label>
                  <input
                    type="text"
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    placeholder="例如 跑步 30 分　E 輕鬆恢復"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      計畫分鐘（不可超過週上限）
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={720}
                      value={editMinutes}
                      onChange={(e) => setEditMinutes(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      建議時段
                    </label>
                    <select
                      value={editSlot}
                      onChange={(e) => setEditSlot(e.target.value as SessionRecord['slot'])}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm"
                    >
                      <option value="morning">建議早上</option>
                      <option value="flexible">彈性時段</option>
                      <option value="evening">建議晚上</option>
                      <option value="after_bike">接騎車後</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {menuAction === 'rescheduled' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  改期目標日期（將檢查週上限與晚課衝突）
                </label>
                <input
                  type="date"
                  value={rescheduleDate}
                  min={data?.plan?.start_date}
                  max={data?.plan?.end_date}
                  onChange={(e) => setRescheduleDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">原因說明（選填）</label>
              <input
                type="text"
                placeholder="例如 臨時加班、下雨縮短、腿部疲勞"
                value={menuReason}
                onChange={(e) => setMenuReason(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-2">
              {menuSession.external_session_id.startsWith('custom-') ? (
                <button
                  type="button"
                  disabled={busyId === menuSession.id}
                  onClick={() => handleDeleteCustomSession(menuSession)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>刪除此自訂課</span>
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMenuSession(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={busyId === menuSession.id}
                  onClick={handleMenuSubmit}
                  className="px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold"
                >
                  確認套用
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add Extra Custom Session Modal */}
      {addModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="當天額外新增訓練"
        >
          <form
            onSubmit={handleAddExtraSession}
            className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl p-5 space-y-3.5 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">當天額外新增訓練</h3>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  日期：{activeDate} · 本週已排 {activeWeekMeta?.minutes ?? 0} / 上限 {activeWeekMeta?.limit ?? 600} 分
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="text-xs text-slate-500 hover:text-slate-800 px-2 py-1"
              >
                關閉
              </button>
            </div>

            {addError && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                {addError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">運動項目</label>
                <select
                  value={addType}
                  onChange={(e) => setAddType(e.target.value as typeof addType)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm"
                >
                  <option value="pool">泳池游泳</option>
                  <option value="open_water">開放水域</option>
                  <option value="bike">單車</option>
                  <option value="run">跑步</option>
                  <option value="brick_run">騎後轉跑</option>
                  <option value="strength">肌力／核心</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">計畫分鐘</label>
                <input
                  type="number"
                  min={1}
                  max={720}
                  required
                  value={addMinutes}
                  onChange={(e) => setAddMinutes(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">課表內容描述</label>
              <input
                type="text"
                required
                placeholder="例如 核心與下肢伸展 20 分、額外輕鬆跑 30 分"
                value={addDescription}
                onChange={(e) => setAddDescription(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">建議時段</label>
                <select
                  value={addSlot}
                  onChange={(e) => setAddSlot(e.target.value as SessionRecord['slot'])}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm"
                >
                  <option value="morning">建議早上</option>
                  <option value="flexible">彈性時段</option>
                  <option value="evening">建議晚上</option>
                  <option value="after_bike">接騎車後</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">原因備註（選填）</label>
                <input
                  type="text"
                  placeholder="例如 假日加練、補核心"
                  value={addReason}
                  onChange={(e) => setAddReason(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={addOptional}
                  onChange={(e) => setAddOptional(e.target.checked)}
                  className="w-4 h-4 rounded"
                />
                <span>標記為選修（可省，不計入必修完成率分母）</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={addAllowOverLimit}
                  onChange={(e) => setAddAllowOverLimit(e.target.checked)}
                  className="w-4 h-4 rounded"
                />
                <span>允許手動覆寫本週時數上限（假日／特殊加練）</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={addingSession}
                className="px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold"
              >
                {addingSession ? '新增中...' : '確認新增'}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
