'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  BarChart3,
  Bot,
  CalendarCheck,
  LogOut,
  RefreshCw,
  Settings,
} from 'lucide-react';

interface AppShellProps {
  children: React.ReactNode;
  userEmail?: string;
  pendingActivitiesCount?: number;
  testDate?: string | null;
  onClearTestDate?: () => void;
}

const NAV_ITEMS = [
  { href: '/', label: '今日', fullLabel: '今日訓練', icon: CalendarCheck },
  { href: '/week', label: '週曆', fullLabel: '每週儀表板', icon: BarChart3 },
  { href: '/coach', label: '教練', fullLabel: 'AI 教練回饋', icon: Bot },
  { href: '/sync', label: '同步', fullLabel: 'COROS 與匯入', icon: RefreshCw },
  { href: '/settings', label: '設定', fullLabel: '個人與安全設定', icon: Settings },
];

export function AppShell({
  children,
  userEmail,
  pendingActivitiesCount = 0,
  testDate,
  onClearTestDate,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  return (
    <div className="min-h-screen bg-[#F4F6F9] text-slate-900 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#0F172A] text-slate-100 border-r border-slate-800 z-30">
        <div className="px-5 py-5 border-b border-slate-800 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500 via-emerald-500 to-orange-500 flex items-center justify-center shadow-sm">
            <Activity className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-white">三鐵訓練日誌</div>
            <div className="text-[11px] text-slate-400">Asia/Taipei · 個人專用</div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  active
                    ? 'bg-slate-800 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4" />
                  <span>{item.fullLabel}</span>
                </span>
                {item.href === '/sync' && pendingActivitiesCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[11px] font-bold rounded-full bg-orange-500 text-white tabular-nums">
                    {pendingActivitiesCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-3">
          {userEmail && (
            <div className="text-xs text-slate-400 truncate" title={userEmail}>
              已登入：{userEmail}
            </div>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>登出系統</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Mobile Top Brand Bar */}
        <header className="lg:hidden sticky top-0 z-20 bg-[#0F172A] text-white px-4 h-13 py-2.5 flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-sky-500 via-emerald-500 to-orange-500 flex items-center justify-center">
              <Activity className="w-4 h-4 text-white" />
            </div>
            <span className="text-sm font-bold tracking-tight">三鐵訓練日誌</span>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-200 active:bg-slate-700"
            aria-label="登出系統"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>登出</span>
          </button>
        </header>

        {/* Test Date Warning Strip */}
        {testDate && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-900 flex items-center justify-between gap-2">
            <span>
              <strong>測試日期模式：</strong>目前模擬今天為 <code className="font-mono font-bold">{testDate}</code>（不平移課表原始日期）。
            </span>
            {onClearTestDate && (
              <button
                type="button"
                onClick={onClearTestDate}
                className="shrink-0 px-2 py-1 rounded bg-amber-200/80 hover:bg-amber-300 font-semibold text-amber-950"
              >
                恢復真實日期
              </button>
            )}
          </div>
        )}

        <main className="flex-1 w-full max-w-5xl mx-auto px-3.5 sm:px-6 py-4 pb-24 lg:pb-10">
          {children}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation */}
      <nav
        aria-label="主要導覽"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 shadow-[0_-4px_16px_rgba(15,23,42,0.06)]"
      >
        <div className="grid grid-cols-5 h-16 max-w-lg mx-auto">
          {NAV_ITEMS.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
                  active ? 'text-[#0F172A]' : 'text-slate-400 hover:text-slate-600'
                }`}
              >
                {active && (
                  <span className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-orange-600" />
                )}
                <div className="relative">
                  <Icon className={`w-5 h-5 ${active ? 'stroke-[2.4]' : 'stroke-[1.8]'}`} />
                  {item.href === '/sync' && pendingActivitiesCount > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 flex items-center justify-center text-[10px] font-bold rounded-full bg-orange-600 text-white tabular-nums">
                      {pendingActivitiesCount}
                    </span>
                  )}
                </div>
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
