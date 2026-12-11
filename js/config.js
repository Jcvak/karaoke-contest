// ======================================================
//  活動設定：部署前只需要改這個檔案
// ======================================================
export const CONFIG = {
  eventTitle: '115年學科所聖誕晚會',
  eventSubtitle: 'K歌大賽',

  // Firebase 設定（專案 karaoke-contest-63587）。這些值本來就會出現在網頁裡，公開沒關係，資料靠資料庫規則保護。
  firebase: {
    apiKey: 'AIzaSyDfPF_4xEkj5CbbxpbafThDQ5RJ0b1yumk',
    authDomain: 'karaoke-contest-63587.firebaseapp.com',
    databaseURL: 'https://karaoke-contest-63587-default-rtdb.asia-southeast1.firebasedatabase.app',
    projectId: 'karaoke-contest-63587',
    appId: '1:915225268467:web:ebc7f6e6c271dbbd8d6786',
  },
  // 想改回示範模式（不連 Firebase、只在這台電腦試玩），把上面整段換成 firebase: null,

  // 觀眾登入：輸入學號＋姓名（背後用 Firebase 匿名登入）。
  // 一個學號同時只能在一支手機登入；每支手機對每位表演者只能評一次。
  // 控制台「評分者」可以看到所有登入的人，也可以把人移除（連同他的評分）。
  // 學號格式：英文字母和數字 4～12 碼（資料庫規則也有同樣的檢查）。
  studentIdPattern: /^[A-Z0-9]{4,12}$/,

  // 評分項目。key 不要改（資料庫規則有檢查），文字和權重可以改，權重加總要是 100。
  criteria: [
    { key: 'interp',  label: '歌曲對於學習的詮釋', desc: '歌曲內容與學習主題的契合度', weight: 20, min: 1, max: 100 },
    { key: 'singing', label: '歌唱表現',           desc: '音準、節奏及整體聽覺效果',   weight: 80, min: 1, max: 100 },
  ],

  // 獎項：依照陣列順序揭曉（先學唱獎、入圍獎，最後第一名）。ranks 是名次。
  // rest: true 的獎項頒給「沒拿到其他獎項」的每一組（包含不參加排名的），照表演順序；
  //   每一組在這個獎項用自己的標頭（表演者資料的 award 欄位，例如「耀眼星光獎」），
  // prize 是主持人手機上獎項名稱下方的小字，留空就不顯示；大螢幕不顯示獎金。
  awards: [
    { title: '學唱獎', rest: true, ranks: [], prize: '' },
    { title: '入圍獎', ranks: [4, 5, 6], prize: '各 500 元獎金＋獎狀' },
    { title: '第三名', ranks: [3],       prize: '1,000 元獎金＋獎狀' },
    { title: '第二名', ranks: [2],       prize: '1,500 元獎金＋獎狀' },
    { title: '第一名', ranks: [1],       prize: '2,500 元獎金＋獎狀' },
  ],
};
