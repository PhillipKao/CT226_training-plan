'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Clock,
  Flag,
  Layers,
} from 'lucide-react';
import { AppShell } from './AppShell';
import { DisciplineBadge } from './DisciplineBadge';
import { formatMinutesZh, formatShortDate, getWeekdayZh } from '@/lib/timezone';
import type { WeekStatsSummary } from '@/lib/stats';
import type { DailyCheckinRecord, SessionRecord, UserProfile } from '@/lib/types';

interface WeeklyOverviewResponse {
  hasPlan: boolean;
  profile: UserProfile | null;
  referenceToday: string;
  isTestDateMode: boolean;
  pendingActivitiesCount?: number;
  plan?: {
    start_date: string;
    end_date: string;
    weeks_meta: Array<{ week: number; title: string; note: string; minutes: number; limit: number }>;
  };
  selectedWeekSummary?: WeekStatsSummary;
  selectedWeekDays?: Array<{
    date: string;
    week: number;
    eveningClass: boolean;
    rest: boolean;
    sessions: SessionRecord[];
    checkin: DailyCheckinRecord | null;
  }>;
  allWeeksSummary?: WeekStatsSummary[];
}

const DISCIPLINES = [
  { key: 'swim', label: '游泳', color: '#0284C7', bg: 'bg-sky-500' },
  { key: 'bike', label: '單車', color: '#059669', bg: 'bg-emerald-500' },
  { key: 'run', label: '跑步', color: '#EA580C', bg: 'bg-orange-500' },
  { key: 'strength', label: '肌力', color: '#7C3AED', bg: 'bg-violet-500' },
] as const;

export function WeeklyDashboardClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlWeek = searchParams.get('week');
  const urlTestDate = searchParams.get('testDate');

  const [data, setData] = useState<WeeklyOverviewResponse | null>(null);
  const [selectedWeek, setSelectedWeek] = useState<number | null>(
    urlWeek ? Number(urlWeek) : null
  );
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(
    async (weekNum: number | null) => {
      setLoading(true);
      try {
        const qs = new URLSearchParams();
        if (weekNum) qs.set('week', String(weekNum));
        if (urlTestDate) qs.set('testDate', urlTestDate);
        const res = await fetch(`/api/plan/overview?${qs.toString()}`, { cache: 'no-store' });
        if (res.status === 401) {
          router.push('/login');
          return;
        }
        const json = (await res.json()) as WeeklyOverviewResponse;
        setData(json);
        if (json.selectedWeekSummary && !weekNum) {
          setSelectedWeek(json.selectedWeekSummary.week);
        }
      } finally {
        setLoading(false);
      }
    },
    [router, urlTestDate]
  );

  useEffect(() => {
    loadData(selectedWeek);
  }, [loadData, selectedWeek]);

  const weekSummary = data?.selectedWeekSummary;
  const allWeeks = data?.allWeeksSummary ?? [];
  const maxChartMin = Math.max(
    720,
    ...allWeeks.map((w) => Math.max(w.planned.total, w.actual.total, w.limitMinutes))
  );

  return (
    <AppShell
      userEmail={data?.profile?.email}
      pendingActivitiesCount={data?.pendingActivitiesCount ?? 0}
      testDate={data?.isTestDateMode ? data.referenceToday : null}
      onClearTestDate={() => router.push('/week')}
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900">每週訓練量與完成度 Dashboard</h1>
            <p className="text-xs text-slate-500">
              基準日：{data?.referenceToday ?? '—'}（Asia/Taipei）· 完成率排除休息、未來、選修與正賽
            </p>
          </div>
        </div>

        {loading && !data ? (
          <div className="space-y-3 animate-pulse">
            <div className="h-24 rounded-2xl bg-slate-200" />
            <div className="h-44 rounded-2xl bg-slate-200" />
          </div>
        ) : !data?.hasPlan || !weekSummary ? (
          <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center space-y-3">
            <p className="text-sm text-slate-600">尚未匯入訓練課表，請先匯入課表或載入示範資料。</p>
            <Link
              href="/sync#plan-import"
              className="inline-flex px-4 py-2 rounded-xl bg-[#0F172A] text-white text-xs font-semibold"
            >
              前往匯入課表
            </Link>
          </div>
        ) : (
          <>
            {/* 17-Week Horizontal Selector Strip */}
            <section className="rounded-2xl bg-white border border-slate-200 p-3 shadow-sm">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                {allWeeks.map((w) => {
                  const active = w.week === weekSummary.week;
                  return (
                    <button
                      key={w.week}
                      type="button"
                      onClick={() => setSelectedWeek(w.week)}
                      className={`shrink-0 px-3 py-2 rounded-xl border text-left transition-all ${
                        active
                          ? 'bg-[#0F172A] border-[#0F172A] text-white shadow-sm'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <div className="text-xs font-bold tabular-nums">
                        W{String(w.week).padStart(2, '0')}
                      </div>
                      <div
                        className={`text-[10px] tabular-nums ${
                          active ? 'text-sky-300' : 'text-slate-500'
                        }`}
                      >
                        {formatShortDate(w.startDate)}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Selected Week Header */}
              <div className="mt-3 pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white text-xs font-bold tabular-nums">
                      WEEK {String(weekSummary.week).padStart(2, '0')}
                    </span>
                    <h2 className="text-base font-bold text-slate-900">{weekSummary.title}</h2>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">{weekSummary.note}</p>
                </div>
                <div className="text-xs text-slate-500 tabular-nums shrink-0">
                  {weekSummary.startDate} — {weekSummary.endDate} · 週上限{' '}
                  <strong className="text-slate-900">{formatMinutesZh(weekSummary.limitMinutes)}</strong>
                </div>
              </div>
            </section>

            {/* 4 Telemetry KPI Cards */}
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {/* Completion Rate */}
              <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm">
                <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>必修完成率</span>
                </div>
                <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                  {weekSummary.completionRate === null ? '尚無課程' : `${weekSummary.completionRate}%`}
                </div>
                <div className="mt-1 text-[11px] text-slate-500 tabular-nums space-y-0.5">
                  <div>
                    已完成 {weekSummary.completedRequiredCount} / 已到期 {weekSummary.dueRequiredCount} 堂
                  </div>
                  <div className="text-amber-700 font-medium">
                    部分完成：{weekSummary.partialRequiredCount} 堂 · 跳過：{weekSummary.skippedRequiredCount} 堂
                  </div>
                </div>
              </div>

              {/* Planned vs Actual Volume */}
              <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm">
                <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-sky-600" />
                  <span>實際 / 計畫時數</span>
                </div>
                <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                  {weekSummary.actual.total}{' '}
                  <span className="text-sm font-normal text-slate-400">
                    / {weekSummary.planned.total} 分
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  上限 {weekSummary.limitMinutes} 分
                  {weekSummary.unmatchedActualMinutes > 0
                    ? ` · 含未配對負荷 ${weekSummary.unmatchedActualMinutes} 分`
                    : ' · 僅計有紀錄時間'}
                </div>
              </div>

              {/* Missing Data & Completeness */}
              <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm">
                <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-orange-600" />
                  <span>缺資料與完整度</span>
                </div>
                <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                  {weekSummary.missingDataCount}{' '}
                  <span className="text-sm font-normal text-slate-500">堂待補時長</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  計畫完整度 {weekSummary.plannedCompletenessPct}% · 實際完整度{' '}
                  {weekSummary.actualCompletenessPct === null
                    ? '尚無'
                    : `${weekSummary.actualCompletenessPct}%`}
                </div>
              </div>

              {/* Next Milestone */}
              <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm">
                <div className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
                  <Flag className="w-3.5 h-3.5 text-violet-600" />
                  <span>下次驗收／賽事</span>
                </div>
                {weekSummary.nextMilestone ? (
                  <>
                    <div className="mt-2 text-xl font-bold text-slate-900 tabular-nums">
                      {weekSummary.nextMilestone.daysUntil === 0
                        ? '就是今天'
                        : `${weekSummary.nextMilestone.daysUntil} 天後`}
                    </div>
                    <div
                      className="mt-1 text-[11px] text-slate-600 truncate"
                      title={weekSummary.nextMilestone.description}
                    >
                      {formatShortDate(weekSummary.nextMilestone.date)} ·{' '}
                      {weekSummary.nextMilestone.description}
                    </div>
                  </>
                ) : (
                  <div className="mt-2 text-sm font-semibold text-slate-600">已完成所有驗收</div>
                )}
              </div>
            </section>

            {/* Discipline Planned vs Actual Breakdown */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-slate-700" />
                    <span>各項目計畫 vs 實際分鐘</span>
                  </h3>
                  <span className="text-[11px] text-slate-500">實際不重複計入手填與同步</span>
                </div>

                <div className="space-y-3.5 pt-1">
                  {DISCIPLINES.map((d) => {
                    const p = weekSummary.planned[d.key];
                    const a = weekSummary.actual[d.key];
                    const maxRow = Math.max(p, a, 60);
                    const pPct = Math.min(100, Math.round((p / maxRow) * 100));
                    const aPct = Math.min(100, Math.round((a / maxRow) * 100));

                    return (
                      <div key={d.key} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-slate-800 flex items-center gap-1.5">
                            <span
                              className="w-2.5 h-2.5 rounded-full"
                              style={{ backgroundColor: d.color }}
                            />
                            {d.label}
                          </span>
                          <span className="tabular-nums text-slate-600">
                            實際 <strong className="text-slate-900">{a}</strong> 分 / 計畫{' '}
                            <strong>{p}</strong> 分
                          </span>
                        </div>
                        <div className="space-y-1">
                          <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="h-full rounded-full opacity-35 transition-all"
                              style={{ width: `${pPct}%`, backgroundColor: d.color }}
                            />
                          </div>
                          <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{ width: `${aPct}%`, backgroundColor: d.color }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Multi-week Trend SVG Chart */}
              <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 shadow-sm flex flex-col">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <BarChart3 className="w-4 h-4 text-slate-700" />
                    <span>全週期每週訓練量趨勢（點選切換）</span>
                  </h3>
                  <div className="flex items-center gap-3 text-[11px] text-slate-500">
                    <span className="flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-sm bg-slate-300" />
                      計畫
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-sm bg-sky-600" />
                      實際
                    </span>
                  </div>
                </div>

                <div className="flex-1 flex items-end gap-1.5 pt-4 pb-1 min-h-[175px] overflow-x-auto">
                  {allWeeks.map((w) => {
                    const pHeight = Math.max(4, Math.round((w.planned.total / maxChartMin) * 128));
                    const aHeight =
                      w.actual.total > 0
                        ? Math.max(4, Math.round((w.actual.total / maxChartMin) * 128))
                        : 0;
                    const isSelected = w.week === weekSummary.week;

                    return (
                      <button
                        key={w.week}
                        type="button"
                        onClick={() => setSelectedWeek(w.week)}
                        title={`W${String(w.week).padStart(2, '0')} 計畫 ${w.planned.total} 分 / 實際 ${w.actual.total} 分 / 上限 ${w.limitMinutes} 分`}
                        className={`flex-1 min-w-[20px] flex flex-col items-center gap-1 rounded-lg py-1 transition-colors ${
                          isSelected ? 'bg-slate-100 ring-1 ring-slate-900' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="relative w-full h-[132px] flex items-end justify-center gap-0.5 px-0.5">
                          <div
                            className="w-2 sm:w-2.5 rounded-t bg-slate-300"
                            style={{ height: `${pHeight}px` }}
                          />
                          <div
                            className={`w-2 sm:w-2.5 rounded-t ${
                              isSelected ? 'bg-orange-600' : 'bg-sky-600'
                            }`}
                            style={{ height: `${aHeight}px` }}
                          />
                        </div>
                        <span
                          className={`text-[10px] font-bold tabular-nums ${
                            isSelected ? 'text-slate-950' : 'text-slate-500'
                          }`}
                        >
                          W{w.week}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* 7-Day Week Schedule List */}
            <section className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  W{String(weekSummary.week).padStart(2, '0')} 每日排程明細
                </h3>
                <span className="text-xs text-slate-500">點擊任一天切換至今日頁操作</span>
              </div>
              <div className="divide-y divide-slate-100">
                {(data.selectedWeekDays ?? []).map((day) => (
                  <Link
                    key={day.date}
                    href={`/?date=${day.date}${urlTestDate ? `&testDate=${urlTestDate}` : ''}`}
                    className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 px-4 py-3 hover:bg-slate-50 transition-colors"
                  >
                    <div className="w-28 shrink-0 flex items-center sm:flex-col sm:items-start gap-2 sm:gap-0.5">
                      <span className="text-sm font-bold text-slate-900 tabular-nums">
                        {formatShortDate(day.date)}（{getWeekdayZh(day.date)}）
                      </span>
                      {day.eveningClass ? (
                        <span className="text-[11px] font-semibold text-amber-700">晚上有課</span>
                      ) : (
                        <span className="text-[11px] text-slate-400">晚上沒課</span>
                      )}
                    </div>

                    <div className="flex-1 flex flex-wrap items-center gap-2">
                      {day.rest && day.sessions.length === 0 ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 text-xs font-semibold">
                          休息日{day.checkin?.rest_checked ? ' · ✓ 有休息' : ''}
                        </span>
                      ) : (
                        day.sessions.map((s) => (
                          <div
                            key={s.id}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs ${
                              s.status === 'completed'
                                ? 'bg-emerald-50/70 border-emerald-200 text-slate-700'
                                : s.status === 'partial'
                                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                                  : s.status === 'skipped'
                                    ? 'bg-slate-100 border-slate-200 text-slate-400 line-through'
                                    : 'bg-white border-slate-200 text-slate-800'
                            }`}
                          >
                            <DisciplineBadge type={s.type} compact />
                            <span className="font-medium">{s.description}</span>
                            {s.actual_minutes !== null && (
                              <span className="text-[11px] font-bold text-emerald-700 tabular-nums">
                                實 {s.actual_minutes}m
                              </span>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
