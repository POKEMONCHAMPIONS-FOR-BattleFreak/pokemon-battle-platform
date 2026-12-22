# 寶可夢對戰平台（全新專案）

繁體中文公開網站，第一版聚焦 VGC 雙打賽事、隊伍管理與戰績紀錄。

## 技術
- React + TypeScript + Vite
- Tailwind CSS
- Supabase Auth / PostgreSQL / Row Level Security
- React Router
- Lucide React

## 本機啟動
```bash
npm install
cp .env.example .env.local
npm run dev
```
設定 `.env.local` 中的 Supabase URL 與 anon/publishable key 後，前端才會連接 Supabase。未設定時，首頁仍可用示範資料預覽。

## 資料庫初始化
在全新的 Supabase 專案 SQL Editor 執行 `supabase/migrations/0001_initial_schema.sql`。

## 安全注意
- 僅在前端使用 anon/publishable key。
- 不可將 service_role key 放入 `VITE_` 環境變數或瀏覽器程式碼。
- 賽事結果、配對及管理員操作應由受驗證的資料庫函式或 Edge Functions 執行。
- 正式上線前需完成 RLS、狀態轉換、配對公平性及權限測試。

## 專案狀態
目前是可啟動的前端骨架與初始資料庫 Schema；尚未完成正式寶可夢資料集、賽事配對引擎或正式部署。
