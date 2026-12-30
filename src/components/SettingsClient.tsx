'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Clock,
  Download,
  Eye,
  KeyRound,
  Save,
  Shield,
  Trash2,
} from 'lucide-react';
import { AppShell } from './AppShell';
import type { JobRunRecord, TrainingZonesGuide, UserProfile } from '@/lib/types';

export function SettingsClient() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [aiConfigured, setAiConfigured] = useState(false);
  const [aiProvider, setAiProvider] = useState('none');
  const [jobRuns, setJobRuns] = useState<JobRunRecord[]>([]);
  const [deidentifiedPreview, setDeidentifiedPreview] = useState<unknown>(null);
  const [showPayload, setShowPayload] = useState(false);

  // Editable form state
  const [displayName, setDisplayName] = useState('');
  const [scheduleTime, setScheduleTime] = useState('21:30');
  const [weeklyLimit, setWeeklyLimit] = useState('600');
  const [aiConsent, setAiConsent] = useState(false);
  const [contextMd, setContextMd] = useState('');
  const [zones, setZones] = useState<TrainingZonesGuide>({});

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Change password form state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changingPw, setChangingPw] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((p) => (p === msg ? null : p)), 3500);
  };

  const loadSettings = useCallback(async () => {
    const [profRes, coachRes] = await Promise.all([
      fetch('/api/profile', { cache: 'no-store' }),
      fetch('/api/coach/reviews', { cache: 'no-store' }),
    ]);
    if (profRes.status === 401 || coachRes.status === 401) {
      router.push('/login');
      return;
    }
    const profJson = await profRes.json();
    const coachJson = await coachRes.json();
    const p: UserProfile | null = profJson.profile;
    setProfile(p);
    setAiConfigured(Boolean(profJson.aiConfigured));
    setAiProvider(profJson.aiProvider ?? 'none');
    setJobRuns(coachJson.jobRuns ?? []);
    setDeidentifiedPreview(coachJson.deidentifiedPreview ?? null);

    if (p) {
      setDisplayName(p.display_name || '');
      setScheduleTime(p.schedule_time || '21:30');
      setWeeklyLimit(String(p.weekly_limit_default ?? 600));
      setAiConsent(Boolean(p.ai_consent));
      setContextMd(p.context_md ?? '');
      setZones(p.training_zones ?? {});
    }
  }, [router]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          display_name: displayName.trim() || '運動員',
          schedule_time: scheduleTime,
          weekly_limit_default: Number(weeklyLimit) || 600,
          ai_consent: aiConsent,
          context_md: contextMd || null,
          training_zones: zones,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json.error || '儲存設定失敗');
        return;
      }
      showToast('個人設定已儲存');
      await loadSettings();
    } finally {
      setSaving(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError(null);
    if (newPassword.length < 8) {
      setPwError('新密碼長度至少需 8 個字元');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwError('兩次輸入的新密碼不一致');
      return;
    }
    setChangingPw(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const json = await res.json();
      if (!res.ok) {
        setPwError(json.error || '更新密碼失敗');
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      showToast('登入密碼已更新！下次請使用新密碼登入');
    } finally {
      setChangingPw(false);
    }
  }

  async function handleDeleteAll() {
    setDeleting(true);
    try {
      const res = await fetch('/api/data/delete', { method: 'DELETE' });
      if (res.ok) {
        showToast('已刪除所有個人訓練資料');
        setConfirmDelete(false);
        await loadSettings();
      }
    } finally {
      setDeleting(false);
    }
  }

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

      <div className="space-y-5">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900">個人設定、AI 隱私與排程管理</h1>
          <p className="text-xs text-slate-500">
            修改作息、每日自動檢查時間、AI 去識別授權同意、強度指引與個人資料匯出刪除。
          </p>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          {/* Basic & Schedule */}
          <section className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 sm:p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-sky-600" />
              <span>基本資訊與每日自動檢查排程</span>
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">顯示名稱</label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  每日自動檢查時間（Asia/Taipei）
                </label>
                <input
                  type="time"
                  value={scheduleTime}
                  onChange={(e) => setScheduleTime(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  預設週訓練上限（分鐘）
                </label>
                <input
                  type="number"
                  min={60}
                  max={1800}
                  value={weeklyLimit}
                  onChange={(e) => setWeeklyLimit(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>
          </section>

          {/* AI Privacy Consent */}
          <section className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 sm:p-5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Shield className="w-4 h-4 text-emerald-600" />
                  <span>AI 分析同意與去識別化保護</span>
                </h2>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  開啟後，系統僅會送出當日課表與數據、近 7 天摘要、近 28 天基準與未來 48 小時限制至伺服器端 AI 模型；
                  <strong>預設排除姓名、Email、GPS 軌跡、原始檔與私人備註</strong>。
                  未開啟或未設定 API Key 時，一律以本機確定性「規則回饋」運作。
                </p>
              </div>
              <span className="shrink-0 px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold">
                {aiConfigured ? `伺服器已設定 ${aiProvider}` : '本機規則模式（無外部 Key）'}
              </span>
            </div>

            <label className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
              <input
                type="checkbox"
                checked={aiConsent}
                onChange={(e) => setAiConsent(e.target.checked)}
                className="w-4 h-4 rounded text-emerald-600"
              />
              <span className="text-xs font-bold text-slate-800">
                我同意將去識別後的訓練數字摘要送往伺服器端 AI 模型進行每日分析（隨時可關閉）
              </span>
            </label>

            <div>
              <button
                type="button"
                onClick={() => setShowPayload((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 hover:underline"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{showPayload ? '隱藏' : '檢視'}實際送往 AI 的去識別資料結構</span>
              </button>
              {showPayload && (
                <pre className="mt-2 rounded-xl bg-slate-900 text-slate-100 p-3 text-[11px] overflow-x-auto max-h-64">
                  {JSON.stringify(deidentifiedPreview, null, 2)}
                </pre>
              )}
            </div>
          </section>

          {/* Personal Context & Training Zones */}
          <section className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">個人背景與強度區間指引</h2>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                個人訓練背景（context.md，站內私人保存）
              </label>
              <textarea
                rows={4}
                value={contextMd}
                onChange={(e) => setContextMd(e.target.value)}
                className="w-full rounded-xl border border-slate-300 p-2.5 text-xs leading-relaxed"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(
                [
                  { key: 'run', label: '跑步配速與組間休息指引' },
                  { key: 'bike', label: '單車 FTP／功率與轉跑指引' },
                  { key: 'swim', label: '泳池暖身與組休指引' },
                  { key: 'openWater', label: '開放水域安全指引' },
                  { key: 'strength', label: '肌力動作與組數指引' },
                  { key: 'adjustmentRules', label: '疲勞與疼痛調整原則' },
                ] as const
              ).map((f) => (
                <div key={f.key}>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {f.label}
                  </label>
                  <textarea
                    rows={3}
                    value={zones[f.key] ?? ''}
                    onChange={(e) => setZones((prev) => ({ ...prev, [f.key]: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 p-2 text-xs"
                  />
                </div>
              ))}
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? '儲存中...' : '儲存設定'}</span>
              </button>
            </div>
          </section>
        </form>

        {/* Job Runs History */}
        <section className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900">每日自動檢查排程執行紀錄（job_runs）</h2>
          {jobRuns.length === 0 ? (
            <p className="text-xs text-slate-500">尚無排程執行紀錄。</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2">目標日</th>
                    <th className="px-3 py-2">狀態</th>
                    <th className="px-3 py-2">同步結果</th>
                    <th className="px-3 py-2">分析結果</th>
                    <th className="px-3 py-2">截止時間</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {jobRuns.map((j) => (
                    <tr key={j.id}>
                      <td className="px-3 py-2 font-semibold">{j.target_date}</td>
                      <td className="px-3 py-2">{j.status}</td>
                      <td className="px-3 py-2">{j.sync_status ?? '—'}</td>
                      <td className="px-3 py-2">{j.analysis_status ?? j.error_message ?? '—'}</td>
                      <td className="px-3 py-2 text-slate-500">
                        {new Date(j.data_cutoff_at).toLocaleString('zh-TW', {
                          timeZone: 'Asia/Taipei',
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Change Password */}
        <section className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <KeyRound className="w-4 h-4 text-slate-700" />
            <span>變更登入密碼</span>
          </h2>
          <p className="text-xs text-slate-500">
            密碼採 scrypt 加鹽雜湊存於資料庫，修改後立即生效於所有裝置。
          </p>
          {pwError && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
              {pwError}
            </div>
          )}
          <form onSubmit={handleChangePassword} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">目前密碼</label>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">新密碼（至少 8 碼）</label>
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">再次確認新密碼</label>
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-3 flex justify-end">
              <button
                type="submit"
                disabled={changingPw}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{changingPw ? '更新中...' : '更新登入密碼'}</span>
              </button>
            </div>
          </form>
        </section>

        {/* Data Export & Delete */}
        <section className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900">個人資料匯出與刪除</h2>
          <p className="text-xs text-slate-500">
            匯出的 JSON 含個人健康與課表紀錄，請僅保存在個人安全空間，切勿提交至 GitHub。
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href="/api/data/export"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-800"
            >
              <Download className="w-3.5 h-3.5" />
              <span>匯出完整個人資料（JSON）</span>
            </a>

            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-bold text-red-700"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>清除全部訓練資料</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleDeleteAll}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
                >
                  {deleting ? '刪除中...' : '確定永久清除'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-3 py-2 rounded-xl text-xs text-slate-600 hover:bg-slate-100"
                >
                  取消
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
