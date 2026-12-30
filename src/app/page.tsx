import { Suspense } from 'react';
import { TodayClient } from '@/components/TodayClient';

export default function HomePage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-500">載入今日課表中...</div>}>
      <TodayClient />
    </Suspense>
  );
}
