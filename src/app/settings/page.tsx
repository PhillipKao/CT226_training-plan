import { Suspense } from 'react';
import { SettingsClient } from '@/components/SettingsClient';

export default function SettingsPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-500">載入個人設定中...</div>}>
      <SettingsClient />
    </Suspense>
  );
}
