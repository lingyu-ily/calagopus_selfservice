# panel 1.2.9 外掛驗證結果

日期：2026-11-13（Asia/Taipei）。驗證目標為 Calagopus **1.2.9**；兩個外掛的相容宣告均為 **`>=1.2.9, <1.3.0`**。後續 1.2.x 僅獲版本宣告允許，尚未逐版驗證。

## 交付變更

- Self-Service Servers **1.1.10**、Minecraft Version Changer **1.0.3**：更新 `Metadata.toml` 的 panel 版本範圍，同步 Rust 與前端套件版本，更新說明文件。
- 實際編譯未要求修改功能程式碼；既有 API、權限、配額、Egg 設定、Wings 呼叫與資料庫格式沿用原版。沒有新增遷移。
- Minecraft Version Changer 的 HTTP User-Agent 由既有程式自動使用新的 Cargo 套件版本。

## 已通過檢查

| 檢查 | 結果 |
| --- | --- |
| Rust 格式檢查 | `rustfmt +1.99.0 --check --edition 2024`，exit 0 |
| 兩個外掛編譯 | `SQLX_OFFLINE=true cargo +1.99.0 check -p ily_gfs_selfservice -p ily_gfs_versionchanger -j 3`，exit 0，459.04 秒 |
| 既有 Rust 單元測試 | 自助開服 16、版本切換 16，全部通過 |
| 原生封裝驗證 | 兩包均通過 `ExtensionDistrFile::parse_from_reader`、`validate`、後端／前端解壓及版本檢查 |
| 版本範圍 | 接受 1.2.9、1.2.10、1.2.99；拒絕 1.2.7、1.2.8、1.3.0、2.0.0、1.2.10-alpha.1 |
| 原生外掛清單 | `resync_extension_list` 成功，產生兩個外掛的註冊項目 |
| 同時載入 | 生成清單編譯及建構測試通過，版本為 1.1.10／1.0.3 |
| Rust 測試總數 | 36 通過、0 失敗、0 略過；包含單元、封裝、resync 與清單載入測試 |
| 前端既有測試 | 自助開服 19、版本切換 10，全部通過 |
| 完整前端 TypeScript | 1.2.9 workspace 的 `pnpm typecheck` 通過（包含兩個外掛） |
| 完整前端建置 | 1.2.9 workspace 的 `pnpm build` 通過，產生 `frontend/dist` |
| ZIP 內容一致性 | ZIP 全部檔案逐檔核對原始碼；42 個後端／前端檔案另與已測 workspace、原生解壓逐檔一致。ily_gfs_selfservice-1.1.10.c7s.zip：20 個檔案、ily_gfs_versionchanger-1.0.3.c7s.zip：26 個檔案 |
| 交付校驗 | ZIP 副本與兩份 SHA256 檔案一致，兩張版本切換圖片在 Vite 產物中與來源位元組相同 |
| 保留檔案 | 桌面原面板 3,464 個檔案、10 個舊 ZIP、36 個既有功能程式／素材檔案的 SHA256 均未改變 |

## 驗證環境與產物

獨立驗證目錄：`C:/path/to/Plugins/.panel-1.2.9-extension-verification`。

使用桌面 panel 1.2.9 的獨立原始碼副本、Rust 1.99.0、Windows MSVC、Node 24.19.0、pnpm 11.25.0、SQLX offline。前端依據 1.2.9 的 manifest／lockfile 安裝依賴；因加入兩個外掛，使用 `--no-frozen-lockfile` 在驗證副本更新 lockfile。

Cargo 沿用 `.selfservice-1.2.5-verification-panel/target` 作編譯快取；舊面板原始碼未作為 1.2.9 驗證來源。使用 `CARGO_INCREMENTAL=0` 與 `-j 3`。完整日誌、測試腳本、原生解壓、雜湊快照與 JSON 結果保留於驗證目錄，未執行檔案清理。

### 建置提示

- Vite 提示自助開服仍使用相容的 `@/elements/Spinner.tsx` 舊路徑；1.2.9 建置通過。面板後續版本若移除此相容路徑，外掛仍需調整。
- Vite 提示面板 `adminRoutes` 區塊超過 1024 kB；建置成功。

## 安裝包

| 檔案 | Bytes | SHA256 |
| --- | ---: | --- |
| `ily_gfs_selfservice-1.1.10.c7s.zip` | 37,075 | `8eb989dccbe375720ee8852de47a70911f71bbc2c68206a30018063e4cb51efd` |
| `ily_gfs_versionchanger-1.0.3.c7s.zip` | 105,545 | `3252a82ad6ca1d5243bcfb6846fd8812409f0febdbf3041c342184a7c40a351a` |

交付目錄：`C:/path/to/Plugins/panel-1.2.9-extension-fixes`。兩個原始碼目錄也各保留新版 ZIP 與 SHA256。Docker heavy 更新方式見交付目錄的 `更新步驟.md`。

## 尚待部署環境驗收

本次沒有連線正式資料庫或 Wings、部署正式面板，或執行完整 Linux heavy-release 二進位建置。Windows 本機編譯與前端建置成功，不代表已完成伺服器部署。

1. 在 panel 1.2.9 heavy 中替換兩包，完成建置並確認外掛版本與既有設定。
2. 使用測試 Egg 自助建立伺服器，確認配額、Allocation、垃圾桶及頻寬預設值。
3. 在已離線且有測試資料備份的 Minecraft 伺服器安裝版本，保持清空檔案關閉，確認 JAR／Java image 更新與 Wings 同步。
