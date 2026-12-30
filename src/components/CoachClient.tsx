'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Check,
  History,
  Play,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { AppShell } from './AppShell';
import { getTaipeiDate } from '@/lib/timezone';
import type { ChangeRecord, ReviewRecord, SessionRecord, UserProfile } from '@/lib/types';

interface CoachPageData {
  reviews: ReviewRecord[];
  changes: ChangeRecord[];
  sessionsById: Record<string, SessionRecord>;
}

const STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  keep: { label: '維持原計畫 (keep)', cls: 'bg-emerald-100 text-emerald-800' },
  reduce: { label: '建議減量 (reduce)', cls: 'bg-amber-100 text-amber-800' },
  rest: { label: '建議休息 (rest)', cls: 'bg-rose-100 text-rose-800' },
  need_data: { label: '資料待補 (need_data)', cls: 'bg-sky-100 text-sky-800' },
  finished: { label: '完賽回顧 (finished)', cls: 'bg-violet-100 text-violet-800' },
};

export function CoachClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialDate = searchParams.get('date') || getTaipeiDate();

  const [targetDate, setTargetDate] = useState(initialDate);
  const [data, setData] = useState<CoachPageData | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((p) => (p === msg ? null : p)), 3500);
  };

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [coachRes, profRes] = await Promise.all([
        fetch(`/api/coach/reviews?date=${encodeURIComponent(targetDate)}`, { cache: 'no-store' }),
        fetch('/api/profile', { cache: 'no-store' }),
      ]);
      if (coachRes.status === 401 || profRes.status === 401) {
        router.push('/login');
        return;
      }
      const coachJson = (await coachRes.json()) as CoachPageData;
      const profJson = (await profRes.json()) as { profile: UserProfile | null };
      setData(coachJson);
      setProfile(profJson.profile);
    } finally {
      setLoading(false);
    }
  }, [router, targetDate]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  async function handleRunCheck(simulateSyncFailure = false) {
    setRunning(true);
    try {
      const res = await fetch('/api/coach/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: targetDate,
          forceReanalyze: true,
          simulateSyncFailure,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json.error || '執行分析失敗');
        return;
      }
      showToast(json.result?.message || '已完成分析');
      await fetchData();
    } finally {
      setRunning(false);
    }
  }

  async function handleDecideProposal(reviewId: string, decision: 'accept' | 'keep') {
    setBusyId(reviewId);
    try {
      const res = await fetch(`/api/coach/reviews/${reviewId}/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision }),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json.error || '操作失敗');
        return;
      }
      showToast(
        decision === 'accept'
          ? '已接受提案並更新課表（已留存調整前快照，隨時可復原）'
          : '已保留原計畫，未變更任何課表'
      );
      await fetchData();
    } finally {
      setBusyId(null);
    }
  }

  async function handleRevertChange(changeId: string) {
    setBusyId(changeId);
    try {
      const res = await fetch(`/api/coach/changes/${changeId}/revert`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok) {
        showToast(json.error || '復原失敗');
        return;
      }
      showToast('已復原為調整前課表');
      await fetchData();
    } finally {
      setBusyId(null);
    }
  }

  const reviews = data?.reviews ?? [];
  const changes = data?.changes ?? [];
  const sessionsById = data?.sessionsById ?? {};

  return (
    <AppShell userEmail={profile?.email}>
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 bg-[#0F172A] text-white text-xs font-medium px-4 py-2.5 rounded-full shadow-lg border border-slate-700"
        >
          {toast}
        </div>
      )}

      <div className="space-y-4">
        {/* Header & Manual Re-analyze Bar */}
        <section className="rounded-2xl bg-[#0F172A] text-white p-4 sm:p-5 space-y-3 shadow-md">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-lg font-bold flex items-center gap-2">
                <Bot className="w-5 h-5 text-sky-400" />
                <span>AI 每日檢查與動態課表調整</span>
              </h1>
              <p className="text-xs text-slate-300 mt-0.5">
                所有提案須經您按下「接受」才寫入課表，絕不自動修改原計畫或回寫 COROS。
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                  profile?.ai_consent
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                {profile?.ai_consent ? '已授權去識別 AI 分析' : '目前採確定性規則回饋'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <input
              type="date"
              aria-label="選擇分析日期"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="rounded-xl bg-slate-800 border border-slate-700 text-white px-3 py-2 text-xs tabular-nums"
            />
            <button
              type="button"
              disabled={running}
              onClick={() => handleRunCheck(false)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-60 text-white text-xs font-bold"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{running ? '分析中...' : '立即檢查／晚練補登重新分析'}</span>
            </button>
          </div>
        </section>

        {/* Reviews History List */}
        {loading && !data ? (
          <div className="h-40 rounded-2xl bg-slate-200 animate-pulse" />
        ) : reviews.length === 0 ? (
          <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-2">
            <Sparkles className="w-7 h-7 mx-auto text-slate-400" />
            <div className="text-sm font-bold text-slate-800">尚無教練分析紀錄</div>
            <p className="text-xs text-slate-500">
              點選上方「立即檢查」即可對指定日期產出結構化回饋（免 API Key 即可使用規則回饋）。
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {reviews.map((rev) => {
              const statusMeta = STATUS_LABELS[rev.status] ?? {
                label: rev.status,
                cls: 'bg-slate-100 text-slate-700',
              };
              const targetSess = rev.proposal ? sessionsById[rev.proposal.sessionId] : null;
              const linkedChange = changes.find((c) => c.review_id === rev.id && !c.reverted_at);

              return (
                <article
                  key={rev.id}
                  className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 sm:p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-slate-900 tabular-nums">
                        {rev.review_date}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-bold tabular-nums">
                        v{rev.version}
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          rev.source === 'ai'
                            ? 'bg-indigo-100 text-indigo-800'
                            : 'bg-slate-200 text-slate-800'
                        }`}
                      >
                        {rev.source === 'ai' ? 'AI 回饋' : '規則回饋'}
                      </span>
                      <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${statusMeta.cls}`}>
                        {statusMeta.label}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      截止：{new Date(rev.data_cutoff_at).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' })}
                    </span>
                  </div>

                  <p className="text-sm text-slate-900 font-medium leading-relaxed">{rev.summary}</p>

                  {/* Verifiable Evidence */}
                  {rev.evidence.length > 0 && (
                    <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3 space-y-1">
                      <div className="text-[11px] font-bold text-slate-500">引用日期與可核對數字</div>
                      <ul className="list-disc list-inside text-xs text-slate-700 space-y-0.5 tabular-nums">
                        {rev.evidence.map((ev, i) => (
                          <li key={i}>{ev}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Missing Fields */}
                  {rev.missing.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-800">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        待補欄位：
                      </span>
                      {rev.missing.map((m, i) => (
                        <code
                          key={i}
                          className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[11px]"
                        >
                          {m}
                        </code>
                      ))}
                    </div>
                  )}

                  {/* Tomorrow Recommendation */}
                  <div className="rounded-xl bg-sky-50 border border-sky-200/70 p-3 text-xs text-sky-950">
                    <div className="font-bold text-sky-800 mb-0.5">明日訓練建議</div>
                    <div className="leading-relaxed">{rev.tomorrow}</div>
                  </div>

                  {/* Proposal Before / After Comparison */}
                  {rev.proposal && (
                    <div className="rounded-xl border-2 border-orange-200 bg-orange-50/40 p-3.5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-xs font-bold text-orange-950 flex items-center gap-1.5">
                          <ShieldAlert className="w-4 h-4 text-orange-600" />
                          <span>動態課表調整提案（須本人確認）</span>
                        </div>
                        <span className="text-[11px] font-bold uppercase text-orange-800">
                          {rev.proposal_status === 'pending'
                            ? '等待決定'
                            : rev.proposal_status === 'accepted'
                              ? '已接受套用'
                              : rev.proposal_status === 'kept'
                                ? '已保留原計畫'
                                : '已復原'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-center gap-2 text-xs">
                        <div className="rounded-lg bg-white border border-slate-200 p-2.5">
                          <div className="text-[10px] font-bold text-slate-400">調整前（原計畫）</div>
                          <div className="font-semibold text-slate-800 mt-0.5">
                            {targetSess
                              ? `${targetSess.date} · ${targetSess.original_description}`
                              : rev.proposal.sessionId}
                          </div>
                          <div className="text-slate-500 tabular-nums mt-0.5">
                            時長：{targetSess?.original_minutes ?? '—'} 分
                          </div>
                        </div>

                        <ArrowRight className="w-4 h-4 text-orange-600 mx-auto hidden sm:block" />

                        <div className="rounded-lg bg-white border border-orange-300 p-2.5">
                          <div className="text-[10px] font-bold text-orange-600">調整後（建議方案）</div>
                          <div className="font-semibold text-slate-900 mt-0.5">
                            {rev.proposal.description}
                          </div>
                          <div className="text-orange-700 font-bold tabular-nums mt-0.5">
                            時長：{rev.proposal.minutes} 分
                          </div>
                        </div>
                      </div>

                      <div className="text-xs text-slate-700">
                        <strong>調整理由：</strong>
                        {rev.proposal.reason}
                      </div>

                      <div className="flex flex-wrap gap-2 pt-1">
                        {rev.proposal_status === 'pending' && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === rev.id}
                              onClick={() => handleDecideProposal(rev.id, 'accept')}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>接受調整</span>
                            </button>
                            <button
                              type="button"
                              disabled={busyId === rev.id}
                              onClick={() => handleDecideProposal(rev.id, 'keep')}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>保留原計畫</span>
                            </button>
                          </>
                        )}
                        {rev.proposal_status === 'accepted' && linkedChange && (
                          <button
                            type="button"
                            disabled={busyId === linkedChange.id}
                            onClick={() => handleRevertChange(linkedChange.id)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>復原此筆調整</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}

        {/* Change Audit Log */}
        {changes.length > 0 && (
          <section className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <History className="w-4 h-4 text-slate-600" />
              <span>課表調整紀錄與復原</span>
            </h2>
            <div className="divide-y divide-slate-100">
              {changes.map((ch) => {
                const before = ch.before_snapshot as { date?: string; minutes?: number; description?: string };
                const after = ch.after_snapshot as { date?: string; minutes?: number; description?: string };
                return (
                  <div key={ch.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="text-xs space-y-0.5">
                      <div className="font-semibold text-slate-900">
                        {before.date}（{before.minutes ?? '—'}分）→ {after.date}（{after.minutes ?? '—'}分）
                      </div>
                      <div className="text-slate-600">
                        {before.description} → {after.description}
                      </div>
                      {ch.reason && <div className="text-slate-500">理由：{ch.reason}</div>}
                    </div>
                    {ch.reverted_at ? (
                      <span className="text-[11px] font-semibold text-slate-400">已復原</span>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === ch.id}
                        onClick={() => handleRevertChange(ch.id)}
                        className="self-start sm:self-center inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>復原</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
