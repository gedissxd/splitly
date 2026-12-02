// Scores the receipt parser on cached OCR output against the answer keys.
//
//   node eval/score.mjs <set> <variant> [--parser new|baseline] [--verbose]
//
// Per receipt: items matched by exact amount + similar name (>= 0.5), the Total Splitly would show
// (items + extra) against the real total, the printed total, shop name and date.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseReceipt as parseNew } from '../src/receipt-parse.js';
import { parseReceipt as parseOld } from './baseline-parse.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2), flag = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const [set = 'dev', variant = 'flat'] = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && ['--parser', '--only', '--combine'].includes(args[i - 1])));
const only = flag('--only');
const parser = flag('--parser') || 'new', verbose = args.includes('--verbose');

const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9%&' ]+/g, ' ').replace(/\s+/g, ' ').trim();
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const sim = (a, b) => { a = norm(a); b = norm(b); return !a && !b ? 1 : 1 - lev(a, b) / Math.max(a.length, b.length, 1); };

const combine = flag('--combine') ? flag('--combine').split(',') : null, used = {};
import { consistent, choose } from '../src/receipt-pick.js';
const dir = path.join(ROOT, 'eval/out', set), cache = path.join(ROOT, 'eval/out/cache', set, combine ? combine[0] : variant);
const names = fs.readdirSync(cache).filter(f => f.endsWith('.json') && (!only || f.includes(only))).map(f => f.slice(0, -5)).sort();
const rows = [];
for (const n of names) {
  const truth = JSON.parse(fs.readFileSync(path.join(dir, n + '.json'), 'utf8'));
  const ocr = JSON.parse(fs.readFileSync(path.join(cache, n + '.json'), 'utf8'));
  let r;
  const tryParse = o => { try { return parser === 'baseline' ? parseOld(o.text) : parseNew(o); } catch (e) { return { items: [], extra: 0, total: 0, merchant: '', date: null, err: e.code || e.message }; } };
  if (combine) {
    // simulate the two-pass reader: light pass first; heavier pass only when the items don't add up
    const passes = combine.map(v => JSON.parse(fs.readFileSync(path.join(ROOT, 'eval/out/cache', set, v, n + '.json'), 'utf8')));
    const results = passes.map(tryParse);
    const pick = choose(results);
    r = results[pick]; ocr.ms = passes.slice(0, pick === 0 && consistent(results[0]) ? 1 : passes.length).reduce((a, p) => a + p.ms, 0); used[pick] = (used[pick] || 0) + 1;
  } else r = tryParse(ocr);
  const pred = r.items.map(i => ({ ...i, used: false })), miss = [], wrongPrice = [];
  let tp = 0, nameSim = 0;
  for (const t of truth.items) {
    let best = null, bs = 0.5;
    for (const p of pred) if (!p.used && p.amt === t.price) { const s = sim(p.name, t.name); if (s >= bs) { best = p; bs = s; } }
    if (best) { best.used = true; tp++; nameSim += bs; } else miss.push(t);
  }
  for (const t of miss) { const p = pred.find(p => !p.used && sim(p.name, t.name) >= 0.7); if (p) { p.used = true; wrongPrice.push(`${t.name}: ${t.price} read as ${p.amt}`); } }
  const appTotal = r.items.reduce((a, i) => a + i.amt, 0) + (r.extra || 0);
  const row = {
    n, level: truth.level, store: truth.store, tItems: truth.items.length, pItems: r.items.length, tp, nameSim: tp ? nameSim / tp : 0,
    totalOk: appTotal === truth.total, printedOk: r.total === truth.total,
    merchantOk: norm(r.merchant).includes(norm(truth.merchant)) || norm(truth.merchant).includes(norm(r.merchant)) && norm(r.merchant).length > 2,
    dateOk: r.date === truth.date, ms: ocr.ms, err: r.err,
  };
  row.perfect = row.totalOk && tp === truth.items.length && r.items.length === truth.items.length;
  rows.push(row);
  if (verbose && !row.perfect) {
    console.log(`\n## ${n}  items ${tp}/${truth.items.length} (read ${r.items.length})  total ${appTotal} vs ${truth.total}${row.printedOk ? '' : ` printed ${r.total}`}  merchant "${r.merchant}"  date ${r.date}${r.err ? '  ERROR ' + r.err : ''}`);
    for (const t of miss) if (!wrongPrice.some(w => w.startsWith(t.name + ':'))) console.log(`   missed  ${t.name} ${t.price}`);
    for (const w of wrongPrice) console.log(`   price   ${w}`);
    for (const p of pred.filter(p => !p.used)) console.log(`   extra   ${p.name} ${p.amt}`);
  }
}
const pct = (a, b) => b ? `${Math.round(100 * a / b)}%` : '-';
const sum = (xs, k) => xs.reduce((a, x) => a + (typeof k === 'function' ? k(x) : x[k]), 0);
const line = (label, xs) => {
  const ti = sum(xs, 'tItems'), pi = sum(xs, 'pItems'), tp = sum(xs, 'tp');
  return `${label.padEnd(8)} ${String(xs.length).padStart(3)}  items found ${pct(tp, ti).padStart(4)}  wrong/extra ${pct(pi - tp, pi).padStart(4)}  total right ${pct(sum(xs, x => +x.totalOk), xs.length).padStart(4)}  printed total ${pct(sum(xs, x => +x.printedOk), xs.length).padStart(4)}  shop ${pct(sum(xs, x => +x.merchantOk), xs.length).padStart(4)}  date ${pct(sum(xs, x => +x.dateOk), xs.length).padStart(4)}  perfect ${pct(sum(xs, x => +x.perfect), xs.length).padStart(4)}  ${Math.round(sum(xs, 'ms') / xs.length)}ms`;
};
console.log(`\n${set} / ${combine ? 'two-pass ' + combine.join(' then ') + ' (picked: ' + JSON.stringify(used) + ')' : variant} / parser ${parser}`);
for (const lv of ['clean', 'medium', 'hard']) console.log(line(lv, rows.filter(r => r.level === lv)));
console.log(line('all', rows));
