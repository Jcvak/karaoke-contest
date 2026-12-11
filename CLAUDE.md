# 工作狀態與接手說明

115年學科所聖誕晚會 K歌大賽的即時評分系統。這份檔案記錄目前做到哪裡、做過哪些決定，換一台裝置（或另一個 Claude）可以直接接著改。
使用與部署說明在 [README.md](README.md)。

## 目前狀態（2026-12-10）

- **已上線**：<https://jcvak.github.io/karaoke-contest/>（觀眾）、`admin.html`（控制台）、`screen.html`（投影）。
  推到 `main` 約一分鐘後 GitHub Pages 自動更新。
- **Firebase 專案** `karaoke-contest-63587`，Realtime Database 在新加坡（asia-southeast1）。
  Google 登入已開啟（管理者用），授權網域已加 `jcvak.github.io`，Gemini 與 Analytics 沒開。
- **觀眾登入改成學號＋姓名**（2026-12-10）：背後是 Firebase 匿名登入，資料在 `voters/$uid`、`sids/$學號`。
  匿名登入已啟用、新規則已發布（2026-12-10，用 Firebase CLI：`firebase deploy --only database` / `--only auth`，CLI 已登入管理者帳號）。
- **資料庫規則**已發布到 Firebase 後台，管理者是建立專案的那個 Google 帳號。
- **表演者名單**（2026-12-11 已寫進正式資料庫，順序、歌名、學唱獎標頭、不參加排名都設好了）：照晚會簡報（Canva 第 8–23 頁）的 13 組順序與歌名；每組的學唱獎標頭來自簡報第 42–54 頁。
  好幾位唱不只一次（王浩宇在第 2、5、6 組），標頭是跟著「那一組」走。第 11 組王若馨單獨唱的〈不凋花〉設為「不參加排名」（還沒入學），一定拿學唱獎；她跟王浩宇合唱的〈煙花〉照常排名。
- 正式資料庫最後看到停在「頒獎中、第一名信封」，像是有人排練過。活動前在控制台按「清除所有評分」（會回到待機）。

## 待辦

- [ ] 活動前按「清除所有評分與評分者」，清掉排練留下的評分、評分者與頒獎進度。
- [ ] 原 Google 表單寫的是 1～5 分，本系統是 1～100 分（使用者要求的），主持稿若有提到分數範圍要一起改。

## 換裝置怎麼接手

```
git clone https://github.com/Jcvak/karaoke-contest.git
cd karaoke-contest
python -m http.server 8123      # 或任何靜態伺服器
```

- 本機打開 `http://localhost:8123/admin.html?demo`、`screen.html?demo`、`/?demo`：**網址加 `?demo` 就是示範模式**，資料只存在那台電腦的瀏覽器，不會動到正式資料庫。示範模式的「登入」會直接給假帳號。
- 不加 `?demo` 就是連正式 Firebase（`js/config.js` 裡的設定本來就是公開的）。`localhost` 已在授權網域，可以用 Google 登入。
- **`database.rules.local.json` 沒有放上 GitHub**（裡面有管理者 Email）。要改規則時：拿 `database.rules.json`，把所有 `ADMIN_EMAIL` 換成管理者 Gmail、`SCREEN_PASSWORD` 換成投影密碼（使用者自己知道，不要寫進 repo），貼到 Firebase 後台 → Realtime Database → 規則 → 發布；或用 Firebase CLI `firebase deploy --only database`。不要把填好的版本 commit 上來。
  不知道 Email／密碼時，可以用 `firebase database:get /.settings/rules --instance karaoke-contest-63587-default-rtdb` 讀出現行規則取得。
- 推上 GitHub 需要該裝置登入 Jcvak 帳號（第一次 `git push` 會跳 GitHub 登入）。

## 程式結構

| 檔案 | 內容 |
|---|---|
| `js/config.js` | 活動名稱、Firebase 設定、評分項目與權重（20% / 80%）、獎項與名次 |
| `js/store.js` | 資料層：Firebase 或示範模式（localStorage + BroadcastChannel），`?demo` 切換 |
| `js/util.js` | 計分、排名（排除 `noRank`）、獎項分配（`awardList`：學唱獎＝其餘每一組，`winnerTitle`）、`awardRows`（入圍獎排法）、`fitLine`（不換行縮字）、兩段式確認按鈕、`REVEAL_MS` |
| `js/admin.js` | 控制台（含「評分者」名單與移除）與頒獎模式（信封、得獎卡） |
| `js/screen.js` | 投影畫面：燈光、頒獎揭曉、FLIP 動畫、音效場景 |
| `js/audience.js` | 觀眾評分頁：學號＋姓名登入、直立拖曳評分條 |
| `js/sound.js` | 頒獎音樂（交叉淡化無縫循環）與心跳聲 |
| `js/seal.js` | 信封蠟封的 SVG（小人圖案） |
| `audio/` | `award-music.mp3`（聖誕版 B）、`heartbeat.mp3`；`backup/calm-strings.mp3` 是舊的純弦樂版 |

資料庫：`state`（phase：idle / ready / voting / closed / awards，`current`，`award`）、`performers`、`votes/$pid/$uid`、
`voters/$uid`（`sid`、`name`、`ts`）、`sids/$sid`（= uid，一個學號只能被一支手機占用）、`admin`（只有管理者讀得到，用來判斷是不是管理者）。

**評分者登入**
- 學號英數 4～12 碼、自動轉大寫（`config.js` 的 `studentIdPattern` 與規則要一致）。沒有學生名單比對，任何格式正確的學號都能登入。
- 觀眾登出只放掉學號、保留匿名身分：同一支手機重新登入後評分還在，也不能多評。
- 控制台「移除」= 刪 `voters/$uid`、`sids/$sid` 和他所有評分；他的手機回到登入畫面並顯示「已被移出」。
- 有評分但已登出的人在控制台列為「（已登出）」，評分仍計入。

## 使用者已經定下的設計決定（改之前先確認）

**風格**
- 低彩度「絲絨布幕＋鎢絲燈」色調；不要綠色、不要 emoji、不要卡片式 UI。
- 觀眾評分頁整頁只用一個底色 `--velvet`（#201719），不要漸層、不要微光：iPhone Safari 會拿最底下固定元素的顏色染網址列，曾經出現一條黃色（使用者要求，2026-12-11）。
- 頁面不能跳瀏覽器的 confirm / alert / prompt：要確認的動作一律做成同一顆按鈕按兩次（第一次變成「再按一次…」，4 秒內再按才執行）。

**投影畫面**
- 進入方式：輸入投影密碼（使用者要求不用管理者帳號）。密碼由規則比對：寫入 `screens/$uid` 成功才算通過，通過的 uid 可以讀 `votes` 算名次。管理者 Google 帳號已登入也直接進。示範模式任何密碼都能進。
- 投影畫面永遠不顯示分數，也不顯示獎金（獎金只在主持人手機上）。
- 投影畫面與控制台（含頒獎信封、翻卡）的動畫不受「減少動態效果」設定影響；`css/style.css` 的 reduced-motion 規則只套用在觀眾頁 `.page-audience`。
- 上台準備時開燈；開始評分後關燈只留聚光燈。

**頒獎流程**
- 手機變成信封介面交給主持人。學唱獎 → 入圍獎（3 張）→ 第三名 → 第二名 → 第一名。
- **學唱獎**：每一組至少一個獎。沒進前六（入圍＋前三）的組別都拿學唱獎，照表演順序；獎項名稱用該組自己的標頭（`performers/*/award`，例如「耀眼星光獎」），大標題是「學唱獎」。進了入圍或前三就不用自己的標頭，直接是入圍獎／名次。`noRank: true` 的組別不參加排名、一定拿學唱獎。
  - 大螢幕上學唱獎的名字**揭曉後一直留著、累積到全部頒完**（使用者更正過：不要一次只顯示一組）。每組上方是自己的標頭，每列最多 4 組（7 組 → 4＋3），太寬整體縮字。得獎總覽超過 7 列時排成兩欄。
  - 投影與主持人手機都要等評分讀到才畫頒獎畫面（`votesReady`），否則重新整理時會先閃一下「大家都沒名次」的錯誤名單。
- 翻開得獎卡**立刻**顯示在大螢幕（`REVEAL_MS = 0`，原本是 3 秒倒數，使用者要求拿掉）。名字在卡上停約 2.5 秒後自動換下一張。
- 大螢幕一開始只有獎項名稱置中，得獎者出現時名稱往上移讓位。不顯示「？？？」。沒有彩帶。
- 過場一律要順、不能瞬間切換（使用者特別要求）：
  - 投影換畫面用 `swapView`：舊畫面留影子模糊淡出、新畫面稍後淡入。不要直接改 `view.innerHTML`。
  - 揭曉時標題不重播進場、聚光燈不變暗（只柔和亮一下 `swell`），名字從模糊浮上來。
  - 手機翻卡時只改卡片的 class，不要整個重畫（重畫會讓卡片直接變成已翻開）。換下一張時舊卡往上滑走、新卡從下升起；換獎項時畫面淡出淡入。
  - 投影頁在背景分頁時動畫不會跑，驗證時用 `document.getAnimations()` 暫停後設定 `currentTime` 逐格檢查。

**排版**
- 名字一律不換行，雙人組寫成「甲、乙」也要同一行，太寬就縮字（大螢幕與主持人得獎卡都是）。
- 入圍獎三位的排法：
  - 全單人排一列。
  - 有雙人組時上一下二，上排放跟另外兩組類型不同的那組：一單兩雙→單人在上；兩單一雙→雙人在上；三雙→第一位在上。

**音效**（只在投影電腦播放）
- 頒獎音樂：低調、帶一點聖誕感，鐘琴、豎琴、撥弦；無鋼琴主旋律、無鼓。
- 心跳聲在以下時機淡入，音樂降到三成：拆開第一個信封、按「開始頒發入圍獎／第三名／第二名／第一名」（大螢幕同時切到該獎項）、下一張卡準備好時。
- 名字一出來，心跳淡出、音樂升回。
- 音效由 ElevenLabs 生成（flow `hCZfwujw7ODIVXPgiSLE`）。

## 改完怎麼驗證

用 `?demo` 開控制台＋投影兩個分頁跑一次流程。頒獎可以直接改 localStorage 的 `karaoke-demo-db` 塞測試資料，再對 `BroadcastChannel('karaoke-demo-db')` 發訊息讓頁面重讀。
音效狀態可在投影頁用 `(await import('/js/sound.js')).soundDebug()` 查看（要先在頁面上點一下解鎖聲音）。
