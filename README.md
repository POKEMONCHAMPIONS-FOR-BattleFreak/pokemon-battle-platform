# Pokémon VGC Battle Platform

繁體中文寶可夢雙打賽事平台。此 repository 是獨立的新專案，不依賴或匯入任何舊網站或舊資料。

## 目前功能

- Player ID + password 註冊、登入、登出（不要求使用者輸入電子郵件）
- 選手公開資料、頭像 URL、簡介、個人資料可見性與已登入密碼變更
- 六格隊伍編輯器：形態、暱稱、道具、特性、性格、太晶屬性、等級、四招、EV/IV
- 隊伍版本保存、私人/公開隊伍、Pokémon Showdown 純文字匯入
- 寶可夢、招式、特性、道具、性格資料庫瀏覽（需先匯入參考資料）
- 賽事建立、公開賽事瀏覽、隊伍版本報名與隊伍快照
- 單淘汰、瑞士輪、瑞士輪接淘汰賽
- 瑞士輪積分配對、避免重複對戰與重複 BYE（可避免時）
- 淘汰賽種子籤表與後續輪次晉級
- 賽果回報、主辦方/裁判確認、排名與輪次歷史
- 主辦方配對覆寫、退賽與取消資格，均要求原因並留下稽核紀錄
- 已配對選手查看對手報名時的隊伍快照

## 技術
- React + TypeScript + Vite
- Tailwind CSS
- React Router
- Supabase Auth / PostgreSQL / Row Level Security
- Vercel Git deployment

## 本機啟動
```bash
npm install
cp .env.example .env.local
npm run dev
```

環境變數：
```env
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
```

只在瀏覽器使用 Supabase Publishable Key。不可將 Secret/service_role key 或資料庫密碼放入前端。

## Supabase 資料庫

### 已經完成初始化的現有專案
如果現有 Supabase 已有 31 張資料表、RLS 與 Auth trigger，**不要重新執行初始 schema**。請只執行：

`supabase/migrations/0002_api_permissions_and_tournament_workflows.sql`

在 Supabase Dashboard → SQL Editor → New Query 貼上整份 SQL，執行一次。此 migration：
- 補上 Supabase Data API 所需的 GRANT，同時保留 RLS。
- 以安全的資料庫 RPC 處理新輪次、配對發佈、賽果回報與確認。
- 增加主辦方配對覆寫、退賽、取消資格與稽核紀錄。
- 不會刪除或重建既有資料表，也不會匯入舊網站資料。

### 從零建立全新 Supabase 專案
先執行初始 schema（原始 starter ZIP 內的 `supabase/migrations/0001_initial_schema.sql`），再執行 0002。已經建立過的專案不能重跑 0001。

## 選手 ID 登入限制
Supabase Auth 的密碼 API 使用 email/phone；前端將 Player ID 轉成專案網域下的內部識別，使用者不會看到或輸入 email。Supabase Email Provider 必須開啟，Confirm Email 必須關閉。
由於沒有綁定 email/phone，忘記密碼時不能自行透過 email/phone 重設；已登入者可以從帳號設定修改密碼。使用者應妥善保存登入資訊。

## 目前仍需完成的上線工作
- 匯入獲授權且符合 Pokémon Champions／目標規則集的完整寶可夢、形態、招式、特性、道具與性格資料。
- 對目標賽制與實際裁判流程做端到端測試，包括不同參賽人數、BYE、瑞士輪平手、退賽、取消資格、配對覆寫、對手隊伍揭露時間與賽果爭議。
- 設定正式規則集及遊戲版本；目前資料庫修補會提供標示為「待設定」的自訂規則集，不代表官方規則。
- 增加註冊/登入 rate limit、CAPTCHA、備份與正式營運監控。
- 完成 bundle code-splitting 與效能優化。

## 部署
Repository 已連接 Vercel；推送到 `main` 會觸發部署。Vercel 專案需設定：
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

正式環境網址： https://pokemon-battle-platform-dechan0522-5909.vercel.app
