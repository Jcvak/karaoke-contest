// 頒獎音效（只在投影電腦播放）
//  music：頒獎音樂。每一輪結尾和下一輪開頭重疊交叉淡化，聽起來沒有接縫
//  heart：心跳聲，等待揭曉時淡入；這時音樂繼續播，音量降到一半
// 音樂從頭到尾不中斷，心跳結束後音量再升回原本的大小。
// 瀏覽器規定要有人點過頁面才能出聲，所以第一次點畫面（或按鍵）時才真的啟動。

const FILES = { music: 'audio/award-music.mp3', heart: 'audio/heartbeat.mp3' };
// 聖誕版音樂檔本身比較大聲（約 +5 dB），播放音量相對調低
const LEVEL = { music: 0.34, heart: 0.9 };
const MUSIC_UNDER_HEART = 0.3; // 心跳時音樂保留的比例
// 音樂循環的範圍（秒）：去掉開頭的淡入和結尾的淡出，頭尾再交疊 XFADE 秒
const MUSIC_LOOP = [1, 149];
const XFADE = 8;
// 心跳檔裡節奏最穩定的一段（8 拍），只循環這段
const HEART_LOOP = [0.48, 7.34];

// 各種切換的淡入淡出秒數
const FADE = {
  musicToHeart: { out: 1.6, in: 1.0 },
  heartToMusic: { out: 1.4, in: 2.4 },
  start: 3,
  stop: 2.5,
};

let ctx = null, master = null;
const gain = {}, buffer = {};
const raw = {};          // 先抓好的檔案（還沒解碼）
let scene = 'off';       // off | music | heart
let onStateChange = () => {};

export function preloadSound() {
  for (const [k, url] of Object.entries(FILES)) {
    if (!raw[k]) raw[k] = fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(url))));
  }
}

export function soundReady() { return !!ctx && ctx.state === 'running'; }
export function onSoundState(cb) { onStateChange = cb; }

// 在使用者點擊／按鍵時呼叫
export async function unlockSound() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.connect(ctx.destination);
    for (const k of Object.keys(FILES)) {
      gain[k] = ctx.createGain();
      gain[k].gain.value = 0;
      gain[k].connect(master);
    }
    ctx.onstatechange = () => onStateChange();
    preloadSound();
    await Promise.all(Object.keys(FILES).map(async (k) => {
      try { buffer[k] = await ctx.decodeAudioData((await raw[k]).slice(0)); }
      catch (e) { console.warn('音效載入失敗', k, e); }
    }));
  }
  if (ctx.state !== 'running') await ctx.resume().catch(() => {});
  applyScene(scene, true);
  onStateChange();
}

// ---------- 音樂：交叉淡化循環 ----------
const music = { on: false, parts: [], timer: null };

// 等功率曲線，交疊時音量不會凹下去
const curve = (up) => Float32Array.from({ length: 64 }, (_, i) => {
  const x = i / 63;
  return up ? Math.sin(x * Math.PI / 2) : Math.cos(x * Math.PI / 2);
});
const CURVE_IN = curve(true), CURVE_OUT = curve(false);

function musicRange() {
  const dur = buffer.music.duration;
  const a = Math.min(MUSIC_LOOP[0], dur / 4);
  const b = Math.max(a + XFADE * 3, Math.min(MUSIC_LOOP[1], dur));
  return [a, Math.min(b, dur)];
}

function scheduleMusic(t0, first) {
  const [a, b] = musicRange();
  const len = b - a;
  const src = ctx.createBufferSource();
  const g = ctx.createGain();
  src.buffer = buffer.music;
  src.connect(g);
  g.connect(gain.music);
  // 第一輪從頭直接開始（整體音量由 scene 淡入）；之後每輪都淡入
  if (first) g.gain.setValueAtTime(1, t0);
  else { g.gain.setValueAtTime(0, t0); g.gain.setValueCurveAtTime(CURVE_IN, t0, XFADE); }
  g.gain.setValueCurveAtTime(CURVE_OUT, t0 + len - XFADE, XFADE);
  src.start(t0, a, len);
  src.stop(t0 + len + 0.05);
  const part = { src, g };
  music.parts.push(part);
  src.onended = () => { music.parts = music.parts.filter((p) => p !== part); };
  // 在這一輪開始淡出前，排好下一輪
  const next = t0 + len - XFADE;
  music.timer = setTimeout(() => { if (music.on) scheduleMusic(next, false); }, Math.max(0, (next - ctx.currentTime - 2) * 1000));
}

function startMusic() {
  if (music.on || !buffer.music) return;
  music.on = true;
  scheduleMusic(ctx.currentTime + 0.05, true);
}

function stopMusic() {
  music.on = false;
  clearTimeout(music.timer);
  for (const p of music.parts) { try { p.src.stop(); } catch {} }
  music.parts = [];
}

// ---------- 心跳：固定範圍循環 ----------
let heartSrc = null;
function startHeart() {
  stopHeart();
  if (!buffer.heart) return;
  const s = ctx.createBufferSource();
  s.buffer = buffer.heart;
  s.loop = true;
  s.loopStart = HEART_LOOP[0];
  s.loopEnd = HEART_LOOP[1];
  s.connect(gain.heart);
  s.start(0, HEART_LOOP[0]);
  heartSrc = s;
}
function stopHeart() {
  try { heartSrc?.stop(); } catch {}
  heartSrc = null;
}

function ramp(k, to, secs) {
  const g = gain[k].gain, now = ctx.currentTime;
  g.cancelScheduledValues(now);
  g.setValueAtTime(g.value, now);
  // 用指數曲線聽起來比較自然；到 0 時改成線性
  if (to > 0.001 && g.value > 0.001) g.exponentialRampToValueAtTime(to, now + secs);
  else g.linearRampToValueAtTime(to, now + secs);
}

let stopTimer = null;
function applyScene(next, force = false) {
  const prev = force ? null : scene;
  scene = next;
  if (!ctx || ctx.state !== 'running') return;
  clearTimeout(stopTimer);

  if (next === 'off') {
    ramp('music', 0, FADE.stop);
    ramp('heart', 0, FADE.stop);
    // 完全淡出後才停掉，下次頒獎從頭播
    stopTimer = setTimeout(() => { stopMusic(); stopHeart(); }, FADE.stop * 1000 + 200);
    return;
  }
  startMusic();
  if (next === 'music') {
    ramp('heart', 0, prev === 'heart' ? FADE.heartToMusic.out : 0.3);
    ramp('music', LEVEL.music, prev === 'heart' ? FADE.heartToMusic.in : FADE.start);
    // 心跳淡出後停掉，下一次從第一拍開始
    if (prev === 'heart') stopTimer = setTimeout(stopHeart, FADE.heartToMusic.out * 1000 + 200);
  } else if (next === 'heart') {
    startHeart();
    ramp('music', LEVEL.music * MUSIC_UNDER_HEART, FADE.musicToHeart.out);
    ramp('heart', LEVEL.heart, FADE.musicToHeart.in);
  }
}

export function setSoundScene(next) {
  if (next === scene) return;
  applyScene(next);
}

// 除錯用：目前狀態與兩個音量
export function soundDebug() {
  return {
    scene, state: ctx?.state,
    music: +(gain.music?.gain.value ?? 0).toFixed(3), heart: +(gain.heart?.gain.value ?? 0).toFixed(3),
    musicParts: music.parts.length, heartOn: !!heartSrc,
  };
}
