// On-device receipt reading with Tesseract (no server, no API key).
// Lithuanian receipts use the 'lit' model, English ones 'eng'.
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

export async function readReceipt(file, onProgress, lang = 'en') {
  progressCb = onProgress;
  const w = await worker(lang === 'lt' ? 'lit' : 'eng');
  const { data } = await w.recognize(await prep(file));
  return parseReceipt(data.text || '');
}

// Lines that are never items (totals, payment, tax, till info) in English and Lithuanian.
const SKIP = /(sub\s*-?total|total|balance|change|cash|card|visa|master|debit|credit|amex|contactless|tender|vat|tax|auth|merchant|terminal|tel\b|phone|www\.|receipt|points|clubcard pts|nectar pts|items? sold|thank|approved|\bpin\b|mokėti|mokėtina|mok[eė]ti|i[sš] viso|\bviso\b|\bsuma\b|pvm|gr[aą][zž]a|grynieji|grynais|kortel|mok[eė]jimo|kvit|kasinink|\bkasa\b|aciu|ačiū|lojalumo|ta[sš]k|pirkini|bendra|pardav|kvitas|apmok)/i;
const DISCOUNT = /(discount|saving|offer|promo|clubcard price|nectar price|reduced|nuolaid|akcij|kaina su kortele)/i;
const TOTAL = /((^|\s)(total|balance due|amount due|to pay)|mok[eė]ti|mok[eė]tina|i[sš] viso|^\s*viso|^\s*suma\b)/i;
const NOT_TOTAL = /sub\s*-?total|saving|vat|tax|pvm|nuolaid/i;
const GROC = /(tesco|sainsbury|lidl|aldi|co-?op|asda|morrisons|waitrose|m&s|marks|iceland|spar|ocado|maxima|rimi|\biki\b|norfa|aib[eė]|[sš]ilas|express market)/i;
const TAKE = /(deliveroo|uber\s*eats|just\s*eat|wolt|bolt food|domino|pizza|pica|kfc|mcdonald|hesburger|nando|burger|kebab|thai|sushi|wagamama|greggs|pret|cafe|kavin|coffee|kava|[cč]ili|vapiano)/i;
const HOUSE = /(wilko|b&q|ikea|boots|superdrug|argos|poundland|home\s*bargains|screwfix|senukai|ermita[zž]as|jysk|pigu|drogas|eurovaistin|camelia|gintarin)/i;
const money = s => Math.round(parseFloat(s.replace(',', '.')) * 100);
const title = s => s.toLocaleLowerCase('lt').replace(/(^|\s)\S/g, c => c.toLocaleUpperCase('lt'));

export function parseReceipt(text) {
  const lines = text.split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const merchantLine = lines.slice(0, 6).find(l => /\p{L}{3,}/u.test(l) && (l.match(/\d/g) || []).length < 3) || 'Receipt';
  const merchant = title(merchantLine.replace(/[^\p{L}\p{N}&'’\- ]/gu, '').trim()).slice(0, 40) || 'Receipt';
  let date = null;
  for (const l of lines) {
    let m = l.match(/\b(20\d{2})[\/.\-](\d{1,2})[\/.\-](\d{1,2})\b/);
    if (m) { const mo = +m[2], d = +m[3]; if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) { date = `${m[1]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`; break; } }
    m = l.match(/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})\b/);
    if (m) {
      const y = m[3].length === 2 ? '20' + m[3] : m[3], mo = +m[2], d = +m[1];
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) { date = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`; break; }
    }
  }
  let total = 0;
  for (const l of lines) {
    if (TOTAL.test(l) && !NOT_TOTAL.test(l)) {
      const m = l.match(/(-?\d{1,4}[.,]\d{2})(?!.*\d[.,]\d{2})/); if (m) total = money(m[1]);
    }
  }
  // "NAME 1,65 A", "NAME £1.65", "NAME 1.65 EUR", "NAME 1,65 €", "NUOLAIDA -0,50"
  const priceAtEnd = /^(.*?)\s*[£€$]?\s?(-?\d{1,4}[.,]\d{2})\s*(?:€|EUR|Eur|eur)?\s*-?\s*[A-Z*]{0,2}\s*$/;
  const items = [];
  for (const l of lines) {
    if (SKIP.test(l)) continue;
    const m = l.match(priceAtEnd); if (!m) continue;
    let name = m[1].replace(/^[\d\sxX@*.,]+(?=\p{L})/u, '').replace(/\s+\d+([.,]\d+)?\s*(kg|vnt|x|g|l)\b.*$/i, '').replace(/[^\p{L}\p{N}&'’%.\-/ ]/gu, '').trim();
    if (!/\p{L}{2,}/u.test(name)) continue;
    let amt = money(m[2]);
    if (/-\s*[A-Z*]{0,2}\s*$/.test(l) || DISCOUNT.test(name)) amt = -Math.abs(amt);
    if (!amt || Math.abs(amt) > 100000) continue;
    items.push({ name: title(name).slice(0, 50), amt });
  }
  if (!items.length) { const e = new Error('no_items'); e.code = 'no_items'; throw e; }
  const sum = items.reduce((a, i) => a + i.amt, 0);
  const extra = total > 0 && Math.abs(total - sum) <= Math.max(5000, total) ? total - sum : 0;
  const cat = GROC.test(text) ? 'Groceries' : TAKE.test(text) ? 'Takeaway' : HOUSE.test(text) ? 'Household' : 'Groceries';
  return { merchant, date, cat, items, extra, total: total || sum + extra };
}
