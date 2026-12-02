// Runs Splitly's real OCR step (image clean-up + Tesseract, in headless Chromium) over a receipt set
// and caches the raw output, so the parser can be scored quickly with eval/score.mjs.
//
//   node eval/ocr-run.mjs <set> <variant> [--debug]
//   e.g. node eval/ocr-run.mjs dev legacy && node eval/ocr-run.mjs dev flat
//
// Needs: npm install, python3 eval/receipts.py (see package.json "eval:receipts"), Playwright + Chromium.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, 'eval/out');

export const VARIANTS = {
  legacy: { mode: 'legacy', psm: '6' },                 // the reader as shipped before
  flat: { mode: 'flat', psm: '6' },                     // crop + straighten + scale + even out light
  'flat-psm4': { mode: 'flat', psm: '4' },
  'flat-nodeskew': { mode: 'flat', psm: '6', deskew: false },
  'flat-1100': { mode: 'flat', psm: '6', width: 1100 },
  'flat-1800': { mode: 'flat', psm: '6', width: 1800 },
  binary: { mode: 'binary', psm: '6' },
  // ablations: which part of the clean-up helps or hurts
  'geo': { mode: 'flat', psm: '6', flat: false },                 // crop + straighten + scale only
  'geo-noscale': { mode: 'flat', psm: '6', flat: false, width: 0 },
  'flat-g1': { mode: 'flat', psm: '6', gamma: 1 },
  'flat-noscale': { mode: 'flat', psm: '6', width: 0 },
  // exactly what ships as the second pass (src/ocr.js PASSES[1])
  shipped2: { mode: 'flat', psm: '6', width: 1400, deskew: true, minAngle: 6 },
  // gentler geometry: enlarge only small receipts, straighten only clear tilts
  'gentle-900': { mode: 'flat', psm: '6', width: 900, upOnly: true, minAngle: 2 },
  'gentle-1000': { mode: 'flat', psm: '6', width: 1000, upOnly: true, minAngle: 2 },
  'gentle-900-a3': { mode: 'flat', psm: '6', width: 900, upOnly: true, minAngle: 3 },
  'gentle-800': { mode: 'flat', psm: '6', width: 800, upOnly: true, minAngle: 2 },
};

const [set = 'dev', variant = 'flat'] = process.argv.slice(2).filter(a => !a.startsWith('--'));
const debug = process.argv.includes('--debug');
const opts = VARIANTS[variant];
if (!opts) { console.error('unknown variant', variant, Object.keys(VARIANTS)); process.exit(1); }

// --- a tiny static site with the eval bundle and the OCR assets
const site = path.join(OUT, 'site');
fs.mkdirSync(path.join(site, 'ocr/lang'), { recursive: true });
await build({ entryPoints: [path.join(ROOT, 'eval/entry.js')], bundle: true, format: 'esm', outfile: path.join(site, 'eval.js'), logLevel: 'error' });
fs.writeFileSync(path.join(site, 'index.html'), '<!doctype html><meta charset="utf-8"><script type="module" src="eval.js"></script>');
const nm = path.join(ROOT, 'node_modules');
for (const [from, to] of [
  ['tesseract.js/dist/tesseract.min.js', 'ocr/tesseract.min.js'], ['tesseract.js/dist/worker.min.js', 'ocr/worker.min.js'],
  ['tesseract.js-core/tesseract-core-lstm.wasm.js', 'ocr/tesseract-core-lstm.wasm.js'], ['tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'ocr/tesseract-core-simd-lstm.wasm.js'],
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'ocr/lang/eng.traineddata.gz'], ['@tesseract.js-data/lit/4.0.0_best_int/lit.traineddata.gz', 'ocr/lang/lit.traineddata.gz'],
]) fs.copyFileSync(path.join(nm, from), path.join(site, to));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.gz': 'application/octet-stream', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  const f = path.join(site, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!f.startsWith(site) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(0, '127.0.0.1');
await new Promise(r => server.once('listening', r));
const url = `http://127.0.0.1:${server.address().port}/index.html`;

// --- run every receipt in the set
const dir = path.join(OUT, set), cache = path.join(OUT, 'cache', set, variant), dbg = path.join(OUT, 'debug', set, variant);
fs.mkdirSync(cache, { recursive: true }); if (debug) fs.mkdirSync(dbg, { recursive: true });
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
const names = fs.readdirSync(dir).filter(f => f.endsWith('.jpg') && (!only || f.includes(only))).map(f => f.slice(0, -4)).sort();
const browser = await chromium.launch();
const page = await browser.newPage();
page.on('pageerror', e => console.error('page error:', e.message));
await page.goto(url);
await page.waitForFunction(() => window.evalReady === true);
const t0 = Date.now();
for (const n of names) {
  const truth = JSON.parse(fs.readFileSync(path.join(dir, n + '.json'), 'utf8'));
  const b64 = fs.readFileSync(path.join(dir, n + '.jpg')).toString('base64');
  const r = await page.evaluate(async ({ b64, lang, opts, debug }) => {
    const blob = await (await fetch('data:image/jpeg;base64,' + b64)).blob();
    const t = performance.now();
    const o = await window.ocrImage(blob, null, lang, opts);
    o.ms = Math.round(performance.now() - t);
    if (debug) o.prepared = (await window.prepareDebug(blob, opts)).jpg;
    return o;
  }, { b64, lang: truth.lang, opts, debug });
  if (r.prepared) { fs.writeFileSync(path.join(dbg, n + '.jpg'), Buffer.from(r.prepared.split(',')[1], 'base64')); delete r.prepared; }
  fs.writeFileSync(path.join(cache, n + '.json'), JSON.stringify(r));
  process.stdout.write(`${n} ${r.ms}ms ${JSON.stringify(r.info || {})}\n`);
}
console.log(`${names.length} receipts, ${variant}, ${((Date.now() - t0) / 1000).toFixed(0)}s -> ${path.relative(ROOT, cache)}`);
await browser.close(); server.close();
