# 個人三鐵訓練管理系統（Triathlon Training Log）

手機優先（Mobile-First）的個人三鐵訓練管理 Web App，介面設計參考 TrainingPeaks、Strava 與 Garmin Connect，採用繁體中文與台灣時區（`Asia/Taipei`），提供每日課表打卡、17 週訓練量儀表板、官方 COROS MCP 唯讀同步、CSV 匯入、每日 AI 自動回饋與動態課表調整提案。

> **隱私與安全設計**：所有私人課表（`plan.json`）、個人背景（`context.md`）、強度說明（`reference.html`）與運動紀錄皆於登入後匯入至受保護資料庫，**嚴禁編譯進前端程式碼或提交至 GitHub**。本專案公開程式碼僅含合成示範資料（`src/lib/demo-data.ts`）。

---

## 核心功能

1. **今日訓練課表與完成 Checklist（`/`）**
   - 頂部顯示日期、週次、晚上是否上課（`eveningClass`）、下一場比賽倒數、當日課表總分鐘與最後同步時間。
   - 藍（泳）、綠（車）、橘（跑／轉跑／正賽）、紫（肌力）色碼搭配文字與圖示。
   - **點一下完成／復原**（不自動填寫實際時長）；**長按或點「⋯」** 可設部分完成、跳過或改期（自動檢查週上限與晚課衝突）。
   - 展開檢視暖身、主課、組間休息、收操與個人配速／功率指引；若僅知總時間則保留原文不推造細節。
   - 雙練與磚式訓練（`after_bike`）逐項獨立；休息日提供「有休息」勾選。
   - 快速回報可留空（睡眠、疲勞 1–5、疼痛部位與是否影響動作；每堂分鐘、距離 `m`/`km` 自動換算 `/100m`、`/km`、`km/h`、RPE 1–10、心率、瓦數、補給與備註）。
2. **每週訓練量與完成度 Dashboard（`/week`）**
   - 支援 17 週快速切換與全週期訓練量柱狀趨勢圖。
   - 完成率公式：`截至今天已完成必修堂數 ÷ 已到期必修堂數`（排除休息、未來、選修與正賽；分母為 0 顯示「尚無課程」，部分完成另列）。
   - 實際量僅統計有紀錄的時間，絕不重複計入手填與同步活動；另列缺資料數、計畫與實際資料完整度、下次驗收倒數。
3. **COROS 運動數據同步與匯入（`/sync`）**
   - 依官方 COROS MCP（`https://mcp.coros.com/mcp`）實作 OAuth 2.0 + PKCE 唯讀連線，權杖以 AES-256-GCM 加密保存，嚴禁自動回寫 COROS。
   - 無 OAuth 憑證或授權過期時照常分析已存紀錄，並提供手動同步、手填與 CSV 匯入（欄位：`external_id,date,type,minutes,distance_m,avg_hr,avg_power,rpe`，附範本下載與重複檢測預覽）。
   - 所有同步與匯入活動均先標示「待確認」，多筆、通勤、暖身、同日雙跑、跨午夜與多項運動分段均保留人工確認決定。
   - 內建 `plan.json`、`context.md` 與 `reference.html` 登入後安全匯入精靈，匯入前顯示驗證與差異預覽，保留原計畫、調整紀錄與已完成資料。
4. **AI 每日自動檢查與動態課表調整（`/coach`）**
   - 預設台灣時間 `21:30`（可改），伺服器端排程端點 `/api/cron/daily-check` 每 15 分鐘檢查到期任務，先同步再分析，以 `(owner_id, target_date, input_version)` 去重並鎖定。
   - 僅送出去識別後的數字摘要（預設排除姓名、Email、GPS、原始檔與私人備註），且須先取得使用者於設定頁明確同意。
   - 未設定 API Key、未同意 AI 或模型回傳異常 JSON 時，自動以確定性「規則回饋」運作並明確標示。
   - 所有調整提案均提供調整前後對照，須由本人按「接受調整」才寫入，並支援一鍵「復原」。
5. **個人登入、跨裝置同步與資料保護（`/login`、`/settings`）**
   - 單一帳號 Email 白名單 + HTTP-only 簽章 Session Cookie + 全 API 逐筆 `owner_id` 權限隔離 + PostgreSQL RLS migration。
   - 支援完整個人資料 JSON 匯出與永久刪除。

---

## 技術架構

- **前端與全端框架**：Next.js 15 (App Router) + React 19 + TypeScript + Tailwind CSS
- **資料庫**：PostgreSQL 15+（雲端支援 Supabase / Neon / 自架 Postgres；**本機開發自動使用嵌入式 PGlite，免安裝 Docker 或 Postgres 即可立即啟動**）
- **資料表（10 張核心表）**：`users`, `profiles`, `plans`, `sessions`, `activity_logs`, `matches`, `daily_checkins`, `reviews`, `changes`, `job_runs`, `oauth_connections`
- **驗證與測試**：Zod、Vitest（單元與整合測試）、Playwright（390px 手機與 1280px 桌機 E2E）、GitHub Actions CI

---

## 本機快速啟動（免外部付費服務）

### 1. 安裝相依套件

```bash
cd app
npm install
```

> 若在公司網路或 Windows 環境遇到 `SELF_SIGNED_CERT_IN_CHAIN`，請先設定環境變數 `NODE_USE_SYSTEM_CA=1` 再執行 `npm install`。

### 2. 設定環境變數（選填）

複製範例檔為 `.env.local`（本機免設定任何外部服務即可運作）：

```bash
cp .env.example .env.local
```

若未設定 `ALLOWED_EMAIL` 與 `LOCAL_AUTH_PASSWORD`，本機開發模式預設帳密為：
- 帳號：`athlete@local.dev`
- 密碼：`triathlon-local-dev`

### 3. 初始化資料庫（自動或手動）

應用程式啟動時會自動套用 `supabase/migrations/001_init.sql` 至本機 `data/triathlon.pgdata`（已列入 `.gitignore`）。您亦可手動執行：

```bash
npm run db:migrate
```

若想先以公開合成資料體驗介面：

```bash
npm run db:seed-demo
```

### 4. 啟動開發伺服器

```bash
npm run dev
```

開啟瀏覽器前往 [http://localhost:3000](http://localhost:3000) 登入。

### 5. 匯入您的私人課表（登入後操作）

1. 登入後前往 **「同步」** 頁（`/sync#plan-import`）。
2. 上傳位於本 repo 外部的私人 `plan.json`（選填 `context.md` 與 `reference.html`）。
3. 點選 **「驗證並預覽差異」** 確認週數、連續天數、項目數、休息日與總分鐘無誤後，按 **「確認安全匯入」**。
4. 可於網址列加上 `?date=2027-03-27&testDate=2027-03-27` 模擬特定訓練日測試，不會平移原始課表日期。

---

## 測試與驗證指令

```bash
# ESLint 靜態檢查
npm run lint

# TypeScript 型別檢查
npm run typecheck

# 單元與整合測試（含去重、跨午夜、同步中斷、AI 拒絕/壞 JSON 降級、跨帳號隔離等）
npm run test

# Production Build
npm run build

# Playwright 端對端測試（390px 手機 + 1280px 桌機）
npx playwright test
```

---

## 推送至 GitHub 前的安全檢查

請**只在 `app/` 目錄內**初始化 Git 並推送，確保外層交接包與 `private/` 留在儲存庫之外：

```bash
cd app
git init
git branch -M main

# 推送前務必檢查已追蹤檔案與 staged diff，確認無 private/、.env.local、data/ 或匯出檔
git add .
git status
git ls-files
git diff --cached --stat

git commit -m "feat: initial personal triathlon training log app"
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

---

## 部署、排程與回滾教學

請見 [DEPLOYMENT.md](./DEPLOYMENT.md)，內含：
- Supabase（PostgreSQL + RLS）資料庫初始化與回滾步驟
- Vercel / 支援 Next.js 之主機部署與環境變數設定
- 每 15 分鐘雲端排程（`/api/cron/daily-check`）設定與手動觸發測試方式
- COROS 官方 MCP OAuth 2.0 串接步驟與注意事項
