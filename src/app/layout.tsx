import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '三鐵訓練管理系統｜個人課表與 AI 教練日誌',
  description: '手機優先的個人三鐵訓練日誌、每週訓練量儀表板、COROS 同步與每日 AI 動態課表調整系統。',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0F172A',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-Hant">
      <body className="min-h-screen bg-[#F4F6F9] text-slate-900 antialiased">{children}</body>
    </html>
  );
}
