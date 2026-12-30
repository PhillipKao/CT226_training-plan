import { Suspense } from 'react';
import { WeeklyDashboardClient } from '@/components/WeeklyDashboardClient';

export default function WeekPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-500">載入每週儀表板中...</div>}>
      <WeeklyDashboardClient />
    </Suspense>
  );
}
