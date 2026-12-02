// Sync layer. Firebase (Firestore + anonymous auth) when configured,
// otherwise a local "demo" store that syncs between tabs on one device.
import { firebaseConfig } from './config.js';

const COLS = ['expenses', 'settlements', 'recurring'];
const rid = (n = 20) => {
  const a = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(b, x => a[x % a.length]).join('');
};
export const newId = rid;
export const PALETTE = ['#1C8F5A', '#4363D8', '#B8661A', '#8442BF', '#C2185B', '#00838F', '#6D4C41', '#5E6B00'];

const configured = !!(firebaseConfig && firebaseConfig.apiKey && !String(firebaseConfig.apiKey).startsWith('PASTE'));
export const mode = configured ? 'firebase' : 'demo';

// ---------------------------------------------------------------- firebase
let fb = null;
async function boot() {
  if (fb) return fb;
  const [{ initializeApp }, auth, fs] = await Promise.all([
    import('firebase/app'), import('firebase/auth'), import('firebase/firestore')
  ]);
  const app = initializeApp(firebaseConfig);
  let db;
  try {
    db = fs.initializeFirestore(app, { ignoreUndefinedProperties: true, localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
  } catch (e) { db = fs.getFirestore(app); }
  const au = auth.getAuth(app);
  if (String(firebaseConfig.projectId).startsWith('demo-')) {
    fs.connectFirestoreEmulator(db, location.hostname, 8080);
    auth.connectAuthEmulator(au, `http://${location.hostname}:9099`, { disableWarnings: true });
  }
  if (!au.currentUser) await auth.signInAnonymously(au);
  fb = { db, fs };
  return fb;
}

const fbStore = {
  async ready() { await boot(); },
  async getHousehold(hid) {
    const { db, fs } = await boot();
    const s = await fs.getDoc(fs.doc(db, 'households', hid));
    return s.exists() ? s.data() : null;
  },
  async createHousehold(h) {
    const { db, fs } = await boot();
    const hid = rid(20);
    await fs.setDoc(fs.doc(db, 'households', hid), { ...h, createdAt: Date.now() });
    return hid;
  },
  async setMember(hid, mid, m) {
    const { db, fs } = await boot();
    await fs.updateDoc(fs.doc(db, 'households', hid), { [`members.${mid}`]: m });
  },
  async updateHousehold(hid, patch) {
    const { db, fs } = await boot();
    await fs.updateDoc(fs.doc(db, 'households', hid), patch);
  },
  async put(hid, col, id, data) {
    const { db, fs } = await boot();
    await fs.setDoc(fs.doc(db, 'households', hid, col, id), data);
  },
  async remove(hid, col, id) {
    const { db, fs } = await boot();
    await fs.deleteDoc(fs.doc(db, 'households', hid, col, id));
  },
  async update(hid, col, id, patch) {
    const { db, fs } = await boot();
    await fs.updateDoc(fs.doc(db, 'households', hid, col, id), patch);
  },
  async removeMember(hid, mid) {
    const { db, fs } = await boot();
    await fs.updateDoc(fs.doc(db, 'households', hid), { [`members.${mid}`]: fs.deleteField() });
  },
  async react(hid, col, id, emoji, mid, on) {
    const { db, fs } = await boot();
    await fs.updateDoc(fs.doc(db, 'households', hid, col, id),
      new fs.FieldPath('reactions', emoji), on ? fs.arrayUnion(mid) : fs.arrayRemove(mid));
  },
  watch(hid, cb, onErr) {
    const state = { household: null, expenses: [], settlements: [], recurring: [], pending: false };
    const unsubs = [];
    let stopped = false;
    boot().then(({ db, fs }) => {
      if (stopped) return;
      const emit = () => cb({ ...state });
      unsubs.push(fs.onSnapshot(fs.doc(db, 'households', hid), { includeMetadataChanges: true }, s => {
        state.household = s.exists() ? s.data() : null;
        state.pending = s.metadata.hasPendingWrites;
        state.fromCache = s.metadata.fromCache;
        emit();
      }, onErr));
      COLS.forEach(c => unsubs.push(fs.onSnapshot(fs.collection(db, 'households', hid, c), s => {
        state[c] = s.docs.map(d => ({ ...d.data(), id: d.id }));
        emit();
      }, onErr)));
    }, onErr);
    return () => { stopped = true; unsubs.forEach(u => u()); };
  }
};

// ---------------------------------------------------------------- demo (this device only)
const KEY = 'splitly-local-db';
const chan = 'BroadcastChannel' in self ? new BroadcastChannel('splitly') : null;
const listeners = new Set();
const readDb = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
const writeDb = db => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) {} listeners.forEach(f => f()); chan?.postMessage('x'); };
chan && (chan.onmessage = () => listeners.forEach(f => f()));
const edit = (hid, fn) => { const db = readDb(); if (!db[hid]) throw new Error('missing'); fn(db[hid]); writeDb(db); };
const localStore = {
  async ready() {},
  async getHousehold(hid) { return readDb()[hid]?.household || null; },
  async createHousehold(h) {
    const db = readDb(), hid = rid(20);
    db[hid] = { household: { ...h, createdAt: Date.now() }, expenses: {}, settlements: {}, recurring: {} };
    writeDb(db); return hid;
  },
  async setMember(hid, mid, m) { edit(hid, x => { x.household.members[mid] = m; }); },
  async updateHousehold(hid, patch) { edit(hid, x => Object.assign(x.household, patch)); },
  async put(hid, col, id, data) { edit(hid, x => { x[col][id] = data; }); },
  async remove(hid, col, id) { edit(hid, x => { delete x[col][id]; }); },
  async update(hid, col, id, patch) { edit(hid, x => { if (x[col][id]) Object.assign(x[col][id], patch); }); },
  async removeMember(hid, mid) { edit(hid, x => { delete x.household.members[mid]; }); },
  async react(hid, col, id, emoji, mid, on) {
    edit(hid, x => {
      const d = x[col][id]; if (!d) return;
      const r = d.reactions ||= {}, l = r[emoji] || [];
      r[emoji] = on ? [...new Set([...l, mid])] : l.filter(v => v !== mid);
    });
  },
  watch(hid, cb) {
    const f = () => {
      const x = readDb()[hid];
      cb({ household: x?.household || null, pending: false,
        ...Object.fromEntries(COLS.map(c => [c, Object.entries(x?.[c] || {}).map(([id, v]) => ({ ...v, id }))])) });
    };
    listeners.add(f); f();
    return () => listeners.delete(f);
  }
};

export const store = configured ? fbStore : localStore;
