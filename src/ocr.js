// On-device receipt reading with Tesseract (no server, no API key).
let workerP = null;
const loadScript = src => new Promise((res, rej) => {
  if (self.Tesseract) return res();
  const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('ocr_load')); document.head.appendChild(s);
});
async function worker(onProgress) {
  if (!workerP) workerP = (async () => {
    await loadScript('./ocr/tesseract.min.js');
    const base = new URL('./ocr/', location.href).href;
    return self.Tesseract.createWorker('eng', 1, {
      workerPath: base + 'worker.min.js', corePath: base, langPath: base + 'lang',
      logger: m => progressCb && progressCb(m)
    });
  })().catch(e => { workerP = null; throw e; });
  progressCb = onProgress;
  return workerP;
}
let progressCb = null;

async function prep(file) {
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return file;
  const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d');
  g.filter = 'grayscale(1) contrast(1.35)';
  g.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}

export async function readReceipt(file, onProgress) {
  const w = await worker(onProgress);
  const { data } = await w.recognize(await prep(file));
  return parseReceipt(data.text || '');
}

const SKIP = /(sub\s*-?total|total|balance|change|cash|card|visa|master|debit|credit|amex|contactless|tender|vat|tax|auth|merchant|terminal|tel\b|phone|www\.|receipt|points|clubcard pts|nectar pts|items? sold|thank|approved|pin)/i;
const GROC = /(tesco|sainsbury|lidl|aldi|co-?op|asda|morrisons|waitrose|m&s|marks|iceland|spar|budgens|ocado)/i;
const TAKE = /(deliveroo|uber\s*eats|just\s*eat|domino|pizza|kfc|mcdonald|nando|burger|kebab|thai|sushi|wagamama|greggs|pret|cafe|coffee)/i;
const HOUSE = /(wilko|b&q|ikea|boots|superdrug|argos|poundland|home\s*bargains|screwfix)/i;
const money = s => Math.round(parseFloat(s.replace(',', '.')) * 100);

export function parseReceipt(text) {
  const lines = text.split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const merchantLine = lines.slice(0, 6).find(l => /[a-z]{3,}/i.test(l) && (l.match(/\d/g) || []).length < 3) || 'Receipt';
  const merchant = merchantLine.replace(/[^\w&'’\- ]/g, '').trim().toLowerCase().replace(/\b\w/g, c => c.toUpperCase()).slice(0, 40) || 'Receipt';
  let date = null;
  for (const l of lines) {
    const m = l.match(/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})\b/);
    if (m) {
      const y = m[3].length === 2 ? '20' + m[3] : m[3], mo = +m[2], d = +m[1];
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) { date = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`; break; }
    }
  }
  let total = 0;
  const priceAtEnd = /^(.*?)\s*[£€$]?\s?(-?\d{1,4}[.,]\d{2})\s*-?\s*[A-Z*]{0,2}\s*$/;
  for (const l of lines) {
    if (/(^|\s)(total|balance due|amount due|to pay)/i.test(l) && !/sub\s*-?total|saving|vat|tax/i.test(l)) {
      const m = l.match(/(-?\d{1,4}[.,]\d{2})(?!.*\d[.,]\d{2})/); if (m) total = money(m[1]);
    }
  }
  const items = [];
  for (const l of lines) {
    if (SKIP.test(l)) continue;
    const m = l.match(priceAtEnd); if (!m) continue;
    let name = m[1].replace(/^[\d\sxX@*.]+(?=[A-Za-z])/, '').replace(/[^\w&'’%.\-/ ]/g, '').trim();
    if (!/[a-z]{2,}/i.test(name)) continue;
    let amt = money(m[2]);
    if (/-\s*[A-Z*]{0,2}\s*$/.test(l) || /(discount|saving|offer|promo|clubcard price|nectar price|reduced)/i.test(name)) amt = -Math.abs(amt);
    if (!amt || Math.abs(amt) > 100000) continue;
    name = name.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()).slice(0, 50);
    items.push({ name, amt });
  }
  if (!items.length) { const e = new Error('no_items'); e.code = 'no_items'; throw e; }
  const sum = items.reduce((a, i) => a + i.amt, 0);
  const extra = total > 0 && Math.abs(total - sum) <= Math.max(5000, total) ? total - sum : 0;
  const cat = GROC.test(text) ? 'Groceries' : TAKE.test(text) ? 'Takeaway' : HOUSE.test(text) ? 'Household' : 'Groceries';
  return { merchant, date, cat, items, extra, total: total || sum + extra };
}
