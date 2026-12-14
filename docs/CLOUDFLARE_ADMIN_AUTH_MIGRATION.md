# Cloudflare 管理者 Email／密碼登入遷移規格

## 目標
將拾光誌管理者登入由 Supabase Auth 遷移至 Cloudflare Pages Functions + D1。登入方式為 Email + 密碼，不使用 Cloudflare Zero Trust / Access。

## 目前狀態
- 本分支僅新增資料結構與遷移規格，尚未切換正式登入。
- 現有 Supabase Auth 登入、Supabase 使用者、Storage、D1 內容資料均保持不變。
- 目前管理 API 仍使用 Supabase Bearer Token；不可在完成所有 API 與前端頁面遷移前移除。

## 帳號與權限
- `blog_admins` 仍是唯一管理者白名單。
- `blog_admin_credentials.user_id` 對應既有 `blog_admins.user_id`，保留現有管理者識別碼及操作紀錄關聯。
- 不開放公開註冊。首次建立密碼必須由一次性 bootstrap 流程完成，且只能為已存在於 `blog_admins` 的 Email 建立。
- 不把 Supabase 密碼或 Supabase Auth token 搬入 D1。

## 密碼與 Session 安全
- 密碼以 Web Crypto PBKDF2-HMAC-SHA-256 加隨機 salt 衍生，預設 310,000 iterations；絕不儲存明文。
- Session 使用高熵隨機 token；D1 僅存 token 的 SHA-256 雜湊。
- Cookie 必須使用 HttpOnly、Secure、SameSite=Lax、Path=/，並設定明確到期時間。
- 所有管理 API 在伺服器端驗證 Session，並再次核對 `blog_admins`。
- 登入失敗需有帳號與來源 IP 維度的速率限制／暫時封鎖；回應不得洩漏 Email 是否存在。
- 登出撤銷 D1 Session；需支援管理者撤銷全部 Session。
- 密碼變更需驗證目前密碼，並撤銷其他有效 Session。

## Cloudflare Preview 必要 Secrets
在 Preview 環境設定下列 Secret；不可放入 GitHub、wrangler.jsonc 或前端程式碼：
- `SUPABASE_SERVICE_ROLE_KEY`：Supabase 專案的 service_role secret，用於 Cloudflare Pages Functions 伺服器端代理 Storage 操作及唯讀資料比對。絕不可回傳給瀏覽器。
- `ADMIN_SETUP_TOKEN`：自行產生至少 32 bytes 的隨機一次性設定碼，僅用於第一次設定 D1 管理者密碼。首次設定成功後，立即刪除此 Secret。

設定位置：Cloudflare Dashboard → Workers & Pages → `shiguangzhi` → Settings → Variables and Secrets。請只先設定 Preview 環境，正式環境暫不設定、不切換。

## 切換順序
1. 套用本遷移，建立 credentials、sessions、attempts 資料表。
2. 新增登入、登出、Session 查詢、密碼設定／變更 API。
3. 更新 `functions/_lib/auth.js`，讓所有管理 API 使用 D1 Session；此步驟必須與前端 Bearer Token 遷移同一版本發布。
4. 更新 `src/pages/admin/login.astro`、`src/layouts/BaseLayout.astro` 及所有管理頁，統一使用 HttpOnly Cookie，不再讀取 Supabase Auth。媒體檔案操作及雙軌唯讀比對改由 Cloudflare Pages Functions 使用 `SUPABASE_SERVICE_ROLE_KEY` 伺服器端執行。
5. 先在 Preview 設定 `SUPABASE_SERVICE_ROLE_KEY` 與一次性 `ADMIN_SETUP_TOKEN`，再以既有管理者 Email 設定新密碼；密碼及設定碼不可透過程式碼、GitHub commit 或聊天內容傳送。設定完成後立即刪除 `ADMIN_SETUP_TOKEN`。
6. 在正式網域測試登入、錯誤密碼、非管理者、Session 過期、登出、API 未授權、密碼變更及管理操作紀錄。
7. 驗收成功後才移除 Pages 的 Supabase Auth URL／publishable key 設定。Supabase Storage 暫時繼續使用。

## 回復策略
- 驗收完成前保留 Supabase Auth 舊登入程式及設定，不停用、不刪除舊使用者。
- 新登入若未通過驗收，回復舊版部署即可；不得清除既有 D1 或 Supabase 資料。
- 本遷移不修改任何非拾光誌資料表。
