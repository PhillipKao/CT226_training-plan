'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileUp,
  Link2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Unlink,
} from 'lucide-react';
import { AppShell } from './AppShell';
import { DisciplineBadge } from './DisciplineBadge';
import type {
  ActivityLogRecord,
  MatchRecord,
  OAuthConnectionSummary,
  SessionRecord,
  UserProfile,
} from '@/lib/types';

interface PlanImportPreviewResponse {
  preview: {
    validation: {
      valid: boolean;
      errors: string[];
      warnings: string[];
      stats: {
        timezone: string;
        startDate: string;
        endDate: string;
        weekCount: number;
        dayCount: number;
        contiguousDays: boolean;
        uniqueSessionCount: number;
        raceCount: number;
        restDayCount: number;
        totalTrainingMinutes: number;
        matchesSeventeenWeekSpec: boolean;
      };
    };
    diff: {
      added: number;
      updated: number;
      unchanged: number;
      protected: number;
      items: Array<{
        externalSessionId: string;
        date: string;
        description: string;
        minutes: number | null;
        action: 'add' | 'update' | 'unchanged' | 'protected';
        detail?: string;
      }>;
    };
  };
}

interface CsvPreviewRow {
  activity: {
    external_id: string;
    date: string;
    type: string;
    minutes: number | null;
    distance_m: number | null;
    avg_hr: number | null;
    avg_power: number | null;
    rpe: number | null;
  };
  isDuplicate: boolean;
  crossesMidnight: boolean;
  requiresManualReason: string[];
  candidateSessionId: string | null;
  candidateSessionDesc: string | null;
}

export function SyncClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const corosConnectedFlag = searchParams.get('coros_connected');
  const corosErrorFlag = searchParams.get('coros_error');

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [coros, setCoros] = useState<OAuthConnectionSummary | null>(null);
  const [activities, setActivities] = useState<ActivityLogRecord[]>([]);
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // CSV Import State
  const [csvText, setCsvText] = useState('');
  const [csvPreview, setCsvPreview] = useState<CsvPreviewRow[] | null>(null);
  const [csvErrors, setCsvErrors] = useState<string[]>([]);

  // Plan Import State
  const [planName, setPlanName] = useState('個人 17 週訓練課表');
  const [planJsonText, setPlanJsonText] = useState('');
  const [contextMdText, setContextMdText] = useState('');
  const [referenceHtmlText, setReferenceHtmlText] = useState('');
  const [planPreview, setPlanPreview] = useState<PlanImportPreviewResponse['preview'] | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);

  // Per-activity selected session for linking
  const [linkChoice, setLinkChoice] = useState<Record<string, string>>({});

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((p) => (p === msg ? null : p)), 4000);
  };

  const fetchAll = useCallback(async () => {
    const [profRes, corosRes, actsRes] = await Promise.all([
      fetch('/api/profile', { cache: 'no-store' }),
      fetch('/api/coros/status', { cache: 'no-store' }),
      fetch('/api/activities', { cache: 'no-store' }),
    ]);
    if (profRes.status === 401 || corosRes.status === 401 || actsRes.status === 401) {
      router.push('/login');
      return;
    }
    const profJson = await profRes.json();
    const corosJson = await corosRes.json();
    const actsJson = await actsRes.json();
    setProfile(profJson.profile);
    setCoros(corosJson.coros);
    setActivities(actsJson.activities ?? []);
    setMatches(actsJson.matches ?? []);
    setSessions(actsJson.sessions ?? []);
    if (profJson.profile?.context_md && !contextMdText) {
      setContextMdText(profJson.profile.context_md);
    }
  }, [router, contextMdText]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  useEffect(() => {
    if (corosConnectedFlag) showToast('COROS MCP 唯讀授權連線成功！');
    if (corosErrorFlag) showToast(`COROS 授權提示：${corosErrorFlag}`);
  }, [corosConnectedFlag, corosErrorFlag]);

  async function handleCorosConnect() {
    setBusy('coros-connect');
    try {
      const res = await fetch('/api/coros/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'connect' }),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json.error || '無法啟動 COROS OAuth');
        return;
      }
      if (json.authorizeUrl) {
        window.location.href = json.authorizeUrl;
      }
    } finally {
      setBusy(null);
    }
  }

  async function handleCorosDisconnect() {
    setBusy('coros-disconnect');
    try {
      await fetch('/api/coros/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'disconnect' }),
      });
      showToast('已中斷 COROS 授權並清除憑證');
      await fetchAll();
    } finally {
      setBusy(null);
    }
  }

  async function handleCorosSync() {
    setBusy('coros-sync');
    try {
      const res = await fetch('/api/coros/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      showToast(json.sync?.message || json.error || '同步完成');
      await fetchAll();
    } finally {
      setBusy(null);
    }
  }

  async function handleCsvPreview() {
    setBusy('csv-preview');
    setCsvErrors([]);
    try {
      const res = await fetch('/api/activities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'csv_preview', csvText }),
      });
      const json = await res.json();
      if (!res.ok) {
        setCsvErrors(json.errors ?? [json.error || 'CSV 解析失敗']);
        setCsvPreview(null);
        return;
      }
      setCsvPreview(json.preview ?? []);
      setCsvErrors(json.errors ?? []);
    } finally {
      setBusy(null);
    }
  }

  async function handleCsvImport() {
    setBusy('csv-import');
    try {
      const res = await fetch('/api/activities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'csv_import', csvText }),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json.error || 'CSV 匯入失敗');
        return;
      }
      showToast(
        `CSV 匯入完成：新增 ${json.result.inserted} 筆待確認活動，略過 ${json.result.skippedDuplicates} 筆重複 ID`
      );
      setCsvPreview(null);
      setCsvText('');
      await fetchAll();
    } finally {
      setBusy(null);
    }
  }

  async function handleConfirmActivity(
    activityId: string,
    action: 'link_session' | 'unmatched_load' | 'commute_offset' | 'ignore',
    sessionId?: string | null,
    multisportCountMode?: 'split' | 'whole'
  ) {
    setBusy(activityId);
    try {
      const res = await fetch(`/api/activities/${activityId}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          sessionId: sessionId ?? null,
          markSessionCompleted: action === 'link_session',
          multisportCountMode,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json.error || '確認失敗');
        return;
      }
      showToast('已更新活動配對狀態');
      await fetchAll();
    } finally {
      setBusy(null);
    }
  }

  async function handlePlanPreview() {
    setPlanError(null);
    setPlanPreview(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(planJsonText);
    } catch {
      setPlanError('plan.json 不是合法的 JSON 格式，請檢查內容。');
      return;
    }
    setBusy('plan-preview');
    try {
      const res = await fetch('/api/plan/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'preview',
          plan: parsed,
          referenceHtml: referenceHtmlText || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setPlanError(json.error || '預覽失敗');
        return;
      }
      setPlanPreview(json.preview);
    } finally {
      setBusy(null);
    }
  }

  async function handlePlanCommit() {
    setPlanError(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(planJsonText);
    } catch {
      setPlanError('plan.json 解析錯誤');
      return;
    }
    setBusy('plan-commit');
    try {
      const res = await fetch('/api/plan/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'commit',
          plan: parsed,
          planName,
          contextMd: contextMdText || undefined,
          referenceHtml: referenceHtmlText || undefined,
          applyReferenceHtml: Boolean(referenceHtmlText.trim()),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setPlanError(json.error || '匯入寫入失敗');
        return;
      }
      showToast('課表與個人背景匯入成功！（保留已完成與調整紀錄）');
      setPlanPreview(json.preview);
      await fetchAll();
    } finally {
      setBusy(null);
    }
  }

  async function handleCommitProfileFilesOnly() {
    setPlanError(null);
    setBusy('profile-commit');
    try {
      const res = await fetch('/api/plan/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'commit_profile_files',
          contextMd: contextMdText || undefined,
          referenceHtml: referenceHtmlText || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setPlanError(json.error || '更新背景與強度指引失敗');
        return;
      }
      showToast('已更新個人背景與強度區間指引！');
      await fetchAll();
    } finally {
      setBusy(null);
    }
  }

  async function handleLoadDemo() {
    setBusy('load-demo');
    try {
      const res = await fetch('/api/plan/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'load_demo' }),
      });
      if (res.ok) {
        showToast('已載入公開示範課表（合成資料）');
        await fetchAll();
      }
    } finally {
      setBusy(null);
    }
  }

  function handleFileRead(file: File | undefined, setter: (val: string) => void) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setter(String(reader.result ?? ''));
    reader.readAsText(file, 'utf-8');
  }

  const pendingActs = activities.filter((a) => a.confirmation_status === 'pending_confirm');
  const matchByActId = new Map(matches.map((m) => [m.activity_log_id, m]));

  return (
    <AppShell userEmail={profile?.email} pendingActivitiesCount={pendingActs.length}>
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 bg-[#0F172A] text-white text-xs font-medium px-4 py-2.5 rounded-full shadow-lg border border-slate-700"
        >
          {toast}
        </div>
      )}

      <div className="space-y-5">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900">COROS 同步與私人課表匯入</h1>
          <p className="text-xs text-slate-500">
            所有同步與匯入活動均先標示「待確認」由人工決定，私人課表於登入後安全寫入個人資料庫。
          </p>
        </div>

        {/* 1. COROS MCP OAuth Panel */}
        <section className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <RefreshCw className="w-4 h-4 text-sky-600" />
                <span>官方 COROS MCP OAuth 2.0（僅限讀取）</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                端點：<code className="font-mono text-[11px]">{coros?.mcp_endpoint ?? 'https://mcp.coros.com/mcp'}</code> ·
                個人獨立授權，憑證採 AES-256-GCM 加密保存，禁止自動回寫 COROS。
              </p>
            </div>
            <span
              className={`self-start sm:self-center px-2.5 py-1 rounded-full text-xs font-bold ${
                coros?.status === 'connected'
                  ? 'bg-emerald-100 text-emerald-800'
                  : coros?.status === 'expired'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-slate-100 text-slate-600'
              }`}
            >
              {coros?.status === 'connected'
                ? '已授權連線'
                : coros?.status === 'expired'
                  ? '授權已到期（需重連）'
                  : '尚未連線'}
            </span>
          </div>

          {coros?.last_error && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5 text-xs text-amber-900">
              最近提示：{coros.last_error}
            </div>
          )}

          {coros?.available_tools && coros.available_tools.length > 0 && (
            <div className="text-xs text-slate-600">
              已核准唯讀工具：
              <span className="font-mono ml-1">{coros.available_tools.join(', ')}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {coros?.status !== 'connected' ? (
              <button
                type="button"
                disabled={busy === 'coros-connect'}
                onClick={handleCorosConnect}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>授權連接 COROS 帳號</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busy === 'coros-sync'}
                  onClick={handleCorosSync}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>立即手動同步</span>
                </button>
                <button
                  type="button"
                  disabled={busy === 'coros-disconnect'}
                  onClick={handleCorosDisconnect}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>中斷連線</span>
                </button>
              </>
            )}
            <span className="text-[11px] text-slate-500">
              {!coros?.oauth_configured
                ? '本機尚未設定 COROS OAuth 憑證時，請使用下方 CSV 匯入與手填紀錄，分析與統計皆可完整運作。'
                : '支援自動續期，若到期系統會主動提示重新授權。'}
            </span>
          </div>
        </section>

        {/* 2. Pending Confirmation Queue */}
        <section className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              待人工確認活動佇列（{pendingActs.length} 筆）
            </h2>
            <span className="text-[11px] text-slate-500">
              多筆、通勤、暖身、同日雙跑與跨午夜均由您確認
            </span>
          </div>

          {pendingActs.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">目前沒有待確認的同步活動。</p>
          ) : (
            <div className="space-y-3">
              {pendingActs.map((act) => {
                const match = matchByActId.get(act.id);
                const sameDaySessions = sessions.filter((s) => s.date === act.activity_date);
                const selectedSessId =
                  linkChoice[act.id] ?? match?.session_id ?? sameDaySessions[0]?.id ?? '';

                return (
                  <div
                    key={act.id}
                    className="rounded-xl border border-amber-200 bg-amber-50/30 p-3.5 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold tabular-nums text-slate-900">
                          {act.activity_date}
                        </span>
                        <DisciplineBadge type={act.sport_type} compact />
                        <span className="text-xs font-mono text-slate-600">{act.external_id}</span>
                        <span className="text-xs text-slate-700 tabular-nums font-semibold">
                          {act.minutes !== null ? `${act.minutes} 分` : '—'}
                          {act.distance_m !== null ? ` · ${act.distance_m} m` : ''}
                          {act.avg_hr !== null ? ` · ${act.avg_hr} bpm` : ''}
                          {act.avg_power !== null ? ` · ${act.avg_power} W` : ''}
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold">
                        待確認
                      </span>
                    </div>

                    {act.parent_external_id && (
                      <div className="text-[11px] text-indigo-800 bg-indigo-50 rounded-lg px-2.5 py-1">
                        多項運動分段（父活動 ID：{act.parent_external_id}）· 統計採分段或整體擇一避免重複計入。
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                      {sameDaySessions.length > 0 && (
                        <select
                          aria-label="選擇對應課表"
                          value={selectedSessId}
                          onChange={(e) =>
                            setLinkChoice((prev) => ({ ...prev, [act.id]: e.target.value }))
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs flex-1"
                        >
                          {sameDaySessions.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.description}（計畫 {s.minutes ?? '正賽'} 分）
                            </option>
                          ))}
                        </select>
                      )}
                      <div className="flex flex-wrap gap-1.5">
                        {selectedSessId && (
                          <button
                            type="button"
                            disabled={busy === act.id}
                            onClick={() =>
                              handleConfirmActivity(act.id, 'link_session', selectedSessId)
                            }
                            className="px-3 py-1.5 rounded-lg bg-[#0F172A] text-white text-xs font-semibold"
                          >
                            確認對應課表
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy === act.id}
                          onClick={() => handleConfirmActivity(act.id, 'unmatched_load')}
                          className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold"
                        >
                          計入額外負荷
                        </button>
                        <button
                          type="button"
                          disabled={busy === act.id}
                          onClick={() => handleConfirmActivity(act.id, 'commute_offset')}
                          className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold"
                        >
                          通勤抵輕轉
                        </button>
                        <button
                          type="button"
                          disabled={busy === act.id}
                          onClick={() => handleConfirmActivity(act.id, 'ignore')}
                          className="px-2.5 py-1.5 rounded-lg text-slate-500 hover:bg-slate-100 text-xs"
                        >
                          忽略
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 3. CSV Activity Import */}
        <section className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>CSV 運動紀錄匯入（含範本與重複檢測預覽）</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 break-all">
                欄位：<code className="text-[11px] break-all">external_id,date,type,minutes,distance_m,avg_hr,avg_power,rpe</code>
              </p>
            </div>
            <a
              href="/api/activities/template"
              download="coros-activities-template.csv"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700"
            >
              <Download className="w-3.5 h-3.5" />
              <span>下載 CSV 範本</span>
            </a>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800 cursor-pointer">
              <FileUp className="w-3.5 h-3.5" />
              <span>選擇 CSV 檔案</span>
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => handleFileRead(e.target.files?.[0], setCsvText)}
              />
            </label>
          </div>

          <textarea
            rows={4}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder="external_id,date,type,minutes,distance_m,avg_hr,avg_power,rpe&#10;coros-001,2027-03-27,bike,240,120000,142,135,7"
            className="w-full rounded-xl border border-slate-300 p-3 font-mono text-xs"
          />

          {csvErrors.length > 0 && (
            <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700 space-y-0.5">
              {csvErrors.map((e, i) => (
                <div key={i}>{e}</div>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!csvText.trim() || busy === 'csv-preview'}
              onClick={handleCsvPreview}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold"
            >
              預覽 CSV 匯入
            </button>
            {csvPreview && csvPreview.length > 0 && (
              <button
                type="button"
                disabled={busy === 'csv-import'}
                onClick={handleCsvImport}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
              >
                確認匯入（共 {csvPreview.filter((r) => !r.isDuplicate).length} 筆新活動）
              </button>
            )}
          </div>

          {csvPreview && csvPreview.length > 0 && (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2">狀態</th>
                    <th className="px-3 py-2">日期</th>
                    <th className="px-3 py-2">外部 ID</th>
                    <th className="px-3 py-2">項目</th>
                    <th className="px-3 py-2">時長</th>
                    <th className="px-3 py-2">候選課表</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {csvPreview.map((row, i) => (
                    <tr key={i} className={row.isDuplicate ? 'bg-slate-50 text-slate-400' : ''}>
                      <td className="px-3 py-2 font-semibold">
                        {row.isDuplicate ? '重複略過' : '將匯入（待確認）'}
                      </td>
                      <td className="px-3 py-2 tabular-nums">{row.activity.date}</td>
                      <td className="px-3 py-2 font-mono">{row.activity.external_id}</td>
                      <td className="px-3 py-2">{row.activity.type}</td>
                      <td className="px-3 py-2 tabular-nums">{row.activity.minutes ?? '—'} 分</td>
                      <td className="px-3 py-2">{row.candidateSessionDesc ?? '無候選（額外負荷）'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* 4. Private Plan & Context Import Wizard */}
        <section
          id="plan-import"
          className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-orange-600" />
                <span>私人課表（plan.json）、背景（context.md）與強度說明匯入</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                依日期與 session.id 做安全 upsert，重匯前顯示差異，絕不覆寫已完成打卡與調整紀錄。
              </p>
            </div>
            <button
              type="button"
              disabled={busy === 'load-demo'}
              onClick={handleLoadDemo}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-orange-300 bg-orange-50 hover:bg-orange-100 text-orange-900 text-xs font-semibold"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>載入合成示範課表</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="flex items-center justify-center gap-2 p-3 rounded-xl border border-dashed border-slate-300 hover:border-slate-500 bg-slate-50 cursor-pointer text-xs font-semibold text-slate-700">
              <FileUp className="w-4 h-4 text-sky-600" />
              <span>選擇 plan.json</span>
              <input
                type="file"
                accept=".json,application/json"
                data-testid="plan-file-input"
                className="hidden"
                onChange={(e) => handleFileRead(e.target.files?.[0], setPlanJsonText)}
              />
            </label>

            <label className="flex items-center justify-center gap-2 p-3 rounded-xl border border-dashed border-slate-300 hover:border-slate-500 bg-slate-50 cursor-pointer text-xs font-semibold text-slate-700">
              <FileUp className="w-4 h-4 text-emerald-600" />
              <span>選擇 context.md（選填）</span>
              <input
                type="file"
                accept=".md,.txt,text/markdown,text/plain"
                className="hidden"
                onChange={(e) => handleFileRead(e.target.files?.[0], setContextMdText)}
              />
            </label>

            <label className="flex items-center justify-center gap-2 p-3 rounded-xl border border-dashed border-slate-300 hover:border-slate-500 bg-slate-50 cursor-pointer text-xs font-semibold text-slate-700">
              <FileUp className="w-4 h-4 text-violet-600" />
              <span>選擇 reference.html（選填）</span>
              <input
                type="file"
                accept=".html,text/html"
                className="hidden"
                onChange={(e) => handleFileRead(e.target.files?.[0], setReferenceHtmlText)}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                課表名稱
              </label>
              <input
                type="text"
                value={planName}
                onChange={(e) => setPlanName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs mb-2"
              />
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                plan.json 內容（上傳後可檢視）
              </label>
              <textarea
                rows={5}
                value={planJsonText}
                onChange={(e) => setPlanJsonText(e.target.value)}
                placeholder='{"timezone":"Asia/Taipei","weeks":[...],"days":[...]}'
                className="w-full rounded-xl border border-slate-300 p-2.5 font-mono text-[11px]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                個人訓練背景 context.md（匯入前可預覽與修改）
              </label>
              <textarea
                rows={8}
                value={contextMdText}
                onChange={(e) => setContextMdText(e.target.value)}
                placeholder="可上傳或直接編輯個人背景與作息限制..."
                className="w-full rounded-xl border border-slate-300 p-2.5 text-xs leading-relaxed"
              />
              {referenceHtmlText && (
                <div className="mt-1 text-[11px] text-emerald-700 font-semibold">
                  ✓ 已載入 reference.html（匯入時將自動擷取強度、組間休息、補給與賽事說明存於個人設定）
                </div>
              )}
            </div>
          </div>

          {planError && (
            <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
              {planError}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!planJsonText.trim() || busy === 'plan-preview'}
              onClick={handlePlanPreview}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold"
            >
              驗證並預覽差異
            </button>

            {planPreview?.validation.valid && (
              <button
                type="button"
                disabled={busy === 'plan-commit'}
                onClick={handlePlanCommit}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
              >
                確認安全匯入（Upsert）
              </button>
            )}

            {(contextMdText.trim() || referenceHtmlText.trim()) && (
              <button
                type="button"
                disabled={busy === 'profile-commit'}
                onClick={handleCommitProfileFilesOnly}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold"
              >
                僅更新個人背景／強度指引
              </button>
            )}
          </div>

          {/* Validation & Diff Preview Card */}
          {planPreview && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="font-bold text-slate-900 flex items-center gap-1.5">
                  <CheckCircle2
                    className={`w-4 h-4 ${
                      planPreview.validation.valid ? 'text-emerald-600' : 'text-red-600'
                    }`}
                  />
                  <span>
                    {planPreview.validation.valid ? '結構驗證通過' : '驗證未通過'}
                    {planPreview.validation.stats.matchesSeventeenWeekSpec
                      ? '（符合 17 週 / 116 天 / 149 項目 / 13 休息日 / 8,610 分規格）'
                      : ''}
                  </span>
                </div>
                <span className="tabular-nums text-slate-500">
                  {planPreview.validation.stats.startDate} — {planPreview.validation.stats.endDate}
                </span>
              </div>

              {planPreview.validation.errors.length > 0 && (
                <div className="rounded-lg bg-red-50 border border-red-200 p-2.5 text-red-700 space-y-0.5">
                  {planPreview.validation.errors.map((e, i) => (
                    <div key={i}>• {e}</div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 tabular-nums">
                <div className="bg-white rounded-lg p-2 border border-slate-200">
                  <div className="text-[10px] text-slate-500">週數 / 連續日</div>
                  <div className="font-bold text-slate-900">
                    {planPreview.validation.stats.weekCount} 週 / {planPreview.validation.stats.dayCount} 天
                  </div>
                </div>
                <div className="bg-white rounded-lg p-2 border border-slate-200">
                  <div className="text-[10px] text-slate-500">唯一項目（含比賽）</div>
                  <div className="font-bold text-slate-900">
                    {planPreview.validation.stats.uniqueSessionCount}（{planPreview.validation.stats.raceCount} 場）
                  </div>
                </div>
                <div className="bg-white rounded-lg p-2 border border-slate-200">
                  <div className="text-[10px] text-slate-500">休息日</div>
                  <div className="font-bold text-slate-900">
                    {planPreview.validation.stats.restDayCount} 天
                  </div>
                </div>
                <div className="bg-white rounded-lg p-2 border border-slate-200">
                  <div className="text-[10px] text-slate-500">總訓練分鐘</div>
                  <div className="font-bold text-slate-900">
                    {planPreview.validation.stats.totalTrainingMinutes.toLocaleString()} 分
                  </div>
                </div>
                <div className="bg-white rounded-lg p-2 border border-slate-200">
                  <div className="text-[10px] text-slate-500">重匯差異</div>
                  <div className="font-bold text-slate-900">
                    +{planPreview.diff.added} / 改{planPreview.diff.updated} / 保護{planPreview.diff.protected}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
