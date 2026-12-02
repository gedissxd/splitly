// On-device receipt reading: clean up the photo (image-prep.js), run Tesseract, parse the rows
// (receipt-parse.js). No server and no API key. Lithuanian receipts use the 'lit' model, English 'eng'.
import { prepare } from './image-prep.js';
import { parseReceipt } from './receipt-parse.js';
import { consistent, choose } from './receipt-pick.js';

const workers = {};
let progressCb = null;
const loadScript = src => new Promise((res, rej) => {
  if (self.Tesseract) return res();
  const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('ocr_load')); document.head.appendChild(s);
});
function worker(model) {
  if (!workers[model]) workers[model] = (async () => {
    await loadScript('./ocr/tesseract.min.js');
    const base = new URL('./ocr/', location.href).href;
    return self.Tesseract.createWorker(model, 1, {
      workerPath: base + 'worker.min.js', corePath: base, langPath: base + 'lang',
      logger: m => progressCb && progressCb(m)
    });
  })().catch(e => { delete workers[model]; throw e; });
  return workers[model];
}

// Two passes, chosen with eval/ (synthetic Lithuanian and UK receipts, clean to hard photos):
//  1. quick: grey + contrast. Reads most receipts, and Tesseract copes with small tilts by itself.
//  2. closer look, only when the items don't add up to the printed total: crop to the paper, white out
//     the table, even out shadows and fading, enlarge small text. Straighten only big tilts (6°+):
//     rotating soft text blurred it more than the tilt hurt.
export const PASSES = [
  { mode: 'legacy', psm: '6' },
  { mode: 'flat', psm: '6', width: 1400, deskew: true, minAngle: 6 },
];
export const DEFAULTS = PASSES[1];

export async function ocrImage(file, onProgress, lang = 'en', opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  progressCb = onProgress;
  const w = await worker(lang === 'lt' ? 'lit' : 'eng');
  const { canvas, info } = await prepare(file, o);
  await w.setParameters({ tessedit_pageseg_mode: String(o.psm), preserve_interword_spaces: '1', user_defined_dpi: '300' });
  const { data } = await w.recognize(canvas, {}, { text: true, blocks: true, hocr: false, tsv: false });
  const lines = (data.blocks || []).flatMap(b => (b.paragraphs || []).flatMap(p => (p.lines || []).map(l => ({ text: l.text, bbox: l.bbox, conf: l.confidence }))));
  return { text: data.text || '', lines, info };
}

export async function readReceipt(file, onProgress, lang = 'en') {
  const results = [];
  for (let i = 0; i < PASSES.length; i++) {
    const o = await ocrImage(file, m => onProgress && onProgress({ ...m, pass: i }), lang, PASSES[i]);
    let r;
    try { r = parseReceipt(o); } catch (e) { r = { items: [], printed: 0, err: e.code || 'no_items' }; }
    results.push(r);
    if (consistent(r)) break;                       // items add up to the printed total: done
  }
  const best = results[choose(results)];
  if (best.err || !best.items.length) { const e = new Error('no_items'); e.code = 'no_items'; throw e; }
  best.checked = consistent(best);
  return best;
}
