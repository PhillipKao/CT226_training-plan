import { Suspense } from 'react';
import { SyncClient } from '@/components/SyncClient';

export default function SyncPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-500">載入同步與匯入介面中...</div>}>
      <SyncClient />
    </Suspense>
  );
}
