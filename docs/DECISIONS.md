# 架構決策

- 專案與任何舊網站、舊 repository、舊資料完全獨立。
- 前端使用 React、TypeScript、Vite。
- Supabase 負責身分驗證與 PostgreSQL。
- 關鍵賽事狀態轉換應置於資料庫函式或 Edge Functions，不由瀏覽器直接決定。
- 隊伍以版本化資料保存，報名時保留隊伍快照。
