# 選手 ID 與密碼登入

前端只要求選手 ID 與密碼，不收集電子郵件。

## 身分驗證方式
Supabase Auth 的密碼登入 API 原生使用 email 或 phone，因此前端會把正規化後的選手 ID 轉成專案網域下的內部識別，例如：
`<player-id>@<supabase-project-hostname>`。
網域會從 `VITE_SUPABASE_URL` 自動取得。此地址只供 Supabase Auth 對應帳號，不是使用者的信箱，也不會在介面顯示。密碼仍由 Supabase Auth 管理，不會存入 profiles 或自建明文密碼欄位。

註冊時會把 username 與 display_name 寫入 Auth user metadata，資料庫的 `handle_new_user()` trigger 會用 metadata 建立 `profiles`、`user_roles` 與 `user_settings`。

## ID 規則
- 3～24 個字元。
- 僅允許英文字母、數字與底線。
- 大小寫不敏感，系統轉成小寫。
- 密碼至少 8 個字元。

## Supabase 設定
在 Authentication 的 Email provider 設定中：
- 開啟 Allow new users to sign up。
- 關閉 Confirm Email。使用者沒有提供信箱，若開啟驗證，Supabase 會寄送確認信到內部登入識別，使用者無法收取。

## 限制與安全
- 沒有綁定 email/phone，因此使用者忘記密碼時無法自行重設。
- 使用者必須自行保存 ID 與密碼；客服或管理員不能查看原密碼。
- 不要在資料庫自行存放明文密碼。
- 上線前應增加註冊/登入速率限制與 CAPTCHA，避免暴力嘗試或大量建立帳號。
