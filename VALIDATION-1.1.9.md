# 面板 1.2.7 外掛修復驗證

日期：2026-10-27（Asia/Taipei）。僅支援 Calagopus **1.2.7**，版本限制為 `=1.2.7`。

## 修復

1. Self-Service Servers 1.1.9：在 `CreateServerOptions` 補上 `trash: None`。面板在取得有效設定時使用 `self.trash.unwrap_or(settings.server.trash)`，因此新伺服器沿用全域垃圾桶預設設定。
2. Minecraft Version Changer 1.0.2：兩處 `batch_sync` 傳入完整 `State`；HTTP User-Agent 自動使用 Rust 套件版本。
3. Rust 與前端版本同步。外掛識別碼、既有設定及資料庫格式不變，兩個新包都不包含資料庫遷移。

## 已通過的本機檢查

| 檢查 | 結果 |
| --- | --- |
| Rust 格式檢查 | `rustfmt +1.99.0 --check --edition 2024`，exit 0 |
| 兩個外掛同時編譯檢查 | `SQLX_OFFLINE=true cargo +1.99.0 check -p ily_gfs_selfservice -p ily_gfs_versionchanger -p extension-internal-list -j 6`，exit 0，832.59 秒 |
| 既有 Rust 單元測試 | 自助開服 16、版本切換 16，全部通過 |
| 面板原生 ZIP 驗證 | 2 個測試通過：`parse_from_reader`、`validate`、面板版本檢查、後端／前端解壓、套件版本、圖片存在與大小 |
| 原生解壓內容核對 | 解壓後的 42 個後端／前端檔案，逐檔 SHA256 與 ZIP 一致 |
| 面板版本限制 | 接受 1.2.7，拒絕 1.2.1、1.2.5、1.2.6、1.2.8、1.3.0 |
| 原生外掛清單重建 | `resync_extension_list` 通過，生成清單包含兩個外掛 |
| 兩個外掛同時載入 | 生成清單再次編譯通過；`ExtensionStruct` 建構測試通過，版本分別為 1.1.9／1.0.2 |
| Rust 測試總數 | 36 通過、0 失敗、0 略過；單元測試／封裝／resync 合計執行 490.65 秒，另有載入清單檢查 |
| 既有前端測試 | 29 通過、0 失敗；自助開服 19、版本切換 10 |
| ZIP 與原始碼／驗證目錄核對 | 自助開服 20 個檔案、版本切換 26 個檔案，逐檔 SHA256 一致；交付副本與 SHA256 檔案也一致 |
| 舊檔案保留 | 6 個舊安裝包 SHA256 不變；桌面原面板 3,345 個檔案 SHA256 不變 |

驗證目錄：`C:/path/to/Plugins/.panel-1.2.7-extension-verification`。

使用桌面面板 1.2.7 的獨立原始碼副本，Rust 1.99.0、Windows MSVC、SQLX offline 模式。為避免重複佔用空間，Cargo 使用先前 1.2.5 驗證目錄的 `target` 作為共用編譯快取；沒有修改該目錄的面板原始碼。前端單元測試透過保留的 junction 使用既有 1.2.5 驗證目錄的 Node 依賴快取；沒有重新安裝 1.2.7 前端依賴，也沒有重跑完整 Vite／TypeScript 建置。

Windows 連結器回報 OpenSSL `ossl_static.pdb` 偵錯資訊缺失的 LNK4099 警告；連結與全部測試仍成功。

原生解析器解壓結果保留於 `native-extraction`。驗證腳本、原面板／舊 ZIP 雜湊快照、完整日誌與 JSON 結果均保留，未執行暫存檔清理。

## 安裝包

| 檔名 | Bytes | SHA256 |
| --- | ---: | --- |
| `ily_gfs_selfservice-1.1.9.c7s.zip` | 37062 | `3c747535e0ec0dd43ce91b7f149bf9cbc4b62641d4cdf182323482475d5ecee4` |
| `ily_gfs_versionchanger-1.0.2.c7s.zip` | 105065 | `2e58347fe228b8592d4eaf4a329c7d8aaa20a4d832c911e84ef78ff7ec465956` |

兩個安裝包及各自 `.sha256` 位於 `C:/path/to/Plugins/panel-1.2.7-extension-fixes`。安裝方式見同目錄的 `更新步驟.md`。各原始碼目錄亦保留一份新版安裝包。

## 尚未執行的實機驗收

本次未操作正式面板、資料庫或 Wings，未執行 Linux heavy-release 完整二進位建置；本機編譯／測試通過不代表已部署。

1. 部署後使用測試 Egg 自助建立伺服器，確認建立成功且垃圾桶設定沿用全域預設值。
2. 對測試用、已離線的 Minecraft 伺服器進行版本安裝，保持清空檔案關閉，確認 JAR 及 Java image 變更能同步至 Wings。
