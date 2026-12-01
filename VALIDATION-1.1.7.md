# Self-Service Servers 1.1.7 驗證結果

驗證日期：2026-10-13（Asia/Taipei）。目標面板：Calagopus 1.2.5。

## 修正

- `AdminApiServerLimits` 補上 `bandwidth: None`，沿用面板預設值，不新增設定 API 欄位。
- 將已移除的 `merged_by_egg_uuid` 改為快取讀取設定，再以 `EggConfigurationTarget::new(egg, node)` 及 `EggConfiguration::merge` 逐節點合併配置。
- 保留候選節點順序，跳過沒有 Allocation 配置的節點；Allocation 不完整時繼續嘗試下一個，每次嘗試清空部署變數。資料庫錯誤保留原本的回應處理。
- Rust 與前端版本同步為 1.1.7，最低面板版本設為 `>=1.2.5`。配額、Egg 預設值、刪除流程與對外 API 格式維持原樣。
- 前端驗證腳本改為使用目標面板的 Node／React 型別與 `virtual.d.ts`，避免 pnpm 獨立外掛依賴目錄造成型別解析失敗。

## 本機驗證

驗證 workspace：`C:\path\to\Plugins\.selfservice-1.2.5-verification-panel`。
面板複製自 `C:\path\to\panel-release-1.2.5`，原面板未修改；外掛前端以驗證 workspace 內的 junction 放入 `frontend/extensions/ily_gfs_selfservice`。

- 工具鏈：Rust 1.99.0 Windows MSVC、Node 24.19.0、pnpm 11.25.0。
- 前端依賴：新增外掛後在驗證 workspace 使用 `pnpm install --no-frozen-lockfile` 更新 lockfile，成功。
- `pnpm build`：通過，包含外掛並產生 `frontend/dist`。Vite 大檔案警告不阻止建置。
- 前端互動測試：12 個通過、0 個失敗；TypeScript 原始碼檢查通過，宣告檔使用 `skipLibCheck`。
- Rust 格式檢查：`rustfmt +1.99.0 --check --edition 2024 src/routes/client.rs` 通過。
- `SQLX_OFFLINE=true` 下的 `cargo +1.99.0 check -p ily_gfs_selfservice -j 6`：通過（exit code 0），原日誌中的 `bandwidth` 欄位缺失及 `merged_by_egg_uuid` 不存在兩個錯誤已排除。
- `SQLX_OFFLINE=true` 下的 `cargo +1.99.0 test -p ily_gfs_selfservice --lib -j 4`：通過（exit code 0），16 個測試通過、0 個失敗，包含 4 個新增配置選擇測試。

Windows 連結器回報 OpenSSL `ossl_static.pdb` 偵錯資訊缺失警告（LNK4099）；未阻止連結或測試成功。測試執行檔首次建置耗時 10 分 44 秒。

新增 4 個配置選擇回歸測試：同一 Egg 依節點／地區選擇不同配置並保留部署變數與額外 Allocation、跳過首個無配置節點並保留後續順序、所有節點無匹配配置時拒絕、空候選清單時拒絕。

驗證日誌位於驗證 workspace：`frontend-install.log`、`frontend-build.log`、`extension-frontend-tests.log`、`cargo-check.log`、`cargo-test.log`。`validation-result.json` 記錄最終檢查結果；`package-verification-result.json` 記錄安裝包核對結果。

## 安裝包

安裝包：`ily_gfs_selfservice-1.1.7.c7s.zip`，34,776 bytes。

安裝包內全部 20 個檔案均以 SHA256 比對原始碼，內容一致；原始碼及翻譯檔也已比對實際測試的 workspace，內容一致。Rust／前端版本為 1.1.7，最低面板版本為 `>=1.2.5`。

另已確認原安裝包與兩個 1.1.6 安裝包共 3 個舊包的 SHA256 未改變，全部保留。

新版安裝包 SHA256（另存於 `ily_gfs_selfservice-1.1.7.c7s.zip.sha256`）：

```text
9a593bed2a4b5dae32bf270021eac4e82a22226e2335a176b763708b55c048cd
```

已逐檔比對 1.1.6 安裝包與新版原始碼：僅 `Metadata.toml`、`backend/Cargo.toml`、`backend/src/routes/client.rs`、`frontend/package.json` 不同；前端頁面、設定與其他安裝內容一致。

## 尚未執行的實機驗收

本機沒有連線至實際面板、資料庫或 Wings 節點，以下項目尚未執行，不列為已通過：

1. 使用允許的 Egg 建立伺服器，確認主 Allocation 與全部額外 Allocation 屬於所選節點，對應環境變數正確。
2. 同一 Egg 在不同節點／地區具有不同配置時，確認套用所選節點的配置；首個節點無配置或 Allocation 不足時改選下一個。
3. 全部節點無配置／Allocation 不足時，確認回傳明確錯誤且未建立伺服器。
4. 確認 CPU／記憶體配額、Egg 資源預設值及刪除伺服器／備份流程正常。

## 更新指令

將安裝包上傳至 Calagopus 1.2.5 面板根目錄，再執行：

```sh
panel-rs extensions update ./ily_gfs_selfservice-1.1.7.c7s.zip
panel-rs extensions apply
```

`update` 適用於已安裝外掛的面板；`apply` 會重新編譯並套用更新。
