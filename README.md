# Japan Drive｜日本自駕練習

Japan Drive 是在瀏覽器執行的 3D 日本自駕模擬器。透過七個關卡練習靠左行駛、判讀號誌、變換車道、路口禮讓，以及通過 ETC 收費站。

## 畫面預覽

### 選擇練習關卡

![關卡選擇頁面，顯示七個日本自駕練習關卡](docs/screenshots/lessons.png)

### 紅綠燈直行

![紅綠燈直行關卡的第一人稱駕駛畫面](docs/screenshots/driving.png)

## 技術架構

Japan Drive 依工作類型選擇技術。每次更新都要計算轉向、加減速、車流與碰撞，因此將這些密集運算集中在 Rust，編譯成 WebAssembly（WASM）後直接在瀏覽器執行。JavaScript 負責讀取鍵盤、滑鼠與觸控，將模擬結果呈現在儀表和評分介面。

Three.js 透過 WebGL 2 繪製街景與車艙。畫面以 30 FPS 為目標，操作與模擬仍隨瀏覽器更新，兼顧渲染負荷與操作反應。Laravel for Rust 提供頁面與靜態資源，Vite 負責前端打包。駕駛過程在瀏覽器內完成，每次操作都省去伺服器往返。

## 在本機啟動

需要 Node.js 20.19+ 或 22.12+、Rust 1.99、Laravel for Rust CLI，以及支援 WebGL 2 的瀏覽器。

在專案根目錄執行以下指令。已有 `.env` 時可以保留現有設定。只有在 `APP_KEY` 為空時才需要產生新的 key。

```sh
rustup toolchain install 1.99.0 --profile minimal --target wasm32-unknown-unknown
export RUSTUP_TOOLCHAIN=1.99.0
npm ci
cp -n .env.example .env
cargo run -- key:generate
laravel dev
```

啟動後開啟 [http://127.0.0.1:8010](http://127.0.0.1:8010)，選擇一個關卡開始練習。

## 基本操作

| 按鍵 | 操作 |
| --- | --- |
| `W` 或 `↑` | 加速 |
| `Space` | 煞車 |
| `S` 或 `↓` | 停穩後倒車 |
| `A` / `D` 或 `←` / `→` | 轉向 |
| 左 `Shift` | 切換鍵盤轉向速度，預設高速 |
| `Q` / `E` | 查看左側或右側 |
| `P` | 切換手煞車 |
| `R` | 重新開始 |
| `Esc` | 暫停或繼續 |

遊戲內的「操作說明」列有方向燈、雨刷及各關卡的評分規則。
