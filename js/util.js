import { CONFIG } from './config.js';

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function sortedPerformers(obj) {
  return Object.entries(obj || {})
    .map(([id, p]) => ({ id, ...p }))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

export const PHASE_LABEL = { idle: '待機', ready: '上台準備', voting: '評分中', closed: '已截止', awards: '頒獎中' };

// 單一張票的加權總分（0–100）
export function voteScore(v) {
  return CONFIG.criteria.reduce((s, c) => s + ((Number(v?.[c.key]) || 0) / c.max) * c.weight, 0);
}

export function summarize(performers, votes) {
  return performers.map((p) => {
    const list = Object.values(votes?.[p.id] || {});
    const n = list.length;
    const avg = n ? list.reduce((s, v) => s + voteScore(v), 0) / n : null;
    const byCrit = {};
    for (const c of CONFIG.criteria) byCrit[c.key] = n ? list.reduce((s, v) => s + (Number(v[c.key]) || 0), 0) / n : null;
    return { ...p, n, avg, byCrit };
  });
}

const r2 = (x) => Math.round(x * 100) / 100;

// 排名：平均加權分高者勝；同分時比「歌唱表現」平均，再同分比評分人數
// noRank 的表演者（例如還沒入學的學妹單獨表演）不參加排名，一定拿參加獎
export function ranking(summary) {
  const r = summary
    .filter((s) => s.n > 0 && !s.noRank)
    .sort((a, b) => r2(b.avg) - r2(a.avg) || (b.byCrit.singing ?? 0) - (a.byCrit.singing ?? 0) || b.n - a.n);
  r.forEach((s, i) => {
    s.rank = i + 1;
    s.tied = (i > 0 && r2(r[i - 1].avg) === r2(s.avg)) || (i < r.length - 1 && r2(r[i + 1].avg) === r2(s.avg));
  });
  return r;
}

// 頒獎進度（存在 state.award）
//  env       目前是第幾個信封（CONFIG.awards 的索引）
//  opened    這個信封拆開了沒
//  shown     這個信封已在大螢幕揭曉幾位
//  revealing 主持人翻開下一張卡、正在倒數
//  revealAt  倒數結束的時間（主持人手機的時鐘）
//  summary   顯示得獎總覽
export const AWARD_START = { env: 0, opened: false, shown: 0, revealing: false, revealAt: 0, summary: false };
// 翻開得獎卡後，名字過多久出現在大螢幕（毫秒）。0 = 翻開當下立刻顯示，主持人手機不顯示倒數
export const REVEAL_MS = 0;

// 每個獎項的得獎者。傳入 summarize() 的結果（照表演順序）。
// 名次獎項照排名；rest 獎項（參加獎）是其餘每一組，照表演順序，獎項名稱用各自的標頭
export function awardList(summary) {
  const ranked = ranking(summary);
  const placed = new Set();
  const list = CONFIG.awards.map((a) => {
    const winners = a.rest ? [] : a.ranks.map((n) => ranked[n - 1]).filter(Boolean);
    winners.forEach((w) => placed.add(w.id));
    return { ...a, winners };
  });
  const rest = summary.filter((p) => !placed.has(p.id)).map((p) => ({ ...p, award: (p.award || '').trim() || CONFIG.awards.find((a) => a.rest)?.title || '' }));
  list.forEach((a) => { if (a.rest) a.winners = rest; });
  return list;
}

// 得獎者在這個獎項的名稱：參加獎用各自的標頭，其他用獎項名稱
export const winnerTitle = (d, w) => (d.rest ? w.award : d.title);

// 雙人組的名字寫成「甲、乙」
export const isDuo = (name) => /[、，,&＆+／/]/.test(name || '');

// 得獎者在大螢幕上的排法（每一列是 winners 的索引）。
// 三位：都是單人就排一列；否則「跟另外兩位不一樣的那一組」放上面一列，其餘兩組放下面一列。
//   一單人兩雙人 → 上：單人，下：兩組雙人
//   兩單人一雙人 → 上：雙人，下：兩位單人
//   三組都是雙人 → 上：第一組，下：另外兩組
export function awardRows(winners) {
  const idx = winners.map((_, i) => i);
  if (winners.length !== 3) return idx.length ? [idx] : [];
  const duo = idx.filter((i) => isDuo(winners[i].name));
  const solo = idx.filter((i) => !isDuo(winners[i].name));
  if (!duo.length) return [idx];
  const top = duo.length === 1 ? duo[0] : duo.length === 2 ? solo[0] : 0;
  return [[top], idx.filter((i) => i !== top)];
}

// 讓一行字不換行；太寬就把字縮小到剛好放得下
export function fitLine(el, maxW) {
  if (!el || !maxW) return;
  el.style.fontSize = '';
  const w = el.scrollWidth;
  if (w > maxW) el.style.fontSize = `${(parseFloat(getComputedStyle(el).fontSize) * maxW / w) * 0.98}px`;
}

export const fmt = (x, d = 2) => (x == null ? '—' : x.toFixed(d));

export function audienceUrl() {
  return new URL('./', location.href).toString();
}

export function toast(msg, ms = 2200) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), ms);
}

// 按兩下確認：第一次按，按鈕本身變成「再按一次…」，幾秒內再按一次才執行。
// 不用瀏覽器的 confirm 跳窗。畫面重畫時用 restoreArmed() 把狀態補回去。
const ARM_MS = 4000, ARM_GUARD = 450;
let arm = null; // { key, text, at, timer }
const armKey = (b) => `${b.dataset.act}|${b.dataset.id ?? ''}|${b.dataset.i ?? ''}`;

export function confirmTap(b, text, hint) {
  const key = armKey(b);
  if (arm && arm.key === key) {
    if (Date.now() - arm.at < ARM_GUARD) return false; // 防止連點兩下誤觸
    disarm();
    return true;
  }
  disarm();
  arm = { key, text, at: Date.now(), timer: setTimeout(disarm, ARM_MS) };
  applyArm(b);
  if (hint) toast(hint, ARM_MS);
  return false;
}

function applyArm(b) {
  if (!b.dataset.label) b.dataset.label = b.innerHTML;
  b.innerHTML = esc(arm.text);
  b.classList.add('armed');
  b.style.setProperty('--arm-left', `${Math.max(0, ARM_MS - (Date.now() - arm.at))}ms`);
}

function disarm() {
  if (!arm) return;
  clearTimeout(arm.timer);
  document.querySelectorAll('.armed').forEach((b) => {
    b.classList.remove('armed');
    if (b.dataset.label != null) { b.innerHTML = b.dataset.label; delete b.dataset.label; }
  });
  arm = null;
}

export function restoreArmed() {
  if (!arm) return;
  const b = [...document.querySelectorAll('[data-act]')].find((el) => armKey(el) === arm.key);
  if (b && !b.classList.contains('armed')) applyArm(b);
}

// 點按鈕以外的地方就取消
document.addEventListener('pointerdown', (e) => {
  if (arm && !e.target.closest('.armed')) disarm();
}, true);

export function errorText(e) {
  const m = String(e?.code || e?.message || e);
  if (/PERMISSION_DENIED|permission/i.test(m)) return '沒有權限（可能評分已截止，或帳號不是管理者）';
  if (/popup-closed|cancelled-popup/i.test(m)) return '登入視窗被關閉了';
  if (/popup-blocked/i.test(m)) return '瀏覽器擋住了登入視窗，請允許彈出視窗後再試一次';
  if (/unauthorized-domain/i.test(m)) return '這個網域還沒加到 Firebase 授權網域（見 README）';
  if (/network/i.test(m)) return '網路連線有問題，請再試一次';
  return m;
}
