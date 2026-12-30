# 部署、雲端排程、COROS 串接與回滾指南

本文件說明如何將本專案部署至雲端（推薦 **Supabase PostgreSQL + Vercel**），並設定每 15 分鐘執行的伺服器端每日自動檢查排程。

> **關於靜態 GitHub Pages 的注意事項**：若採用純靜態 GitHub Pages，絕不可將登入驗證、排程密鑰、資料庫憑證或私人課表編譯進前端；仍須另架受保護之 Next.js / API 後端與排程伺服器。本專案推薦直接部署完整 Next.js 伺服器至 Vercel（免費 Hobby 或 Pro 方案）搭配 Supabase PostgreSQL。

---

## 一、環境變數設定（正式環境必填）

於部署平台（例如 Vercel Project Settings → Environment Variables）設定以下變數：

| 變數名稱 | 必填 | 說明 |
| --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | 是 | 正式網址，例如 `https://your-app.vercel.app` |
| `APP_TIMEZONE` | 是 | `Asia/Taipei` |
| `DATABASE_URL` | 是 | Supabase / PostgreSQL 連線字串（建議使用 Session Pooler 連線字串） |
| `ALLOWED_EMAIL` | 是 | 唯一允許登入的個人 Email 白名單 |
| `LOCAL_AUTH_PASSWORD` | 是 | 高強度登入密碼（正式環境禁止留空） |
| `SESSION_SECRET` | 是 | 至少 32 bytes 隨機 hex（`openssl rand -hex 32`） |
| `TOKEN_ENCRYPTION_KEY` | 是 | 32 bytes hex（64 字元），供 AES-256-GCM 加密 COROS OAuth 權杖 |
| `CRON_SECRET` | 是 | 保護 `/api/cron/daily-check` 的伺服器端密鑰 |
| `AI_PROVIDER` | 選填 | `openai`、`gemini` 或 `openai_compatible`（未填時採確定性規則回饋） |
| `AI_API_KEY` | 選填 | 外部 AI 模型金鑰（僅存伺服器端） |
| `AI_MODEL` | 選填 | 例如 `gemini-3.5-flash-lite` 或 `gpt-4o-mini` |
| `COROS_MCP_URL` | 選填 | 預設 `https://mcp.coros.com/mcp` |
| `COROS_OAUTH_CLIENT_ID` | 選填 | COROS MCP OAuth 用戶端 ID |
| `COROS_OAUTH_CLIENT_SECRET` | 選填 | COROS MCP OAuth 密鑰（若端點採公開 PKCE 可留空） |
| `COROS_OAUTH_REDIRECT_URI` | 選填 | `https://your-app.vercel.app/api/coros/callback` |
| `COROS_OAUTH_AUTHORIZE_URL` | 選填 | 留空時會嘗試自 COROS MCP `.well-known` 自動探索 |
| `COROS_OAUTH_TOKEN_URL` | 選填 | 留空時會嘗試自 COROS MCP `.well-known` 自動探索 |

---

## 二、Supabase PostgreSQL 初始化與 RLS 啟用

1. 建立新的 Supabase 專案（建議區域選擇 Tokyo `ap-northeast-1` 或 Singapore `ap-southeast-1`）。
2. 在 Supabase SQL Editor 依序執行（或一次貼上 `supabase/full_init_supabase.sql`）：
   - `supabase/migrations/001_init.sql`（建立 11 張表與唯一索引）
   - `supabase/migrations/002_rls_policies.sql`（啟用所有使用者資料表之 Row Level Security，禁止匿名讀取）
   - `supabase/migrations/003_coros_dcr.sql`（補充 COROS MCP 動態註冊憑證欄位）
3. 或於本機指定 `DATABASE_URL` 後執行：

```bash
DATABASE_URL="postgresql://..." npm run db:migrate
```

---

## 三、部署至 Vercel（免費 Hobby 方案相容）與每 15 分鐘雲端排程

1. 將 `app/` 內容推送至您的 GitHub 儲存庫（請先完成 `git ls-files` 隱私檢查）。
2. 至 Vercel 匯入該 GitHub 儲存庫，填入上述環境變數並部署（`vercel.json` 已相容免費 Hobby 方案，不會觸發每日 Cron 次數上限錯誤）。
3. 啟用每 15 分鐘自動排程（任選一種免費方案即可）：
   - **方案 A（推薦，最準時）— Supabase `pg_cron` + `pg_net`**：
     開啟 `supabase/pg_cron_setup.sql`，把 `YOUR_VERCEL_URL` 與 `YOUR_CRON_SECRET` 換成您的正式值後，在 Supabase SQL Editor 執行一次即可。
   - **方案 B — GitHub Actions Schedule（已內建 `.github/workflows/daily-check-cron.yml`）**：
     在 GitHub Repo 的 **Settings → Secrets and variables → Actions** 新增兩個 Repository Secrets：
     - `APP_URL`：`https://your-app.vercel.app`
     - `CRON_SECRET`：與 Vercel 相同的排程密鑰
     設定完即可至 Actions 頁面手動點 **Run workflow** 測試。

### 雲端排程手動測試指令

```bash
curl -X POST "https://your-app.vercel.app/api/cron/daily-check" \
  -H "Authorization: Bearer YOUR_CRON_SECRET"
```

成功時會回傳 JSON，包含每位使用者的 `outcome`（`executed` / `skipped_locked` / `skipped_not_due` / `skipped_plan_ended`）與 `syncStatus`，且可在設定頁的 `job_runs` 表格看到最後成功時間與資料截止時間。

---

## 四、COROS 官方 MCP OAuth 2.0 串接說明

參考官方說明：<https://support.coros.com/hc/en-us/articles/53181619102996>

1. 本系統針對官方端點 `https://mcp.coros.com/mcp` 實作獨立使用者 OAuth 2.0（Authorization Code + PKCE S256），**不沿用 ChatGPT 連線**。
2. 授權完成後，系統會：
   - 以 `TOKEN_ENCRYPTION_KEY` 將 Access Token 與 Refresh Token 加密後寫入 `oauth_connections`。
   - 呼叫 `tools/list` 盤點工具清單並嚴格套用唯讀白名單（`isReadOnlyCorosTool`），禁止呼叫任何寫入或推送課表工具。
   - 在權杖到期前自動續期；若無法續期或遇 401，將狀態標示為 `expired` 並提示重新連線，同時不阻斷每日分析。
3. 在取得正式 OAuth Client 註冊前，系統可透過 `/sync` 頁面的 **CSV 匯入** 與 **手填回報** 完整運作。

---

## 五、回滾（Rollback）步驟

1. **程式碼回滾**：於 Vercel Deployments 選擇上一個健康版本點選 **Promote to Production**，或於 Git 執行 `git revert <commit>` 後推送。
2. **課表調整回滾**：所有 AI 提案與手動改期均保存於 `changes` 資料表，可於 `/coach` 頁面點選單筆 **「復原」** 還原調整前快照。
3. **資料庫備份與還原**：於 Supabase Dashboard → Database → Backups 執行 Point-in-Time Recovery，或透過設定頁預先下載個人 JSON 匯出檔（僅存本機加密空間，切勿上雲端公開 repo）。

---

## 六、尚未取得外部授權／待真實部署驗證項目

- **COROS MCP 真實 OAuth 授權流程與實際回傳欄位**：目前已完成官方規範之 OAuth 2.0 + PKCE、加密保存、唯讀工具白名單與錯誤降級邏輯，待您於正式網域完成個人 COROS 帳號授權後，即可實測 `tools/list` 清單與無人值守 Refresh Token 續期。
- **外部 AI API（OpenAI / Gemini）實測**：目前於本機已完整驗證無金鑰規則回饋、拒絕同意不送出、壞 JSON 驗證降級與去識別 Payload；待填入真實 `AI_API_KEY` 並開啟 AI 同意後即可啟用外部模型回饋。
- **雲端 PostgreSQL + 15 分鐘排程實測**：已於本機透過嵌入式 PostgreSQL（PGlite）與單元／E2E 測試驗證 11 張表、去重鎖定與排程到期停止邏輯；待推送至 Supabase + Vercel 後請執行上述 `curl` 驗證正式排程。
