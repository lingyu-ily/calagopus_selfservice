# Self-Service Servers 1.1.6 驗證結果

驗證日期：2026-10-03（Asia/Taipei）。目標面板：Calagopus 1.2.3。

2026-10-04：依使用者回報，實例顯示 1.2.2、實際原始碼似乎已是 1.2.3，將安裝包最低版本檢查改為 `>=1.2.2` 並重新打包。Rust 與前端原始碼不變，沿用下列 1.2.3 驗證結果。

## 修正

- `CreateServerOptions` 提供 `labels: Default::default()`。
- 刪除伺服器與備份的兩處錯誤轉換使用 `extract_readable_message()`，保留錯誤前綴、HTTP 狀態碼與無法辨識錯誤時的回退行為。
- Rust 與前端版本均為 1.1.6；安裝包要求回報的面板版本 `>=1.2.2`。

## 本機驗證

驗證 workspace：`C:\path\to\Plugins\.selfservice-1.2.3-verification-panel`。面板原始碼複製自本機 `panel-release-1.2.3`，不使用舊的 1.2.2 junction。

- Rust 工具鏈：rustc 1.98.0、cargo 1.98.0，Windows MSVC。
- `rustfmt --check --edition 2024 src/routes/client.rs`：通過。
- 面板基礎前端 `pnpm install --frozen-lockfile`、`pnpm build`：通過，產生 Rust 驗證所需的嵌入資產。
- 外掛前端既有測試：12 個通過；TypeScript 原始碼檢查通過。
- `cargo check -p ily_gfs_selfservice`：通過（exit code 0），原日誌中的五個編譯錯誤已解決。
- `cargo test -p ily_gfs_selfservice --lib`：通過（exit code 0），12 個測試通過、0 個失敗。

Rust 驗證設定 `SQLX_OFFLINE=true`，使用面板隨附的 SQLx 快取。第一次檢查因尚未產生 `frontend/dist` 而中止；前端建置完成後重新檢查，最終結果以 `cargo-check-final.log` 為準。

最終日誌位於驗證 workspace 的 `cargo-check-final.log`、`cargo-test.log` 與 `extension-frontend-tests.log`；`rust-validation-result.json` 記錄兩項 Rust 指令的 exit code 均為 0。Windows 連結器有 OpenSSL 偵錯資訊 PDB 缺失警告，未阻止連結或測試成功。

## 安裝包檢查

安裝包：`ily_gfs_selfservice-1.1.6.c7s.zip`，33,495 bytes。

壓縮包全部 20 個檔案均以 SHA256 比對本機原始碼，內容一致。三處修正、Rust／前端版本與最低面板版本均已檢查。

與原安裝包相比只有三個檔案改變：`backend/Cargo.toml`、`backend/src/routes/client.rs`、`frontend/package.json`。原安裝包保留且 SHA256 未變。

2026-10-04 重新打包後，與前一次 1.1.6 安裝包相比僅 `Metadata.toml` 改變；已確認壓縮包內為 `panel_version = ">=1.2.2"`。前一次安裝包保留為 `ily_gfs_selfservice-1.1.6-panel-1.2.3-only.c7s.zip`。

新安裝包 SHA256：

```text
0adce339b083c9b64f2de95d462aaea4860cca0e825e20a33da0a6a660092a96
```

原安裝包 SHA256：

```text
d69cbcd8b0f3809e7e0860616bed418fce62851d68e955cf91ceff7303379982
```

## 伺服器更新

將新安裝包上傳至 Calagopus 1.2.3 面板根目錄，在該目錄執行：

```sh
panel-rs extensions update ./ily_gfs_selfservice-1.1.6.c7s.zip
panel-rs extensions apply
```

Self-Service Servers 已安裝時使用 `update`；首次安裝才使用 `add`。本次未在使用者的伺服器部署或執行建立／刪除伺服器操作。
