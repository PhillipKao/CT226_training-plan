import { Suspense } from 'react';
import { CoachClient } from '@/components/CoachClient';

export default function CoachPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-500">載入 AI 教練回饋中...</div>}>
      <CoachClient />
    </Suspense>
  );
}
