// 資料層：有 Firebase 設定就用 Firebase Realtime Database，
// 沒有就用「示範模式」（localStorage + BroadcastChannel，在同一瀏覽器的分頁間同步）。
import { CONFIG } from './config.js';

const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';

// 網址後面加 ?demo 就用示範模式（資料只存在這台電腦），可以排練而不動到正式資料
export const DEMO = !CONFIG.firebase || new URLSearchParams(location.search).has('demo');

export async function createStore() {
  return DEMO ? createDemoStore() : createFirebaseStore();
}

async function createFirebaseStore() {
  const [{ initializeApp }, A, D] = await Promise.all([
    import(FB + 'firebase-app.js'),
    import(FB + 'firebase-auth.js'),
    import(FB + 'firebase-database.js'),
  ]);
  const app = initializeApp(CONFIG.firebase);
  const auth = A.getAuth(app);
  const db = D.getDatabase(app);
  const r = (path) => (path ? D.ref(db, path) : D.ref(db));

  return {
    mode: 'firebase',
    onAuth(cb) {
      return A.onAuthStateChanged(auth, async (u) => {
        if (!u) return cb(null);
        // 能讀 /admin 的就是管理者（規則裡設定管理者 email，不必把 email 寫進公開的程式碼）
        let isAdmin = false;
        if (!u.isAnonymous) {
          try { await D.get(r('admin')); isAdmin = true; } catch { isAdmin = false; }
        }
        cb({ uid: u.uid, name: u.displayName || '', email: u.email || '', isAnonymous: u.isAnonymous, isAdmin });
      });
    },
    signInGoogle: () => A.signInWithPopup(auth, new A.GoogleAuthProvider()),
    signInAnon: () => A.signInAnonymously(auth),
    signOut: () => A.signOut(auth),
    uid: () => auth.currentUser?.uid || null,
    on(path, cb, onErr) {
      return D.onValue(r(path), (s) => cb(s.val()), (e) => onErr && onErr(e));
    },
    onConnected(cb) {
      return D.onValue(r('.info/connected'), (s) => cb(s.val() === true));
    },
    get: async (path) => (await D.get(r(path))).val(),
    set: (path, v) => D.set(r(path), v),
    update: (path, v) => D.update(r(path), v),
    push: async (path, v) => (await D.push(r(path), v)).key,
    remove: (path) => D.remove(r(path)),
    now: () => D.serverTimestamp(),
  };
}

function createDemoStore() {
  const KEY = 'karaoke-demo-db';
  const USER_KEY = 'karaoke-demo-user';
  const clone = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
  const parts = (path) => path.split('/').filter(Boolean);
  const load = () => {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
  };
  let data = load();
  const listeners = new Set();
  const notify = () => listeners.forEach((l) => l());
  const ch = 'BroadcastChannel' in window ? new BroadcastChannel(KEY) : null;
  if (ch) ch.onmessage = () => { data = load(); notify(); };
  window.addEventListener('storage', (e) => { if (e.key === KEY) { data = load(); notify(); } });

  const getAt = (path) => {
    let o = data;
    for (const k of parts(path)) { if (o == null || typeof o !== 'object') return null; o = o[k]; }
    return o === undefined ? null : o;
  };
  const setAt = (path, val) => {
    const ks = parts(path);
    if (!ks.length) { data = val == null ? {} : clone(val); return; }
    let o = data;
    for (const k of ks.slice(0, -1)) {
      if (o[k] == null || typeof o[k] !== 'object') o[k] = {};
      o = o[k];
    }
    const last = ks[ks.length - 1];
    if (val === null || val === undefined) delete o[last];
    else o[last] = clone(val);
  };
  const commit = () => {
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {}
    if (ch) ch.postMessage('changed');
    notify();
  };

  let user = null;
  try { user = JSON.parse(sessionStorage.getItem(USER_KEY)); } catch {}
  const authCbs = new Set();
  const setUser = (u) => {
    user = u;
    try { u ? sessionStorage.setItem(USER_KEY, JSON.stringify(u)) : sessionStorage.removeItem(USER_KEY); } catch {}
    authCbs.forEach((cb) => cb(user));
  };
  const fakeUser = () => {
    const n = Math.floor(Math.random() * 900 + 100);
    return { uid: 'demo-' + Math.random().toString(36).slice(2, 10), name: '測試者' + n, email: '', isAnonymous: false, isAdmin: true };
  };

  return {
    mode: 'demo',
    onAuth(cb) { authCbs.add(cb); setTimeout(() => cb(user), 0); return () => authCbs.delete(cb); },
    signInGoogle: async () => setUser(fakeUser()),
    signInAnon: async () => setUser(fakeUser()),
    signOut: async () => setUser(null),
    uid: () => user?.uid || null,
    on(path, cb) {
      let last;
      const l = () => {
        const v = getAt(path);
        const s = JSON.stringify(v);
        if (s !== last) { last = s; cb(clone(v)); }
      };
      listeners.add(l);
      l();
      return () => listeners.delete(l);
    },
    onConnected(cb) { cb(true); return () => {}; },
    get: async (path) => clone(getAt(path)),
    set: async (path, v) => { setAt(path, v); commit(); },
    update: async (path, patch) => {
      for (const [k, v] of Object.entries(patch)) setAt((path ? path + '/' : '') + k, v);
      commit();
    },
    push: async (path, v) => {
      const key = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      setAt(path + '/' + key, v);
      commit();
      return key;
    },
    remove: async (path) => { setAt(path, null); commit(); },
    now: () => Date.now(),
  };
}
