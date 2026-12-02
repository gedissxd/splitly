import { store, mode, newId, PALETTE } from './store.js';
import { alloc, addTo, totalOf, sharesOf, ledger } from './money.js';
import { cameraSupported, openCamera } from './camera.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const GBP = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });
const fm = p => GBP.format((p || 0) / 100);
const toP = v => { const n = parseFloat(String(v).replace(/[^0-9.\-]/g, '')); return isFinite(n) ? Math.round(n * 100) : 0; };
const dstr = d => new Date(d + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const iso = t => { t = new Date(t); t.setMinutes(t.getMinutes() - t.getTimezoneOffset()); return t.toISOString().slice(0, 10); };
const today = () => iso(new Date());
const monthKey = (d = new Date()) => iso(d).slice(0, 7);
const ico = d => `<svg class="i" viewBox="0 0 24 24">${d.split('|').map(p => p.startsWith('c') ? `<circle ${p.slice(1)}/>` : `<path d="${p}"/>`).join('')}</svg>`;
const ls = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };

const CATS = ['Groceries', 'Utilities', 'Household', 'Takeaway', 'Rent', 'Other'];
const CI = {
  Groceries: 'M4 9h16l-2 10H6z|M8 9l4-5 4 5', Utilities: 'M13 3L5 14h6l-1 7 8-11h-6z',
  Household: 'M4 11l8-7 8 7v9H4z|M10 20v-5h4v5', Takeaway: 'M3 11h18a9 9 0 0 1-18 0z|M9 7c0-2 2-2 2-4|M14 7c0-2 2-2 2-4',
  Rent: 'c cx="8" cy="12" r="4"|M12 12h9|M18 12v3', Other: 'M4 4h8l8 8-8 8-8-8z'
};
const IC = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z', activity: 'M3 12h4l3-7 4 14 3-7h4',
  insights: 'M5 20V11|M12 20V4|M19 20v-6', household: 'c cx="9" cy="8" r="3.2"|M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6|M16 4.8a3.2 3.2 0 0 1 0 6.4|M21 20c0-2.6-1.6-4.8-4-5.6',
  plus: 'M12 5v14|M5 12h14', x: 'M6 6l12 12|M18 6L6 18', back: 'M15 5l-7 7 7 7', cam: 'M4 8h3l2-3h6l2 3h3v11H4z|c cx="12" cy="13" r="3.5"',
  copy: 'M9 9h11v11H9z|M5 15V4h11', arrow: 'M5 12h14|M13 6l6 6-6 6', check: 'M5 12l5 5L20 7', trash: 'M4 7h16|M9 7V4h6v3|M6 7l1 13h10l1-13',
  share: 'M12 15V3|M7 8l5-5 5 5|M5 13v7h14v-7', receipt: 'M6 4h12v16l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 20z|M9.5 9h5|M9.5 13h5'
};
const PAYS = ['Monzo', 'Revolut', 'PayPal', 'Bank transfer', 'Cash'];

// ---------------------------------------------------------------- state
let dev = ls.get('splitly-device', null);           // {hid, mid}
let prefs = ls.get('splitly-prefs', { simplify: true });
let data = null, unwatch = null, tab = 'home', sheet = null, D = null, scanToken = 0, installEvt = null;
let M = [], IDS = [], ME = null;

const mem = id => M.find(m => m.id === id) || { id, name: 'Former flatmate', c: '#7a857f', pay: '', h: '' };
const who = id => id === ME ? 'You' : mem(id).name;
const av = (id, cls = '') => `<span class="av ${cls}" style="background:${esc(mem(id).c)}" title="${esc(who(id))}">${esc((mem(id).name || '?')[0].toUpperCase())}</span>`;
const byDate = (a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0);

const toastEl = $('#toast'); let tt;
const toast = m => { toastEl.textContent = m; toastEl.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => toastEl.classList.remove('show'), 2400); };
const setupMsg = e => /admin-restricted|operation-not-allowed|ADMIN_ONLY/i.test(String(e?.code || e?.message || '')) ? 'Splitly isn’t set up yet: turn on Anonymous sign-in in Firebase.' : String(e?.code || '').includes('permission-denied') ? 'No access. Check the Firestore rules are published.' : /not-found|NOT_FOUND|database.*does not exist/i.test(String(e?.code || '') + e?.message) ? 'Firestore database not created yet.' : '';
const fail = e => { console.error(e); toast(setupMsg(e) || (navigator.onLine ? "Couldn't save that. Try again." : "You're offline. It'll sync when you're back.")); };
function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const ph = $('#app'), cols = ['#2BB673', '#FF6B5B', '#F2C94C', '#4363D8', '#8442BF'];
  for (let i = 0; i < 46; i++) {
    const c = document.createElement('i'); c.className = 'cf';
    c.style.left = Math.random() * 100 + '%'; c.style.background = cols[i % cols.length];
    c.style.animationDelay = Math.random() * .35 + 's'; c.style.animationDuration = 1.4 + Math.random() * .9 + 's';
    ph.appendChild(c); setTimeout(() => c.remove(), 2600);
  }
}
async function shareOrCopy(text, url) {
  const full = url ? `${text} ${url}` : text;
  if (navigator.share) { try { await navigator.share(url ? { text, url } : { text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(full); toast('Copied to clipboard'); } catch (e) { toast('Copy failed'); }
}
const inviteUrl = () => `${location.origin}${location.pathname}#join=${dev.hid}`;

// ---------------------------------------------------------------- sync
function setDev(v) { dev = v; ls.set('splitly-device', v); }
function connect() {
  unwatch?.(); data = null; render();
  unwatch = store.watch(dev.hid, d => {
    data = d;
    if (!d.household && !d.fromCache && mode === 'firebase') { toast("This flat no longer exists."); }
    const h = d.household;
    M = h ? Object.entries(h.members || {}).map(([id, m]) => ({ id, ...m })).sort((a, b) => (a.at || 0) - (b.at || 0)) : [];
    IDS = M.map(m => m.id); ME = dev.mid;
    postRecurring();
    render(true);
    if (sheet && sheet.type !== 'add') renderSheet(true);
  }, e => { console.error(e); toast(setupMsg(e) || "Sync problem. Retrying…"); });
}
const posted = new Set();
function postRecurring() {
  if (!data?.household) return;
  const mk = monthKey(), now = new Date(), dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  for (const r of data.recurring) {
    const id = `r_${r.id}_${mk}`;
    if (r.start > mk || now.getDate() < Math.min(r.day, dim) || posted.has(id) || data.expenses.some(e => e.id === id)) continue;
    posted.add(id);
    const ids = r.ids.filter(i => IDS.includes(i));
    if (!ids.length || !IDS.includes(r.payer)) continue;
    store.put(dev.hid, 'expenses', id, { date: `${mk}-${String(Math.min(r.day, dim)).padStart(2, '0')}`, desc: r.desc, cat: r.cat, payer: r.payer, mode: 'equal', total: r.total, ids, by: r.payer, at: Date.now(), recurring: r.id }).catch(fail);
  }
}

// ---------------------------------------------------------------- screens
const catIcon = cat => `<span class="ic">${ico(CI[cat] || CI.Other)}</span>`;
function myLine(e) {
  const sh = sharesOf(e), mine = sh[ME] || 0;
  if (e.payer === ME) { const lent = totalOf(e) - mine; return lent ? `<small class="pos">you lent ${fm(lent)}</small>` : `<small>just you</small>`; }
  return mine ? `<small class="neg">your share ${fm(mine)}</small>` : `<small>not involved</small>`;
}
const expRow = e => `<button class="row" data-a="open" data-id="${esc(e.id)}">${catIcon(e.cat)}<span class="t"><b>${esc(e.desc)}</b><small>${esc(who(e.payer))} paid · ${dstr(e.date)}</small></span><span class="r"><span class="amt">${fm(totalOf(e))}</span>${myLine(e)}</span></button>`;
function syncBadge() {
  if (mode === 'demo') return `<span class="sync wait"><i></i>This phone only</span>`;
  if (!navigator.onLine) return `<span class="sync off"><i></i>Offline</span>`;
  if (data?.pending) return `<span class="sync wait"><i></i>Saving…</span>`;
  return `<span class="sync"><i></i>Synced</span>`;
}
function header(title) {
  return `<div class="top"><div><small>${esc(data.household.name)}</small><h2>${title}</h2></div>${syncBadge()}</div>`;
}
function home() {
  const L = ledger(IDS, data.expenses, data.settlements), n = L.net[ME] || 0, T = prefs.simplify ? L.simp : L.pair;
  const mine = T.filter(t => t.from === ME || t.to === ME), others = T.filter(t => t.from !== ME && t.to !== ME);
  const cls = n > 0 ? '' : n < 0 ? 'owe' : 'even';
  const bal = t => {
    const owe = t.from === ME, o = owe ? t.to : t.from;
    return `<div class="row">${av(o, 'l')}<span class="t"><b>${owe ? 'You owe ' + esc(mem(o).name) : esc(mem(o).name) + ' owes you'}</b><small class="amt ${owe ? 'neg' : 'pos'}">${fm(t.amt)}</small></span>${owe
      ? `<button class="btn sm coral" data-a="settle" data-from="${ME}" data-to="${esc(o)}" data-amt="${t.amt}">Settle up</button>`
      : `<button class="btn sm ghost" data-a="settle" data-from="${esc(o)}" data-to="${ME}" data-amt="${t.amt}">Paid?</button>`}</div>`;
  };
  const alone = M.length < 2;
  return `${header('Hi ' + esc(mem(ME).name))}
  <section class="hero ${cls}">
    <div class="lbl">${n > 0 ? "You're owed" : n < 0 ? 'You owe' : "You're all square"}</div>
    <div class="big">${fm(Math.abs(n))}</div>
    <div class="sub">${n ? `${mine.length} ${mine.length === 1 ? 'payment' : 'payments'} to settle${prefs.simplify ? ', debts simplified' : ''}` : data.expenses.length ? 'Nothing to settle. Enjoy it.' : 'Add your first expense with the + button.'}</div>
    ${M.length > 1 ? `<div class="strip">${M.map(m => `<div>${av(m.id, 's')}<span>${esc(m.id === ME ? 'You' : m.name)}</span><span>${L.net[m.id] > 0 ? '+' : L.net[m.id] < 0 ? '−' : ''}${fm(Math.abs(L.net[m.id]))}</span></div>`).join('')}</div>` : ''}
  </section>
  ${alone ? `<div class="card" style="margin-top:12px"><button class="row" data-a="invite"><span class="ic">${ico(IC.share)}</span><span class="t"><b>Invite your flatmates</b><small>Send them the link to join this flat</small></span></button></div>` : `
  <div class="card" style="margin-top:12px"><button class="row" data-a="simplify" aria-pressed="${prefs.simplify}"><span class="t"><b>Simplify debts</b><small>Whole flat settles in ${L.simp.length} payment${L.simp.length === 1 ? '' : 's'} instead of ${L.pair.length}</small></span><span class="sw ${prefs.simplify ? 'on' : ''}"></span></button></div>
  <div class="sec"><h3>Your balances</h3></div>
  <div class="card">${mine.length ? mine.map(bal).join('') : `<div class="empty">You're square with everyone.</div>`}</div>
  ${others.length ? `<div class="sec"><h3>Between flatmates</h3></div><div class="card">${others.map(t => `<div class="row">${av(t.from)}<span class="t"><b>${esc(mem(t.from).name)} owes ${esc(mem(t.to).name)}</b><small class="amt">${fm(t.amt)}</small></span><button class="btn sm ghost" data-a="settle" data-from="${esc(t.from)}" data-to="${esc(t.to)}" data-amt="${t.amt}">Paid?</button></div>`).join('')}</div>` : ''}`}
  <div class="sec"><h3>Recent expenses</h3>${data.expenses.length > 5 ? `<button data-a="tab" data-t="activity">See all</button>` : ''}</div>
  <div class="card">${[...data.expenses].sort(byDate).slice(0, 5).map(expRow).join('') || `<div class="empty">No expenses yet. Snap your first receipt.</div>`}</div>`;
}
const EMO = ['👍', '😂', '🙏', '❤️'];
function activity() {
  const ev = [...data.expenses.map(e => ({ ...e, k: 'expenses' })), ...data.settlements.map(s => ({ ...s, k: 'settlements' }))].sort(byDate);
  const body = ev.map(x => {
    const r = x.reactions || {};
    const re = `<div class="reacts">${EMO.map(m => { const l = r[m] || []; return `<button class="re ${l.includes(ME) ? 'on' : ''} ${l.length ? '' : 'z'}" data-a="react" data-k="${x.k}" data-id="${esc(x.id)}" data-e="${m}" aria-label="React ${m}">${m}${l.length ? ` <span>${l.length}</span>` : ''}</button>`; }).join('')}</div>`;
    if (x.k === 'settlements') return `<div><div class="row">${av(x.from, 'l')}<span class="t"><b>${esc(who(x.from))} paid ${x.to === ME ? 'you' : esc(mem(x.to).name)}</b><small>Settled up · ${dstr(x.date)}</small></span><span class="r amt pos">${fm(x.amt)}</span></div>${re}</div>`;
    return `<div><button class="row" data-a="open" data-id="${esc(x.id)}">${av(x.payer, 'l')}<span class="t"><b>${esc(who(x.payer))} ${x.recurring ? 'paid' : 'added'} ${esc(x.desc)}</b><small>${esc(x.cat)}${x.recurring ? ' · monthly' : ''} · ${dstr(x.date)}</small></span><span class="r"><span class="amt">${fm(totalOf(x))}</span>${myLine(x)}</span></button>${re}</div>`;
  }).join('');
  return header('Activity') + `<div class="card">${body || `<div class="empty">Nothing here yet.</div>`}</div>`;
}
function insights() {
  const cut = iso(Date.now() - 30 * 864e5), rec = data.expenses.filter(e => e.date > cut);
  const head = `<div class="top"><div><small>Last 30 days</small><h2>Insights</h2></div>${syncBadge()}</div>`;
  if (!rec.length) return head + `<div class="card"><div class="empty">Add an expense to see where the money goes.</div></div>`;
  const cat = {}, paid = {}, share = {}; let tot = 0;
  rec.forEach(e => { const t = totalOf(e); tot += t; cat[e.cat] = (cat[e.cat] || 0) + t; paid[e.payer] = (paid[e.payer] || 0) + t; addTo(share, sharesOf(e)); });
  const cats = Object.entries(cat).sort((a, b) => b[1] - a[1]), cmax = cats[0][1] || 1, pct = tot ? Math.round(cats[0][1] / tot * 100) : 0;
  const pmax = Math.max(...IDS.map(i => Math.max(paid[i] || 0, share[i] || 0)), 1);
  const top = [...IDS].sort((a, b) => ((paid[b] || 0) - (share[b] || 0)) - ((paid[a] || 0) - (share[a] || 0)))[0];
  return head + `<p class="find">${esc(cats[0][0])} took ${pct}% of the flat's spending</p>
  <div class="stats"><div class="card stat"><small>Flat spent</small><b>${fm(tot)}</b></div><div class="card stat"><small>Your share</small><b>${fm(share[ME])}</b></div></div>
  <div class="sec"><h3>By category</h3></div>
  <div class="card" style="padding-block:6px">${cats.map(([c, v]) => `<div class="brow"><span>${esc(c)}</span><span class="track"><i style="width:${v / cmax * 100}%"></i></span><span class="amt">${fm(v)}</span></div>`).join('')}</div>
  ${top ? `<div class="sec"><h3>${top === ME ? "You've" : esc(mem(top).name) + ' has'} fronted the most</h3></div>` : ''}
  <div class="card" style="padding-top:6px">${M.map(m => `<div class="pv">${av(m.id)}<div class="bars"><span class="track"><i style="width:${(paid[m.id] || 0) / pmax * 100}%"></i></span><span class="track"><i class="slate" style="width:${(share[m.id] || 0) / pmax * 100}%"></i></span></div><div class="r"><span class="amt">${fm(paid[m.id])}</span><small>share ${fm(share[m.id])}</small></div></div>`).join('')}
  <div class="legend"><span><i></i>Paid</span><span><i class="slate"></i>Their share</span></div></div>`;
}
function household() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  return `<div class="top"><div><small>${M.length} flatmate${M.length === 1 ? '' : 's'} · GBP</small><h2>${esc(data.household.name)}</h2></div>${syncBadge()}</div>
  ${mode === 'demo' ? `<div class="banner bad">Not connected to Firebase yet, so this flat lives on this phone only. Add your Firebase config to sync with flatmates.</div>` : ''}
  <button class="btn block" data-a="invite">${ico(IC.share)}Invite flatmates</button>
  <div class="sec"><h3>Flatmates</h3><button data-a="add-member">Add someone</button></div>
  <div class="card">${M.map(m => `<button class="row" data-a="${m.id === ME ? 'edit-me' : 'noop'}">${av(m.id, 'l')}<span class="t"><b>${esc(m.name)}${m.id === ME ? ' (you)' : ''}</b><small>${m.h ? esc(m.pay + ' · ' + m.h) : m.pay === 'Cash' ? 'Cash' : m.joined ? 'No payment details yet' : 'Invited, not joined yet'}</small></span>${m.id === ME ? '<span class="lnk" style="color:var(--mint-ink);font-weight:700;font-size:13px">Edit</span>' : ''}</button>`).join('')}</div>
  <div class="sec"><h3>Monthly bills</h3><button data-a="add-rec">Add bill</button></div>
  <div class="card">${data.recurring.map(r => `<div class="row">${catIcon(r.cat)}<span class="t"><b>${esc(r.desc)}</b><small>${esc(who(r.payer))} pays · added on the ${ordinal(r.day)}</small></span><span class="r amt">${fm(r.total)}</span><button class="x" data-a="del-rec" data-id="${esc(r.id)}" aria-label="Remove ${esc(r.desc)}">${ico(IC.trash)}</button></div>`).join('') || `<div class="empty">Rent, broadband and subscriptions can be added automatically each month.</div>`}</div>
  ${standalone ? '' : `<div class="sec"><h3>Put Splitly on your home screen</h3></div><div class="card"><div class="payto"><span class="t">${installEvt ? 'Install it like an app: full screen, with its own icon.' : ios ? 'In Safari, tap the Share button, then <b>Add to Home Screen</b>.' : 'Open your browser menu and choose <b>Install app</b> or <b>Add to Home screen</b>.'}</span>${installEvt ? `<button class="btn sm" data-a="install">Install</button>` : ''}</div></div>`}
  <div style="margin-top:22px"><button class="btn ghost block" data-a="leave">Leave this flat on this phone</button></div>
  <p class="hint" style="margin-top:12px">Anyone with the invite link can join and see this flat's expenses.</p>`;
}
const ordinal = n => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');

function welcome() {
  return `<div class="welcome">
    <div><span class="mark">${ico(IC.receipt)}</span><h1>Splitly</h1><p>Shared expenses for flatmates: snap a receipt, split it fairly and settle up in one tap.</p></div>
    <div class="stack"><button class="btn block" data-a="create">Start a flat</button><button class="btn ghost block" data-a="join-paste">I have an invite link</button></div>
    ${mode === 'demo' ? `<p class="hint">Demo mode: not connected to Firebase, so data stays on this device.</p>` : `<p class="hint">Your flat syncs to everyone who joins with your link.</p>`}
  </div>`;
}
function renderTabs() {
  const bar = $('#tabbar');
  if (!dev || !data?.household) { bar.hidden = true; return; }
  bar.hidden = false;
  const t = (id, label) => `<button class="tab ${tab === id ? 'on' : ''}" data-a="tab" data-t="${id}" aria-current="${tab === id}">${ico(IC[id])}${label}</button>`;
  bar.innerHTML = t('home', 'Home') + t('activity', 'Activity') + `<button class="fab" data-a="add" aria-label="Add expense">${ico(IC.plus)}</button>` + t('insights', 'Insights') + t('household', 'Flat');
}
function render(keep) {
  const sc = $('#screen'), y = sc.scrollTop;
  if (!dev) sc.innerHTML = welcome();
  else if (!data) sc.innerHTML = `<div class="loading">Loading your flat…</div>`;
  else if (!data.household) sc.innerHTML = `<div class="welcome"><div><h1 style="font-size:32px">Can't find this flat</h1><p>It may have been removed, or you're offline.</p></div><button class="btn ghost block" data-a="leave-now">Start again</button></div>`;
  else if (!IDS.includes(ME)) sc.innerHTML = `<div class="welcome"><div><h1 style="font-size:32px">You're not in this flat</h1><p>You may have been removed. Rejoin with the invite link.</p></div><button class="btn ghost block" data-a="leave-now">Start again</button></div>`;
  else sc.innerHTML = ({ home, activity, insights, household })[tab]();
  sc.scrollTop = keep ? y : 0;
  renderTabs();
}

// ---------------------------------------------------------------- sheets
function newDraft() { return { step: 'capture', src: null, merchant: '', date: today(), cat: 'Groceries', payer: ME, items: [], extra: 0, manual: 0, mode: 'equal', eq: [...IDS], exact: {}, pct: Object.fromEntries(IDS.map((i, k) => [i, +(100 / IDS.length).toFixed(2) + (k === 0 ? +(100 - (+(100 / IDS.length).toFixed(2)) * IDS.length).toFixed(2) : 0)])), shr: Object.fromEntries(IDS.map(i => [i, 1])), note: '', err: '', prog: 0 }; }
const dTotal = () => D.src === 'receipt' ? D.items.reduce((a, i) => a + i.amt, 0) + D.extra : D.manual;
async function startScan(file) {
  const tok = ++scanToken;
  if (D.img) URL.revokeObjectURL(D.img);
  Object.assign(D, { img: URL.createObjectURL(file), step: 'scanning', err: '', prog: 0, stage: 'Getting the reader ready…' });
  renderSheet();
  try {
    const { readReceipt } = await import('./ocr.js');
    const r = await readReceipt(file, m => {
      if (tok !== scanToken || !D) return;
      D.prog = m.status === 'recognizing text' ? m.progress : 0;
      D.stage = m.status === 'recognizing text' ? 'Reading items and prices…' : 'Getting the reader ready… (first time only)';
      const p = $('#prog'), s = $('#stage'); if (p) p.style.width = Math.round(D.prog * 100) + '%'; if (s) s.textContent = D.stage;
    });
    if (tok !== scanToken || !D) return;
    Object.assign(D, { step: 'review', src: 'receipt', merchant: r.merchant, date: r.date && r.date <= today() ? r.date : today(), cat: r.cat, extra: r.extra, items: r.items.map(i => ({ ...i, who: [...IDS] })), mode: 'items', note: `Found ${r.items.length} item${r.items.length === 1 ? '' : 's'}${r.extra ? ` and ${fm(Math.abs(r.extra))} ${r.extra > 0 ? 'in lines it couldn’t read' : 'of savings'}` : ''}. Check them against the receipt.` });
    renderSheet();
  } catch (e) {
    if (tok !== scanToken || !D) return;
    console.error(e);
    D.step = 'capture';
    D.err = e.code === 'no_items' ? "Couldn't find any prices. Try a flatter, brighter photo, or enter it manually." : "The receipt reader didn't load. Check your connection, or enter it manually.";
    renderSheet();
  }
}
function draftExpense() {
  const e = { date: D.date || today(), desc: D.merchant.trim() || 'Expense', cat: D.cat, payer: D.payer, mode: D.mode, by: ME, at: Date.now() };
  if (D.mode === 'items') { e.items = D.items.map(i => ({ name: i.name.trim() || 'Item', amt: i.amt, who: IDS.filter(x => i.who.includes(x)) })); e.extra = D.extra; }
  else e.total = dTotal();
  if (D.mode === 'equal') e.ids = IDS.filter(x => D.eq.includes(x));
  if (D.mode === 'exact') e.amts = Object.fromEntries(IDS.filter(i => D.exact[i]).map(i => [i, D.exact[i]]));
  if (D.mode === 'percent') e.amts = Object.fromEntries(IDS.filter(i => +D.pct[i]).map(i => [i, +D.pct[i]]));
  if (D.mode === 'shares') e.amts = Object.fromEntries(IDS.filter(i => D.shr[i]).map(i => [i, D.shr[i]]));
  return e;
}
function problem() {
  const t = dTotal();
  if (t <= 0) return 'Add an amount first';
  if (D.mode === 'equal' && !D.eq.length) return 'Pick at least one person';
  if (D.mode === 'items') { if (D.items.some(i => i.amt > 0 && !i.who.length)) { const n = D.items.filter(i => !i.who.length).length; return `${n} item${n > 1 ? 's' : ''} not assigned yet`; } if (!D.items.some(i => i.who.length && i.amt > 0)) return 'Assign at least one item'; }
  if (D.mode === 'exact') { const d = t - IDS.reduce((a, i) => a + (D.exact[i] || 0), 0); if (d) return d > 0 ? `${fm(d)} left to assign` : `${fm(-d)} over the total`; }
  if (D.mode === 'percent') { const s = IDS.reduce((a, i) => a + (+D.pct[i] || 0), 0); if (Math.abs(s - 100) > .001) return s < 100 ? `${+(100 - s).toFixed(2)}% left to assign` : `${+(s - 100).toFixed(2)}% too much`; }
  if (D.mode === 'shares' && !IDS.some(i => D.shr[i] > 0)) return 'Give someone at least one share';
  return '';
}
function updateSum() {
  const el = $('#sum'); if (!el) return;
  const p = problem(), sh = sharesOf(draftExpense());
  el.innerHTML = M.map(m => `<div>${av(m.id, 's')}<span>${fm(sh[m.id] || 0)}</span></div>`).join('');
  const m = $('#msg'); m.textContent = p || `Adds up to ${fm(dTotal())}. Pennies split fairly.`; m.className = 'msg ' + (p ? 'neg' : 'pos');
  $('#save').disabled = !!p;
}
const MODES = { items: 'Items', equal: 'Equal', exact: 'Exact', percent: '%', shares: 'Shares' };
const close = `<button class="x" data-a="close" aria-label="Close">${ico(IC.x)}</button>`;
const chk = on => `<span class="chk ${on ? 'on' : ''}">${on ? ico(IC.check) : ''}</span>`;
const payerChips = (cur, act = 'payer') => `<div class="chips">${M.map(m => `<button class="chip ${cur === m.id ? 'on' : ''}" data-a="${act}" data-v="${esc(m.id)}">${av(m.id)}${esc(who(m.id))}</button>`).join('')}</div>`;
const catChips = cur => `<div class="chips">${CATS.map(c => `<button class="chip ${cur === c ? 'on' : ''}" data-a="cat" data-v="${c}">${c}</button>`).join('')}</div>`;
function addSheet() {
  if (D.step === 'capture') return `<div class="sh-head"><b>Add expense</b>${close}</div><div class="sh-body">
    ${D.err ? `<div class="banner bad">${esc(D.err)}</div>` : ''}
    ${cameraSupported() && !D.camFail
      ? `<button class="cap" data-a="camera"><span class="ic">${ico(IC.cam)}</span><b>Scan a receipt</b><span>Hold your phone over it and Splitly snaps it for you. Nothing is uploaded.</span></button>`
      : `<label class="cap" for="file-cam"><span class="ic">${ico(IC.cam)}</span><b>Take a photo of the receipt</b><span>Splitly reads the items and prices on your phone. Nothing is uploaded.</span></label>`}
    <input id="file-cam" type="file" accept="image/*" capture="environment" hidden>
    <input id="file" type="file" accept="image/*" hidden>
    <div class="stack"><label class="btn ghost block" for="file">Choose a photo</label><button class="btn ghost block" data-a="manual">Enter it manually</button></div></div>`;
  if (D.step === 'scanning') return `<div class="sh-head"><b>Reading receipt</b>${close}</div><div class="sh-body">
    <div class="scan"><img src="${D.img}" alt="Your receipt"></div>
    <div class="prog"><i id="prog" style="width:${Math.round(D.prog * 100)}%"></i></div><p class="scanmsg" id="stage">${esc(D.stage)}</p>
    <button class="btn ghost block" data-a="cancel-scan">Cancel</button></div>`;
  if (D.step === 'review') {
    const r = D.src === 'receipt';
    return `<div class="sh-head"><button class="x" data-a="back" aria-label="Back">${ico(IC.back)}</button><b>Check the details</b>${close}</div><div class="sh-body">
    ${D.note ? `<div class="banner">${esc(D.note)}</div>` : ''}
    <label class="fld"><span>What was it?</span><input type="text" id="f-merchant" data-f="merchant" value="${esc(D.merchant)}" placeholder="e.g. Tesco, Electricity" maxlength="60"></label>
    <div class="two"><label class="fld"><span>Date</span><input type="date" data-f="date" value="${esc(D.date)}"></label>
    <label class="fld"><span>Total</span>${r ? `<span class="tot" id="dtotal">${fm(dTotal())}</span>` : `<input type="text" inputmode="decimal" data-f="manual" value="${D.manual ? (D.manual / 100).toFixed(2) : ''}" placeholder="£0.00">`}</label></div>
    ${r ? `<span class="lab">Items</span>${D.items.map((i, k) => `<div class="irow"><input type="text" id="f-in${k}" data-f="iname" data-i="${k}" value="${esc(i.name)}" aria-label="Item name" maxlength="60"><input class="p" type="text" inputmode="decimal" data-f="iamt" data-i="${k}" value="${(i.amt / 100).toFixed(2)}" aria-label="Price"><button class="x" data-a="del-item" data-i="${k}" aria-label="Remove item">${ico(IC.trash)}</button></div>`).join('')}
      <button class="btn sm ghost" data-a="add-item" style="margin-bottom:14px">${ico(IC.plus)}Add item</button>
      <label class="fld"><span>Other lines, service or discounts (shared by item)</span><input type="text" inputmode="decimal" data-f="extra" value="${(D.extra / 100).toFixed(2)}"></label>` : ''}
    <span class="lab">Category</span>${catChips(D.cat)}
    <span class="lab">Paid by</span>${payerChips(D.payer)}
    </div><div class="sh-foot"><button class="btn block" data-a="to-split">Next: split it</button></div>`;
  }
  const modes = D.src === 'receipt' ? ['items', 'equal', 'exact', 'percent', 'shares'] : ['equal', 'exact', 'percent', 'shares'];
  let body = '';
  if (D.mode === 'equal') body = `<div class="chips"><button class="chip" data-a="eq-set" data-v="all">Everyone</button>${M.length > 2 ? `<button class="chip" data-a="eq-set" data-v="notme">Everyone except me</button>` : ''}</div>
    <div class="card">${M.map(m => `<button class="prow" data-a="eq" data-id="${esc(m.id)}" aria-pressed="${D.eq.includes(m.id)}">${av(m.id)}<span class="n">${esc(who(m.id))}</span>${chk(D.eq.includes(m.id))}</button>`).join('')}</div>`;
  if (D.mode === 'items') body = `<div class="chips"><button class="chip" data-a="it-all">Everyone on every line</button></div><p class="lab">Tap who shares each item.</p>
    <div class="card">${D.items.map((i, k) => `<div class="srow"><div class="h"><span>${esc(i.name)}</span><span class="amt">${fm(i.amt)}</span></div><div class="tg">${M.map(m => `<button class="avt ${i.who.includes(m.id) ? 'on' : ''}" style="background:${esc(m.c)}" data-a="it" data-i="${k}" data-id="${esc(m.id)}" aria-pressed="${i.who.includes(m.id)}" aria-label="${esc(who(m.id))}">${esc(m.name[0].toUpperCase())}</button>`).join('')}</div></div>`).join('')}</div>
    ${D.extra ? `<p class="lab" style="margin-top:12px">${fm(D.extra)} extra is spread in proportion to each person's items.</p>` : ''}`;
  if (D.mode === 'exact') body = `<div class="card">${M.map(m => `<label class="prow">${av(m.id)}<span class="n">${esc(who(m.id))}</span><input type="text" inputmode="decimal" data-f="exact" data-id="${esc(m.id)}" value="${D.exact[m.id] ? (D.exact[m.id] / 100).toFixed(2) : ''}" placeholder="£0.00"></label>`).join('')}</div>`;
  if (D.mode === 'percent') body = `<div class="card">${M.map(m => `<label class="prow">${av(m.id)}<span class="n">${esc(who(m.id))}</span><input type="text" inputmode="decimal" data-f="pct" data-id="${esc(m.id)}" value="${D.pct[m.id] ?? ''}" placeholder="0">%</label>`).join('')}</div>`;
  if (D.mode === 'shares') body = `<p class="lab">Handy when someone brings a guest.</p><div class="card">${M.map(m => `<div class="prow">${av(m.id)}<span class="n">${esc(who(m.id))}</span><span class="step"><button data-a="shr" data-id="${esc(m.id)}" data-d="-1" aria-label="Fewer shares">−</button><b>${D.shr[m.id] || 0}</b><button data-a="shr" data-id="${esc(m.id)}" data-d="1" aria-label="More shares">+</button></span></div>`).join('')}</div>`;
  return `<div class="sh-head"><button class="x" data-a="back" aria-label="Back">${ico(IC.back)}</button><b>Split ${fm(dTotal())}</b>${close}</div><div class="sh-body">
    <p class="lab" style="margin-top:0">${esc(D.merchant || 'Expense')} · paid by ${esc(who(D.payer)).replace(/^You$/, 'you')}</p>
    <div class="seg" style="grid-template-columns:repeat(${modes.length},minmax(0,1fr))">${modes.map(m => `<button class="${D.mode === m ? 'on' : ''}" data-a="mode" data-v="${m}">${MODES[m]}</button>`).join('')}</div>${body}</div>
    <div class="sh-foot"><div class="sum" id="sum"></div><div class="msg" id="msg"></div><button class="btn block" id="save" data-a="save">Save expense</button></div>`;
}
function expSheet(e) {
  const sh = sharesOf(e), modeTxt = { equal: 'split equally', items: 'split by item', exact: 'exact amounts', percent: 'split by %', shares: 'split by shares' }[e.mode];
  return `<div class="sh-head"><b></b>${close}</div><div class="sh-body">
  <div class="dhead">${catIcon(e.cat)}<h4>${esc(e.desc)}</h4><div class="amt">${fm(totalOf(e))}</div></div>
  <div class="meta"><span>${esc(who(e.payer))} paid</span><span>${dstr(e.date)}</span><span>${esc(e.cat)}</span><span>${modeTxt}</span>${e.recurring ? '<span>monthly bill</span>' : e.by && e.by !== e.payer ? `<span>added by ${esc(who(e.by))}</span>` : ''}</div>
  <span class="lab">Shares</span><div class="card">${Object.keys(sh).filter(i => sh[i]).map(i => `<div class="row">${av(i)}<span class="t"><b>${esc(who(i))}</b></span><span class="amt">${fm(sh[i])}</span></div>`).join('')}</div>
  ${e.mode === 'items' ? `<span class="lab" style="margin-top:18px">Items</span><div class="card">${e.items.map(i => `<div class="row"><span class="t"><b>${esc(i.name)}</b></span><span class="avs">${i.who.map(p => av(p, 's')).join('')}</span><span class="amt">${fm(i.amt)}</span></div>`).join('')}${e.extra ? `<div class="row"><span class="t"><b>${e.extra < 0 ? 'Savings' : 'Other lines and extras'}</b><small>Spread by item share</small></span><span class="amt">${fm(e.extra)}</span></div>` : ''}</div>` : ''}
  </div><div class="sh-foot">${sheet.confirm ? `<div class="two"><button class="btn ghost" data-a="del-no">Keep it</button><button class="btn coral" data-a="del-yes">Delete for everyone</button></div>` : `<button class="btn danger block" data-a="del">${ico(IC.trash)}Delete expense</button>`}</div>`;
}
function settleSheet() {
  const s = sheet;
  if (s.done) return `<div class="sh-body"><div class="done"><svg viewBox="0 0 96 96"><circle cx="48" cy="48" r="46"/><path d="M28 49l13 13 27-28"/></svg><b>${fm(s.paid)} recorded</b><span style="color:var(--mute)">Balances updated for everyone.</span></div></div>`;
  const title = s.from === ME ? `Pay ${esc(mem(s.to).name)}` : s.to === ME ? `Did ${esc(mem(s.from).name)} pay you?` : `${esc(mem(s.from).name)} paid ${esc(mem(s.to).name)}`;
  const r = mem(s.to);
  return `<div class="sh-head"><b>${title}</b>${close}</div><div class="sh-body">
    <div class="pair">${av(s.from, 'l')}${ico(IC.arrow)}${av(s.to, 'l')}</div>
    <label class="bigamt"><span>£</span><input type="text" inputmode="decimal" data-f="setamt" value="${(s.amt / 100).toFixed(2)}" aria-label="Amount"></label>
    ${s.from === ME ? (r.h ? `<div class="card"><div class="payto"><span class="t"><small>Pay ${esc(r.name)} by ${esc(r.pay)}</small><b>${esc(r.h)}</b></span><button class="btn sm ghost" data-a="copy" data-v="${esc(r.h)}">${ico(IC.copy)}Copy</button></div></div>` : `<div class="banner">${esc(r.name)} hasn't added payment details${r.pay === 'Cash' ? ': they prefer cash' : ''}.</div>`)
    + `<p class="lab" style="margin-top:12px">Send it in your banking app, then mark it paid so everyone's balance updates.</p>`
    : s.to === ME ? `<button class="btn ghost block" data-a="nudge">${ico(IC.share)}Send ${esc(mem(s.from).name)} a friendly nudge</button><p class="lab" style="margin-top:12px;text-align:center">Mark it paid once the money has arrived.</p>` : `<p class="lab" style="text-align:center">Record a payment that's already been made.</p>`}
  </div><div class="sh-foot"><button class="btn block" data-a="pay" id="paybtn">Mark ${fm(s.amt)} as paid</button></div>`;
}
const PAYF = m => `<span class="lab">How should flatmates pay ${m ? 'you' : 'them'}?</span><div class="chips">${PAYS.map(p => `<button class="chip ${sheet.pay === p ? 'on' : ''}" data-a="pay-pick" data-v="${p}">${p}</button>`).join('')}</div>
  ${sheet.pay && sheet.pay !== 'Cash' ? `<label class="fld"><span>${sheet.pay === 'Bank transfer' ? 'Sort code and account number' : sheet.pay + ' link or username'}</span><input type="text" data-f="h" value="${esc(sheet.handle || '')}" placeholder="${{ Monzo: 'monzo.me/yourname', Revolut: '@yourname', PayPal: 'paypal.me/yourname', 'Bank transfer': '12-34-56 · 12345678' }[sheet.pay]}" maxlength="60"></label>` : ''}`;
function formSheet() {
  const s = sheet;
  if (s.type === 'create') return `<div class="sh-head"><b>Start a flat</b>${close}</div><div class="sh-body">
    <label class="fld"><span>Flat name</span><input type="text" id="f-flat" data-f="flat" value="${esc(s.flat || '')}" placeholder="e.g. Flat 4, Elm Row" maxlength="40"></label>
    <label class="fld"><span>Your name</span><input type="text" data-f="name" value="${esc(s.name || '')}" placeholder="First name" maxlength="24"></label>
    ${PAYF(true)}</div><div class="sh-foot"><button class="btn block" data-a="create-go">Create flat</button></div>`;
  if (s.type === 'join-paste') return `<div class="sh-head"><b>Join a flat</b>${close}</div><div class="sh-body">
    <label class="fld"><span>Paste the invite link</span><input type="text" id="f-link" data-f="link" value="${esc(s.link || '')}" placeholder="https://…#join=…"></label></div>
    <div class="sh-foot"><button class="btn block" data-a="join-link">Continue</button></div>`;
  if (s.type === 'join') {
    if (!s.h) return `<div class="sh-head"><b>Join a flat</b>${close}</div><div class="sh-body"><p class="scanmsg">${s.err ? esc(s.err) : 'Finding the flat…'}</p></div>`;
    const members = Object.entries(s.h.members || {}).map(([id, m]) => ({ id, ...m })).sort((a, b) => (a.at || 0) - (b.at || 0));
    return `<div class="sh-head"><b>Join ${esc(s.h.name)}</b>${close}</div><div class="sh-body">
      <span class="lab">Which one are you?</span>
      <div class="card" style="margin-bottom:16px">${members.map(m => `<button class="prow" data-a="claim" data-id="${esc(m.id)}">${`<span class="av" style="background:${esc(m.c)}">${esc(m.name[0].toUpperCase())}</span>`}<span class="n">${esc(m.name)}</span>${chk(s.claim === m.id)}</button>`).join('')}
      <button class="prow" data-a="claim" data-id="new"><span class="av" style="background:var(--line);color:var(--ink)">+</span><span class="n">I'm not on the list</span>${chk(s.claim === 'new')}</button></div>
      ${s.claim === 'new' ? `<label class="fld"><span>Your name</span><input type="text" data-f="name" value="${esc(s.name || '')}" placeholder="First name" maxlength="24"></label>` : ''}
      ${s.claim ? PAYF(true) : ''}</div><div class="sh-foot"><button class="btn block" data-a="join-go" ${s.claim ? '' : 'disabled'}>Join flat</button></div>`;
  }
  if (s.type === 'edit-me') return `<div class="sh-head"><b>Your details</b>${close}</div><div class="sh-body">
    <label class="fld"><span>Your name</span><input type="text" data-f="name" value="${esc(s.name || '')}" maxlength="24"></label>${PAYF(true)}</div>
    <div class="sh-foot"><button class="btn block" data-a="edit-me-go">Save</button></div>`;
  if (s.type === 'add-member') return `<div class="sh-head"><b>Add a flatmate</b>${close}</div><div class="sh-body">
    <p class="lab">Add them now so you can split with them straight away. When they open the invite link, they'll pick their name.</p>
    <label class="fld"><span>Their name</span><input type="text" id="f-mname" data-f="name" value="${esc(s.name || '')}" placeholder="First name" maxlength="24"></label></div>
    <div class="sh-foot"><button class="btn block" data-a="add-member-go">Add flatmate</button></div>`;
  if (s.type === 'add-rec') return `<div class="sh-head"><b>Add a monthly bill</b>${close}</div><div class="sh-body">
    <label class="fld"><span>What is it?</span><input type="text" id="f-rdesc" data-f="desc" value="${esc(s.desc || '')}" placeholder="e.g. Rent, Broadband, Netflix" maxlength="40"></label>
    <div class="two"><label class="fld"><span>Amount</span><input type="text" inputmode="decimal" data-f="ramt" value="${s.amt ? (s.amt / 100).toFixed(2) : ''}" placeholder="£0.00"></label>
    <label class="fld"><span>Day of month (1–28)</span><input type="number" min="1" max="28" data-f="day" value="${s.day}"></label></div>
    <span class="lab">Category</span>${catChips(s.cat)}
    <span class="lab">Paid by</span>${payerChips(s.payer)}
    <span class="lab">Split equally between</span><div class="chips">${M.map(m => `<button class="chip ${s.ids.includes(m.id) ? 'on' : ''}" data-a="rec-id" data-v="${esc(m.id)}">${av(m.id)}${esc(who(m.id))}</button>`).join('')}</div>
    </div><div class="sh-foot"><button class="btn block" data-a="add-rec-go">Add bill</button></div>`;
  if (s.type === 'leave') return `<div class="sh-head"><b>Leave this flat?</b>${close}</div><div class="sh-body"><p>Splitly will forget this flat on this phone. Your expenses stay for your flatmates, and you can rejoin with the invite link.</p></div>
    <div class="sh-foot"><div class="two"><button class="btn ghost" data-a="close">Cancel</button><button class="btn coral" data-a="leave-now">Leave</button></div></div>`;
  return '';
}
function renderSheet(keep) {
  const el = $('#sheet'), body = el.querySelector('.sh-body'), y = body ? body.scrollTop : 0;
  if (!sheet) { el.classList.remove('open'); $('#scrim').classList.remove('open'); return; }
  let html;
  if (sheet.type === 'add') html = addSheet();
  else if (sheet.type === 'exp') { const e = data?.expenses.find(x => x.id === sheet.id); if (!e) { closeSheet(); return; } html = expSheet(e); }
  else if (sheet.type === 'settle') html = settleSheet();
  else html = formSheet();
  el.innerHTML = '<div class="grab"></div>' + html;
  const nb = el.querySelector('.sh-body'); if (nb && keep) nb.scrollTop = y;
  el.classList.add('open'); $('#scrim').classList.add('open');
  if (sheet.type === 'add' && D.step === 'split') updateSum();
  for (const id of ['#file', '#file-cam']) { const f = $(id); if (f) f.onchange = () => f.files[0] && startScan(f.files[0]); }
}
function openSheet(s, focus) { sheet = s; renderSheet(); if (focus) setTimeout(() => $(focus)?.focus(), 320); }
function closeSheet() { scanToken++; sheet = null; if (D?.img) URL.revokeObjectURL(D.img); D = null; renderSheet(); }
const reSheet = () => renderSheet(true);

// ---------------------------------------------------------------- actions
const member = (name, idx) => ({ name: name.trim().slice(0, 24), c: PALETTE[idx % PALETTE.length], pay: sheet.pay || '', h: (sheet.pay && sheet.pay !== 'Cash' ? (sheet.handle || '').trim() : ''), at: Date.now(), joined: true });
async function joinFrom(hid) {
  openSheet({ type: 'join', hid, h: null });
  try {
    const h = await store.getHousehold(hid);
    if (!sheet || sheet.hid !== hid) return;
    if (!h) { sheet.err = mode === 'demo' ? "That flat isn't on this device. Invite links only work across phones once Firebase is connected." : "That invite link doesn't match a flat. Ask for a fresh one."; }
    sheet.h = h; renderSheet();
  } catch (e) { console.error(e); if (sheet) { sheet.err = setupMsg(e) || "Couldn't reach Splitly. Check your connection and try again."; renderSheet(); } }
}
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a, d = b.dataset;
  const hid = dev?.hid;
  try {
    switch (a) {
      case 'noop': break;
      case 'tab': tab = d.t; render(); break;
      case 'add': D = newDraft(); openSheet({ type: 'add' }); break;
      case 'close': closeSheet(); break;
      case 'open': openSheet({ type: 'exp', id: d.id }); break;
      case 'simplify': prefs.simplify = !prefs.simplify; ls.set('splitly-prefs', prefs); render(true); break;
      case 'settle': openSheet({ type: 'settle', from: d.from, to: d.to, amt: +d.amt }); break;
      case 'pay': {
        const amt = sheet.amt; if (amt <= 0) { toast('Enter an amount first'); break; }
        const s = { from: sheet.from, to: sheet.to, amt, date: today(), by: ME, at: Date.now() };
        sheet.done = true; sheet.paid = amt; renderSheet();
        store.put(hid, 'settlements', newId(12), s).catch(fail);
        setTimeout(() => {
          if (sheet?.done) closeSheet();
          const n = ledger(IDS, data.expenses, data.settlements).net;
          if (IDS.every(i => !n[i])) { confetti(); toast("Everyone's square!"); } else toast('Payment recorded');
        }, 1100);
        break;
      }
      case 'nudge': shareOrCopy(`Hey ${mem(sheet.from).name}! Quick one from Splitly: you owe me ${fm(sheet.amt)} for ${data.household.name}. No rush 🙂`); break;
      case 'copy': try { await navigator.clipboard.writeText(d.v); toast('Copied'); } catch (e) { toast('Copy failed'); } break;
      case 'invite': shareOrCopy(`Join ${data.household.name} on Splitly so we can split bills:`, inviteUrl()); break;
      case 'install': if (installEvt) { installEvt.prompt(); installEvt = null; render(true); } break;
      case 'react': {
        const coll = d.k, x = data[coll].find(v => v.id === d.id); if (!x) break;
        const on = !(x.reactions?.[d.e] || []).includes(ME);
        await store.react(hid, coll, d.id, d.e, ME, on); break;
      }
      case 'del': sheet.confirm = true; renderSheet(true); break;
      case 'del-no': sheet.confirm = false; renderSheet(true); break;
      case 'del-yes': { const id = sheet.id, e = data.expenses.find(x => x.id === id); closeSheet(); store.remove(hid, 'expenses', id).catch(fail); toast(`Deleted ${e ? e.desc : 'expense'}`); break; }
      case 'camera':
        openCamera({
          host: $('#app'),
          onCapture: blob => { if (D) startScan(blob); },
          onError: e => {
            if (!D) return;
            D.camFail = true;
            D.err = e && e.name === 'NotAllowedError' ? 'Camera access is blocked. Allow it in your browser settings, or take a photo instead.' : "Couldn't start the camera. Take a photo instead.";
            renderSheet();
          }
        });
        break;
      case 'cancel-scan': scanToken++; D.step = 'capture'; renderSheet(); break;
      case 'manual': Object.assign(D, { step: 'review', src: 'manual', mode: 'equal', note: '' }); renderSheet(); setTimeout(() => $('#f-merchant')?.focus(), 320); break;
      case 'back': D.step = D.step === 'split' ? 'review' : 'capture'; renderSheet(); break;
      case 'add-item': D.items.push({ name: '', amt: 0, who: [...IDS] }); reSheet(); setTimeout(() => $('#f-in' + (D.items.length - 1))?.focus(), 50); break;
      case 'del-item': D.items.splice(+d.i, 1); reSheet(); break;
      case 'cat': (D && sheet.type === 'add' ? D : sheet).cat = d.v; reSheet(); break;
      case 'payer': (D && sheet.type === 'add' ? D : sheet).payer = d.v; reSheet(); break;
      case 'to-split':
        if (!D.merchant.trim()) { toast('Say what it was for'); $('#f-merchant')?.focus(); break; }
        if (dTotal() <= 0) { toast('Add an amount first'); break; }
        if (D.src !== 'receipt' && D.mode === 'items') D.mode = 'equal';
        D.step = 'split'; renderSheet(); break;
      case 'mode':
        if (d.v === 'exact' && !IDS.some(i => D.exact[i])) D.exact = alloc(dTotal(), IDS.map(i => [i, 1]));
        D.mode = d.v; reSheet(); break;
      case 'eq': D.eq = D.eq.includes(d.id) ? D.eq.filter(x => x !== d.id) : IDS.filter(x => x === d.id || D.eq.includes(x)); reSheet(); break;
      case 'eq-set': D.eq = d.v === 'all' ? [...IDS] : IDS.filter(x => x !== ME); reSheet(); break;
      case 'it': { const i = D.items[+d.i]; i.who = i.who.includes(d.id) ? i.who.filter(x => x !== d.id) : IDS.filter(x => x === d.id || i.who.includes(x)); reSheet(); break; }
      case 'it-all': D.items.forEach(i => i.who = [...IDS]); reSheet(); break;
      case 'shr': D.shr[d.id] = Math.max(0, Math.min(9, (D.shr[d.id] || 0) + +d.d)); reSheet(); break;
      case 'save': {
        if (problem()) break;
        const e = draftExpense(); closeSheet(); tab = 'home'; render();
        store.put(hid, 'expenses', newId(12), e).catch(fail);
        toast(`Added ${e.desc} · ${fm(totalOf(e))}`); break;
      }
      // ---- flat setup
      case 'create': openSheet({ type: 'create', pay: 'Monzo' }, '#f-flat'); break;
      case 'join-paste': openSheet({ type: 'join-paste' }, '#f-link'); break;
      case 'join-link': { const m = String(sheet.link || '').match(/join=([A-Za-z0-9]{12,40})/) || String(sheet.link || '').trim().match(/^([A-Za-z0-9]{12,40})$/); if (!m) { toast("That doesn't look like a Splitly invite link"); break; } joinFrom(m[1]); break; }
      case 'pay-pick': sheet.pay = d.v; reSheet(); break;
      case 'create-go': {
        if (!(sheet.flat || '').trim() || !(sheet.name || '').trim()) { toast('Add a flat name and your name'); break; }
        b.disabled = true;
        const mid = newId(10);
        const id = await store.createHousehold({ name: sheet.flat.trim().slice(0, 40), currency: 'GBP', members: { [mid]: member(sheet.name, 0) } });
        setDev({ hid: id, mid }); closeSheet(); tab = 'home'; connect();
        setTimeout(() => toast('Flat created. Invite your flatmates from the Flat tab.'), 400);
        break;
      }
      case 'claim': sheet.claim = d.id; if (d.id !== 'new') { const m = sheet.h.members[d.id]; sheet.pay = m.pay || sheet.pay || 'Monzo'; sheet.handle = m.h || ''; } else sheet.pay ||= 'Monzo'; reSheet(); break;
      case 'join-go': {
        const s = sheet; if (!s.claim) break;
        const n = Object.keys(s.h.members || {}).length;
        let mid = s.claim, m;
        if (mid === 'new') {
          if (!(s.name || '').trim()) { toast('Add your name'); break; }
          mid = newId(10); m = member(s.name, n);
        } else {
          const old = s.h.members[mid];
          m = { ...old, joined: true, pay: s.pay || old.pay || '', h: s.pay && s.pay !== 'Cash' ? (s.handle ?? old.h ?? '').trim() : '' };
        }
        b.disabled = true;
        await store.setMember(s.hid, mid, m);
        setDev({ hid: s.hid, mid }); history.replaceState(null, '', location.pathname); closeSheet(); tab = 'home'; connect();
        toast(`Welcome to ${s.h.name}!`); break;
      }
      case 'edit-me': { const m = mem(ME); openSheet({ type: 'edit-me', name: m.name, pay: m.pay || 'Monzo', handle: m.h }); break; }
      case 'edit-me-go': {
        if (!(sheet.name || '').trim()) { toast('Add your name'); break; }
        const m = { ...mem(ME), name: sheet.name.trim().slice(0, 24), pay: sheet.pay || '', h: sheet.pay && sheet.pay !== 'Cash' ? (sheet.handle || '').trim() : '' };
        delete m.id; closeSheet(); store.setMember(hid, ME, m).catch(fail); toast('Saved'); break;
      }
      case 'add-member': openSheet({ type: 'add-member' }, '#f-mname'); break;
      case 'add-member-go': {
        if (!(sheet.name || '').trim()) { toast('Add their name'); break; }
        const m = { name: sheet.name.trim().slice(0, 24), c: PALETTE[M.length % PALETTE.length], pay: '', h: '', at: Date.now(), joined: false };
        closeSheet(); store.setMember(hid, newId(10), m).catch(fail); toast(`Added ${m.name}`); break;
      }
      case 'add-rec': openSheet({ type: 'add-rec', day: new Date().getDate() > 28 ? 1 : new Date().getDate(), cat: 'Utilities', payer: ME, ids: [...IDS] }, '#f-rdesc'); break;
      case 'rec-id': sheet.ids = sheet.ids.includes(d.v) ? sheet.ids.filter(x => x !== d.v) : IDS.filter(x => x === d.v || sheet.ids.includes(x)); reSheet(); break;
      case 'add-rec-go': {
        const s = sheet, day = Math.max(1, Math.min(28, Math.round(+s.day || 1)));
        if (!(s.desc || '').trim() || !(s.amt > 0) || !s.ids.length) { toast('Add a name, an amount and who shares it'); break; }
        const now = new Date(), start = now.getDate() >= day ? monthKey(new Date(now.getFullYear(), now.getMonth() + 1, 1)) : monthKey(now);
        closeSheet();
        store.put(hid, 'recurring', newId(10), { desc: s.desc.trim().slice(0, 40), total: s.amt, day, cat: s.cat, payer: s.payer, ids: s.ids, start, by: ME, at: Date.now() }).catch(fail);
        toast(`Added. First one posts on the ${ordinal(day)} ${start === monthKey() ? 'this month' : 'next month'}.`); break;
      }
      case 'del-rec': store.remove(hid, 'recurring', d.id).catch(fail); toast('Monthly bill removed'); break;
      case 'leave': openSheet({ type: 'leave' }); break;
      case 'leave-now': unwatch?.(); unwatch = null; setDev(null); data = null; closeSheet(); render(); break;
    }
  } catch (e) { fail(e); b.disabled = false; }
});
document.addEventListener('input', ev => {
  const t = ev.target, f = t.dataset.f; if (!f || !sheet) return;
  if (f === 'setamt') { sheet.amt = Math.max(0, toP(t.value)); const p = $('#paybtn'); if (p) p.textContent = `Mark ${fm(sheet.amt)} as paid`; return; }
  if (['flat', 'name', 'link', 'desc'].includes(f)) { sheet[f] = t.value; return; }
  if (f === 'h') { sheet.handle = t.value; return; }
  if (f === 'ramt') { sheet.amt = Math.max(0, toP(t.value)); return; }
  if (f === 'day') { sheet.day = t.value; return; }
  if (!D) return;
  if (f === 'merchant') D.merchant = t.value;
  if (f === 'date') D.date = t.value;
  if (f === 'manual') D.manual = Math.max(0, toP(t.value));
  if (f === 'iname') D.items[+t.dataset.i].name = t.value;
  if (f === 'iamt') D.items[+t.dataset.i].amt = toP(t.value);
  if (f === 'extra') D.extra = toP(t.value);
  if (f === 'exact') D.exact[t.dataset.id] = Math.max(0, toP(t.value));
  if (f === 'pct') D.pct[t.dataset.id] = Math.max(0, parseFloat(t.value) || 0);
  const dt = $('#dtotal'); if (dt) dt.textContent = fm(dTotal());
  updateSum();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheet) closeSheet(); });
addEventListener('online', () => render(true));
addEventListener('offline', () => render(true));
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (tab === 'household') render(true); });
addEventListener('hashchange', checkJoin);

function checkJoin() {
  const m = location.hash.match(/join=([A-Za-z0-9]{12,40})/);
  if (!m) return;
  if (dev?.hid === m[1]) { history.replaceState(null, '', location.pathname); return; }
  joinFrom(m[1]);
}

// ---------------------------------------------------------------- boot
if (dev) connect(); else render();
checkJoin();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
