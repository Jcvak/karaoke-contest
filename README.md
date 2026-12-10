# K歌大賽即時評分系統

GitHub Pages（放網頁）＋ Firebase Realtime Database（即時同步資料）。完全免費，40 人用綽綽有餘。

目前進度、待辦和換裝置接手的方法寫在 [CLAUDE.md](CLAUDE.md)。

| 頁面 | 網址 | 誰用 |
|---|---|---|
| 觀眾評分 | <https://jcvak.github.io/karaoke-contest/> | 所有觀眾（大螢幕待機時會顯示 QR Code） |
| 控制台 | `.../admin.html` | 管理者手機 |
| 投影畫面 | `.../screen.html` | 管理者電腦，接投影機 |

目前已部署：網頁在 GitHub `Jcvak/karaoke-contest`，資料在 Firebase 專案 `karaoke-contest-63587`（資料庫在新加坡）。
資料庫規則裡的管理者 Email 只填在 Firebase 後台，本機另存一份在 `database.rules.local.json`（不會上傳到 GitHub）。

評分：兩個項目各 1～100 分，總分 = 歌曲詮釋 × 20% ＋ 歌唱表現 × 80%（滿分 100），每位表演者取所有評分者的平均。
同分時先比「歌唱表現」平均，再比評分人數。

---

## 先試玩（不用設定任何東西）

`js/config.js` 裡 `firebase: null` 時是**示範模式**：資料只存在這台電腦的瀏覽器，同一個瀏覽器開多個分頁就會互相同步。
上傳到 GitHub Pages 之後，在電腦上同時開三個分頁（`/`、`/admin.html`、`/screen.html`）就能完整排練一次流程。
「登入」在示範模式會直接給一個假帳號；每個分頁算一個不同的觀眾。
已經接上 Firebase 之後，想排練又不想動到正式資料，就在網址後面加 `?demo`，例如 `.../admin.html?demo`、`.../screen.html?demo`。

---

## 正式部署步驟（約 20 分鐘）

### 1. 建立 Firebase 專案
1. 到 <https://console.firebase.google.com> → 「新增專案」（Google Analytics 可以關掉）。
2. 左側「建構 → Realtime Database」→「建立資料庫」→ 位置選 **新加坡 (asia-southeast1)** → 先選「以鎖定模式啟動」。
3. 左側「建構 → Authentication」→「開始使用」→ 登入方式啟用 **Google**。
   （如果 `config.js` 的 `voterLogin` 改成 `'anonymous'`，也要啟用「匿名」。）
4. 專案總覽旁的齒輪 →「專案設定」→ 下方「你的應用程式」點 `</>`（網頁）→ 取個名字註冊 → 會看到一段 `firebaseConfig`。

### 2. 填設定檔
打開 `js/config.js`，把 `firebase: null,` 換成剛剛那段的內容，例如：

```js
firebase: {
  apiKey: 'AIza...',
  authDomain: 'xxx.firebaseapp.com',
  databaseURL: 'https://xxx-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'xxx',
  appId: '1:...:web:...',
},
```

> `databaseURL` 如果 firebaseConfig 裡沒有，到 Realtime Database 頁面最上方複製網址。
> 這些值放在公開的 GitHub 上是正常的，安全性靠下一步的資料庫規則把關。

### 3. 設定資料庫規則（重要）
1. 打開 `database.rules.json`，把裡面**所有** `ADMIN_EMAIL` 換成管理者的 Gmail（例如 `abc@gmail.com`）。
2. Firebase → Realtime Database →「規則」分頁 → 整段貼上 →「發布」。

規則保證了：
- 只有管理者能切換表演者、編輯名單、看分數。
- 觀眾只能在「評分中」對「目前這位」評分，每個帳號一票（截止前可修改）。
- 分數必須在 1～100。

想要兩個管理者帳號：把 `auth.token.email == 'A'` 改成 `(auth.token.email == 'A' || auth.token.email == 'B')`。

### 4. 上傳到 GitHub Pages
1. GitHub 建一個新的 repository（Public）。
2. 把這個資料夾裡的所有檔案上傳（`index.html`、`admin.html`、`screen.html`、`css/`、`js/`；`README.md` 和 `database.rules.json` 傳不傳都可以）。
3. repo 的 Settings → Pages → Source 選「Deploy from a branch」→ Branch 選 `main`、資料夾 `/ (root)` → Save。
4. 等 1～2 分鐘，網址會出現在同一頁上方。

### 5. 把網址加到 Firebase 授權網域
Firebase → Authentication →「設定」→「授權網域」→ 新增 `你的帳號.github.io`。
（沒做這步，Google 登入會出現 `unauthorized-domain` 錯誤。）

---

## 活動前檢查清單
- [ ] 手機打開 `admin.html` 用管理者帳號登入 → 編輯名單，可以一次貼上（一行一位：`名字 / 歌名`）。
- [ ] 電腦打開 `screen.html` 用同一個管理者帳號登入 → 按「全螢幕」（或鍵盤 F）。
- [ ] 找 2～3 個人用自己的手機掃 QR Code 試評分，確認控制台有收到。
- [ ] 測完後在控制台最下面按「清除所有評分」。
- [ ] 確認現場網路：所有人的手機都要能上網。

## 現場操作流程（管理者手機）
1. 開場：大螢幕在待機畫面，顯示 QR Code，請大家掃碼登入。
2. 表演者上台：名單裡按該位的「上台」。大螢幕是「開燈」的樣子，顯示名字和歌曲；觀眾手機正中央也大字顯示。
3. 準備好了：按「開始評分」。大螢幕慢慢關燈，只剩聚光燈；觀眾手機上的名字往上滑，出現兩條評分條。
4. 評分時間夠了：按「結束評分」。
5. 下一位：在名單按下一位的「上台」。
6. 全部唱完：先按「結束評分」，再按「進入頒獎」。大螢幕顯示「頒獎典禮」，手機變成頒獎模式，交給主持人：
   - 畫面上是一個信封，外面寫著「入圍獎」。主持人點信封拆開，裡面是得獎卡（入圍獎有三張，疊在一起）。
   - 點一下得獎卡，卡片翻開的同時名字就出現在大螢幕，主持人接著唸出名字。名字會在卡上停留約 2.5 秒，之後換下一張卡（想改回翻卡後倒數幾秒才顯示，把 `js/util.js` 的 `REVEAL_MS` 改成毫秒數，例如 3000）。
   - 接著點下一張，一樣。這個獎項全部揭曉後，按「開始頒發第三名」，大螢幕立刻換到第三名、心跳聲開始，手機出現第三名的信封；依序是第三名、第二名、第一名，最後按「顯示得獎總覽」。
   - 名字一律排在同一行，雙人組（名單裡寫成「甲、乙」）也不會換行，太長時字會自動縮小。入圍獎三位在大螢幕上：都是單人排成一列；有雙人組時排成上一下二，「跟另外兩組不一樣的那一組」在上面（一單人兩雙人 → 單人在上；兩單人一雙人 → 雙人在上；三組雙人 → 第一位揭曉的在上）。
   - 要調整的話，點右上角「回控制台」，可以「回到頒獎模式」「從頭重新頒獎」或「結束頒獎」。
   - 大螢幕不會顯示任何分數。
   - 音效從投影電腦播放：頒獎時一路放頒獎音樂；主持人拆開入圍獎信封、或按「開始頒發第三名／第二名／第一名」時，心跳聲淡入、音樂降到三成音量繼續播，直到名字出來。名字一出來，心跳淡出、音樂升回原本音量；主持人手機換到下一張卡時，心跳再回來（入圍獎第二、三張都一樣）。結束頒獎時音樂淡出。
   - 瀏覽器規定要有人點過頁面才能出聲。投影電腦開好頁面後先在畫面上點一下（或按「全螢幕」）；如果忘了，頒獎時右下角會出現「點一下開啟頒獎音效」。
   - 音樂（輕快但低調的聖誕風格：鐘琴、豎琴、撥弦，無鋼琴主旋律、無鼓，頭尾交叉淡化無縫循環）和心跳聲放在 `audio/award-music.mp3`、`audio/heartbeat.mp3`（用 ElevenLabs 生成），要換曲子就用同檔名覆蓋。之前比較安靜的純弦樂版本留在 `audio/backup/calm-strings.mp3`，想換回去就把它複製成 `audio/award-music.mp3`，並把 `js/sound.js` 開頭的音量 `LEVEL.music` 改回 0.6、`MUSIC_LOOP` 改回 `[4, 172]`。
7. 結束後按「匯出評分 CSV」存檔。

## 常見問題
- **LINE 裡點連結不能登入**：系統會自動改用外部瀏覽器開啟。如果還是不行，請對方用相機掃 QR Code，或點右上角選單「用預設瀏覽器開啟」。
- **改評分項目文字、權重或獎項**：都在 `js/config.js`。評分項目的 `key` 不要改，分數範圍要改的話記得同步改 `database.rules.json`。
- **免費額度**：Firebase 免費方案同時連線上限 100、每月下載 10GB，這個活動只會用到很小一部分。
