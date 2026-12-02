// All money is integer pence. Splits are deterministic so every phone computes identical balances.
export function alloc(total, weights) {
  const ws = weights.filter(([, w]) => w > 0), out = {};
  const W = ws.reduce((a, [, w]) => a + w, 0);
  if (!W) return out;
  const sign = total < 0 ? -1 : 1, T = Math.abs(total);
  let used = 0;
  const fr = ws.map(([id, w], i) => { const raw = T * w / W, b = Math.floor(raw + 1e-9); out[id] = b; used += b; return [id, raw - b, i]; });
  fr.sort((a, b) => b[1] - a[1] || a[2] - b[2]);
  for (let k = 0; k < T - used; k++) out[fr[k % fr.length][0]]++;
  if (sign < 0) for (const id in out) out[id] = -out[id];
  return out;
}
export const addTo = (a, b) => { for (const k in b) a[k] = (a[k] || 0) + b[k]; return a; };
export const totalOf = e => e.mode === 'items' ? (e.items || []).reduce((a, i) => a + i.amt, 0) + (e.extra || 0) : e.total;
export function sharesOf(e) {
  switch (e.mode) {
    case 'equal': return alloc(e.total, (e.ids || []).map(i => [i, 1]));
    case 'exact': return { ...e.amts };
    case 'percent': return alloc(e.total, Object.entries(e.amts || {}).map(([k, v]) => [k, Math.round((+v || 0) * 100)]));
    case 'shares': return alloc(e.total, Object.entries(e.amts || {}));
    case 'items': {
      const s = {};
      (e.items || []).forEach(i => i.who.length && addTo(s, alloc(i.amt, i.who.map(w => [w, 1]))));
      if (e.extra) addTo(s, alloc(e.extra, Object.entries(s).filter(([, v]) => v > 0)));
      return s;
    }
  }
  return {};
}
export function ledger(IDS, expenses, settlements) {
  settlements = settlements.filter(s => !s.void);            // undone payments don't count
  const all = new Set(IDS);
  expenses.forEach(e => { all.add(e.payer); Object.keys(sharesOf(e)).forEach(k => all.add(k)); });
  settlements.forEach(s => { all.add(s.from); all.add(s.to); });
  const ids = [...all];
  const net = Object.fromEntries(ids.map(i => [i, 0])), D = {};
  ids.forEach(a => { D[a] = {}; ids.forEach(b => D[a][b] = 0); });
  expenses.forEach(e => {
    const sh = sharesOf(e);
    net[e.payer] += totalOf(e);
    for (const k in sh) { net[k] -= sh[k]; if (k !== e.payer) D[k][e.payer] += sh[k]; }
  });
  settlements.forEach(s => { net[s.from] += s.amt; net[s.to] -= s.amt; D[s.from][s.to] -= s.amt; });
  const pair = [];
  ids.forEach((a, i) => ids.slice(i + 1).forEach(b => { const d = D[a][b] - D[b][a]; if (d > 0) pair.push({ from: a, to: b, amt: d }); else if (d < 0) pair.push({ from: b, to: a, amt: -d }); }));
  const cr = ids.filter(i => net[i] > 0).map(i => [i, net[i]]), db = ids.filter(i => net[i] < 0).map(i => [i, -net[i]]), simp = [];
  while (cr.length && db.length) {
    cr.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)); db.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    const x = Math.min(cr[0][1], db[0][1]);
    simp.push({ from: db[0][0], to: cr[0][0], amt: x });
    cr[0][1] -= x; db[0][1] -= x;
    if (!cr[0][1]) cr.shift(); if (!db[0][1]) db.shift();
  }
  return { net, pair, simp };
}
