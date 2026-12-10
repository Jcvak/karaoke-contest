import { CONFIG } from './config.js';
import { createStore } from './store.js';
import { esc, errorText, toast, confirmTap } from './util.js';


const $ = (id) => document.getElementById(id);
// 觀眾頁不會用到管理者，權限錯誤不要說「不是管理者」
const isDenied = (e) => /PERMISSION_DENIED|permission/i.test(String(e?.code || e?.message || e));
const audErr = (e) => (isDenied(e) ? '沒有權限（可能評分已截止，或登入資料已被移除，請重新整理）' : errorText(e));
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
// 評分者資料（學號＋姓名）存在 voters/$uid；沒有這筆就要先填學號姓名
let profile = null, profileReady = false, profileUnsub = null, profileUid = '';
let removed = false;        // 被控制台移除（不是自己登出）時顯示提示
let selfLogout = false;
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

store.onAuth((u) => { user = u; authReady = true; resubProfile(); resubVote(); render(); });

function resubProfile() {
  const uid = user?.uid || '';
  if (uid === profileUid) return;
  profileUid = uid;
  if (profileUnsub) profileUnsub();
  profileUnsub = null; profile = null; profileReady = !uid;
  if (!uid) return;
  profileUnsub = store.on(`voters/${uid}`, (v) => {
    if (profile && !v && !selfLogout) removed = true;
    if (v) { removed = false; selfLogout = false; }
    profile = v; profileReady = true; render();
  }, () => { profile = null; profileReady = true; render(); });
}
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
  if (!authReady || (user && !profileReady)) return;
  const p = performers[state.current];
  const phase = !user || !profile ? 'login'
    : state.phase === 'awards' ? 'awards'
    : ['ready', 'voting', 'closed'].includes(state.phase) && p ? state.phase
    : 'idle';
  stage.dataset.phase = phase;

  $('me').textContent = profile ? `${profile.sid} ${profile.name}` : '';
  $('logout').hidden = !profile;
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
    return `      <h1>${esc(CONFIG.eventTitle)}</h1>
      <p class="sub">${esc(CONFIG.eventSubtitle)}</p>
      ${removed ? '<div class="warn">你已被移出評分名單，評分也一併刪除。如有疑問請找工作人員。</div>' : ''}
      <form class="login-form" id="login-form" novalidate>
        <input class="input" id="login-sid" placeholder="學號" maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="next">
        <input class="input" id="login-name" placeholder="姓名" maxlength="20" autocomplete="name" enterkeyhint="go">
        <button class="btn btn-primary btn-lg btn-block" type="submit" id="login-btn">開始評分</button>
        <p class="status err" id="login-err"></p>
      </form>
      <p class="hint">學號只用來確認每人對每位表演者只評一次。</p>`;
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
    if (act === 'logout') {
      if (!confirmTap(b, '再按一次登出')) return;
      // 只放掉學號，手機本身的匿名身分留著：同一支手機重新登入後，已送出的評分還在、也不能多評一次
      selfLogout = true;
      await store.update('', { [`sids/${profile.sid}`]: null, [`voters/${user.uid}`]: null });
    } else if (act === 'submit') {
      await submitVote();
    }
  } catch (err) {
    b.disabled = false;
    toast(audErr(err), 4000);
  }
});

// ---------------- 學號＋姓名登入 ----------------
document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'login-form') return;
  e.preventDefault();
  const sid = $('login-sid').value.trim().toUpperCase();
  const name = $('login-name').value.trim().replace(/\s+/g, ' ');
  const err = $('login-err'), btn = $('login-btn');
  err.textContent = '';
  if (!CONFIG.studentIdPattern.test(sid)) { err.textContent = '學號格式不對（英文字母和數字 4～12 碼）'; $('login-sid').focus(); return; }
  if (!name) { err.textContent = '請輸入姓名'; $('login-name').focus(); return; }
  btn.disabled = true; btn.textContent = '登入中…';
  try {
    if (!store.uid()) await store.signInAnon();
    const uid = store.uid();
    const owner = await store.get(`sids/${sid}`);
    if (owner && owner !== uid) throw new Error('SID_TAKEN');
    await store.update('', { [`sids/${sid}`]: uid, [`voters/${uid}`]: { sid, name: name.slice(0, 20), ts: store.now() } });
  } catch (x) {
    const taken = String(x?.message) === 'SID_TAKEN';
    err.textContent = taken ? '這個學號已經在另一支手機登入。請用原本的手機，或請工作人員在控制台把它移除後再登入。'
      : /admin-restricted|operation-not-allowed/i.test(String(x?.code || x?.message)) ? '系統尚未開放登入，請通知工作人員（Firebase 匿名登入未啟用）'
      : isDenied(x) ? '登入失敗：系統權限設定尚未完成，請通知工作人員'
      : '登入失敗：' + errorText(x);
    btn.disabled = false; btn.textContent = '開始評分';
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
    status = { text: '送出失敗：' + audErr(err), err: true };
  }
  busy = false;
  syncVoteUI();
}
