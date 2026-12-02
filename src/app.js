import { store, mode, newId, PALETTE } from './store.js';
import { alloc, addTo, totalOf, sharesOf, ledger } from './money.js';
import { cameraSupported, openCamera } from './camera.js';
import { t, pl, LANG, setLang, locale } from './i18n.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const iso = d => { d = new Date(d); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const today = () => iso(new Date());
const monthKey = (d = new Date()) => iso(d).slice(0, 7);
const ico = d => `<svg class="i" viewBox="0 0 24 24">${d.split('|').map(p => p.startsWith('c') ? `<circle ${p.slice(1)}/>` : `<path d="${p}"/>`).join('')}</svg>`;
const ls = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };

// ---------------------------------------------------------------- money & dates in the flat's currency and the chosen language
const CURRENCIES = ['EUR', 'GBP'];
let CUR = 'EUR', NF = null;
const setFmt = () => { NF = new Intl.NumberFormat(locale(), { style: 'currency', currency: CUR, currencyDisplay: 'narrowSymbol' }); };
setFmt();
const fm = p => NF.format((p || 0) / 100);
const sym = () => (NF.formatToParts(0).find(x => x.type === 'currency') || {}).value || '';
const dec = () => LANG === 'lt' ? ',' : '.';
const inM = p => ((p || 0) / 100).toFixed(2).replace('.', dec());          // value shown in a money input
const ph0 = () => LANG === 'lt' ? `0,00 ${sym()}` : `${sym()}0.00`;
const toP = v => {
  let s = String(v).replace(/[^\d.,\-]/g, '');
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, '');
  const n = parseFloat(s); return isFinite(n) ? Math.round(n * 100) : 0;
};
const num = v => parseFloat(String(v).replace(',', '.')) || 0;
const dstr = d => new Date(d + 'T12:00').toLocaleDateString(locale(), { day: 'numeric', month: LANG === 'lt' ? 'long' : 'short' });

const CATS = ['Groceries', 'Utilities', 'Household', 'Takeaway', 'Rent', 'Other'];
const cat = c => t(c);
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
  share: 'M12 15V3|M7 8l5-5 5 5|M5 13v7h14v-7', edit: 'M4 20h4L19 9l-4-4L4 16z|M13 7l4 4', download: 'M12 4v11|M7 10l5 5 5-5|M5 20h14', receipt: 'M6 4h12v16l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 20z|M9.5 9h5|M9.5 13h5'
};
const PAYS = () => LANG === 'lt' ? ['Revolut', 'Bank transfer', 'Paysera', 'PayPal', 'Cash'] : ['Monzo', 'Revolut', 'Bank transfer', 'PayPal', 'Cash'];
const payName = p => t(p);
const payHint = p => ({ Monzo: 'monzo.me/…', Revolut: '@…', PayPal: 'paypal.me/…', Paysera: t('phone or email'), 'Bank transfer': LANG === 'lt' || CUR === 'EUR' ? 'LT12 3456 7890 1234 5678' : '12-34-56 · 12345678' }[p] || '');

// ---------------------------------------------------------------- state
let dev = ls.get('splitly-device', null);           // {hid, mid}
let prefs = ls.get('splitly-prefs', { simplify: true });
let data = null, unwatch = null, tab = 'home', sheet = null, D = null, scanToken = 0, installEvt = null;
let M = [], IDS = [], ACTIVE = [], ME = null;     // ACTIVE: members who haven't moved out
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const mem = id => M.find(m => m.id === id) || { id, name: t('Former flatmate'), c: '#7a857f', pay: '', h: '' };
const who = id => id === ME ? t('You') : mem(id).name;
const av = (id, cls = '') => `<span class="av ${cls}" style="background:${esc(mem(id).c)}" title="${esc(who(id))}">${esc((mem(id).name || '?')[0].toUpperCase())}</span>`;
const byDate = (a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0);

const toastEl = $('#toast'); let tt;
// toast(message) or toast(message, { label, fn }) for an action button such as Undo
const toast = (m, act) => {
  toastEl.textContent = '';
  const sp = document.createElement('span'); sp.textContent = m; toastEl.appendChild(sp);
  if (act) { const b = document.createElement('button'); b.className = 'toast-act'; b.textContent = act.label; b.onclick = () => { toastEl.classList.remove('show', 'has-act'); act.fn(); }; toastEl.appendChild(b); }
  toastEl.classList.toggle('has-act', !!act);
  toastEl.classList.add('show'); clearTimeout(tt);
  tt = setTimeout(() => toastEl.classList.remove('show', 'has-act'), act ? 6000 : 2600);
};
const setupMsg = e => /admin-restricted|operation-not-allowed|ADMIN_ONLY/i.test(String(e?.code || e?.message || '')) ? t('Splitly isn’t set up yet: turn on Anonymous sign-in in Firebase.') : String(e?.code || '').includes('permission-denied') ? t('No access. Check the Firestore rules are published.') : /not-found|NOT_FOUND|database.*does not exist/i.test(String(e?.code || '') + e?.message) ? t('Firestore database not created yet.') : '';
const fail = e => { console.error(e); toast(setupMsg(e) || (navigator.onLine ? t("Couldn't save that. Try again.") : t("You're offline. It'll sync when you're back."))); };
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
  try { await navigator.clipboard.writeText(full); toast(t('Copied to clipboard')); } catch (e) { toast(t('Copy failed')); }
}
const inviteUrl = () => `${location.origin}${location.pathname}#join=${dev.hid}`;
const meUrl = () => `${inviteUrl()}&as=${dev.mid}`;          // personal link: rejoins as you (iPhone home-screen app)

// ---------------------------------------------------------------- sync
function setDev(v) { dev = v; ls.set('splitly-device', v); }
function connect() {
  unwatch?.(); data = null; render();
  unwatch = store.watch(dev.hid, d => {
    data = d;
    const h = d.household;
    const cur = CURRENCIES.includes(h?.currency) ? h.currency : 'EUR';
    if (cur !== CUR) { CUR = cur; setFmt(); }
    M = h ? Object.entries(h.members || {}).map(([id, m]) => ({ id, ...m })).sort((a, b) => (a.at || 0) - (b.at || 0)) : [];
    IDS = M.map(m => m.id); ACTIVE = M.filter(m => !m.left).map(m => m.id); ME = dev.mid;
    postRecurring();
    render(true);
    if (sheet && sheet.type !== 'add') renderSheet(true);
  }, e => { console.error(e); toast(setupMsg(e) || t('Sync problem. Retrying…')); });
}
const posted = new Set();
function postRecurring() {
  if (!data?.household) return;
  const mk = monthKey(), now = new Date(), dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  for (const r of data.recurring) {
    const id = `r_${r.id}_${mk}`;
    if (r.start > mk || now.getDate() < Math.min(r.day, dim) || (r.skip || []).includes(mk) || posted.has(id) || data.expenses.some(e => e.id === id)) continue;
    posted.add(id);
    const ids = r.ids.filter(i => ACTIVE.includes(i));
    if (!ids.length || !ACTIVE.includes(r.payer)) continue;
    store.put(dev.hid, 'expenses', id, { date: `${mk}-${String(Math.min(r.day, dim)).padStart(2, '0')}`, desc: r.desc, cat: r.cat, payer: r.payer, mode: 'equal', total: r.total, ids, by: r.payer, at: Date.now(), recurring: r.id }).catch(fail);
  }
}

// ---------------------------------------------------------------- screens
const catIcon = c => `<span class="ic">${ico(CI[c] || CI.Other)}</span>`;
function myLine(e) {
  const sh = sharesOf(e), mine = sh[ME] || 0;
  if (e.payer === ME) { const lent = totalOf(e) - mine; return lent ? `<small class="pos">${t('you lent {amt}', { amt: fm(lent) })}</small>` : `<small>${t('just you')}</small>`; }
  return mine ? `<small class="neg">${t('your share {amt}', { amt: fm(mine) })}</small>` : `<small>${t('not involved')}</small>`;
}
const paidLine = (id, date) => `${esc(id === ME ? t('You paid') : t('{name} paid', { name: mem(id).name }))} · ${dstr(date)}`;
const expRow = e => `<button class="row" data-a="open" data-id="${esc(e.id)}">${catIcon(e.cat)}<span class="t"><b>${esc(e.desc)}</b><small>${paidLine(e.payer, e.date)}</small></span><span class="r"><span class="amt">${fm(totalOf(e))}</span>${myLine(e)}</span></button>`;
function syncBadge() {
  if (mode === 'demo') return `<span class="sync wait"><i></i>${t('This phone only')}</span>`;
  if (!navigator.onLine) return `<span class="sync off"><i></i>${t('Offline')}</span>`;
  if (data?.pending) return `<span class="sync wait"><i></i>${t('Saving…')}</span>`;
  return `<span class="sync"><i></i>${t('Synced')}</span>`;
}
const header = title => `<div class="top"><div><small>${esc(data.household.name)}</small><h2>${title}</h2></div>${syncBadge()}</div>`;
function home() {
  const L = ledger(IDS, data.expenses, data.settlements), n = L.net[ME] || 0, T = prefs.simplify ? L.simp : L.pair;
  const mine = T.filter(x => x.from === ME || x.to === ME), others = T.filter(x => x.from !== ME && x.to !== ME);
  const cls = n > 0 ? '' : n < 0 ? 'owe' : 'even';
  const bal = x => {
    const owe = x.from === ME, o = owe ? x.to : x.from;
    return `<div class="row">${av(o, 'l')}<span class="t wrap"><b>${esc(owe ? t('You owe {name}', { name: mem(o).name }) : t('{name} owes you', { name: mem(o).name }))}</b><small class="amt ${owe ? 'neg' : 'pos'}">${fm(x.amt)}</small></span>${owe
      ? `<button class="btn sm coral" data-a="settle" data-from="${ME}" data-to="${esc(o)}" data-amt="${x.amt}">${t('Settle up')}</button>`
      : `<button class="btn sm ghost" data-a="settle" data-from="${esc(o)}" data-to="${ME}" data-amt="${x.amt}">${t('Paid?')}</button>`}</div>`;
  };
  const alone = ACTIVE.length < 2, SM = M.filter(m => !m.left || L.net[m.id]);
  const sub = n ? (prefs.simplify ? t('{n} {payments} to settle, debts simplified', { n: mine.length, payments: pl(mine.length, 'payment') }) : t('{n} {payments} to settle', { n: mine.length, payments: pl(mine.length, 'payment') }))
    : data.expenses.length ? t('Nothing to settle. Enjoy it.') : t('Add your first expense with the + button.');
  return `${header(esc(t('Hi {name}', { name: mem(ME).name })))}
  <section class="hero ${cls}">
    <div class="lbl">${n > 0 ? t("You're owed") : n < 0 ? t('You owe') : t("You're all square")}</div>
    <div class="big">${fm(Math.abs(n))}</div>
    <div class="sub">${sub}</div>
    ${SM.length > 1 ? `<div class="strip">${SM.map(m => `<div>${av(m.id, 's')}<span>${esc(m.id === ME ? t('You') : m.name)}</span><span>${L.net[m.id] > 0 ? '+' : L.net[m.id] < 0 ? '−' : ''}${fm(Math.abs(L.net[m.id]))}</span></div>`).join('')}</div>` : ''}
  </section>
  ${alone ? `<div class="card" style="margin-top:12px"><button class="row" data-a="invite"><span class="ic">${ico(IC.share)}</span><span class="t"><b>${t('Invite your flatmates')}</b><small>${t('Send them the link to join this flat')}</small></span></button></div>` : `
  <div class="card" style="margin-top:12px"><button class="row" data-a="simplify" aria-pressed="${prefs.simplify}"><span class="t"><b>${t('Simplify debts')}</b><small>${t('Whole flat settles in {a} {payments} instead of {b}', { a: L.simp.length, b: L.pair.length, payments: pl(L.simp.length, 'payment') })}</small></span><span class="sw ${prefs.simplify ? 'on' : ''}"></span></button></div>
  <div class="sec"><h3>${t('Your balances')}</h3></div>
  <div class="card">${mine.length ? mine.map(bal).join('') : `<div class="empty">${t("You're square with everyone.")}</div>`}</div>
  ${others.length ? `<div class="sec"><h3>${t('Between flatmates')}</h3></div><div class="card">${others.map(x => `<div class="row">${av(x.from)}<span class="t wrap"><b>${esc(t('{a} owes {b}', { a: mem(x.from).name, b: mem(x.to).name }))}</b><small class="amt">${fm(x.amt)}</small></span><button class="btn sm ghost" data-a="settle" data-from="${esc(x.from)}" data-to="${esc(x.to)}" data-amt="${x.amt}">${t('Paid?')}</button></div>`).join('')}</div>` : ''}`}
  <div class="sec"><h3>${t('Recent expenses')}</h3>${data.expenses.length > 5 ? `<button data-a="tab" data-t="activity">${t('See all')}</button>` : ''}</div>
  <div class="card">${[...data.expenses].sort(byDate).slice(0, 5).map(expRow).join('') || `<div class="empty">${t('No expenses yet. Snap your first receipt.')}</div>`}</div>`;
}
const EMO = ['👍', '😂', '🙏', '❤️'];
function activity() {
  const ev = [...data.expenses.map(e => ({ ...e, k: 'expenses' })), ...data.settlements.map(s => ({ ...s, k: 'settlements' }))].sort(byDate);
  const body = ev.map(x => {
    const r = x.reactions || {};
    const re = `<div class="reacts">${EMO.map(m => { const l = r[m] || []; return `<button class="re ${l.includes(ME) ? 'on' : ''} ${l.length ? '' : 'z'}" data-a="react" data-k="${x.k}" data-id="${esc(x.id)}" data-e="${m}" aria-label="${m}">${m}${l.length ? ` <span>${l.length}</span>` : ''}</button>`; }).join('')}</div>`;
    if (x.k === 'settlements') {
      const line = x.from === ME ? t('You paid {b}', { b: mem(x.to).name }) : x.to === ME ? t('{a} paid you', { a: mem(x.from).name }) : t('{a} paid {b}', { a: mem(x.from).name, b: mem(x.to).name });
      return `<div class="${x.void ? 'void' : ''}"><button class="row" data-a="open-pay" data-id="${esc(x.id)}">${av(x.from, 'l')}<span class="t"><b>${esc(line)}</b><small>${x.void ? t('Payment undone') : t('Settled up')} · ${dstr(x.date)}</small></span><span class="r amt ${x.void ? '' : 'pos'}">${fm(x.amt)}</span></button>${re}</div>`;
    }
    const line = x.recurring ? (x.payer === ME ? t('You paid {what}', { what: x.desc }) : t('{name} paid {what}', { name: mem(x.payer).name, what: x.desc }))
      : (x.payer === ME ? t('You added {what}', { what: x.desc }) : t('{name} added {what}', { name: mem(x.payer).name, what: x.desc }));
    return `<div><button class="row" data-a="open" data-id="${esc(x.id)}">${av(x.payer, 'l')}<span class="t"><b>${esc(line)}</b><small>${esc(cat(x.cat))}${x.recurring ? ' · ' + t('monthly') : ''}${x.editedAt ? ' · ' + t('edited') : ''} · ${dstr(x.date)}</small></span><span class="r"><span class="amt">${fm(totalOf(x))}</span>${myLine(x)}</span></button>${re}</div>`;
  }).join('');
  return header(t('Activity')) + `<div class="card">${body || `<div class="empty">${t('Nothing here yet.')}</div>`}</div>`;
}
function insights() {
  const cut = iso(Date.now() - 30 * 864e5), rec = data.expenses.filter(e => e.date > cut);
  const head = `<div class="top"><div><small>${t('Last 30 days')}</small><h2>${t('Insights')}</h2></div>${syncBadge()}</div>`;
  if (!rec.length) return head + `<div class="card"><div class="empty">${t('Add an expense to see where the money goes.')}</div></div>`;
  const cats = {}, paid = {}, share = {}; let tot = 0;
  rec.forEach(e => { const v = totalOf(e); tot += v; cats[e.cat] = (cats[e.cat] || 0) + v; paid[e.payer] = (paid[e.payer] || 0) + v; addTo(share, sharesOf(e)); });
  const cs = Object.entries(cats).sort((a, b) => b[1] - a[1]), cmax = cs[0][1] || 1, pct = tot ? Math.round(cs[0][1] / tot * 100) : 0;
  const pmax = Math.max(...IDS.map(i => Math.max(paid[i] || 0, share[i] || 0)), 1);
  const top = [...IDS].sort((a, b) => ((paid[b] || 0) - (share[b] || 0)) - ((paid[a] || 0) - (share[a] || 0)))[0];
  return head + `<p class="find">${esc(t("{cat} took {pct}% of the flat's spending", { cat: cat(cs[0][0]), pct }))}</p>
  <div class="stats"><div class="card stat"><small>${t('Flat spent')}</small><b>${fm(tot)}</b></div><div class="card stat"><small>${t('Your share')}</small><b>${fm(share[ME])}</b></div></div>
  <div class="sec"><h3>${t('By category')}</h3></div>
  <div class="card" style="padding-block:6px">${cs.map(([c, v]) => `<div class="brow"><span>${esc(cat(c))}</span><span class="track"><i style="width:${v / cmax * 100}%"></i></span><span class="amt">${fm(v)}</span></div>`).join('')}</div>
  ${top ? `<div class="sec"><h3>${esc(top === ME ? t("You've fronted the most") : t('{name} has fronted the most', { name: mem(top).name }))}</h3></div>` : ''}
  <div class="card" style="padding-top:6px">${M.filter(m => !m.left || paid[m.id] || share[m.id]).map(m => `<div class="pv">${av(m.id)}<div class="bars"><span class="track"><i style="width:${(paid[m.id] || 0) / pmax * 100}%"></i></span><span class="track"><i class="slate" style="width:${(share[m.id] || 0) / pmax * 100}%"></i></span></div><div class="r"><span class="amt">${fm(paid[m.id])}</span><small>${t('share {amt}', { amt: fm(share[m.id]) })}</small></div></div>`).join('')}
  <div class="legend"><span><i></i>${t('Paid')}</span><span><i class="slate"></i>${t('Their share')}</span></div></div>`;
}
const langChips = () => `<div class="chips">${[['lt', 'Lietuvių'], ['en', 'English']].map(([k, l]) => `<button class="chip ${LANG === k ? 'on' : ''}" data-a="lang" data-v="${k}">${l}</button>`).join('')}</div>`;
function household() {
  const ios = isIOS();
  const memLine = m => m.left ? t('Moved out') : m.h ? esc(payName(m.pay) + ' · ' + m.h) : m.pay === 'Cash' ? t('Cash') : m.joined ? t('No payment details yet') : t('Invited, not joined yet');
  const row = m => `<button class="row" data-a="${m.id === ME ? 'edit-me' : 'member'}" data-id="${esc(m.id)}">${av(m.id, 'l')}<span class="t"><b>${esc(m.name)}${m.id === ME ? ' ' + t('(you)') : ''}</b><small>${memLine(m)}</small></span>${m.id === ME ? `<span style="color:var(--mint-ink);font-weight:700;font-size:13px">${t('Edit')}</span>` : ''}</button>`;
  const here = M.filter(m => !m.left), gone = M.filter(m => m.left);
  return `<div class="top"><div><small>${here.length} ${pl(here.length, 'flatmate')} · ${CUR}</small><h2>${esc(data.household.name)}</h2></div>${syncBadge()}</div>
  ${mode === 'demo' ? `<div class="banner bad">${t('Not connected to Firebase yet, so this flat lives on this phone only.')}</div>` : ''}
  <button class="btn block" data-a="invite">${ico(IC.share)}${t('Invite flatmates')}</button>
  <div class="sec"><h3>${t('Flatmates')}</h3><button data-a="add-member">${t('Add someone')}</button></div>
  <div class="card">${here.map(row).join('')}</div>
  ${gone.length ? `<div class="sec"><h3>${t('Moved out')}</h3></div><div class="card">${gone.map(row).join('')}</div>` : ''}
  <div class="sec"><h3>${t('Monthly bills')}</h3><button data-a="add-rec">${t('Add bill')}</button></div>
  <div class="card">${data.recurring.map(r => `<div class="row">${catIcon(r.cat)}<span class="t"><b>${esc(r.desc)}</b><small>${esc(r.payer === ME ? t('You pay · added on day {d}', { d: r.day }) : t('{name} pays · added on day {d}', { name: mem(r.payer).name, d: r.day }))}</small></span><span class="r amt">${fm(r.total)}</span><button class="x" data-a="del-rec" data-id="${esc(r.id)}" aria-label="${t('Remove')}">${ico(IC.trash)}</button></div>`).join('') || `<div class="empty">${t('Rent, internet and subscriptions can be added automatically each month.')}</div>`}</div>
  <div class="sec"><h3>${t('Language')}</h3></div>${langChips()}
  <div class="sec" style="margin-top:8px"><h3>${t('Currency')}</h3></div>
  <div class="chips">${CURRENCIES.map(c => `<button class="chip ${CUR === c ? 'on' : ''}" data-a="currency" data-v="${c}">${c === 'EUR' ? '€ EUR' : '£ GBP'}</button>`).join('')}</div>
  <p class="hint" style="text-align:left;margin:-6px 0 0">${t('Changes the currency for everyone in this flat. Amounts are not converted.')}</p>
  <div class="sec"><h3>${t('Export')}</h3></div>
  <div class="card"><button class="row" data-a="export"><span class="ic">${ico(IC.download)}</span><span class="t"><b>${t('Download a spreadsheet')}</b><small>${t('Every expense, payment and balance as a CSV file')}</small></span></button></div>
  ${standalone() ? '' : `<div class="sec"><h3>${t('Put Splitly on your home screen')}</h3></div><div class="card"><div class="payto"><span class="t">${installEvt ? t('Install it like an app: full screen, with its own icon.') : ios ? t('In Safari, tap the Share button, then <b>Add to Home Screen</b>.') + ' ' + t('The home-screen app starts fresh, so open it, tap “I have an invite link” and paste your personal link.') : t('Open your browser menu and choose <b>Install app</b> or <b>Add to Home screen</b>.')}</span>${installEvt ? `<button class="btn sm" data-a="install">${t('Install')}</button>` : ios ? `<button class="btn sm ghost" data-a="copy-me">${ico(IC.copy)}${t('Copy link')}</button>` : ''}</div></div>`}
  <div style="margin-top:22px"><button class="btn ghost block" data-a="leave">${t('Leave this flat on this phone')}</button></div>
  <p class="hint" style="margin-top:12px">${t("Anyone with the invite link can join and see this flat's expenses.")}</p>`;
}
function welcome() {
  return `<div class="welcome">
    <div class="chips" style="justify-content:flex-end;margin:0">${[['lt', 'LT'], ['en', 'EN']].map(([k, l]) => `<button class="chip ${LANG === k ? 'on' : ''}" data-a="lang" data-v="${k}">${l}</button>`).join('')}</div>
    <div><span class="mark">${ico(IC.receipt)}</span><h1>Splitly</h1><p>${t('Shared expenses for flatmates: snap a receipt, split it fairly and settle up in one tap.')}</p></div>
    <div class="stack"><button class="btn block" data-a="create">${t('Start a flat')}</button><button class="btn ghost block" data-a="join-paste">${t('I have an invite link')}</button></div>
    <p class="hint">${mode === 'demo' ? t('Demo mode: not connected to Firebase, so data stays on this device.') : standalone() ? t('Already joined in your browser? Tap “I have an invite link” and paste your link.') : t('Your flat syncs to everyone who joins with your link.')}</p>
  </div>`;
}
function renderTabs() {
  const bar = $('#tabbar');
  if (!dev || !data?.household || !IDS.includes(ME)) { bar.hidden = true; return; }
  bar.hidden = false;
  const tb = (id, label) => `<button class="tab ${tab === id ? 'on' : ''}" data-a="tab" data-t="${id}" aria-current="${tab === id}">${ico(IC[id])}${label}</button>`;
  bar.innerHTML = tb('home', t('Home')) + tb('activity', t('Activity')) + `<button class="fab" data-a="add" aria-label="${t('Add expense')}">${ico(IC.plus)}</button>` + tb('insights', t('Insights')) + tb('household', t('Flat'));
}
function render(keep) {
  const sc = $('#screen'), y = sc.scrollTop;
  if (!dev) sc.innerHTML = welcome();
  else if (!data) sc.innerHTML = `<div class="loading">${t('Loading your flat…')}</div>`;
  else if (!data.household) sc.innerHTML = `<div class="welcome"><div><h1 style="font-size:32px">${t("Can't find this flat")}</h1><p>${t("It may have been removed, or you're offline.")}</p></div><button class="btn ghost block" data-a="leave-now">${t('Start again')}</button></div>`;
  else if (!IDS.includes(ME)) sc.innerHTML = `<div class="welcome"><div><h1 style="font-size:32px">${t("You're not in this flat")}</h1><p>${t('You may have been removed. Rejoin with the invite link.')}</p></div><button class="btn ghost block" data-a="leave-now">${t('Start again')}</button></div>`;
  else sc.innerHTML = ({ home, activity, insights, household })[tab]();
  sc.scrollTop = keep ? y : 0;
  renderTabs();
}

// ---------------------------------------------------------------- add expense
const P = () => D.people, PM = () => M.filter(m => D.people.includes(m.id));
function newDraft(people = ACTIVE.length ? ACTIVE : IDS) {
  const even = Math.floor(10000 / people.length) / 100;
  return { people: [...people], step: 'capture', src: null, merchant: '', date: today(), cat: 'Groceries', payer: people.includes(ME) ? ME : people[0], items: [], extra: 0, manual: 0, mode: 'equal', eq: [...people], exact: {},
    pct: Object.fromEntries(people.map((i, k) => [i, k === 0 ? +(100 - even * (people.length - 1)).toFixed(2) : even])), shr: Object.fromEntries(people.map(i => [i, 1])), note: '', err: '', prog: 0 };
}
function draftFromExpense(e) {
  const used = new Set([e.payer, ...Object.keys(sharesOf(e)), ...(e.ids || []), ...(e.items || []).flatMap(i => i.who), ...Object.keys(e.amts || {})]);
  const people = IDS.filter(i => ACTIVE.includes(i) || used.has(i));
  const d = newDraft(people);
  Object.assign(d, { editId: e.id, orig: e, step: 'review', merchant: e.desc, date: e.date, cat: e.cat, payer: e.payer, mode: e.mode });
  if (e.mode === 'items') { d.src = 'receipt'; d.items = e.items.map(i => ({ ...i, who: [...i.who] })); d.extra = e.extra || 0; }
  else { d.src = 'manual'; d.manual = e.total; }
  if (e.mode === 'equal') d.eq = people.filter(i => e.ids.includes(i));
  if (e.mode === 'exact') d.exact = { ...e.amts };
  if (e.mode === 'percent') d.pct = Object.fromEntries(people.map(i => [i, e.amts[i] || 0]));
  if (e.mode === 'shares') d.shr = Object.fromEntries(people.map(i => [i, e.amts[i] || 0]));
  return d;
}
const dTotal = () => D.src === 'receipt' ? D.items.reduce((a, i) => a + i.amt, 0) + D.extra : D.manual;
async function startScan(file) {
  const tok = ++scanToken;
  if (D.img) URL.revokeObjectURL(D.img);
  Object.assign(D, { img: URL.createObjectURL(file), step: 'scanning', err: '', prog: 0, stage: t('Getting the reader ready…') });
  renderSheet();
  try {
    const { readReceipt } = await import('./ocr.js');
    const r = await readReceipt(file, m => {
      if (tok !== scanToken || !D) return;
      const reading = m.status === 'recognizing text';
      D.prog = reading ? m.progress : 0;
      D.stage = m.pass > 0 ? t('Taking a closer look…') : reading ? t('Reading items and prices…') : t('Getting the reader ready… (first time only)');
      const p = $('#prog'), s = $('#stage'); if (p) p.style.width = Math.round(D.prog * 100) + '%'; if (s) s.textContent = D.stage;
    }, LANG);
    if (tok !== scanToken || !D) return;
    const found = t('Found {n} {items}', { n: r.items.length, items: pl(r.items.length, 'item') });
    const extra = r.extra ? ' ' + (r.extra > 0 ? t('and {amt} in lines it couldn’t read', { amt: fm(r.extra) }) : t('and {amt} of savings', { amt: fm(-r.extra) })) : '';
    const note = r.checked ? `${found}. ${t('They add up to the receipt total.')}` : `${found}${extra}. ${t('Check them against the receipt.')}`;
    Object.assign(D, { step: 'review', src: 'receipt', merchant: r.merchant, date: r.date && r.date <= today() ? r.date : today(), cat: r.cat, extra: r.extra, items: r.items.map(i => ({ name: i.name, amt: i.amt, who: [...P()] })), mode: 'items', note });
    renderSheet();
  } catch (e) {
    if (tok !== scanToken || !D) return;
    console.error(e);
    D.step = 'capture';
    D.err = e.code === 'no_items' ? t("Couldn't find any prices. Try a flatter, brighter photo, or enter it manually.") : t("The receipt reader didn't load. Check your connection, or enter it manually.");
    renderSheet();
  }
}
function draftExpense() {
  const e = { date: D.date || today(), desc: D.merchant.trim() || t('Expense'), cat: D.cat, payer: D.payer, mode: D.mode, by: ME, at: Date.now() };
  if (D.mode === 'items') { e.items = D.items.map(i => ({ name: i.name.trim() || t('Item'), amt: i.amt, who: P().filter(x => i.who.includes(x)) })); e.extra = D.extra; }
  else e.total = dTotal();
  if (D.mode === 'equal') e.ids = P().filter(x => D.eq.includes(x));
  if (D.mode === 'exact') e.amts = Object.fromEntries(P().filter(i => D.exact[i]).map(i => [i, D.exact[i]]));
  if (D.mode === 'percent') e.amts = Object.fromEntries(P().filter(i => +D.pct[i]).map(i => [i, +D.pct[i]]));
  if (D.mode === 'shares') e.amts = Object.fromEntries(P().filter(i => D.shr[i]).map(i => [i, D.shr[i]]));
  return e;
}
function problem() {
  const tot = dTotal();
  if (tot <= 0) return t('Add an amount first');
  if (D.mode === 'equal' && !D.eq.length) return t('Pick at least one person');
  if (D.mode === 'items') {
    const n = D.items.filter(i => i.amt > 0 && !i.who.length).length;
    if (n) return t('{n} {items} not assigned yet', { n, items: pl(n, 'item') });
    if (!D.items.some(i => i.who.length && i.amt > 0)) return t('Assign at least one item');
  }
  if (D.mode === 'exact') { const d = tot - P().reduce((a, i) => a + (D.exact[i] || 0), 0); if (d) return d > 0 ? t('{amt} left to assign', { amt: fm(d) }) : t('{amt} over the total', { amt: fm(-d) }); }
  if (D.mode === 'percent') { const s = P().reduce((a, i) => a + (+D.pct[i] || 0), 0); if (Math.abs(s - 100) > .001) { const v = String(+Math.abs(100 - s).toFixed(2)).replace('.', dec()); return s < 100 ? t('{v}% left to assign', { v }) : t('{v}% too much', { v }); } }
  if (D.mode === 'shares' && !P().some(i => D.shr[i] > 0)) return t('Give someone at least one share');
  return '';
}
function updateSum() {
  const el = $('#sum'); if (!el) return;
  const p = problem(), sh = sharesOf(draftExpense());
  el.innerHTML = PM().map(m => `<div>${av(m.id, 's')}<span>${fm(sh[m.id] || 0)}</span></div>`).join('');
  const m = $('#msg'); m.textContent = p || t('Adds up to {amt}. Cents split fairly.', { amt: fm(dTotal()) }); m.className = 'msg ' + (p ? 'neg' : 'pos');
  $('#save').disabled = !!p;
}
const MODES = () => ({ items: t('Items'), equal: t('Equal'), exact: t('Exact'), percent: '%', shares: t('Shares') });
const closeBtn = () => `<button class="x" data-a="close" aria-label="${t('Close')}">${ico(IC.x)}</button>`;
const chk = on => `<span class="chk ${on ? 'on' : ''}">${on ? ico(IC.check) : ''}</span>`;
const payerChips = (cur, list = M, act = 'payer') => `<div class="chips">${list.map(m => `<button class="chip ${cur === m.id ? 'on' : ''}" data-a="${act}" data-v="${esc(m.id)}">${av(m.id)}${esc(who(m.id))}</button>`).join('')}</div>`;
const catChips = cur => `<div class="chips">${CATS.map(c => `<button class="chip ${cur === c ? 'on' : ''}" data-a="cat" data-v="${c}">${cat(c)}</button>`).join('')}</div>`;
function addSheet() {
  if (D.step === 'capture') return `<div class="sh-head"><b>${t('Add expense')}</b>${closeBtn()}</div><div class="sh-body">
    ${D.err ? `<div class="banner bad">${esc(D.err)}</div>` : ''}
    ${cameraSupported() && !D.camFail
      ? `<button class="cap" data-a="camera"><span class="ic">${ico(IC.cam)}</span><b>${t('Scan a receipt')}</b><span>${t('Hold your phone over it and Splitly snaps it for you. Nothing is uploaded.')}</span></button>`
      : `<label class="cap" for="file-cam"><span class="ic">${ico(IC.cam)}</span><b>${t('Take a photo of the receipt')}</b><span>${t('Splitly reads the items and prices on your phone. Nothing is uploaded.')}</span></label>`}
    <input id="file-cam" type="file" accept="image/*" capture="environment" hidden>
    <input id="file" type="file" accept="image/*" hidden>
    <div class="stack"><label class="btn ghost block" for="file">${t('Choose a photo')}</label><button class="btn ghost block" data-a="manual">${t('Enter it manually')}</button></div></div>`;
  if (D.step === 'scanning') return `<div class="sh-head"><b>${t('Reading receipt')}</b>${closeBtn()}</div><div class="sh-body">
    <div class="scan"><img src="${D.img}" alt=""></div>
    <div class="prog"><i id="prog" style="width:${Math.round(D.prog * 100)}%"></i></div><p class="scanmsg" id="stage">${esc(D.stage)}</p>
    <button class="btn ghost block" data-a="cancel-scan">${t('Cancel')}</button></div>`;
  if (D.step === 'review') {
    const r = D.src === 'receipt';
    return `<div class="sh-head">${D.editId ? '' : `<button class="x" data-a="back" aria-label="${t('Back')}">${ico(IC.back)}</button>`}<b>${D.editId ? t('Edit expense') : t('Check the details')}</b>${closeBtn()}</div><div class="sh-body">
    ${D.note ? `<div class="banner">${esc(D.note)}</div>` : ''}
    <label class="fld"><span>${t('What was it?')}</span><input type="text" id="f-merchant" data-f="merchant" value="${esc(D.merchant)}" placeholder="${t('e.g. Maxima, Electricity')}" maxlength="60"></label>
    <div class="two"><label class="fld"><span>${t('Date')}</span><input type="date" data-f="date" value="${esc(D.date)}"></label>
    <label class="fld"><span>${t('Total')}</span>${r ? `<span class="tot" id="dtotal">${fm(dTotal())}</span>` : `<input type="text" inputmode="decimal" data-f="manual" value="${D.manual ? inM(D.manual) : ''}" placeholder="${ph0()}">`}</label></div>
    ${r ? `<span class="lab">${t('Items')}</span>${D.items.map((i, k) => `<div class="irow"><input type="text" id="f-in${k}" data-f="iname" data-i="${k}" value="${esc(i.name)}" aria-label="${t('Item name')}" maxlength="60"><input class="p" type="text" inputmode="decimal" data-f="iamt" data-i="${k}" value="${inM(i.amt)}" aria-label="${t('Price')}"><button class="x" data-a="del-item" data-i="${k}" aria-label="${t('Remove')}">${ico(IC.trash)}</button></div>`).join('')}
      <button class="btn sm ghost" data-a="add-item" style="margin-bottom:14px">${ico(IC.plus)}${t('Add item')}</button>
      <label class="fld"><span>${t('Other lines, service or discounts (shared by item)')}</span><input type="text" inputmode="decimal" data-f="extra" value="${inM(D.extra)}"></label>` : ''}
    <span class="lab">${t('Category')}</span>${catChips(D.cat)}
    <span class="lab">${t('Paid by')}</span>${payerChips(D.payer, PM())}
    </div><div class="sh-foot"><button class="btn block" data-a="to-split">${t('Next: split it')}</button></div>`;
  }
  const modes = D.src === 'receipt' ? ['items', 'equal', 'exact', 'percent', 'shares'] : ['equal', 'exact', 'percent', 'shares'], ML = MODES();
  let body = '';
  if (D.mode === 'equal') body = `<div class="chips"><button class="chip" data-a="eq-set" data-v="all">${t('Everyone')}</button>${PM().length > 2 && P().includes(ME) ? `<button class="chip" data-a="eq-set" data-v="notme">${t('Everyone except me')}</button>` : ''}</div>
    <div class="card">${PM().map(m => `<button class="prow" data-a="eq" data-id="${esc(m.id)}" aria-pressed="${D.eq.includes(m.id)}">${av(m.id)}<span class="n">${esc(who(m.id))}</span>${chk(D.eq.includes(m.id))}</button>`).join('')}</div>`;
  if (D.mode === 'items') body = `<div class="chips"><button class="chip" data-a="it-all">${t('Everyone on every line')}</button></div><p class="lab">${t('Tap who shares each item.')}</p>
    <div class="card">${D.items.map((i, k) => `<div class="srow"><div class="h"><span>${esc(i.name)}</span><span class="amt">${fm(i.amt)}</span></div><div class="tg">${PM().map(m => `<button class="avt ${i.who.includes(m.id) ? 'on' : ''}" style="background:${esc(m.c)}" data-a="it" data-i="${k}" data-id="${esc(m.id)}" aria-pressed="${i.who.includes(m.id)}" aria-label="${esc(who(m.id))}">${esc(m.name[0].toUpperCase())}</button>`).join('')}</div></div>`).join('')}</div>
    ${D.extra ? `<p class="lab" style="margin-top:12px">${t("{amt} extra is spread in proportion to each person's items.", { amt: fm(D.extra) })}</p>` : ''}`;
  if (D.mode === 'exact') body = `<div class="card">${PM().map(m => `<label class="prow">${av(m.id)}<span class="n">${esc(who(m.id))}</span><input type="text" inputmode="decimal" data-f="exact" data-id="${esc(m.id)}" value="${D.exact[m.id] ? inM(D.exact[m.id]) : ''}" placeholder="${ph0()}"></label>`).join('')}</div>`;
  if (D.mode === 'percent') body = `<div class="card">${PM().map(m => `<label class="prow">${av(m.id)}<span class="n">${esc(who(m.id))}</span><input type="text" inputmode="decimal" data-f="pct" data-id="${esc(m.id)}" value="${D.pct[m.id] != null ? String(D.pct[m.id]).replace('.', dec()) : ''}" placeholder="0">%</label>`).join('')}</div>`;
  if (D.mode === 'shares') body = `<p class="lab">${t('Handy when someone brings a guest.')}</p><div class="card">${PM().map(m => `<div class="prow">${av(m.id)}<span class="n">${esc(who(m.id))}</span><span class="step"><button data-a="shr" data-id="${esc(m.id)}" data-d="-1" aria-label="−">−</button><b>${D.shr[m.id] || 0}</b><button data-a="shr" data-id="${esc(m.id)}" data-d="1" aria-label="+">+</button></span></div>`).join('')}</div>`;
  return `<div class="sh-head"><button class="x" data-a="back" aria-label="${t('Back')}">${ico(IC.back)}</button><b>${t('Split {amt}', { amt: fm(dTotal()) })}</b>${closeBtn()}</div><div class="sh-body">
    <p class="lab" style="margin-top:0">${esc(D.merchant || t('Expense'))} · ${esc(D.payer === ME ? t('paid by you') : t('paid by {name}', { name: mem(D.payer).name }))}</p>
    <div class="seg" style="grid-template-columns:repeat(${modes.length},minmax(0,1fr))">${modes.map(m => `<button class="${D.mode === m ? 'on' : ''}" data-a="mode" data-v="${m}">${ML[m]}</button>`).join('')}</div>${body}</div>
    <div class="sh-foot"><div class="sum" id="sum"></div><div class="msg" id="msg"></div><button class="btn block" id="save" data-a="save">${D.editId ? t('Save changes') : t('Save expense')}</button></div>`;
}
function expSheet(e) {
  const sh = sharesOf(e), modeTxt = { equal: t('split equally'), items: t('split by item'), exact: t('exact amounts'), percent: t('split by %'), shares: t('split by shares') }[e.mode];
  return `<div class="sh-head"><b></b>${closeBtn()}</div><div class="sh-body">
  <div class="dhead">${catIcon(e.cat)}<h4>${esc(e.desc)}</h4><div class="amt">${fm(totalOf(e))}</div></div>
  <div class="meta"><span>${esc(e.payer === ME ? t('You paid') : t('{name} paid', { name: mem(e.payer).name }))}</span><span>${dstr(e.date)}</span><span>${esc(cat(e.cat))}</span><span>${modeTxt}</span>${e.recurring ? `<span>${t('monthly bill')}</span>` : e.by && e.by !== e.payer ? `<span>${esc(t('added by {name}', { name: who(e.by) }))}</span>` : ''}${e.editedAt ? `<span>${esc(t('edited by {name}', { name: who(e.editedBy) }))}</span>` : ''}</div>
  <span class="lab">${t('Shares')}</span><div class="card">${Object.keys(sh).filter(i => sh[i]).map(i => `<div class="row">${av(i)}<span class="t"><b>${esc(who(i))}</b></span><span class="amt">${fm(sh[i])}</span></div>`).join('')}</div>
  ${e.mode === 'items' ? `<span class="lab" style="margin-top:18px">${t('Items')}</span><div class="card">${e.items.map(i => `<div class="row"><span class="t"><b>${esc(i.name)}</b></span><span class="avs">${i.who.map(p => av(p, 's')).join('')}</span><span class="amt">${fm(i.amt)}</span></div>`).join('')}${e.extra ? `<div class="row"><span class="t"><b>${e.extra < 0 ? t('Savings') : t('Other lines and extras')}</b><small>${t('Spread by item share')}</small></span><span class="amt">${fm(e.extra)}</span></div>` : ''}</div>` : ''}
  </div><div class="sh-foot">${sheet.confirm ? `<div class="two"><button class="btn ghost" data-a="del-no">${t('Keep it')}</button><button class="btn coral" data-a="del-yes">${t('Delete for everyone')}</button></div>` : `<div class="two"><button class="btn ghost" data-a="edit-exp">${ico(IC.edit)}${t('Edit')}</button><button class="btn danger" data-a="del">${ico(IC.trash)}${t('Delete')}</button></div>`}</div>`;
}
function settleSheet() {
  const s = sheet;
  if (s.done) return `<div class="sh-body"><div class="done"><svg viewBox="0 0 96 96"><circle cx="48" cy="48" r="46"/><path d="M28 49l13 13 27-28"/></svg><b>${t('{amt} recorded', { amt: fm(s.paid) })}</b><span style="color:var(--mute)">${t('Balances updated for everyone.')}</span></div></div>`;
  const title = s.from === ME ? t('Pay {name}', { name: mem(s.to).name }) : s.to === ME ? t('Did {name} pay you?', { name: mem(s.from).name }) : t('{a} paid {b}', { a: mem(s.from).name, b: mem(s.to).name });
  const r = mem(s.to);
  return `<div class="sh-head"><b>${esc(title)}</b>${closeBtn()}</div><div class="sh-body">
    <div class="pair">${av(s.from, 'l')}${ico(IC.arrow)}${av(s.to, 'l')}</div>
    <label class="bigamt">${LANG === 'lt' ? '' : `<span>${sym()}</span>`}<input type="text" inputmode="decimal" data-f="setamt" value="${inM(s.amt)}" aria-label="${t('Amount')}">${LANG === 'lt' ? `<span>${sym()}</span>` : ''}</label>
    ${s.from === ME ? (r.h ? `<div class="card"><div class="payto"><span class="t"><small>${esc(t('Pay {name} by {method}', { name: r.name, method: payName(r.pay) }))}</small><b>${esc(r.h)}</b></span><button class="btn sm ghost" data-a="copy" data-v="${esc(r.h)}">${ico(IC.copy)}${t('Copy')}</button></div></div>` : `<div class="banner">${esc(r.pay === 'Cash' ? t('{name} prefers cash.', { name: r.name }) : t("{name} hasn't added payment details.", { name: r.name }))}</div>`)
    + `<p class="lab" style="margin-top:12px">${t("Send it in your banking app, then mark it paid so everyone's balance updates.")}</p>`
    : s.to === ME ? `<button class="btn ghost block" data-a="nudge">${ico(IC.share)}${esc(t('Send {name} a friendly nudge', { name: mem(s.from).name }))}</button><p class="lab" style="margin-top:12px;text-align:center">${t('Mark it paid once the money has arrived.')}</p>` : `<p class="lab" style="text-align:center">${t("Record a payment that's already been made.")}</p>`}
  </div><div class="sh-foot"><button class="btn block" data-a="pay" id="paybtn">${t('Mark {amt} as paid', { amt: fm(s.amt) })}</button></div>`;
}
const payLine = x => x.from === ME ? t('You paid {b}', { b: mem(x.to).name }) : x.to === ME ? t('{a} paid you', { a: mem(x.from).name }) : t('{a} paid {b}', { a: mem(x.from).name, b: mem(x.to).name });
function payDetailSheet(x) {
  return `<div class="sh-head"><b></b>${closeBtn()}</div><div class="sh-body">
  <div class="dhead"><div class="pair">${av(x.from, 'l')}${ico(IC.arrow)}${av(x.to, 'l')}</div><h4>${esc(payLine(x))}</h4><div class="amt ${x.void ? 'struck' : ''}">${fm(x.amt)}</div></div>
  <div class="meta"><span>${dstr(x.date)}</span>${x.by ? `<span>${esc(t('recorded by {name}', { name: who(x.by) }))}</span>` : ''}${x.void ? `<span class="neg">${esc(t('undone by {name}', { name: who(x.voidBy) }))}</span>` : ''}</div>
  <p class="lab" style="text-align:center">${x.void ? t('This payment no longer counts towards balances.') : t('Marked by mistake? Undo it and the balances go back to how they were.')}</p>
  </div><div class="sh-foot">${x.void ? `<button class="btn ghost block" data-a="pay-restore">${t('Restore payment')}</button>`
    : sheet.confirm ? `<div class="two"><button class="btn ghost" data-a="del-no">${t('Keep it')}</button><button class="btn coral" data-a="pay-void">${t('Undo for everyone')}</button></div>`
    : `<button class="btn danger block" data-a="pay-undo">${t('Undo this payment')}</button>`}</div>`;
}
const isUsed = id => data.expenses.some(e => e.payer === id || (e.ids || []).includes(id) || id in (e.amts || {}) || (e.items || []).some(i => i.who.includes(id)))
  || data.settlements.some(s => s.from === id || s.to === id) || data.recurring.some(r => r.payer === id || r.ids.includes(id));
function memberSheet(m) {
  const bal = ledger(IDS, data.expenses, data.settlements).net[m.id] || 0, used = isUsed(m.id);
  const status = m.left ? t('Moved out') : m.joined ? t('Joined') : t('Invited, not joined yet');
  return `<div class="sh-head"><b></b>${closeBtn()}</div><div class="sh-body">
  <div class="dhead">${av(m.id, 'l')}<h4>${esc(m.name)}</h4><small>${status}${m.h ? ' · ' + esc(payName(m.pay) + ' · ' + m.h) : ''}</small></div>
  <div class="card" style="margin-top:14px"><div class="row"><span class="t"><b>${t('Balance')}</b></span><span class="amt ${bal > 0 ? 'pos' : bal < 0 ? 'neg' : ''}">${bal > 0 ? '+' : bal < 0 ? '−' : ''}${fm(Math.abs(bal))}</span></div></div>
  <p class="lab" style="margin-top:14px">${m.left ? t('Moved-out flatmates are left out of new expenses and monthly bills. Their balance stays until it’s settled.') : t('When someone moves out, mark it here. They’re left out of new expenses and monthly bills, and their balance stays until it’s settled.')}</p>
  ${used ? '' : `<p class="lab">${t('They’re not in any expense yet, so you can also remove them completely.')}</p>`}
  </div><div class="sh-foot"><div class="stack">
  ${m.left ? `<button class="btn ghost block" data-a="member-back">${t('Move back in')}</button>` : `<button class="btn ghost block" data-a="member-out">${t('Mark as moved out')}</button>`}
  ${used ? '' : sheet.confirm ? `<div class="two"><button class="btn ghost" data-a="del-no">${t('Keep')}</button><button class="btn coral" data-a="member-remove-go">${t('Remove')}</button></div>` : `<button class="btn danger block" data-a="member-remove">${t('Remove from flat')}</button>`}
  </div></div>`;
}
async function exportCsv() {
  const sep = LANG === 'lt' ? ';' : ',', need = new RegExp(`["\\r\\n${sep}]`);
  const n = p => ((p || 0) / 100).toFixed(2).replace('.', dec());
  const cell = v => {
    let c = String(v ?? '');
    if (!/^-?\d+([.,]\d+)?$/.test(c) && /^[=+\-@\t\r]/.test(c)) c = "'" + c;     // stop spreadsheets running text as formulas
    return need.test(c) ? `"${c.replace(/"/g, '""')}"` : c;
  };
  const L = ledger(IDS, data.expenses, data.settlements);
  const head = [t('Date'), t('Type'), t('Description'), t('Category'), t('Paid by'), t('Paid to'), `${t('Amount')} (${CUR})`, ...M.map(m => m.name)];
  const ex = data.expenses.map(e => { const sh = sharesOf(e); return [e.date, t('Expense'), e.desc, cat(e.cat), mem(e.payer).name, '', n(totalOf(e)), ...M.map(m => sh[m.id] ? n(sh[m.id]) : '')]; });
  const pa = data.settlements.filter(x => !x.void).map(x => [x.date, t('Payment'), '', '', mem(x.from).name, mem(x.to).name, n(x.amt), ...M.map(() => '')]);
  const rows = [...ex, ...pa].sort((a, b) => a[0].localeCompare(b[0]));
  rows.push([], ['', t('Balance'), '', '', '', '', '', ...M.map(m => n(L.net[m.id] || 0))]);
  const csv = '﻿' + [head, ...rows].map(r => r.map(cell).join(sep)).join('\r\n');
  const slug = data.household.name.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'flat';
  const file = new File([csv], `splitly-${slug}-${today()}.csv`, { type: 'text/csv' });
  try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: file.name }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  toast(t('Spreadsheet downloaded'));
}
const PAYF = () => `<span class="lab">${t('How should flatmates pay you?')}</span><div class="chips">${PAYS().map(p => `<button class="chip ${sheet.pay === p ? 'on' : ''}" data-a="pay-pick" data-v="${p}">${payName(p)}</button>`).join('')}</div>
  ${sheet.pay && sheet.pay !== 'Cash' ? `<label class="fld"><span>${sheet.pay === 'Bank transfer' ? t('IBAN or account details') : sheet.pay === 'Paysera' ? t('Paysera phone or email') : t('{method} link or username', { method: payName(sheet.pay) })}</span><input type="text" data-f="h" value="${esc(sheet.handle || '')}" placeholder="${esc(payHint(sheet.pay))}" maxlength="60"></label>` : ''}`;
function formSheet() {
  const s = sheet;
  if (s.type === 'create') return `<div class="sh-head"><b>${t('Start a flat')}</b>${closeBtn()}</div><div class="sh-body">
    <label class="fld"><span>${t('Flat name')}</span><input type="text" id="f-flat" data-f="flat" value="${esc(s.flat || '')}" placeholder="${t('e.g. Flat 4, Elm Row')}" maxlength="40"></label>
    <label class="fld"><span>${t('Your name')}</span><input type="text" data-f="name" value="${esc(s.name || '')}" placeholder="${t('First name')}" maxlength="24"></label>
    <span class="lab">${t('Currency')}</span><div class="chips">${CURRENCIES.map(c => `<button class="chip ${s.cur === c ? 'on' : ''}" data-a="cur-pick" data-v="${c}">${c === 'EUR' ? '€ EUR' : '£ GBP'}</button>`).join('')}</div>
    ${PAYF()}</div><div class="sh-foot"><button class="btn block" data-a="create-go">${t('Create flat')}</button></div>`;
  if (s.type === 'join-paste') return `<div class="sh-head"><b>${t('Join a flat')}</b>${closeBtn()}</div><div class="sh-body">
    <label class="fld"><span>${t('Paste the invite link')}</span><input type="text" id="f-link" data-f="link" value="${esc(s.link || '')}" placeholder="https://…#join=…"></label></div>
    <div class="sh-foot"><button class="btn block" data-a="join-link">${t('Continue')}</button></div>`;
  if (s.type === 'join') {
    if (!s.h) return `<div class="sh-head"><b>${t('Join a flat')}</b>${closeBtn()}</div><div class="sh-body"><p class="scanmsg">${s.err ? esc(s.err) : t('Finding the flat…')}</p></div>`;
    const members = Object.entries(s.h.members || {}).map(([id, m]) => ({ id, ...m })).sort((a, b) => (a.at || 0) - (b.at || 0));
    return `<div class="sh-head"><b>${esc(t('Join {flat}', { flat: s.h.name }))}</b>${closeBtn()}</div><div class="sh-body">
      <span class="lab">${t('Which one are you?')}</span>
      <div class="card" style="margin-bottom:16px">${members.map(m => `<button class="prow" data-a="claim" data-id="${esc(m.id)}"><span class="av" style="background:${esc(m.c)}">${esc(m.name[0].toUpperCase())}</span><span class="n">${esc(m.name)}${m.left ? ` <small style="color:var(--mute);font-weight:600">· ${t('moved out')}</small>` : ''}</span>${chk(s.claim === m.id)}</button>`).join('')}
      <button class="prow" data-a="claim" data-id="new"><span class="av" style="background:var(--line);color:var(--ink)">+</span><span class="n">${t("I'm not on the list")}</span>${chk(s.claim === 'new')}</button></div>
      ${s.claim === 'new' ? `<label class="fld"><span>${t('Your name')}</span><input type="text" data-f="name" value="${esc(s.name || '')}" placeholder="${t('First name')}" maxlength="24"></label>` : ''}
      ${s.claim ? PAYF() : ''}</div><div class="sh-foot"><button class="btn block" data-a="join-go" ${s.claim ? '' : 'disabled'}>${t('Join flat')}</button></div>`;
  }
  if (s.type === 'edit-me') return `<div class="sh-head"><b>${t('Your details')}</b>${closeBtn()}</div><div class="sh-body">
    <label class="fld"><span>${t('Your name')}</span><input type="text" data-f="name" value="${esc(s.name || '')}" maxlength="24"></label>${PAYF()}</div>
    <div class="sh-foot"><button class="btn block" data-a="edit-me-go">${t('Save')}</button></div>`;
  if (s.type === 'add-member') return `<div class="sh-head"><b>${t('Add a flatmate')}</b>${closeBtn()}</div><div class="sh-body">
    <p class="lab">${t("Add them now so you can split with them straight away. When they open the invite link, they'll pick their name.")}</p>
    <label class="fld"><span>${t('Their name')}</span><input type="text" id="f-mname" data-f="name" value="${esc(s.name || '')}" placeholder="${t('First name')}" maxlength="24"></label></div>
    <div class="sh-foot"><button class="btn block" data-a="add-member-go">${t('Add flatmate')}</button></div>`;
  if (s.type === 'add-rec') return `<div class="sh-head"><b>${t('Add a monthly bill')}</b>${closeBtn()}</div><div class="sh-body">
    <label class="fld"><span>${t('What is it?')}</span><input type="text" id="f-rdesc" data-f="desc" value="${esc(s.desc || '')}" placeholder="${t('e.g. Rent, Internet, Netflix')}" maxlength="40"></label>
    <div class="two"><label class="fld"><span>${t('Amount')}</span><input type="text" inputmode="decimal" data-f="ramt" value="${s.amt ? inM(s.amt) : ''}" placeholder="${ph0()}"></label>
    <label class="fld"><span>${t('Day of month (1–28)')}</span><input type="number" min="1" max="28" data-f="day" value="${s.day}"></label></div>
    <span class="lab">${t('Category')}</span>${catChips(s.cat)}
    <span class="lab">${t('Paid by')}</span>${payerChips(s.payer, M.filter(m => !m.left))}
    <span class="lab">${t('Split equally between')}</span><div class="chips">${M.filter(m => !m.left).map(m => `<button class="chip ${s.ids.includes(m.id) ? 'on' : ''}" data-a="rec-id" data-v="${esc(m.id)}">${av(m.id)}${esc(who(m.id))}</button>`).join('')}</div>
    </div><div class="sh-foot"><button class="btn block" data-a="add-rec-go">${t('Add bill')}</button></div>`;
  if (s.type === 'leave') return `<div class="sh-head"><b>${t('Leave this flat?')}</b>${closeBtn()}</div><div class="sh-body"><p>${t('Splitly will forget this flat on this phone. Your expenses stay for your flatmates, and you can rejoin with the invite link.')}</p></div>
    <div class="sh-foot"><div class="two"><button class="btn ghost" data-a="close">${t('Cancel')}</button><button class="btn coral" data-a="leave-now">${t('Leave')}</button></div></div>`;
  return '';
}
function renderSheet(keep) {
  const el = $('#sheet'), body = el.querySelector('.sh-body'), y = body ? body.scrollTop : 0;
  if (!sheet) { el.classList.remove('open'); $('#scrim').classList.remove('open'); return; }
  let html;
  if (sheet.type === 'add') html = addSheet();
  else if (sheet.type === 'exp') { const e = data?.expenses.find(x => x.id === sheet.id); if (!e) { closeSheet(); return; } html = expSheet(e); }
  else if (sheet.type === 'settle') html = settleSheet();
  else if (sheet.type === 'paydetail') { const x = data?.settlements.find(v => v.id === sheet.id); if (!x) { closeSheet(); return; } html = payDetailSheet(x); }
  else if (sheet.type === 'member') { const m = M.find(v => v.id === sheet.id); if (!m) { closeSheet(); return; } html = memberSheet(m); }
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
const camText = () => ({
  starting: t('Starting camera…'), dark: t('Too dark. Try the flash or more light.'), none: t('Point at a receipt. A darker surface helps.'),
  far: t('Move a little closer'), moving: t('Hold still…'), ready: t('Hold still…'), manual: t('Line up the receipt and tap the button'),
  autoOn: t('Auto: on'), autoOff: t('Auto: off'), close: t('Close camera'), flash: t('Flash'), shoot: t('Take photo')
});

// ---------------------------------------------------------------- actions
const member = (name, idx) => ({ name: name.trim().slice(0, 24), c: PALETTE[idx % PALETTE.length], pay: sheet.pay || '', h: (sheet.pay && sheet.pay !== 'Cash' ? (sheet.handle || '').trim() : ''), at: Date.now(), joined: true });
async function joinFrom(hid, as) {
  openSheet({ type: 'join', hid, h: null });
  try {
    const h = await store.getHousehold(hid);
    if (!sheet || sheet.hid !== hid) return;
    if (!h) sheet.err = mode === 'demo' ? t("That flat isn't on this device. Invite links only work across phones once Firebase is connected.") : t("That invite link doesn't match a flat. Ask for a fresh one.");
    sheet.h = h;
    const pre = as && h?.members?.[as];
    if (pre) { sheet.claim = as; sheet.pay = pre.pay || PAYS()[0]; sheet.handle = pre.h || ''; }
    renderSheet();
  } catch (e) { console.error(e); if (sheet) { sheet.err = setupMsg(e) || t("Couldn't reach Splitly. Check your connection and try again."); renderSheet(); } }
}
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a, d = b.dataset;
  const hid = dev?.hid;
  try {
    switch (a) {
      case 'noop': break;
      case 'tab': tab = d.t; render(); break;
      case 'lang': setLang(d.v); setFmt(); render(true); renderSheet(true); break;
      case 'currency':
        if (d.v === CUR) break;
        CUR = d.v; setFmt(); render(true);
        store.updateHousehold(hid, { currency: d.v }).catch(e => { console.error(e); toast(t('Couldn’t change the currency. The Firestore rules need updating (see README).')); });
        break;
      case 'add': D = newDraft(); openSheet({ type: 'add' }); break;
      case 'close': closeSheet(); break;
      case 'open': openSheet({ type: 'exp', id: d.id }); break;
      case 'simplify': prefs.simplify = !prefs.simplify; ls.set('splitly-prefs', prefs); render(true); break;
      case 'settle': openSheet({ type: 'settle', from: d.from, to: d.to, amt: +d.amt }); break;
      case 'pay': {
        const amt = sheet.amt; if (amt <= 0) { toast(t('Enter an amount first')); break; }
        const s = { from: sheet.from, to: sheet.to, amt, date: today(), by: ME, at: Date.now() };
        sheet.done = true; sheet.paid = amt; renderSheet();
        store.put(hid, 'settlements', newId(12), s).catch(fail);
        setTimeout(() => {
          if (sheet?.done) closeSheet();
          const n = ledger(IDS, data.expenses, data.settlements).net;
          if (IDS.every(i => !n[i])) { confetti(); toast(t("Everyone's square!")); } else toast(t('Payment recorded'));
        }, 1100);
        break;
      }
      case 'nudge': shareOrCopy(t('Hey {name}! Quick one from Splitly: you owe me {amt} for {flat}. No rush 🙂', { name: mem(sheet.from).name, amt: fm(sheet.amt), flat: data.household.name })); break;
      case 'copy': try { await navigator.clipboard.writeText(d.v); toast(t('Copied')); } catch (e) { toast(t('Copy failed')); } break;
      case 'invite': shareOrCopy(t('Join {flat} on Splitly so we can split bills:', { flat: data.household.name }), inviteUrl()); break;
      case 'install': if (installEvt) { installEvt.prompt(); installEvt = null; render(true); } break;
      case 'react': {
        const coll = d.k, x = data[coll].find(v => v.id === d.id); if (!x) break;
        const on = !(x.reactions?.[d.e] || []).includes(ME);
        await store.react(hid, coll, d.id, d.e, ME, on); break;
      }
      case 'del': sheet.confirm = true; renderSheet(true); break;
      case 'del-no': sheet.confirm = false; renderSheet(true); break;
      case 'del-yes': {
        const id = sheet.id, e = data.expenses.find(x => x.id === id); closeSheet();
        store.remove(hid, 'expenses', id).catch(fail);
        if (e?.recurring) {   // remember the skip so this month's bill isn't posted again
          const r = data.recurring.find(x => x.id === e.recurring), mk = id.split('_').pop();
          if (r) store.update(hid, 'recurring', r.id, { skip: [...new Set([...(r.skip || []), mk])] }).catch(fail);
        }
        const copy = e ? { ...e } : null; if (copy) delete copy.id;
        toast(t('Deleted {what}', { what: e ? e.desc : t('expense') }), copy && { label: t('Undo'), fn: () => store.put(hid, 'expenses', id, copy).catch(fail) });
        break;
      }
      case 'edit-exp': { const e = data.expenses.find(x => x.id === sheet.id); if (!e) break; D = draftFromExpense(e); sheet = { type: 'add' }; renderSheet(); break; }
      case 'open-pay': openSheet({ type: 'paydetail', id: d.id }); break;
      case 'pay-undo': sheet.confirm = true; renderSheet(true); break;
      case 'pay-void': {
        const id = sheet.id; closeSheet();
        store.update(hid, 'settlements', id, { void: true, voidBy: ME, voidAt: Date.now() }).catch(fail);
        toast(t('Payment undone'), { label: t('Restore'), fn: () => store.update(hid, 'settlements', id, { void: false }).catch(fail) });
        break;
      }
      case 'pay-restore': { const id = sheet.id; closeSheet(); store.update(hid, 'settlements', id, { void: false }).catch(fail); toast(t('Payment restored')); break; }
      case 'member': openSheet({ type: 'member', id: d.id }); break;
      case 'member-out': case 'member-back': {
        const id = sheet.id, out = a === 'member-out', m = { ...mem(id), left: out, leftAt: out ? Date.now() : null }; delete m.id;
        closeSheet(); store.setMember(hid, id, m).catch(fail);
        toast(out ? t('{name} marked as moved out', { name: m.name }) : t('{name} is back in the flat', { name: m.name })); break;
      }
      case 'member-remove': sheet.confirm = true; renderSheet(true); break;
      case 'member-remove-go': { const id = sheet.id, name = mem(id).name; closeSheet(); store.removeMember(hid, id).catch(fail); toast(t('Removed {name}', { name })); break; }
      case 'export': exportCsv(); break;
      case 'copy-me': try { await navigator.clipboard.writeText(meUrl()); toast(t('Your link is copied. Paste it in the home-screen app.')); } catch (e) { toast(t('Copy failed')); } break;
      case 'camera':
        openCamera({
          host: $('#app'), text: camText(),
          onCapture: blob => { if (D) startScan(blob); },
          onError: e => {
            if (!D) return;
            D.camFail = true;
            D.err = e && e.name === 'NotAllowedError' ? t('Camera access is blocked. Allow it in your browser settings, or take a photo instead.') : t("Couldn't start the camera. Take a photo instead.");
            renderSheet();
          }
        });
        break;
      case 'cancel-scan': scanToken++; D.step = 'capture'; renderSheet(); break;
      case 'manual': Object.assign(D, { step: 'review', src: 'manual', mode: 'equal', note: '' }); renderSheet(); setTimeout(() => $('#f-merchant')?.focus(), 320); break;
      case 'back': D.step = D.step === 'split' ? 'review' : 'capture'; renderSheet(); break;
      case 'add-item': D.items.push({ name: '', amt: 0, who: [...P()] }); reSheet(); setTimeout(() => $('#f-in' + (D.items.length - 1))?.focus(), 50); break;
      case 'del-item': D.items.splice(+d.i, 1); reSheet(); break;
      case 'cat': (D && sheet.type === 'add' ? D : sheet).cat = d.v; reSheet(); break;
      case 'payer': (D && sheet.type === 'add' ? D : sheet).payer = d.v; reSheet(); break;
      case 'to-split':
        if (!D.merchant.trim()) { toast(t('Say what it was for')); $('#f-merchant')?.focus(); break; }
        if (dTotal() <= 0) { toast(t('Add an amount first')); break; }
        if (D.src !== 'receipt' && D.mode === 'items') D.mode = 'equal';
        D.step = 'split'; renderSheet(); break;
      case 'mode':
        if (d.v === 'exact' && !P().some(i => D.exact[i])) D.exact = alloc(dTotal(), P().map(i => [i, 1]));
        D.mode = d.v; reSheet(); break;
      case 'eq': D.eq = D.eq.includes(d.id) ? D.eq.filter(x => x !== d.id) : P().filter(x => x === d.id || D.eq.includes(x)); reSheet(); break;
      case 'eq-set': D.eq = d.v === 'all' ? [...P()] : P().filter(x => x !== ME); reSheet(); break;
      case 'it': { const i = D.items[+d.i]; i.who = i.who.includes(d.id) ? i.who.filter(x => x !== d.id) : P().filter(x => x === d.id || i.who.includes(x)); reSheet(); break; }
      case 'it-all': D.items.forEach(i => i.who = [...P()]); reSheet(); break;
      case 'shr': D.shr[d.id] = Math.max(0, Math.min(9, (D.shr[d.id] || 0) + +d.d)); reSheet(); break;
      case 'save': {
        if (problem()) break;
        const e = draftExpense();
        if (D.editId) {
          const id = D.editId, o = D.orig;
          const doc = { ...e, by: o.by || e.by, at: o.at || e.at, reactions: o.reactions || {}, editedBy: ME, editedAt: Date.now() };
          if (o.recurring) doc.recurring = o.recurring;
          closeSheet(); render(true);
          store.put(hid, 'expenses', id, doc).catch(fail);
          toast(t('Changes saved')); break;
        }
        closeSheet(); tab = 'home'; render();
        store.put(hid, 'expenses', newId(12), e).catch(fail);
        toast(t('Added {what} · {amt}', { what: e.desc, amt: fm(totalOf(e)) })); break;
      }
      // ---- flat setup
      case 'create': openSheet({ type: 'create', pay: LANG === 'lt' ? 'Revolut' : 'Monzo', cur: LANG === 'lt' ? 'EUR' : 'EUR' }, '#f-flat'); break;
      case 'cur-pick': sheet.cur = d.v; reSheet(); break;
      case 'join-paste': openSheet({ type: 'join-paste' }, '#f-link'); break;
      case 'join-link': { const m = String(sheet.link || '').match(/join=([A-Za-z0-9]{12,40})/) || String(sheet.link || '').trim().match(/^([A-Za-z0-9]{12,40})$/); if (!m) { toast(t("That doesn't look like a Splitly invite link")); break; } joinFrom(m[1], (String(sheet.link).match(/[&?]as=([A-Za-z0-9]{6,40})/) || [])[1]); break; }
      case 'pay-pick': sheet.pay = d.v; reSheet(); break;
      case 'create-go': {
        if (!(sheet.flat || '').trim() || !(sheet.name || '').trim()) { toast(t('Add a flat name and your name')); break; }
        b.disabled = true;
        const mid = newId(10);
        const id = await store.createHousehold({ name: sheet.flat.trim().slice(0, 40), currency: sheet.cur || 'EUR', members: { [mid]: member(sheet.name, 0) } });
        setDev({ hid: id, mid }); closeSheet(); tab = 'home'; connect();
        setTimeout(() => toast(t('Flat created. Invite your flatmates from the Flat tab.')), 400);
        break;
      }
      case 'claim': sheet.claim = d.id; if (d.id !== 'new') { const m = sheet.h.members[d.id]; sheet.pay = m.pay || sheet.pay || PAYS()[0]; sheet.handle = m.h || ''; } else sheet.pay ||= PAYS()[0]; reSheet(); break;
      case 'join-go': {
        const s = sheet; if (!s.claim) break;
        const n = Object.keys(s.h.members || {}).length;
        let mid = s.claim, m;
        if (mid === 'new') {
          if (!(s.name || '').trim()) { toast(t('Add your name')); break; }
          mid = newId(10); m = member(s.name, n);
        } else {
          const old = s.h.members[mid];
          m = { ...old, joined: true, pay: s.pay || old.pay || '', h: s.pay && s.pay !== 'Cash' ? (s.handle ?? old.h ?? '').trim() : '' };
        }
        b.disabled = true;
        await store.setMember(s.hid, mid, m);
        setDev({ hid: s.hid, mid }); history.replaceState(null, '', location.pathname); closeSheet(); tab = 'home'; connect();
        toast(t('Welcome to {flat}!', { flat: s.h.name })); break;
      }
      case 'edit-me': { const m = mem(ME); openSheet({ type: 'edit-me', name: m.name, pay: m.pay || PAYS()[0], handle: m.h }); break; }
      case 'edit-me-go': {
        if (!(sheet.name || '').trim()) { toast(t('Add your name')); break; }
        const m = { ...mem(ME), name: sheet.name.trim().slice(0, 24), pay: sheet.pay || '', h: sheet.pay && sheet.pay !== 'Cash' ? (sheet.handle || '').trim() : '' };
        delete m.id; closeSheet(); store.setMember(hid, ME, m).catch(fail); toast(t('Saved')); break;
      }
      case 'add-member': openSheet({ type: 'add-member' }, '#f-mname'); break;
      case 'add-member-go': {
        if (!(sheet.name || '').trim()) { toast(t('Add their name')); break; }
        const m = { name: sheet.name.trim().slice(0, 24), c: PALETTE[M.length % PALETTE.length], pay: '', h: '', at: Date.now(), joined: false };
        closeSheet(); store.setMember(hid, newId(10), m).catch(fail); toast(t('Added {name}', { name: m.name })); break;
      }
      case 'add-rec': openSheet({ type: 'add-rec', day: new Date().getDate() > 28 ? 1 : new Date().getDate(), cat: 'Utilities', payer: ACTIVE.includes(ME) ? ME : ACTIVE[0], ids: [...ACTIVE] }, '#f-rdesc'); break;
      case 'rec-id': sheet.ids = sheet.ids.includes(d.v) ? sheet.ids.filter(x => x !== d.v) : ACTIVE.filter(x => x === d.v || sheet.ids.includes(x)); reSheet(); break;
      case 'add-rec-go': {
        const s = sheet, day = Math.max(1, Math.min(28, Math.round(+s.day || 1)));
        if (!(s.desc || '').trim() || !(s.amt > 0) || !s.ids.length) { toast(t('Add a name, an amount and who shares it')); break; }
        const now = new Date(), start = now.getDate() >= day ? monthKey(new Date(now.getFullYear(), now.getMonth() + 1, 1)) : monthKey(now);
        closeSheet();
        store.put(hid, 'recurring', newId(10), { desc: s.desc.trim().slice(0, 40), total: s.amt, day, cat: s.cat, payer: s.payer, ids: s.ids, start, by: ME, at: Date.now() }).catch(fail);
        toast(start === monthKey() ? t('Added. First one posts on day {d} this month.', { d: day }) : t('Added. First one posts on day {d} next month.', { d: day })); break;
      }
      case 'del-rec': store.remove(hid, 'recurring', d.id).catch(fail); toast(t('Monthly bill removed')); break;
      case 'leave': openSheet({ type: 'leave' }); break;
      case 'leave-now': unwatch?.(); unwatch = null; setDev(null); data = null; closeSheet(); render(); break;
    }
  } catch (e) { fail(e); b.disabled = false; }
});
document.addEventListener('input', ev => {
  const el = ev.target, f = el.dataset.f; if (!f || !sheet) return;
  if (f === 'setamt') { sheet.amt = Math.max(0, toP(el.value)); const p = $('#paybtn'); if (p) p.textContent = t('Mark {amt} as paid', { amt: fm(sheet.amt) }); return; }
  if (['flat', 'name', 'link', 'desc'].includes(f)) { sheet[f] = el.value; return; }
  if (f === 'h') { sheet.handle = el.value; return; }
  if (f === 'ramt') { sheet.amt = Math.max(0, toP(el.value)); return; }
  if (f === 'day') { sheet.day = el.value; return; }
  if (!D) return;
  if (f === 'merchant') D.merchant = el.value;
  if (f === 'date') D.date = el.value;
  if (f === 'manual') D.manual = Math.max(0, toP(el.value));
  if (f === 'iname') D.items[+el.dataset.i].name = el.value;
  if (f === 'iamt') D.items[+el.dataset.i].amt = toP(el.value);
  if (f === 'extra') D.extra = toP(el.value);
  if (f === 'exact') D.exact[el.dataset.id] = Math.max(0, toP(el.value));
  if (f === 'pct') D.pct[el.dataset.id] = Math.max(0, num(el.value));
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
  joinFrom(m[1], (location.hash.match(/[&?]as=([A-Za-z0-9]{6,40})/) || [])[1]);
}

// ---------------------------------------------------------------- boot
if (dev) connect(); else render();
checkJoin();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
