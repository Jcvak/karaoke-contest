import { CONFIG } from './config.js';
import { createStore } from './store.js';
import { preloadSound, unlockSound, setSoundScene, soundReady, onSoundState } from './sound.js';
import { esc, sortedPerformers, summarize, awardList, awardRows, winnerTitle, audienceUrl, errorText, AWARD_START, REVEAL_MS } from './util.js';

const $ = (id) => document.getElementById(id);
const view = $('view');
const overlay = $('overlay');
const spot = $('spot');
const A = CONFIG.awards;
const AUD = audienceUrl();

startSnow();

// 音效：瀏覽器要有人點過畫面才能出聲。頒獎時如果還沒開，右下角提示
const soundHint = $('sound-hint');
const syncHint = () => { soundHint.hidden = !(state.phase === 'awards' && !soundReady()); };
onSoundState(syncHint);
addEventListener('pointerdown', () => unlockSound(), { capture: true });
addEventListener('keydown', () => unlockSound(), { capture: true });

// 全螢幕
const toggleFs = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.());
$('fs').onclick = toggleFs;
document.addEventListener('keydown', (e) => { if ((e.key === 'f' || e.key === 'F') && !e.target.closest?.('input')) toggleFs(); });
document.addEventListener('fullscreenchange', () => { $('fs').hidden = !!document.fullscreenElement; });

let store;
try { store = await createStore(); } catch (e) { overlay.innerHTML = `<div class="box"><h2>載入失敗</h2><p>${esc(errorText(e))}</p></div>`; throw e; }

let state = { phase: 'idle' }, performers = {}, votes = {};
let subscribed = false, viewKey = '';

// 進入投影畫面：管理者帳號直接進；其他人輸入投影密碼。
// 密碼只寫在 Firebase 資料庫規則裡（不在公開的程式碼）：寫入 screens/$uid 時規則比對密碼，
// 寫得進去就代表密碼正確，之後這台電腦就能讀評分來算名次。
store.onAuth(async (u) => {
  if (subscribed) return;
  if (u?.isAdmin || (u && await store.get(`screens/${u.uid}`).catch(() => null))) return enter();
  showGate();
});

function enter() {
  overlay.hidden = true;
  if (subscribed) return;
  subscribed = true;
  preloadSound();
  store.on('state', (s) => { state = s || { phase: 'idle' }; render(); });
  store.on('performers', (p) => { performers = p || {}; render(); });
  // 票數只在頒獎時用來算名次（重新整理頁面時票數可能比狀態晚到，要補畫一次）
  store.on('votes', (v) => { votes = v || {}; if (state.phase === 'awards') render(); });
}

function showGate() {
  if (subscribed || (!overlay.hidden && $('screen-gate'))) return;
  overlay.hidden = false;
  overlay.innerHTML = `<div class="box">
    <h2>投影畫面</h2>
    <form class="login-form" id="screen-gate" novalidate>
      <input class="input" id="screen-pw" type="password" inputmode="numeric" placeholder="輸入密碼" autocomplete="off">
      <button class="btn btn-primary btn-lg btn-block" type="submit" id="screen-go">進入</button>
      <p class="status err" id="screen-err"></p>
    </form>
  </div>`;
  $('screen-pw').focus();
  $('screen-gate').onsubmit = async (e) => {
    e.preventDefault();
    const pw = $('screen-pw').value.trim(), err = $('screen-err'), btn = $('screen-go');
    err.textContent = '';
    if (!pw) { $('screen-pw').focus(); return; }
    btn.disabled = true; btn.textContent = '確認中…';
    try {
      if (!store.uid()) await store.signInAnon();
      // 正式模式由資料庫規則比對密碼；示範模式沒有規則，任何密碼都能進
      await store.set(`screens/${store.uid()}`, { pw, ts: store.now() });
      enter();
    } catch (x) {
      err.textContent = /PERMISSION_DENIED|permission/i.test(String(x?.code || x?.message)) ? '密碼錯誤' : errorText(x);
      btn.disabled = false; btn.textContent = '進入';
      $('screen-pw').select();
    }
  };
}

function qr(text) {
  if (!window.qrcode) return '';
  const q = window.qrcode(0, 'M');
  q.addData(text);
  q.make();
  return q.createSvgTag({ cellSize: 8, margin: 1, scalable: true });
}

const list = () => sortedPerformers(performers);

// 聚光燈：換畫面時重新「開燈」
function light(mode) {
  const wasLit = document.body.classList.contains('lit');
  document.body.classList.toggle('lit', mode === 'on');
  document.body.classList.toggle('dim', mode === 'dim');
  // 從暗處開燈時才有「開燈閃爍」；已經亮著就維持，不再閃
  if (mode === 'on' && !wasLit) { spot.classList.remove('on', 'swell'); void spot.offsetWidth; spot.classList.add('on'); }
}
// 揭曉時聚光燈柔和地亮一下（不會先變暗）
function swell() {
  spot.classList.remove('on', 'swell'); void spot.offsetWidth; spot.classList.add('swell');
}

// 換畫面：舊畫面留一個「影子」淡出，新畫面稍後淡入，不會瞬間切換
function swapView(html) {
  if (view.childElementCount) {
    const ghost = view.cloneNode(true);
    ghost.removeAttribute('id');
    ghost.classList.add('stage-ghost');
    ghost.setAttribute('aria-hidden', 'true');
    view.after(ghost);
    setTimeout(() => ghost.remove(), 900);
  }
  view.innerHTML = html;
  view.firstElementChild?.classList.add('view-in');
}

// 主持人翻牌後，大螢幕自己也倒數（不必等手機回報，兩邊同時揭曉）
let localReveal = { key: '', done: false, timer: null };
function effectiveAward() {
  const a = { ...AWARD_START, ...(state.award || {}) };
  const k = `${a.env}|${a.shown}`;
  if (a.revealing && localReveal.key !== k) {
    clearTimeout(localReveal.timer);
    localReveal = REVEAL_MS > 0
      ? { key: k, done: false, timer: setTimeout(() => { localReveal.done = true; render(); }, REVEAL_MS) }
      : { key: k, done: true, timer: null }; // 不倒數：翻開當下就顯示
  }
  const boost = a.revealing && localReveal.key === k && localReveal.done ? 1 : 0;
  // justRevealed：名字剛出來、主持人手機還沒換到下一張卡
  return { ...a, shown: a.shown + boost, revealing: a.revealing && !boost, justRevealed: !!boost };
}

function render() {
  const ph = state.phase || 'idle';
  const p = performers[state.current];
  const onStage = ['ready', 'voting', 'closed'].includes(ph) && p;
  // 上台還沒開始評分時開場燈，開始後關燈只留聚光燈
  document.body.classList.toggle('house', !!onStage && ph === 'ready');

  let key, a, env = -1;
  if (ph === 'awards') {
    a = effectiveAward();
    // 第一個信封還沒拆時顯示「頒獎典禮」；之後主持人按「開始頒發下一個獎項」就直接換到那個獎項
    if (a.summary) key = ['aw-sum'];
    else if (a.opened || a.env > 0) env = a.env;
    else key = ['aw-title'];
    if (env >= 0) key = ['aw', env];
  } else if (onStage) key = ['stage', state.current, p.name, p.song];
  else key = ['idle'];

  // 頒獎音樂。等待揭曉時加上心跳聲：
  //  拆開第一個信封、按下「開始頒發下一個獎項」、或下一張卡準備好要翻時開始；
  //  名字一出來就停，直到主持人手機換到下一張卡
  const data = ph === 'awards' ? awardList(summarize(list(), votes)) : null;
  if (ph === 'awards' && key[0] !== 'aw-title') key.push(data.map((d) => d.winners.map((w) => w.id + w.name + w.song + (w.award || ''))));
  let waiting = false;
  if (ph === 'awards' && !a.summary && (a.opened || a.env > 0)) {
    const total = data[a.env]?.winners.length || 0;
    waiting = a.shown < total && !a.justRevealed;
  }
  // 參加獎一次只顯示一組：等待時是獎項名稱，揭曉後換成那一組的標頭和名字
  let restIdx = -1;
  if (env >= 0 && data[env]?.rest) {
    const shown = a.opened ? Math.min(a.shown, data[env].winners.length) : 0;
    restIdx = waiting || !shown ? -1 : shown - 1;
    key.push(restIdx);
  }
  setSoundScene(ph !== 'awards' ? 'off' : waiting ? 'heart' : 'music');
  syncHint();

  key = JSON.stringify(key);
  const fresh = key !== viewKey;
  viewKey = key;
  if (ph === 'awards') {
    if (env >= 0 && data[env].rest) {
      if (fresh) buildRest(data[env], restIdx);
      view.querySelector('.sc-awards')?.classList.toggle('suspense', waiting);
    } else if (env >= 0) {
      const shown = a.opened ? a.shown : 0;
      if (fresh) buildAward(data[env]);
      updateSlots(data[env], shown, waiting, !fresh);
    } else if (fresh) {
      if (a.summary) renderSummary(data);
      else renderAwardTitle();
    }
  } else if (fresh) {
    if (onStage) renderPerformer(p);
    else renderIdle();
  }
}

function renderIdle() {
  light('dim');
  swapView(`<div class="sc-idle">
    <div class="qr-box">${qr(AUD)}</div>
    <div class="qr-cap">掃描 QR Code 加入評分</div>
    <div class="qr-url">${esc(AUD)}</div>
  </div>`);
}

function renderPerformer(p) {
  light('on');
  swapView(`<div>
    <h1 class="sc-name">${esc(p.name)}</h1>
    ${p.song ? `<div class="sc-song">《${esc(p.song)}》</div>` : ''}
  </div>`);
}

function renderAwardTitle() {
  light('on');
  swapView(`<div class="sc-awards"><div class="aw-title">頒獎典禮</div></div>`);
}

function renderSummary(data) {
  light('on');
  const rows = [...data].reverse().flatMap((d) => d.winners.map((w) => ({ d, w })));
  // 人多（加上參加獎）時排成兩欄，從左欄往下讀
  const cols = rows.length > 7 ? 2 : 1;
  const perCol = Math.ceil(rows.length / cols);
  const step = rows.length > 7 ? 0.1 : 0.18;
  swapView(`<div class="sc-awards"><div class="aw-title" style="font-size:clamp(36px,4.4vw,90px)">恭喜所有得獎者</div>
    <div class="aw-summary ${cols > 1 ? 'cols' : ''}" style="--rows:${perCol}">${rows.map(({ d, w }, i) => `<div class="row" style="animation-delay:${0.3 + i * step}s">
      <span class="lv">${esc(winnerTitle(d, w))}</span><span class="nm">${esc(w.name)}</span></div>`).join('')}</div></div>`);
}

// 參加獎：i < 0 是等待揭曉（獎項名稱置中），否則顯示第 i 組的標頭和名字
function buildRest(d, i) {
  light('on');
  if (i < 0 || !d.winners[i]) {
    awardOnScreen = null;
    swapView(`<div class="sc-awards"><div class="aw-title">${esc(d.title)}</div><div class="aw-prize">${esc(d.prize)}</div></div>`);
    return;
  }
  const w = d.winners[i];
  awardOnScreen = { winners: [w] };
  swapView(`<div class="sc-awards aw-rest"><div class="aw-prize">${esc(d.prize)}</div><div class="aw-title">${esc(w.award)}</div>
    <div class="aw-names single on"><div class="aw-row on"><div class="aw-slot on"><div class="aw-name reveal">${nameHtml(w)}</div></div></div></div></div>`);
  fitAwardNames();
  swell();
}

// 一個獎項的畫面：一開始只有獎項名稱置中；每揭曉一位，名稱往上挪，讓出位置給得獎者
// 得獎者的位置一開始就排好（入圍獎三位的上一下二），揭曉時名字出現在自己的位置
let awardOnScreen = null;
const nameHtml = (w) => `<div class="nm">${esc(w.name)}</div>${w.song ? `<div class="sg">《${esc(w.song)}》</div>` : ''}`;
const rowsHtml = (d, fill) => awardRows(d.winners).map((r) => `<div class="aw-row">${r
  .map((i) => `<div class="aw-slot" data-i="${i}">${fill ? `<div class="aw-name">${nameHtml(d.winners[i])}</div>` : ''}</div>`)
  .join('')}</div>`).join('');

function buildAward(d) {
  light('on');
  const single = d.winners.length === 1;
  awardOnScreen = d;
  swapView(`<div class="sc-awards">
    <div class="aw-title">${esc(d.title)}</div><div class="aw-prize">${esc(d.prize)}</div>
    ${d.winners.length ? `<div class="aw-names ${single ? 'single' : ''}">${rowsHtml(d, false)}</div>` : '<div class="aw-empty">從缺</div>'}
  </div>`);
  fitAwardNames();
}

// 名字一律不換行。先把這個獎項的所有名字排好量寬度，最寬的那一列放不下就整體縮小字，
// 這樣揭曉過程中字的大小不會變來變去
function fitAwardNames() {
  const names = view.querySelector('.aw-names');
  if (!names || !awardOnScreen) return;
  names.style.setProperty('--nm-scale', 1);
  const m = document.createElement('div');
  m.className = 'aw-measure';
  m.innerHTML = rowsHtml(awardOnScreen, true);
  names.appendChild(m);
  const widest = Math.max(...[...m.children].map((r) => r.scrollWidth));
  m.remove();
  const maxW = innerWidth * 0.9;
  names.style.setProperty('--nm-scale', widest > maxW ? (maxW / widest).toFixed(3) : 1);
}
addEventListener('resize', fitAwardNames);
document.fonts?.ready.then(fitAwardNames);

function syncRows(names) {
  names.querySelectorAll('.aw-slot').forEach((s) => s.classList.toggle('on', !!s.firstElementChild));
  names.querySelectorAll('.aw-row').forEach((r) => r.classList.toggle('on', !!r.querySelector('.aw-slot.on')));
  names.classList.toggle('on', !!names.querySelector('.aw-row.on'));
}

function updateSlots(d, shown, revealing, animate) {
  const box = view.querySelector('.sc-awards');
  const names = view.querySelector('.aw-names');
  if (!box || !names) return;
  // 倒數中：獎項名稱隨心跳微微發光
  box.classList.toggle('suspense', revealing);
  const have = names.querySelectorAll('.aw-name').length;
  const want = Math.min(shown, d.winners.length);
  if (have === want) return;
  if (have > want) {
    names.querySelectorAll('.aw-slot').forEach((s) => { s.innerHTML = ''; });
    syncRows(names);
    return updateSlots(d, shown, revealing, false);
  }

  // FLIP：記下原本位置 → 加入名字 → 從原位置平滑移到新位置
  const movers = [...box.children].filter((el) => el !== names).concat([...names.querySelectorAll('.aw-name')]);
  const before = new Map(movers.map((el) => [el, el.getBoundingClientRect()]));
  for (let i = have; i < want; i++) {
    const el = document.createElement('div');
    el.className = 'aw-name' + (animate ? ' reveal' : '');
    el.innerHTML = nameHtml(d.winners[i]);
    names.querySelector(`.aw-slot[data-i="${i}"]`)?.appendChild(el);
  }
  syncRows(names);
  if (!animate) return;
  swell();
  for (const el of movers) {
    const a = before.get(el), b = el.getBoundingClientRect();
    const dx = a.left - b.left, dy = a.top - b.top;
    if (!dx && !dy) continue;
    el.style.transition = 'none';
    el.style.transform = `translate(${dx}px, ${dy}px)`;
    void el.offsetWidth;
    el.style.transition = 'transform 1s cubic-bezier(0.3, 0, 0.2, 1)';
    el.style.transform = '';
  }
}

// ---------------- 特效 ----------------
function startSnow() {
  const cv = $('snow'), ctx = cv.getContext('2d');
  let W, H, flakes;
  const resize = () => {
    W = cv.width = innerWidth; H = cv.height = innerHeight;
    flakes = Array.from({ length: Math.round(W / 16) }, () => ({ x: Math.random() * W, y: Math.random() * H, r: Math.random() * 2 + 0.5, s: Math.random() * 0.5 + 0.2, d: Math.random() * Math.PI * 2 }));
  };
  resize(); addEventListener('resize', resize);
  const tick = () => {
    ctx.clearRect(0, 0, W, H);
    const lit = document.body.classList.contains('lit');
    for (const f of flakes) {
      f.y += f.s; f.d += 0.01; f.x += Math.sin(f.d) * 0.3;
      if (f.y > H + 5) { f.y = -5; f.x = Math.random() * W; }
      // 落在聚光燈裡的雪花比較亮
      const inBeam = lit && Math.abs(f.x - W / 2) < (f.y + H * 0.14) * 0.36;
      ctx.fillStyle = inBeam ? 'rgba(239,228,210,0.7)' : 'rgba(183,196,202,0.22)';
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
    }
    requestAnimationFrame(tick);
  };
  tick();
}
