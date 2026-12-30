'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Activity, Lock, ShieldCheck } from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [localHint, setLocalHint] = useState<{ localDevMode: boolean; allowedEmailHint: string | null }>({
    localDevMode: false,
    allowedEmailHint: null,
  });

  useEffect(() => {
    fetch('/api/auth/login')
      .then((r) => r.json())
      .then((d) => {
        setLocalHint(d);
        if (d.localDevMode && d.allowedEmailHint) {
          setEmail(d.allowedEmailHint);
        }
      })
      .catch(() => {});
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '登入失敗');
        return;
      }
      router.push('/');
      router.refresh();
    } catch {
      setError('無法連線至伺服器，請稍後再試');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#0F172A] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl overflow-hidden border border-slate-200">
        <div className="bg-gradient-to-r from-[#0F172A] to-slate-800 px-6 py-7 text-white">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-sky-500 via-emerald-500 to-orange-500 flex items-center justify-center">
              <Activity className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">個人三鐵訓練管理系統</h1>
              <p className="text-xs text-slate-300">單一帳號白名單保護 · 私人健康資料不公開</p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-emerald-300 bg-slate-900/50 rounded-lg px-3 py-1.5 w-fit">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>僅限授權帳號登入 · 支援手機與桌機跨裝置同步</span>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {localHint.localDevMode && (
            <div className="rounded-xl bg-sky-50 border border-sky-200 p-3 text-xs text-sky-900 space-y-1">
              <div className="font-semibold">本機開發模式預設帳密（尚未設定 LOCAL_AUTH_PASSWORD）</div>
              <div>
                帳號：<code className="font-mono font-bold">{localHint.allowedEmailHint}</code>
              </div>
              <div>
                密碼：<code className="font-mono font-bold">triathlon-local-dev</code>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-700 font-medium"
            >
              {error}
            </div>
          )}

          <div>
            <label htmlFor="email" className="block text-xs font-semibold text-slate-700 mb-1.5">
              白名單電子郵件
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="athlete@example.com"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900 focus:border-transparent"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-xs font-semibold text-slate-700 mb-1.5">
              登入密碼
            </label>
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="請輸入密碼"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900 focus:border-transparent"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white font-semibold py-3 text-sm transition-colors shadow-sm"
          >
            <Lock className="w-4 h-4" />
            <span>{loading ? '驗證中...' : '安全登入'}</span>
          </button>

          <p className="text-[11px] text-slate-500 text-center pt-1">
            所有課表、運動紀錄與身體數據皆採登入後載入，不會編譯進公開前端程式碼。
          </p>
        </form>
      </div>
    </div>
  );
}
