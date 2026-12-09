// ======================================================
//  活動設定：部署前只需要改這個檔案
// ======================================================
export const CONFIG = {
  eventTitle: '115年學科所聖誕晚會',
  eventSubtitle: 'K歌大賽',

  // Firebase 設定（見 README 第 1 步）。
  // 保持 null = 「示範模式」：資料只存在這台電腦的瀏覽器，
  // 同一個瀏覽器開多個分頁就能互相同步，用來試玩與排練。
  firebase: null,
  /*
  firebase: {
    apiKey: '貼上你的 apiKey',
    authDomain: '你的專案.firebaseapp.com',
    databaseURL: 'https://你的專案-default-rtdb.asia-southeast1.firebasedatabase.app',
    projectId: '你的專案',
    appId: '貼上你的 appId',
  },
  */

  // 觀眾登入方式：
  //  'google'    = 用 Google 帳號登入，每個帳號對每位表演者只能評一次（建議，比較難灌票）
  //  'anonymous' = 不用登入，直接評分（方便，但清除瀏覽器資料就能再評一次）
  voterLogin: 'google',

  // 評分項目。key 不要改（資料庫規則有檢查），文字和權重可以改，權重加總要是 100。
  criteria: [
    { key: 'interp',  label: '歌曲對於學習的詮釋', desc: '歌曲內容與學習主題的契合度', weight: 20, min: 1, max: 100 },
    { key: 'singing', label: '歌唱表現',           desc: '音準、節奏及整體聽覺效果',   weight: 80, min: 1, max: 100 },
  ],

  // 獎項：依照陣列順序揭曉（先入圍獎，最後第一名）。ranks 是名次。
  awards: [
    { title: '入圍獎', ranks: [4, 5, 6], prize: '各 500 元獎金＋獎狀' },
    { title: '第三名', ranks: [3],       prize: '1,000 元獎金＋獎狀' },
    { title: '第二名', ranks: [2],       prize: '1,500 元獎金＋獎狀' },
    { title: '第一名', ranks: [1],       prize: '2,500 元獎金＋獎狀' },
  ],
};
