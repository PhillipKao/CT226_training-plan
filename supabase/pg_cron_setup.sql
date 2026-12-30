-- =============================================================================
-- Supabase 免費 15 分鐘自動排程範本（pg_cron + pg_net）
-- 請於 Supabase SQL Editor 執行前，將 YOUR_VERCEL_URL 與 YOUR_CRON_SECRET
-- 替換為您的實際網址與排程密鑰（切勿將含真實密鑰的檔案提交至 GitHub！）
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- 若先前建立過同名排程，先移除避免重複
SELECT cron.unschedule('triathlon-daily-check-15m')
WHERE EXISTS (
  SELECT 1 FROM cron.job WHERE jobname = 'triathlon-daily-check-15m'
);

SELECT cron.schedule(
  'triathlon-daily-check-15m',
  '*/15 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://YOUR_VERCEL_URL/api/cron/daily-check',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer YOUR_CRON_SECRET'
    ),
    body := '{}'::jsonb
  );
  $$
);
