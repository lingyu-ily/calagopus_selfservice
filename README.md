# Self-Service Servers 1.1.11

## Calagopus 相容性

此版本的相容宣告為 `panel_version = ">=1.2.9, <1.3.0"`。1.1.11 支援 Calagopus 1.2.11 新增的 Allocation 部署參數，並保留 1.2.9 和 1.2.10 的呼叫方式。自助建立新伺服器時只選用可用的 Allocation。1.2.8 與更舊面板請使用原先對應版本的安裝包。

1.1.10 更新面板相容範圍及 Rust／前端套件版本。外掛識別碼、API、權限、設定與資料庫格式沿用既有版本，沒有新增遷移。實際測試結果見 `VALIDATION-1.1.10.md`。

1.1.9 在建立伺服器時補上 `trash: None`，讓新伺服器沿用面板垃圾桶預設設定，修正升級 1.2.7 後的 Rust 編譯錯誤。外掛識別碼、設定與資料庫格式不變，沒有新增遷移。

建立伺服器時補上 `bandwidth: None`，沿用面板預設頻寬；Allocation 部署設定改為依 Egg、節點與地區合併，符合 1.2.5 的 `EggConfigurationTarget` 介面。候選節點沒有設定或無法提供完整 Allocation 時會繼續嘗試下一個節點；每次嘗試均清空部署變數，全部失敗時回傳明確錯誤。配額、Egg 預設值與既有操作流程不變。

## 啟動變數欄位

自助建立頁依 Egg 原有的 `rules` 自動選擇欄位，判斷順序與面板一致：

1. `boolean`，或 `string` 搭配 `in:1,0`、`in:0,1`、`in:true,false`、`in:false,true`：開關。
2. 其他 `in:...`：下拉選單，使用第一個 `in:` 規則，保留選項順序。
3. `integer`、`int`、`numeric`、`num`：數字欄位。
4. 其餘變數：`secret` 使用密碼欄位，其他使用文字欄位。

若 `secret` 同時符合開關、下拉或數字規則，依面板順序使用該欄位，輸入值以明文顯示；Catalog 仍不回傳 secret 的預設值。名稱、說明與 `required` 必填標記保留。

開關依規則提交 `"true"`／`"false"` 或 `"1"`／`"0"`；僅有 `boolean` 時提交 `"1"`／`"0"`。所有啟動變數仍以字串提交，數字欄位清空為 `""`，後端沿用 Egg 驗證器檢查。初始化不改寫預設值，空白開關維持空字串直到使用者操作；是否允許空值由後端規則判定。

切換 Egg 時載入該 Egg 的變數預設值，移除上一個 Egg 的變數；重新選擇同一 Egg 保留手動修改。開關使用受控狀態，同名變數切換 Egg 時會同步更新畫面。

Catalog API 的每個 `variables[]` 新增 `rules: string[]`，原順序回傳 Egg 規則。前端相容缺少 `rules` 的舊 Catalog，改用空陣列並顯示文字／密碼欄位。建立伺服器 API 與資料庫格式不變。

## Egg 資源預設值

1. 在自助式伺服器設定的「一般設定」分頁選擇允許的 Egg。
2. 切換到「Egg 資源預設值」分頁，選擇 Egg，按「新增 Egg 預設值」。
3. 設定 CPU（100% = 1 核心）與記憶體（MiB），按「儲存設定」。

設定頁預設開啟「一般設定」，包含啟用開關、允許清單、全域資源限制、固定資源與配額；Egg 預設值集中在另一個分頁。切換分頁會保留尚未儲存的修改，不會重新載入或自動儲存。兩個分頁共用「儲存設定」按鈕，按下後儲存全部設定。

未設定的 Egg 使用「每台伺服器限制」中的全域預設值。建立頁首次載入或切換 Egg 時填入預設值，使用者可繼續調整；同一 Egg 下的手動修改不會自動重設。預設值超過剩餘配額時，會降低到可用額度；低於最小規格時禁止建立。

每個 Egg 的預設值必須符合全域最小／最大限制。移除 Egg 預設值後恢復全域預設；從允許清單移除 Egg 時，也會移除對應預設。舊設定自動相容，既有伺服器不變更。

設定 API 新增 `egg_resource_defaults`，以 Egg UUID 對應 `{ cpu_default, memory_default_mib }`。Catalog 每個 Egg 的 `resource_defaults` 回傳套用覆寫或全域回退後的值。

## 驗證與打包

在已安裝 frontend 相依套件的 Calagopus 1.2.9 驗證 workspace 執行：

```powershell
cd 'C:\path\to\Plugins\.panel-1.2.9-extension-verification'
./verify-frontend.ps1
```

此驗證流程測試設定相容性、資源初始化、建立頁互動與管理頁互動，並檢查 TypeScript 原始碼及完整前端建置。使用 1.2.9 workspace 的依賴與型別；驗證設定和產物保留於驗證目錄。

Rust extension 需放入 Calagopus 1.2.9 panel 的 `backend-extensions` workspace，使用 Rust 1.99.0。完整面板建置前需先在面板的 `frontend` 目錄安裝依賴並執行 `pnpm build`，產生 `frontend/dist`；新增外掛後需要在驗證 workspace 使用 `pnpm install --no-frozen-lockfile` 更新 lockfile。回到面板根目錄後執行：

```powershell
$env:SQLX_OFFLINE = 'true'
cargo +1.99.0 check -p ily_gfs_selfservice
cargo +1.99.0 test -p ily_gfs_selfservice --lib
```

回到此外掛的原始碼目錄後封裝：

```powershell
./scripts/package.ps1 -Output './ily_gfs_selfservice-1.1.11.c7s.zip'
```

安裝包輸出為 `ily_gfs_selfservice-1.1.11.c7s.zip`。Calagopus 1.2.9 的歷史驗證結果記錄於 `VALIDATION-1.1.10.md`。

## 更新已安裝的外掛

Docker heavy：將 `/app/extensions` 對應主機目錄中的舊包移至掃描目錄外備份，將新包以 `ily_gfs_selfservice.c7s.zip` 放入，再重啟面板服務並查看建置日誌。同一外掛只能有一份 ZIP。兩個修復包的完整步驟見 `C:/path/to/Plugins/panel-1.2.9-extension-fixes/更新步驟.md`。

若使用原始碼安裝，將 `ily_gfs_selfservice-1.1.11.c7s.zip` 上傳至 Calagopus 面板根目錄，再到同一目錄執行下列指令。

```sh
panel-rs extensions update ./ily_gfs_selfservice-1.1.11.c7s.zip
panel-rs extensions apply
```

`update` 用於已安裝的 Self-Service Servers；只有首次安裝時才將 `update` 改為 `add`。更新安裝包後必須執行 `apply`，讓面板重新編譯並套用修改。
