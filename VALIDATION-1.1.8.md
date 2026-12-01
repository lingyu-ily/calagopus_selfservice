# Self-Service Servers 1.1.8 驗證結果

驗證日期：2026-10-15（Asia/Taipei）。目標面板：Calagopus 1.2.5。

## 實作結果

- Catalog 每個啟動變數新增 `rules: string[]`，保留 Egg 原有規則順序；前端缺少該欄位時使用空陣列，相容舊 Catalog。
- 建立頁依面板順序選擇開關、下拉、數字、密碼或文字欄位。開關識別 `boolean` 或 `string` 搭配面板支援的 0/1、true/false 選項；下拉使用第一個 `in:` 規則並保留順序；數字支援 `integer`、`int`、`numeric`、`num`。
- 所有值維持字串提交。開關依規則使用 `"true"`／`"false"` 或 `"1"`／`"0"`，數字清空及下拉清空為 `""`；初始化不改寫原預設值，空白開關操作前仍提交空字串。後端沿用 Egg 驗證器。
- 欄位保留名稱、說明與必填標記；數字、密碼與文字欄位顯示可取得的預設值提示。切換 Egg 重設預設值並移除舊變數；同一 Egg 重新選取保留手動修改。開關以受控 `checked` 更新，同名變數不沿用上一個 Egg 的顯示狀態。
- 依使用者選擇，`secret` 的優先順序位於開關、下拉及數字之後，此類 secret 輸入會明文顯示。Catalog 仍不回傳 secret 的預設值。Rust／前端版本同步為 1.1.8，最低面板版本維持 `>=1.2.5`，無資料庫遷移。

## 本機驗證

驗證 workspace：`C:\path\to\Plugins\.selfservice-1.2.5-verification-panel`。

外掛原始碼同步至驗證 workspace 的 `backend-extensions/ily_gfs_selfservice`；面板前端透過既有 junction 載入該外掛。原面板 `C:\path\to\panel-release-1.2.5` 未修改。

1. 前端互動測試：19 項通過、0 項失敗。新增 7 項測試，涵蓋舊 Catalog、開關值格式與反向排列規則、空白預設值、下拉選項順序及清空、全部數字別名與精確字串、secret 判斷順序，以及切換 Egg 與實際提交 payload。
2. TypeScript 原始碼檢查：通過，exit code 0。使用目標面板的 Node／React 型別與 `virtual.d.ts`，宣告檔使用 `skipLibCheck`。
3. `pnpm build`：通過，exit code 0，Vite 建置耗時 18.78 秒，包含外掛並產生 `frontend/dist`。
4. `rustfmt +1.99.0 --check --edition 2024 src/routes/client.rs` 及 `SQLX_OFFLINE=true` 下的 `cargo +1.99.0 check -p ily_gfs_selfservice -j 6`：通過，exit code 0。Rust 檢查耗時 59.04 秒。
5. `SQLX_OFFLINE=true` 下的 `cargo +1.99.0 test -p ily_gfs_selfservice --lib -j 4`：通過，exit code 0，16 項測試通過、0 項失敗，編譯／連結耗時 33.15 秒。

前端測試執行真實建立頁的 JSX 與事件處理器，使用最小 hook renderer 模擬 React，並 mock 元件與 API；不會建立實際伺服器。數字輸入測試確認提交字串及清空行為，Egg 的完整規則限制仍由後端判定。

Vite 回報既有 Spinner 路徑棄用、圖示模組大量匯出及 chunk 大小警告；Windows 連結器回報 OpenSSL `ossl_static.pdb` 缺失警告。上述警告未阻止建置或測試。

日誌與保留的型別檢查配置位於驗證 workspace 的 `validation-1.1.8`：`frontend-tests.log`、`typecheck.log`、`frontend-build.log`、`cargo-check.log`、`cargo-test.log`、`tsconfig.json`。同目錄的 `validation-result.json` 與 `package-verification-result.json` 記錄檢查結果。驗證配置與日誌保留，未執行暫存檔清理。

## 安裝包核對

安裝包：`ily_gfs_selfservice-1.1.8.c7s.zip`，37,057 bytes。

安裝包內全部 20 個檔案均以 SHA256 比對原始碼，內容一致；同一批檔案亦比對實際測試的 workspace，內容一致。Rust／前端版本為 1.1.8，最低面板版本為 `>=1.2.5`。

原安裝包、兩個 1.1.6 安裝包及 1.1.7 安裝包共 4 個舊包均保留，SHA256 與本次打包前記錄相同。

新版安裝包 SHA256（另存於 `ily_gfs_selfservice-1.1.8.c7s.zip.sha256`）：

```text
7b8e82794cebe24e79beae0e4bd8ddedb4d3039d1167d9552cc2965f732da890
```

## 尚未執行的實機驗收

本機未連線至實際面板、資料庫或 Wings 節點，以下項目尚未執行，不列為已通過：

1. 更新至 1.1.8 後，選擇具有開關、選項與數字規則的 Egg，確認 Catalog 傳出規則，欄位、必填標記與說明正確顯示。
2. 使用這些欄位建立伺服器，確認面板啟動頁的變數值與自助建立頁提交值一致；確認不合法／必填空值仍遭後端拒絕。
3. 在兩個具有同名變數且預設值不同的 Egg 間切換，確認開關、選項與數字值同步重設；重新選取同一 Egg 保留修改。

## 更新指令

將新版安裝包上傳至 Calagopus 1.2.5 面板根目錄，在同一目錄執行：

```sh
panel-rs extensions update ./ily_gfs_selfservice-1.1.8.c7s.zip
panel-rs extensions apply
```

`update` 適用於已安裝外掛的面板；`apply` 重新編譯並套用更新。
