---
name: japan-drive-simulator
description: 維護 Japan Drive 的駕駛物理、輸入、交通規則、關卡、評分、Blender 資產和 Three.js 場景。適用於操作、道路、號誌、座艙、街景、材質、光影和瀏覽器驗收。
---

# Japan Drive 開發、美術與驗證

Japan Drive 是日本自駕旅遊的手動駕駛練習。開始前先核對玩家的正常動線，包含起點、操作、預期評分和觸發結算的位置。修正漏判時，保留一條能重現問題的行車路線。

## 定義場景規則

- 分開記錄車輛性能上限、場景操作上限、路段適用速限和關卡評分門檻。調整其中一項時，檢查其他數字與說明是否仍正確。以 ETC 為例，收費車道的減速規則和出站加速屬於兩段不同的判定。
- 涉及實際交通規則時，以 [e-Gov 道路交通法](https://laws.e-gov.go.jp/law/335AC0000000105)、[道路交通法施行令](https://laws.e-gov.go.jp/law/335CO0000000270)、警察廳或道路營運方為依據。記錄適用日期、路段、車種和標誌。情境自訂的號誌時序和評分門檻應在遊戲說明中標明。例如可查 [新東名指定速限](https://www.pref.shizuoka.jp/police/anzen/kiseka/shisaku2/sokudo110.html) 與 [NEXCO ETC 使用規程](https://www.driveplaza.com/etc/etc_guide/etc_rule/)。
- 新場景的號誌燈面、AI 車流方向、玩家要禮讓的對象與評分條件須對應。改號誌或路口時，至少走一次可通過的路線，以及一條該被判違規的路線。

## 修改物理、場景或評分

- 車速與位置在 `src/drive_wasm.rs` 以 m/s 和公尺處理，儀表由同一車速乘以 3.6。改極速時也要量測油門曲線實際能否到達目標，檢查高速轉向、煞停距離、碰撞與隔幀越線。`src/powertrain.rs` 以真實車輛的加速里程碑作為調校參考。使用 `tests/vehicle-performance.test.js` 的長直線測試配置驗證極速、煞停和高速轉向。這是自動測試的道路配置。日常關卡以路段規則提示或評分，所有關卡共用車輛性能。
- `resources/js/driving.js` 將每幀經過時間拆成最多 1/60 秒的模擬步。保持位移、車流與信號計時一致，單次按鍵只在第一步套用，暫停期間不推進。Three.js 的繪製頻率獨立於模擬。[Godot 對物理步與畫面幀的說明](https://docs.godotengine.org/en/4.5/tutorials/physics/interpolation/physics_interpolation_introduction.html)
- 道路變更需核對 `assets/lesson_layout.json`、`assets/build_scene.py` 生成的 GLB、`resources/js/scene.js` 與 Rust 的可行駛範圍。沿著實際車道走一遍，確認可見的停止線、斑馬線與碰撞、計分位置一致。越線與淨空應依車身投影及行進方向判定。
- `src/lesson.rs` 決定評分與結束條件，`resources/js/lesson-engine.js` 同步到 JavaScript，`resources/js/main.js` 更新評分面板與結果。單項結果變更時就應反映到 HUD，即使較前面的測項仍待測。測試合法路線的合理變化，例如 U 型迴轉在越線後較早起轉，以及跨同向車道分隔線後完成。

## 場景與美術

- 預設風格是春日日本住宅街的日系半寫實。用暖灰牆、深灰瓦、屋簷、窗框和局部櫻花表現尺度。座艙以霧黑儀表台、米色內襯和方向盤黃色定位帶為基準。本機有參考素材時，可在本技能的 `references/` 目錄查看春日、動畫與寫實版本。
- 從右駕位置看停止線、來車方向和轉入後的可用車寬。道路標線和號誌的對比優先於材質細節，裝飾物避開車道及視線。比較畫面時固定車位、視角、交通相位與視窗大小，並抽查窄視窗、後視鏡與側看。
- `neighborhood` 用於停車場出發和紅綠燈直行，優先檢查出口兩側視線。`junction` 用於箭頭直行和切道右轉，檢查切道、轉向箭頭和左右街口。`multilane` 用於綠燈右轉，檢查對向車、斑馬線、行人和號誌。
- `uturn` 採夜間場景。`resources/js/uturn-night.js` 管理路燈、窗光和車燈，`scene.js` 接上號誌與後視鏡。驗收時看停止線、斑馬線、箭頭、右方左轉車和車燈照到的路面。遇到第一次接近路口卡頓時，分開檢查網路載入、著色器首次編譯和穩定行車的幀時間。
- `resources/js/spring.js` 依材質名稱套用貼圖。保留 `Leaves`、`Sakura` 的單片四角 UV 與 `Stucco`、`Tile` 等材質前綴。Blender 預覽的白色葉片是執行期貼圖載體。共用的 `kei-car` 保留透明窗片及方向盤、撥桿、雨刷等活動零件的命名與轉軸。車流的座艙細節由 `trafficModel` 精簡。

## Blender 資產流程

- 先核對 `git status` 和目前的 Blender 檔案，避免重建蓋掉手工修改。將可重現的調整寫回 `assets/build_scene.py`。若使用隨機布景，讓不同類別各自使用可重現的順序，避免調整樹木時改到後續房屋位置。
- 即時檢視優先沿用開啟中的 Blender，先查外掛與場景，再查看視窗。若需啟動外掛用圖形模式，連線異常時檢查 Blender 程序與本機外掛監聽埠（預設 9876）。
- 離線生成一次指定一種資產，例如 `blender -b --python-exit-code 1 -P assets/build_scene.py -- uturn`。變更共用住宅、樹木或電線桿時，依受影響場景重建對應的 `assets/*.blend` 與 `public/assets/*.glb`。檢查資產路徑、快取版本、GLB 大小和幾何量。幀率請在遊戲中量測。

## 選擇驗證範圍

先確認目前使用 `rust-toolchain.toml` 指定的 Rust 版本，並安裝 `wasm32-unknown-unknown` target，再執行 `npm test`。`pretest` 會先編譯 WASM。改共用物理、控制、時間或評分流程時，驗證八關的相關路線。局部改動可以先集中在受影響的場景。依實際變更選擇案例。

| 關卡 | 可重複驗證的行為 | 測試檔（相對於 repo 根目錄） |
| --- | --- | --- |
| 停車場出發 | 停車、查看左右、左右轉出、結算 | `tests/driving.test.js` |
| 紅綠燈直行 | 前後車距、早黃燈與接近停止線才轉黃、結算 | `tests/signal.test.js` |
| 箭頭直行 | 停在白線前，等直行箭頭越線並完成 | `tests/signal.test.js` |
| 切道右轉 | 看右後方、切道、等右箭頭、轉入同向車道 | `tests/junction.test.js` |
| 圓形綠燈右轉 | 兩條對向車道與行人，以及合法出口 | `tests/green-turn.test.js` |
| 鄉間小路 | 左側兩次停穩、各自查看與禮讓，及超速判分 | `tests/rural.test.js` |
| 高速入口・ETC | 選道、減速、欄杆、兩個匝道的結算 | `tests/etc.test.js` |
| U 型迴轉 | 右方左轉車禮讓、較早起轉、車尾淨空結算 | `tests/uturn.test.js`、`tests/uturn-completion.test.js` |

- 修改時間或輸入時，參考 `tests/frame-timing.test.js`。定速下比較實際一秒的位移與儀表，並檢查低 FPS、暫停恢復、單次切換與碰撞終止。路線測試優先用車速、距離、車頭角度和相位決定何時操作。
- 對玩家可見的控制、場景、評分或結算變更，使用 `npm run build`（使用同一個 toolchain），在 `laravel dev` 或現有本機服務上用 Playwright 驗證。更改 HTML 時重建並重啟 Laravel host，因為 `src/lib.rs` 在編譯時嵌入 HTML。確認實際回應的 HTML、`game.js` 和帶雜湊的 WASM 是同一版。
- 瀏覽器端以正式關卡頁面、正常起點和玩家輸入驗證。重現漏判時查看測項變化、最終分數、結算畫面與重玩。可以控制測試時鐘或隨機種子以重現路線。能開頁與起步的檢查和完整通關要分別回報。[Playwright 可見行為測試](https://playwright.dev/docs/best-practices) · [Playwright Clock](https://playwright.dev/docs/clock)
- 瀏覽器驗收優先沿用版本一致的本機服務。若需另外開臨時服務，先查埠並記下自己啟動的程序。驗收後關閉該程序，確認連接埠釋放。回報時區分 Blender 預覽、遊戲畫面、完整通關和實際效能量測。
