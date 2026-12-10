import { CONFIG } from './config.js';
import { createStore } from './store.js';
import { SEAL_SVG } from './seal.js';
import { esc, sortedPerformers, summarize, ranking, awardList, fmt, PHASE_LABEL, audienceUrl, toast, errorText, AWARD_START, REVEAL_MS, confirmTap, restoreArmed, fitLine, winnerTitle } from './util.js';

const $ = (id) => document.getElementById(id);
const C = CONFIG.criteria;
const A = CONFIG.awards;

const store = await createStore();
let user = null, subscribed = false;
let state = { phase: 'idle' }, performers = {}, votes = {}, voters = {};
let voterFilter = '';       // 評分者名單的搜尋字
let editing = null;          // 編輯名單時的暫存陣列
let showPanel = false;       // 頒獎中暫時切回一般控制台

if (store.mode === 'demo') $('banner').innerHTML = '<div class="banner demo">示範模式：資料只在這台電腦的瀏覽器分頁之間同步</div>';
store.onConnected((ok) => {
  if (store.mode !== 'demo') $('banner').innerHTML = ok ? '' : '<div class="banner">連線中斷，正在重新連線…</div>';
});

let votesReady = false; // 評分讀到之前不畫頒獎模式（否則得獎名單會先錯一下）

store.onAuth((u) => {
  user = u;
  renderGate();
  if (u?.isAdmin && !subscribed) {
    subscribed = true;
    const onErr = (e) => toast(errorText(e));
    store.on('state', (s) => {
      const was = state.phase;
      state = s || { phase: 'idle' };
      if (state.phase === 'awards' && was !== 'awards') showPanel = false; // 一進頒獎就切到頒獎模式
      renderAll();
    }, onErr);
    store.on('performers', (p) => { performers = p || {}; renderAll(); }, onErr);
    store.on('votes', (v) => { votes = v || {}; votesReady = true; renderNow(); renderList(); renderVoters(); renderRank(); renderAwards(); renderAwardMode(); restoreArmed(); }, onErr);
    store.on('voters', (v) => { voters = v || {}; renderVoters(); restoreArmed(); }, onErr);
  }
});

function renderGate() {
  const gate = $('gate'), main = $('main');
  $('head-right').innerHTML = user ? `<button class="btn btn-sm btn-ghost" data-act="logout">登出</button>` : '';
  if (user?.isAdmin) { gate.innerHTML = ''; main.hidden = false; renderAll(); return; }
  main.hidden = true;
  gate.innerHTML = `<div class="wait">
        <h2>管理者登入</h2>
    ${user ? `<p class="muted">${esc(user.email || user.name)} 不是管理者帳號。<br>請改用在資料庫規則裡設定的管理者 Gmail。</p>` : '<p class="muted">請用管理者的 Google 帳號登入</p>'}
    <button class="btn btn-primary btn-lg" data-act="${user ? 'logout' : 'login'}">${user ? '登出換帳號' : '使用 Google 登入'}</button>
  </div>`;
}

function renderAll() {
  if (!user?.isAdmin) return;
  renderNow(); renderAwards(); renderList(); renderVoters(); renderRank(); renderTools(); renderAwardMode();
  restoreArmed();
}

const list = () => sortedPerformers(performers);
const stats = () => summarize(list(), votes);

// ---------------- 目前狀態 ----------------
function renderNow() {
  const p = performers[state.current];
  const s = stats().find((x) => x.id === state.current);
  const idx = list().findIndex((x) => x.id === state.current) + 1;
  const ph = state.phase || 'idle';
  const btns = [];
  if (ph === 'ready' && p) btns.push(`<button class="btn btn-primary btn-lg full" data-act="open">開始評分</button>`);
  if (ph === 'voting') btns.push(`<button class="btn btn-red btn-lg full" data-act="close">結束評分</button>`);
  if (ph === 'closed' && p) btns.push(`<button class="btn full" data-act="open">重新開放評分</button>`);
  if (ph !== 'idle') btns.push(`<button class="btn full" data-act="idle">回到待機，大螢幕顯示 QR Code</button>`);
  const hint = {
    idle: '在下方名單按「上台」，觀眾手機和大螢幕會先顯示表演者名字。',
    ready: '觀眾手機正中央顯示名字和歌曲。準備好就按「開始評分」。',
    voting: '觀眾正在評分中。',
    closed: '評分已截止。在名單按下一位的「上台」繼續。',
    awards: '頒獎中。手機切到頒獎模式後交給主持人。',
  }[ph] || '';

  $('now').innerHTML = `
    <h2>目前狀態 <span class="pill ${ph}">${PHASE_LABEL[ph] || ph}</span></h2>
    ${p ? `<div class="muted">第 ${idx} 位</div><div class="now-name">${esc(p.name)}</div><div class="muted">${p.song ? '《' + esc(p.song) + '》' : ''}</div>`
        : ''}
    <p class="hint" style="margin:6px 0 10px">${hint}</p>
    ${p ? `<div class="stats">
      <div class="stat"><b>${s?.n ?? 0}</b><span>已評分人數</span></div>
      ${C.map((c) => `<div class="stat"><b>${fmt(s?.byCrit[c.key], 1)}</b><span>${esc(c.label.slice(0, 6))}平均</span></div>`).join('')}
    </div>
    <div class="stat" style="margin-bottom:12px"><b>${fmt(s?.avg)}</b><span>加權總分（滿分 100）</span></div>` : ''}
    <div class="ctrl">${btns.join('')}</div>`;
}

// ---------------- 頒獎 ----------------
const awardState = () => ({ ...AWARD_START, ...(state.award || {}) });

function renderAwards() {
  const ph = state.phase;
  const ranked = ranking(stats());
  const aw = awardList(stats());
  const needed = Math.max(...A.flatMap((a) => a.ranks));
  const tieWarn = ranked.filter((r) => r.rank <= needed + 1 && r.tied);
  let body;
  if (ph !== 'awards') {
    body = `<p class="hint" style="margin-bottom:10px">所有人唱完後按這裡。手機會變成頒獎模式（信封），交給主持人一個一個拆。</p>
      ${ranked.length < needed ? `<p class="tie" style="margin-bottom:10px">目前只有 ${ranked.length} 位有分數，獎項需要 ${needed} 位，不足的名額會顯示從缺。</p>` : ''}
      <button class="btn btn-primary btn-lg btn-block" data-act="awards">進入頒獎</button>`;
  } else {
    const a = awardState();
    const progress = a.summary ? '得獎總覽'
      : `${A[a.env].title}${a.opened ? `，已揭曉 ${a.shown}／${aw[a.env].winners.length}` : '，信封還沒拆'}`;
    body = `<div class="aw-step">目前進度：<b>${progress}</b></div>
      <div class="ctrl">
        <button class="btn btn-primary btn-lg full" data-act="aw-mode">回到頒獎模式</button>
        <button class="btn" data-act="aw-restart">從頭重新頒獎</button>
        <button class="btn" data-act="aw-end">結束頒獎</button>
      </div>`;
  }
  $('awards').innerHTML = `<h2>頒獎</h2>
    ${tieWarn.length ? `<p class="tie" style="margin-bottom:10px">得獎名次附近有同分：${tieWarn.map((t) => esc(t.name)).join('、')}。系統先比「歌唱表現」平均，再比評分人數決定名次，請確認。</p>` : ''}
    ${body}`;
}

// ---------------- 頒獎模式（交給主持人的手機畫面） ----------------
let amKey = '', amPrev = null, amSig = '', ticker = null, finishing = false, wakeLock = null;

async function holdWake() {
  if (wakeLock || !('wakeLock' in navigator)) return;
  try { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } catch {}
}
function releaseWake() { if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; } }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !$('award-mode').hidden) holdWake(); });

function renderAwardMode() {
  const box = $('award-mode');
  const on = !!user?.isAdmin && state.phase === 'awards' && !showPanel;
  box.hidden = !on;
  document.body.classList.toggle('award-on', on);
  if (!on) { amKey = ''; amPrev = null; stopTicker(); releaseWake(); return; }
  holdWake();
  if (!votesReady) { if (!box.innerHTML) box.innerHTML = '<div class="loading">載入中…</div>'; return; }

  const a = awardState();
  const data = awardList(stats());
  const sig = JSON.stringify(data.map((d) => d.winners.map((w) => w.id)));
  const key = JSON.stringify([a, sig]);
  if (key === amKey) return;
  const prev = amPrev, prevSig = amSig;
  amKey = key; amPrev = a; amSig = sig;

  // 主持人剛翻開卡：只更新提示字，卡片留在原地把翻面動畫播完（整個重畫會讓卡片直接變成已翻開）
  const card = box.querySelector('.wcard');
  if (prev && sig === prevSig && card && !a.summary && a.opened && prev.opened && !prev.summary
      && prev.env === a.env && prev.shown === a.shown && !prev.revealing && a.revealing) {
    card.classList.add('flipped');
    card.disabled = true;
    setHint(REVEAL_MS ? '請唸出得獎者名字' : '已顯示在大螢幕，請唸出得獎者名字', 'live');
    stopTicker();
    startTicker(a);
    return;
  }

  let body;
  if (a.summary) body = summaryView(data);
  else if (!a.opened) body = envelopeView(data[a.env]);
  else body = cardsView(data[a.env], a, prev);

  // 換到不同畫面（信封 → 得獎卡 → 下一個獎項的信封 → 總覽）時，新畫面淡入
  const kind = (s) => (s.summary ? 'sum' : `${s.opened ? 'cards' : 'env'}${s.env}`);
  const changed = !prev || kind(prev) !== kind(a);
  // 最後一張翻完時卡片留在畫面上，記下位置，重畫後從原位置平滑移過去
  const oldCard = card?.classList.contains('flipped') ? card.getBoundingClientRect() : null;

  box.innerHTML = `<div class="am-top"><span>頒獎模式</span><button class="btn btn-sm btn-ghost" data-act="aw-panel">回控制台</button></div>
    <div class="am-body ${changed ? 'am-in' : ''}">${body}</div>`;
  fitCardNames();

  const newCard = box.querySelector('.wcard.flipped:not(.enter)');
  if (!changed && oldCard && newCard) {
    const r = newCard.getBoundingClientRect();
    const dy = oldCard.top - r.top;
    if (Math.abs(dy) > 1) {
      newCard.style.transition = 'none';
      newCard.style.transform = `translateY(${dy}px)`;
      void newCard.offsetWidth;
      newCard.style.transition = 'transform 0.6s cubic-bezier(0.3, 0, 0.2, 1)';
      newCard.style.transform = '';
    }
  }

  stopTicker();
  if (a.revealing && !a.summary) startTicker(a);
}

function setHint(text, cls = '') {
  const hint = $('am-hint');
  if (!hint) return;
  hint.textContent = text;
  hint.className = `am-hint ${cls}`;
  hint.style.animation = 'none'; void hint.offsetWidth; hint.style.animation = '';
  hint.classList.add('swap');
}

// 得獎卡上的名字不換行（雙人組「甲、乙」也排在同一行），太長就縮小字
function fitCardNames() {
  const box = $('award-mode');
  box.querySelectorAll('.wcard-face').forEach((face) => {
    const w = face.clientWidth - 44;
    fitLine(face.querySelector('.nm'), w);
    fitLine(face.querySelector('.sg'), w);
  });
}
addEventListener('resize', fitCardNames);
document.fonts?.ready.then(fitCardNames);

function envelopeView(d) {
  return `<button class="envelope" data-act="env-open" aria-label="拆開${esc(d.title)}的信封">
      <div class="env-back"></div><div class="env-front"></div><div class="env-flap"></div>
      <div class="env-seal">${SEAL_SVG}</div>
      <div class="env-label">${esc(d.title)}</div>
    </button>
    <p class="am-hint">點一下拆開信封</p>`;
}

function cardsView(d, a, prev) {
  const n = d.winners.length;
  const head = `<div class="am-title">${esc(d.title)}</div><div class="am-prize">${esc(d.prize)}</div>`;
  const isLast = a.env >= A.length - 1;
  const nextBtn = `<div class="am-actions swap"><button class="btn btn-primary btn-lg" data-act="env-next">${isLast ? '顯示得獎總覽' : `開始頒發${esc(A[a.env + 1].title)}`}</button></div>`;
  if (!n) return `${head}<p class="am-hint">這個獎項從缺</p>${nextBtn}`;

  const revealed = d.winners.slice(0, a.shown);
  const fresh = prev && prev.opened && prev.env === a.env ? prev.shown : a.shown;
  const list = `<div class="revealed-list">${revealed.map((w, i) => `<span class="${i >= fresh ? 'new' : ''}">${esc(w.name)}</span>`).join('')}</div>`;
  if (a.shown >= n) {
    const last = d.winners[n - 1];
    return `${head}${n > 1 ? list : ''}
      ${winnerCard(last, { flipped: true, disabled: true, label: d.rest ? last.award : '' })}
      <p class="am-hint ok swap">${n > 1 ? '全部揭曉完畢' : '已顯示在大螢幕'}</p>${nextBtn}`;
  }
  const w = d.winners[a.shown];
  const remaining = n - a.shown - 1;
  // 剛拆信封或剛換下一張時，卡片從下方升起
  const enter = !prev || !prev.opened || prev.env !== a.env || prev.shown !== a.shown;
  return `${head}${n > 1 ? list : ''}
    ${winnerCard(w, { flipped: a.revealing, disabled: a.revealing, deck: remaining, enter: enter && !a.revealing, label: d.rest ? w.award : '' })}
    <div class="countdown ${a.revealing ? '' : 'done'}" id="cd" ${REVEAL_MS ? '' : 'style="display:none"'}><b id="cd-n">${REVEAL_MS / 1000}</b></div>
    <p class="am-hint ${a.revealing ? 'live' : ''}" id="am-hint">${a.revealing ? (REVEAL_MS ? '請唸出得獎者名字' : '已顯示在大螢幕，請唸出得獎者名字') : n > 1 ? `點一下翻開第 ${a.shown + 1} 張，共 ${n} 張` : '點一下翻開得獎卡'}</p>`;
}

function winnerCard(w, { flipped = false, disabled = false, deck = 0, enter = false, label = '' } = {}) {
  return `<button class="wcard ${flipped ? 'flipped' : ''} ${enter ? 'enter' : ''}" data-act="card-flip" ${disabled ? 'disabled' : ''} aria-label="翻開得獎卡">
      ${deck >= 2 ? '<div class="deck d2"></div>' : ''}${deck >= 1 ? '<div class="deck"></div>' : ''}
      <div class="wcard-inner">
        <div class="wcard-side wcard-back"><b>得獎者</b><small>點一下翻開</small></div>
        <div class="wcard-side wcard-face">${label ? `<div class="lb">${esc(label)}</div>` : ''}<div class="nm">${esc(w.name)}</div>${w.song ? `<div class="sg">《${esc(w.song)}》</div>` : ''}</div>
      </div>
    </button>`;
}

function summaryView(data) {
  const rows = [...data].reverse().flatMap((d) => d.winners.map((w) => `<div><span>${esc(winnerTitle(d, w))}</span><b>${esc(w.name)}</b></div>`));
  return `<div class="am-title">頒獎完成</div>
    <div class="am-summary">${rows.join('')}</div>
    <p class="am-hint">大螢幕正在顯示得獎總覽</p>`;
}

function startTicker(a) {
  finishing = false;
  const tick = () => {
    const left = a.revealAt - Date.now();
    const n = $('cd-n'), cd = $('cd');
    if (!n) return stopTicker();
    if (left > 0 && REVEAL_MS > 0) {
      n.textContent = Math.ceil(left / 1000);
      cd.style.setProperty('--p', Math.max(0, left / REVEAL_MS));
      return;
    }
    stopTicker();
    if (finishing) return;
    finishing = true;
    cd.classList.add('done');
    if (REVEAL_MS) setHint('已顯示在大螢幕', 'ok');
    // 名字留在卡上一下，讓主持人唸完、台下鼓掌，再換下一張（沒有倒數時留久一點）
    setTimeout(async () => {
      const now = awardState();
      if (now.env !== a.env || now.shown !== a.shown || !now.revealing) return; // 期間被重設或換獎項
      // 後面還有卡：這張先往上滑走，下一張再從下方升起
      const total = awardList(stats())[a.env]?.winners.length || 0;
      const card = $('award-mode').querySelector('.wcard');
      if (a.shown + 1 < total && card) { card.classList.add('leave'); await wait(450); }
      store.update('state', { 'award/shown': a.shown + 1, 'award/revealing': false }).catch((e) => toast(errorText(e), 4000));
    }, REVEAL_MS ? 1300 : 2500);
  };
  tick();
  ticker = setInterval(tick, 100);
}
function stopTicker() { clearInterval(ticker); ticker = null; }

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------- 表演者名單 ----------------
function renderList() {
  if (editing) return; // 編輯中不被即時資料打斷
  const st = stats();
  const items = st.map((p, i) => {
    const onStage = p.id === state.current && ['ready', 'voting'].includes(state.phase);
    return `
    <li class="${p.id === state.current ? 'cur' : ''}">
      <span class="no">${i + 1}</span>
      <div><div class="nm">${esc(p.name)}</div><div class="sg">${p.song ? '《' + esc(p.song) + '》' : ''}</div>
        ${p.award || p.noRank ? `<div class="sc">${p.award ? `參加獎標頭：${esc(p.award)}` : ''}${p.noRank ? `${p.award ? '，' : ''}不參加排名` : ''}</div>` : ''}
        <div class="sc">${p.n ? `${p.n} 人評分，平均 ${fmt(p.avg)} 分` : '尚無評分'}</div></div>
      <button class="btn btn-sm ${onStage ? '' : 'btn-primary'}" data-act="stage" data-id="${p.id}" ${onStage ? 'disabled' : ''}>
        ${onStage ? (state.phase === 'voting' ? '評分中' : '台上') : '上台'}</button>
    </li>`;
  }).join('');
  $('list').innerHTML = `<h2>表演者名單 <button class="btn btn-sm" data-act="edit">編輯</button></h2>
    ${st.length ? `<ul class="plist">${items}</ul>` : '<p class="muted">還沒有表演者，按「編輯」新增。</p>'}`;
}

function renderEditor() {
  const rows = editing.map((r, i) => `
    <div class="editor-row">
      <input class="input" data-field="name" data-i="${i}" value="${esc(r.name)}" placeholder="名字">
      <input class="input" data-field="song" data-i="${i}" value="${esc(r.song || '')}" placeholder="歌名">
      <div class="editor-sub">
        <input class="input" data-field="award" data-i="${i}" value="${esc(r.award || '')}" placeholder="參加獎標頭，例如：耀眼星光獎">
        <label class="check"><input type="checkbox" data-field="noRank" data-i="${i}" ${r.noRank ? 'checked' : ''}>不參加排名</label>
      </div>
      <div class="ops">
        <button class="btn btn-sm" data-act="row-up" data-i="${i}" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button class="btn btn-sm" data-act="row-down" data-i="${i}" ${i === editing.length - 1 ? 'disabled' : ''}>↓</button>
        <button class="btn btn-sm" data-act="row-del" data-i="${i}">✕</button>
      </div>
    </div>`).join('');
  $('list').innerHTML = `<h2>編輯表演者名單</h2>
    ${rows || '<p class="muted" style="margin-bottom:8px">目前沒有表演者</p>'}
    <button class="btn btn-sm" data-act="row-add" style="margin:4px 0 14px">＋ 新增一位</button>
    <details style="margin-bottom:14px"><summary class="hint">一次貼上整份名單</summary>
      <textarea class="input" id="bulk" rows="5" style="margin-top:8px" placeholder="一行一位，格式：名字 / 歌名 / 參加獎標頭&#10;王小明 / 小幸運 / 耀眼星光獎&#10;陳小華 / 告白氣球"></textarea>
      <button class="btn btn-sm" data-act="bulk-add" style="margin-top:6px">加到名單最後</button>
    </details>
    <div class="ctrl">
      <button class="btn" data-act="edit-cancel">取消</button>
      <button class="btn btn-primary" data-act="edit-save">儲存名單</button>
    </div>`;
}

// ---------------- 評分者 ----------------
// 每位評分者評了幾位表演者（uid -> 數量）
function voteCounts() {
  const n = {};
  for (const pv of Object.values(votes)) for (const uid of Object.keys(pv || {})) n[uid] = (n[uid] || 0) + 1;
  return n;
}

function renderVoters() {
  if (!user?.isAdmin) return;
  const sec = $('voters');
  // 搜尋框只建一次，名單更新時才不會打斷輸入
  if (!sec.querySelector('#voter-rows')) {
    sec.innerHTML = `<h2>評分者 <span class="hint" id="voter-count"></span></h2>
      <input class="input" id="voter-filter" placeholder="搜尋學號或姓名" autocomplete="off" style="margin-bottom:8px">
      <div id="voter-rows"></div>`;
    $('voter-filter').value = voterFilter;
  }
  const counts = voteCounts();
  const cur = state.current;
  const curVoted = (uid) => !!votes[cur]?.[uid];
  const rows = Object.entries(voters).map(([uid, v]) => ({ uid, sid: v.sid || '', name: v.name || '', n: counts[uid] || 0 }));
  // 有評分但已經登出的人（評分仍然計入）
  const orphans = Object.keys(counts).filter((uid) => !voters[uid]).map((uid) => ({ uid, sid: '', name: '（已登出）', n: counts[uid] }));
  const q = voterFilter.trim().toUpperCase();
  const shown = [...rows.sort((a, b) => a.sid.localeCompare(b.sid)), ...orphans]
    .filter((r) => !q || r.sid.includes(q) || r.name.toUpperCase().includes(q));
  const ph = state.phase;
  const showCur = cur && ['voting', 'closed'].includes(ph);
  $('voter-count').textContent = `${rows.length} 人登入${orphans.length ? `，另有 ${orphans.length} 位已登出` : ''}`;
  $('voter-rows').innerHTML = shown.length ? `<table class="rank voters">
      <thead><tr><th>學號</th><th>姓名</th><th class="num">已評</th>${showCur ? '<th class="num">這輪</th>' : ''}<th></th></tr></thead>
      <tbody>${shown.map((r) => `<tr>
        <td>${esc(r.sid)}</td><td>${esc(r.name)}</td><td class="num">${r.n}</td>
        ${showCur ? `<td class="num">${curVoted(r.uid) ? '已評' : '—'}</td>` : ''}
        <td class="num"><button class="btn btn-sm" data-act="voter-del" data-id="${esc(r.uid)}">移除</button></td></tr>`).join('')}
      </tbody></table>`
    : `<p class="muted">${q ? '找不到符合的人' : '還沒有人登入'}</p>`;
}

async function removeVoter(uid) {
  const v = voters[uid];
  const patch = { [`voters/${uid}`]: null };
  if (v?.sid) patch[`sids/${v.sid}`] = null;
  for (const [pid, pv] of Object.entries(votes)) if (pv?.[uid]) patch[`votes/${pid}/${uid}`] = null;
  await store.update('', patch);
}

// ---------------- 排行 ----------------
function renderRank() {
  const ranked = ranking(stats());
  const awardRank = new Set(A.flatMap((a) => a.ranks));
  $('rank').innerHTML = `<h2>即時排行 <span class="hint">只有你看得到</span></h2>
    ${ranked.length ? `<table class="rank"><thead><tr><th>#</th><th>表演者</th>${C.map((c) => `<th class="num">${esc(c.label.slice(0, 4))}</th>`).join('')}<th class="num">總分</th><th class="num">人數</th></tr></thead><tbody>
      ${ranked.map((r) => `<tr class="${awardRank.has(r.rank) ? 'award' : ''}"><td>${r.rank}</td><td>${esc(r.name)} ${r.tied ? '<span class="tie">同分</span>' : ''}</td>
        ${C.map((c) => `<td class="num">${fmt(r.byCrit[c.key], 1)}</td>`).join('')}<td class="num"><b>${fmt(r.avg)}</b></td><td class="num">${r.n}</td></tr>`).join('')}
      ${stats().filter((r) => r.noRank).map((r) => `<tr class="norank"><td>—</td><td>${esc(r.name)} <span class="hint">不參加排名</span></td>
        ${C.map((c) => `<td class="num">${fmt(r.byCrit[c.key], 1)}</td>`).join('')}<td class="num">${fmt(r.avg)}</td><td class="num">${r.n}</td></tr>`).join('')}
      </tbody></table>` : '<p class="muted">還沒有任何評分</p>'}
    <p class="hint" style="margin-top:8px">總分 = ${C.map((c) => `${esc(c.label)} × ${c.weight}%`).join(' ＋ ')}，取所有評分者的平均。</p>`;
}

// ---------------- 其他 ----------------
function renderTools() {
  const aud = audienceUrl();
  const scr = new URL('screen.html', aud).toString();
  $('tools').innerHTML = `<h2>連結與工具</h2>
    <div class="hint">觀眾評分連結（大螢幕待機時也會顯示 QR Code）</div>
    <div class="linkbox"><input class="input" readonly value="${esc(aud)}"><button class="btn btn-sm" data-act="copy" data-v="${esc(aud)}">複製</button></div>
    <div class="hint">投影畫面（在電腦打開並用管理者帳號登入）</div>
    <div class="linkbox"><input class="input" readonly value="${esc(scr)}"><button class="btn btn-sm" data-act="copy" data-v="${esc(scr)}">複製</button></div>
    <div class="ctrl" style="margin-top:12px">
      <button class="btn" data-act="export">匯出評分 CSV</button>
      <button class="btn btn-red" data-act="reset">清除所有評分與評分者</button>
    </div>`;
}

// ---------------- actions ----------------
const setState = (patch) => store.update('state', { ...patch, updatedAt: store.now() });

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'voter-filter') { voterFilter = t.value; renderVoters(); return; }
  if (editing && t.dataset.field) editing[Number(t.dataset.i)][t.dataset.field] = t.type === 'checkbox' ? t.checked : t.value;
});

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act, id = b.dataset.id, i = Number(b.dataset.i);
  try {
    switch (act) {
      case 'login': await store.signInGoogle(); break;
      case 'logout': await store.signOut(); break;

      case 'stage': {
        const p = performers[id];
        if (state.phase === 'voting' && state.current && state.current !== id) {
          if (!confirmTap(b, '再按一次換人', `${performers[state.current]?.name || ''} 還在評分中`)) return;
        } else if (state.phase === 'awards') {
          if (!confirmTap(b, '再按一次回到比賽', '目前在頒獎中')) return;
        }
        await setState({ phase: 'ready', current: id });
        toast(`${p.name} 上台`);
        break;
      }
      case 'open': await setState({ phase: 'voting' }); toast('開始評分'); break;
      case 'close': await setState({ phase: 'closed' }); toast('已結束評分'); break;
      case 'idle': await setState({ phase: 'idle' }); break;
      case 'awards':
        if (!confirmTap(b, '再按一次進入頒獎', '進入後觀眾就不能再評分')) return;
        showPanel = false;
        await setState({ phase: 'awards', award: { ...AWARD_START } });
        break;

      // 頒獎模式
      case 'env-open': {
        if (b.classList.contains('open')) return;
        b.classList.add('open');
        $('award-mode').querySelector('.am-hint').textContent = '';
        await wait(1150); // 等封口打開、信封落下
        await store.update('state', { 'award/opened': true, 'award/shown': 0, 'award/revealing': false });
        break;
      }
      case 'card-flip': {
        const a = awardState();
        if (a.revealing || b.classList.contains('flipped')) return;
        b.classList.add('flipped');
        b.disabled = true;
        if (REVEAL_MS) await wait(650); // 有倒數時，翻牌動畫結束後才開始倒數；沒有倒數就立刻顯示在大螢幕
        await store.update('state', { 'award/revealing': true, 'award/revealAt': Date.now() + REVEAL_MS });
        break;
      }
      case 'env-next': {
        const a = awardState();
        const body = $('award-mode').querySelector('.am-body');
        b.disabled = true;
        body?.classList.add('leaving');
        await wait(400);
        try {
          if (a.env >= A.length - 1) await store.update('state', { 'award/summary': true });
          else await setState({ award: { ...AWARD_START, env: a.env + 1 } });
        } catch (x) { body?.classList.remove('leaving'); b.disabled = false; throw x; }
        break;
      }
      case 'aw-panel': showPanel = true; renderAll(); window.scrollTo(0, 0); break;
      case 'aw-mode': showPanel = false; renderAll(); break;
      case 'aw-restart':
        if (!confirmTap(b, '再按一次從頭頒獎')) return;
        showPanel = false;
        await setState({ award: { ...AWARD_START } });
        break;
      case 'aw-end':
        if (!confirmTap(b, '再按一次結束頒獎', '大螢幕會回到 QR Code')) return;
        await setState({ phase: 'idle' });
        break;

      case 'edit': editing = list().map((p) => ({ id: p.id, name: p.name, song: p.song || '', award: p.award || '', noRank: !!p.noRank })); renderEditor(); break;
      case 'row-up': [editing[i - 1], editing[i]] = [editing[i], editing[i - 1]]; renderEditor(); break;
      case 'row-down': [editing[i + 1], editing[i]] = [editing[i], editing[i + 1]]; renderEditor(); break;
      case 'row-del': {
        const r = editing[i];
        const n = Object.keys(votes[r.id] || {}).length;
        if (n && !confirmTap(b, '再按一次刪除', `${r.name} 已經有 ${n} 筆評分`)) return;
        editing.splice(i, 1); renderEditor(); break;
      }
      case 'row-add': editing.push({ name: '', song: '', award: '', noRank: false }); renderEditor(); $('list').querySelectorAll('[data-field="name"]').forEach((el, k, all) => { if (k === all.length - 1) el.focus(); }); break;
      case 'bulk-add': {
        const lines = $('bulk').value.split('\n').map((l) => l.trim()).filter(Boolean);
        for (const l of lines) {
          const [name, ...rest] = l.split(/\s*[\/｜|\t]\s*/);
          const [song = '', award = ''] = rest;
          editing.push({ name: name.trim(), song: song.trim(), award: award.trim(), noRank: false });
        }
        renderEditor(); break;
      }
      case 'edit-cancel': editing = null; renderList(); break;
      case 'edit-save': {
        const rows = editing.filter((r) => r.name.trim());
        const obj = {};
        rows.forEach((r, k) => {
          const pid = r.id || 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
          obj[pid] = { name: r.name.trim().slice(0, 30), song: (r.song || '').trim().slice(0, 50), order: k + 1 };
          if ((r.award || '').trim()) obj[pid].award = r.award.trim().slice(0, 20);
          if (r.noRank) obj[pid].noRank = true;
        });
        await store.set('performers', obj);
        editing = null; renderAll(); toast('名單已儲存');
        break;
      }

      case 'copy':
        try { await navigator.clipboard.writeText(b.dataset.v); toast('已複製'); }
        catch { toast('無法自動複製，請長按網址手動複製', 4000); }
        break;
      case 'voter-del': {
        const v = voters[id];
        const n = voteCounts()[id] || 0;
        const who = v ? `${v.sid} ${v.name}` : '這位已登出的評分者';
        if (!confirmTap(b, '再按一次移除', `${who}${n ? `，會一併刪掉 ${n} 筆評分` : ''}`)) return;
        await removeVoter(id);
        toast(`已移除 ${v ? v.name : '評分者'}`);
        break;
      }
      case 'export': exportCsv(); break;
      case 'reset':
        if (!confirmTap(b, '再按一次清除，無法復原', '會刪掉所有評分，所有人要重新登入')) return;
        await store.update('', { votes: null, voters: null, sids: null });
        await store.set('state', { phase: 'idle', updatedAt: store.now() });
        toast('已清除');
        break;
    }
  } catch (err) {
    toast(errorText(err), 4000);
  }
});

function exportCsv() {
  const rows = [['表演者', '歌名', '學號', '姓名', ...C.map((c) => c.label), '加權總分']];
  const st = stats();
  for (const p of st) {
    for (const [uid, v] of Object.entries(votes[p.id] || {})) {
      const total = C.reduce((s, c) => s + (Number(v[c.key]) || 0) / c.max * c.weight, 0);
      const who = voters[uid];
      rows.push([p.name, p.song || '', who?.sid || '', who?.name || `（已登出）${uid.slice(0, 6)}`, ...C.map((c) => v[c.key]), total.toFixed(2)]);
    }
  }
  rows.push([]);
  rows.push(['名次', '表演者', '評分人數', '平均總分']);
  for (const r of ranking(st)) rows.push([r.rank, r.name, r.n, r.avg.toFixed(2)]);
  for (const r of st.filter((x) => x.noRank)) rows.push(['不參加排名', r.name, r.n, r.avg == null ? '' : r.avg.toFixed(2)]);
  const csv = '﻿' + rows.map((r) => r.map((x) => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `K歌大賽評分_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
