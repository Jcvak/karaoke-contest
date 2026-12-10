import { CONFIG } from './config.js';
import { createStore } from './store.js';
import { esc, errorText, toast, confirmTap } from './util.js';

// LINE 內建瀏覽器擋 Google 登入：自動改用外部瀏覽器開啟
(() => {
  if (/\bLine\//i.test(navigator.userAgent) && !/openExternalBrowser=1/.test(location.search)) {
    const u = new URL(location.href);
    u.searchParams.set('openExternalBrowser', '1');
    location.replace(u.toString());
  }
})();
const IN_APP = /FBAN|FBAV|Instagram|Line\/|MicroMessenger/i.test(navigator.userAgent);

const $ = (id) => document.getElementById(id);
const stage = $('stage'), panel = $('panel'), msg = $('msg');
const C = CONFIG.criteria;

let store;
try {
  store = await createStore();
} catch (e) {
  msg.innerHTML = `<h2>系統載入失敗</h2><p class="muted">${esc(errorText(e))}</p>`;
  throw e;
}

let user = null, authReady = false;
let state = { phase: 'idle' }, performers = {};
let myVote = null, voteUnsub = null, voteKey = '';
const drafts = {};          // pid -> { interp, singing }
let status = { text: '', err: false };
let busy = false, panelPid = null, lastMsg = '';

if (store.mode === 'demo') {
  $('banner').innerHTML = '<div class="banner demo">示範模式：資料只在這台電腦的瀏覽器分頁之間同步</div>';
  document.body.classList.add('has-banner');
}
// Firebase 一開頁一定先回報「未連線」，馬上又連上；斷線超過 3 秒才顯示提示，
// 不然每次開頁都會閃一下紅條（手機 Safari 還會拿它把狀態列染成紅色）。
let offlineTimer = null;
const setOffline = (off) => {
  $('banner').innerHTML = off ? '<div class="banner">連線中斷，正在重新連線…</div>' : '';
  document.body.classList.toggle('has-banner', off);
};
store.onConnected((ok) => {
  if (store.mode === 'demo') return;
  clearTimeout(offlineTimer);
  if (ok) setOffline(false);
  else offlineTimer = setTimeout(() => setOffline(true), 3000);
});

store.onAuth((u) => { user = u; authReady = true; resubVote(); render(); });
store.on('state', (s) => {
  const prev = state.current;
  state = s || { phase: 'idle' };
  if (prev !== state.current) status = { text: '', err: false };
  resubVote(); render();
});
store.on('performers', (p) => { performers = p || {}; render(); });

function resubVote() {
  const key = user && state.current ? `${state.current}/${user.uid}` : '';
  if (key === voteKey) return;
  voteKey = key;
  if (voteUnsub) voteUnsub();
  voteUnsub = null; myVote = null;
  if (key) voteUnsub = store.on(`votes/${key}`, (v) => { myVote = v; render(); }, () => {});
}

// ---------------- render ----------------
function render() {
  if (!authReady) return;
  const p = performers[state.current];
  const phase = !user ? 'login'
    : state.phase === 'awards' ? 'awards'
    : ['ready', 'voting', 'closed'].includes(state.phase) && p ? state.phase
    : 'idle';
  stage.dataset.phase = phase;

  $('me').textContent = user?.name || '';
  $('logout').hidden = !user;
  if (p) {
    const nameEl = $('perf-name');
    nameEl.textContent = p.name;
    // 字數給 CSS 算縮字用：全形字算 1，半形英數算 0.6
    nameEl.style.setProperty('--chars', [...(p.name || ' ')].reduce((n, ch) => n + (/[\x20-\x7e]/.test(ch) ? 0.6 : 1), 0));
    $('perf-song').textContent = p.song ? `《${p.song}》` : '';
  }

  if (phase === 'voting') {
    if (panelPid !== state.current) buildPanel();
    fillFromSavedVote();
    syncVoteUI();
  }
  setMsg(msgFor(phase));
}

function msgFor(phase) {
  if (phase === 'login') {
    const google = CONFIG.voterLogin === 'google';
    return `      <h1>${esc(CONFIG.eventTitle)}</h1>
      <p class="sub">${esc(CONFIG.eventSubtitle)}</p>
      ${IN_APP ? `<div class="warn">你正在 App 內建的瀏覽器裡，Google 登入可能會失敗。請點右上角選單，選「用瀏覽器開啟」（Safari 或 Chrome）。</div>` : ''}
      <button class="btn btn-primary btn-lg" data-act="login">${google ? '使用 Google 帳號登入' : '開始評分'}</button>
      ${google ? '<p class="hint">登入只用來確認每人對每位表演者只評一次，不會公開你的帳號。</p>' : ''}`;
  }
  if (phase === 'idle') return `<h2>等待下一位表演者</h2><p class="muted">表演者上台時畫面會自動切換</p>`;
  if (phase === 'awards') return `<h2>頒獎典禮進行中</h2><p class="muted">請看大螢幕</p>`;
  if (phase === 'closed') {
    const mine = myVote
      ? `<div class="scores">${C.map((c) => `<div><b>${myVote[c.key]}</b><span>${esc(c.label)}</span></div>`).join('')}</div>`
      : '<p class="muted">你這一輪沒有評分</p>';
    return `<h2>本輪評分已截止</h2>${myVote ? '<p class="muted">你的評分</p>' : ''}${mine}`;
  }
  return '';
}

function setMsg(html) {
  msg.classList.toggle('show', !!html);
  if (html !== lastMsg) {
    // 隱藏時延後清空，讓淡出動畫跑完
    if (html) msg.innerHTML = html;
    else setTimeout(() => { if (!lastMsg) msg.innerHTML = ''; }, 500);
    lastMsg = html;
  }
}

function getDraft() {
  const pid = state.current;
  if (!drafts[pid]) {
    drafts[pid] = {};
    for (const c of C) drafts[pid][c.key] = myVote ? myVote[c.key] : null;
  }
  return drafts[pid];
}

function buildPanel() {
  panelPid = state.current;
  panel.innerHTML = `
    <div class="bars">${C.map((c) => `
      <div class="bar-col" data-crit="${c.key}">
        <div class="bar-val">—</div>
        <div class="bar" role="slider" tabindex="0" data-crit="${c.key}" aria-label="${esc(c.label)}"
          aria-valuemin="${c.min}" aria-valuemax="${c.max}">
          <div class="bar-fill"></div>
          <div class="bar-grip">按住<br>上下拖曳</div>
        </div>
        <div class="bar-label">${esc(c.label)}<small>${esc(c.desc)}</small><small>占總分 ${c.weight}%</small></div>
      </div>`).join('')}
    </div>
    <button class="btn btn-primary btn-lg btn-block" id="submit" data-act="submit">送出評分</button>
    <p class="status" id="status"></p>`;
  C.forEach((c) => paintBar(c.key));
}

// 已送出的分數晚一步載入時，填回還沒動過的評分條
function fillFromSavedVote() {
  const d = getDraft();
  if (myVote && C.every((c) => d[c.key] == null)) {
    for (const c of C) d[c.key] = myVote[c.key];
    C.forEach((c) => paintBar(c.key));
  }
}

function paintBar(key) {
  const c = C.find((x) => x.key === key);
  const v = getDraft()[key];
  const col = panel.querySelector(`.bar-col[data-crit="${key}"]`);
  if (!col) return;
  col.classList.toggle('unset', v == null);
  col.querySelector('.bar-val').textContent = v ?? '—';
  col.querySelector('.bar-fill').style.height = v == null ? '0' : `${((v - c.min) / (c.max - c.min)) * 100}%`;
  const bar = col.querySelector('.bar');
  if (v != null) bar.setAttribute('aria-valuenow', v); else bar.removeAttribute('aria-valuenow');
}

function syncVoteUI() {
  const btn = $('submit');
  if (!btn) return;
  const d = getDraft();
  const complete = C.every((c) => d[c.key] != null);
  const same = myVote && C.every((c) => myVote[c.key] === d[c.key]);
  btn.disabled = !complete || busy || same;
  btn.textContent = busy ? '送出中…' : same ? '✓ 已送出' : myVote ? '更新評分' : '送出評分';
  const st = $('status');
  st.className = 'status' + (status.err ? ' err' : '');
  st.textContent = status.text || (same ? '截止前都可以再修改' : '');
}

function setScore(key, val) {
  const c = C.find((x) => x.key === key);
  const v = Math.max(c.min, Math.min(c.max, Math.round(val)));
  const d = getDraft();
  if (d[key] === v) return;
  d[key] = v;
  if (status.text) status = { text: '', err: false };
  paintBar(key);
  syncVoteUI();
}

// ---------------- 拖曳評分條 ----------------
let dragging = null;
function setFromPointer(bar, y) {
  const c = C.find((x) => x.key === bar.dataset.crit);
  const r = bar.getBoundingClientRect();
  const k = Math.max(0, Math.min(1, 1 - (y - r.top) / r.height));
  setScore(c.key, c.min + k * (c.max - c.min));
}
panel.addEventListener('pointerdown', (e) => {
  const bar = e.target.closest('.bar');
  if (!bar) return;
  e.preventDefault();
  dragging = bar;
  bar.setPointerCapture?.(e.pointerId);
  setFromPointer(bar, e.clientY);
});
panel.addEventListener('pointermove', (e) => { if (dragging) setFromPointer(dragging, e.clientY); });
const endDrag = () => { dragging = null; };
panel.addEventListener('pointerup', endDrag);
panel.addEventListener('pointercancel', endDrag);
panel.addEventListener('keydown', (e) => {
  const bar = e.target.closest('.bar');
  if (!bar) return;
  const step = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
  if (!step) return;
  e.preventDefault();
  const k = bar.dataset.crit;
  setScore(k, (getDraft()[k] ?? 60) + step);
});

// ---------------- 按鈕 ----------------
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  try {
    if (act === 'login') {
      b.disabled = true;
      await (CONFIG.voterLogin === 'google' ? store.signInGoogle() : store.signInAnon());
    } else if (act === 'logout') {
      if (confirmTap(b, '再按一次登出')) await store.signOut();
    } else if (act === 'submit') {
      await submitVote();
    }
  } catch (err) {
    b.disabled = false;
    toast(errorText(err), 4000);
  }
});

async function submitVote() {
  const d = getDraft();
  const pid = state.current;
  busy = true; syncVoteUI();
  try {
    const v = { ts: store.now() };
    for (const c of C) v[c.key] = d[c.key];
    await store.set(`votes/${pid}/${user.uid}`, v);
    status = { text: '', err: false };
  } catch (err) {
    status = { text: '送出失敗：' + errorText(err), err: true };
  }
  busy = false;
  syncVoteUI();
}
