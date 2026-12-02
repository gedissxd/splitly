// Turns OCR output into { merchant, date, cat, items: [{ name, amt }], extra, total } (amounts in cents).
// Pure JavaScript (no DOM) so it can be tested in Node: see eval/score.mjs.
//
// ocr = { text, lines?: [{ text, bbox: { x0, y0, x1, y1 } }] }
// With line positions, pieces of the same printed row are joined first (Tesseract sometimes
// splits a name and its price into separate lines), then every row is classified.

const deacc = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
const low = s => deacc(s).toLowerCase();

// ---- rows -------------------------------------------------------------------------------
const tidy = s => String(s || '').replace(/[|¦]/g, ' ').replace(/[‘’`´]/g, "'").replace(/[“”„]/g, '"').replace(/\s+/g, ' ').trim();

export function toRows(ocr) {
  const lines = (ocr.lines || []).filter(l => l.bbox && tidy(l.text));
  if (!lines.length) return String(ocr.text || '').split(/\r?\n/).map(tidy).filter(Boolean).map(text => ({ text }));
  const L = lines.map(l => ({ text: tidy(l.text), x0: l.bbox.x0, x1: l.bbox.x1, y0: l.bbox.y0, y1: l.bbox.y1 }))
    .sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1));
  const rows = [];
  for (const l of L) {
    // join with an earlier row when they share most of their height and sit side by side
    const r = rows.slice(-3).reverse().find(r => {
      const ov = Math.min(r.y1, l.y1) - Math.max(r.y0, l.y0), h = Math.min(r.y1 - r.y0, l.y1 - l.y0);
      return ov > 0.55 * h && (l.x0 >= r.x1 - 4 || l.x1 <= r.x0 + 4);
    });
    if (r) {
      r.text = l.x0 >= r.x1 - 4 ? `${r.text}   ${l.text}` : `${l.text}   ${r.text}`;
      r.x0 = Math.min(r.x0, l.x0); r.x1 = Math.max(r.x1, l.x1); r.y0 = Math.min(r.y0, l.y0); r.y1 = Math.max(r.y1, l.y1);
    } else rows.push({ ...l });
  }
  return rows;
}

// ---- amounts ----------------------------------------------------------------------------
// Fix letters OCR puts in numbers ("1,l9" -> "1,19", "O,89" -> "0,89") inside number-shaped tokens.
const DIGITISH = { O: '0', o: '0', D: '0', Q: '0', I: '1', l: '1', i: '1', '|': '1', '!': '1', S: '5', s: '5', B: '8', Z: '2', z: '2', g: '9' };
function fixNumbers(text) {
  return text.replace(/(^|[\s£€$=@x×*:(-])([0-9OoDQIli|!SsBZzg]{1,4})\s?([.,])\s?([0-9OoDQIli|!SsBZzg]{2})(?=$|[\s€A-Z*)/-])/g, (m, pre, a, sep, b) => {
    const digits = (a + b).replace(/[^0-9]/g, '').length;
    if (digits < Math.ceil((a.length + b.length) / 2)) return m;   // mostly letters: a word, leave it
    const map = s => s.replace(/[OoDQIli|!SsBZzg]/g, ch => DIGITISH[ch] || ch);
    return `${pre}${map(a)}${sep}${map(b)}`;
  });
}

// Amount at the end of a row: "1,19 A", "£1.65", "-0,30 A", "0.50-", "14,96", "1,19 EUR", "2,50 €"
const END_AMOUNT = /(?:^|\s)([-–]?)\s?[£€$]?\s?([-–]?)(\d{1,4})\s?[.,]\s?(\d{2})(?:\s?(?:€|EUR|Eur|eur))?\s?([-–]?)(?:\s?[A-Z*]{1,2}\b)?\s?([-–]?)\s*$/;
export function endAmount(text) {
  const m = text.match(END_AMOUNT);
  if (!m) return null;
  const neg = [m[1], m[2], m[5], m[6]].some(Boolean);
  const cents = parseInt(m[3], 10) * 100 + parseInt(m[4], 10);
  return { cents: neg ? -cents : cents, rest: text.slice(0, m.index).trim() };
}

// ---- line kinds -------------------------------------------------------------------------
const K = {
  subtotal: /\b(sub\s*-?\s*total|tarpine suma|tarpine|tarpinis)\b/,
  vat: /\b(pvm|vat|tax)\b|\bbe pvm\b|\bsu pvm\b|^\s*[a-d]\s*\d{1,2}\s*[.,]?\s*\d*\s*%/,
  total: /\b(moketi|moketina|i[sš] viso|is viso|viso moketi|total|balance due|amount due|to pay|grand total|suma moketi|bendra suma|viso)\b|^\s*suma\b/,
  pay: /\b(kortel\w*|grynieji|grynais|graza|grazinti|mokejimo|banko|visa|mastercard|master card|maestro|debit|credit|contactless|change|change due|cash|card|tender|amex|apple pay|google pay|paypal|revolut)\b/,
  service: /\b(aptarnavimo|aptarnavimas|service|arbatpinigiai|arbatpinigi\w*|tip|gratuity|pristatymo|pristatymas|delivery)\b/,
  discount: /(nuolaid|akcij|saving|discount|clubcard price|nectar price|offer|promo|kaina su kortele|lidl plus|mano rimi|aciu kortel|price saving|multibuy|meal deal|coupon|kuponas)/,
  meta: /\b(kasininkas|kasininke|kasa\s*\d|kvitas|kvito|cekis|store\s*\d|till\s*\d|thank|aciu|dekojame|www\.|http|tel\.?|telefonas|pvm kodas|pvm mok|mok\. kodas|imones kodas|vat no|uab\b|mb\b|ab\b|ltd\b|plc\b|reg\.?\s*no|opened|operator|cashier|transaction|trans\b|auth|merchant id|terminal|aid\b|card no|kortel\w* nr|lojalumo|taskai|points|nuolaidu suma|sutaupete|you saved)\b/,
};
// "2 x 1,39", "0,575 kg x 2,99 EUR/kg", "2 @ £1.40", and OCR slips like "25 X 139" (comma lost)
const QTY_LINE = /^\s*(\d+(?:[.,]\d+)?)\s*(kg|k9|g|l|vnt|pcs)?\s*[x×*@]\s*[£€$]?\s*\d+(?:\s?[.,]\s?\d{2})?\b/i;
// looser: a weight with three decimals, "N x price" anywhere, or a per-kilo price ("/kg" read as /Kg /K9 /Ka /Ko /Ką)
const QTYISH = /\d\s?[.,]\s?\d{3}\b|\b\d+\s*[x×*@]\s*[£€$]?\s*\d|\/\s*k[g9qaoą]\b|\bk[g9qaoą]\s*[x×@*]|\beur\s*\/|€\s*\/|£\s*\d+[.,]\d{2}\s*\//i;
const DATE_TIME = /\b(\d{4}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4})\b|\b\d{1,2}:\d{2}(:\d{2})?\b/;

function classify(row) {
  const text = fixNumbers(row.text), l = low(text);
  if (/^[-=_*~.\s]{3,}$/.test(text)) return { kind: 'sep' };
  const a = endAmount(text);
  const words = (a ? a.rest : text).replace(/[^\p{L}\s]/gu, ' ').trim();
  const letters = (words.match(/\p{L}/gu) || []).length;
  if (K.subtotal.test(l)) return { kind: 'subtotal', amt: a?.cents };
  if (K.vat.test(l) && !K.total.test(l.replace(/\bsu pvm\b|\bbe pvm\b/g, ''))) return { kind: 'vat' };
  if (a && K.total.test(l) && !K.discount.test(l)) return { kind: 'total', amt: a.cents };
  if (K.pay.test(l) && !K.discount.test(l)) return { kind: 'pay', amt: a?.cents };
  if (a && K.service.test(l)) return { kind: 'service', amt: a.cents };
  if (a && (K.discount.test(l) || (a.cents < 0 && letters >= 2))) return { kind: 'discount', amt: -Math.abs(a.cents), name: a.rest };
  if (a && a.cents < 0 && letters < 2) return { kind: 'discount', amt: a.cents, name: '' };
  if (K.meta.test(l) && !(a && letters >= 3 && !/\b(uab|mb|ab|ltd|plc)\b/.test(l))) return { kind: 'meta' };
  if (!a && DATE_TIME.test(text) && letters < 12) return { kind: 'meta' };
  if (a && (QTY_LINE.test(text) || (QTYISH.test(a.rest) && unitLetters(a.rest) < 6))) return { kind: 'qty', amt: a.cents, name: '' };
  if (a && letters < 2) return { kind: 'price', amt: a.cents };
  if (a) return { kind: 'item', amt: a.cents, name: a.rest };
  if (letters >= 2) return { kind: 'name', name: text };
  return { kind: 'junk' };
}

// letters left once units (kg, eur, x, vnt) are taken out: few means it's a quantity/weight line, not a product
function unitLetters(s) {
  return (low(s).replace(/\b(k[g9qaoą]|eur|vnt|pcs|x|xx|g|l)\b/g, ' ').match(/\p{L}/gu) || []).length;
}

// "2 BLYNAI SU UOGIENE" -> "Blynai Su Uogiene"; strip codes, units on their own, stray symbols
function cleanName(s) {
  let n = String(s || '')
    .replace(/\b\d{6,}\b/g, ' ')                       // barcodes / article numbers
    .replace(/\b(\d{1,3}0)6\b/g, '$1G')                  // grams: OCR reads "180G" as "1806"
    .replace(/^\s*\d{1,2}\s*[x×*]?\s+(?=\p{L})/u, '')  // leading quantity
    .replace(/[^\p{L}\p{N}&'%.,\-/+ ]/gu, ' ')
    .replace(/\s+[A-Z]$/, '')                           // trailing VAT letter
    .replace(/\s+/g, ' ').trim()
    .replace(/^[-.,/\s]+|[-.,/\s]+$/g, '');
  return n.toLocaleLowerCase('lt').replace(/(^|[\s(/-])\p{L}/gu, c => c.toLocaleUpperCase('lt')).slice(0, 50);
}

// ---- merchant, date, category -----------------------------------------------------------
const BRANDS = [
  ['maxima', 'Maxima'], ['rimi', 'Rimi'], ['lidl', 'Lidl'], ['iki', 'IKI'], ['norfa', 'Norfa'], ['aibe', 'Aibė'], ['silas', 'Šilas'],
  ['express market', 'Express Market'], ['senukai', 'Senukai'], ['ermitazas', 'Ermitažas'], ['jysk', 'JYSK'], ['drogas', 'Drogas'],
  ['eurovaistine', 'Eurovaistinė'], ['camelia', 'Camelia'], ['gintarine', 'Gintarinė vaistinė'], ['wolt', 'Wolt'], ['bolt food', 'Bolt Food'],
  ['hesburger', 'Hesburger'], ['cili', 'Čili'], ['tesco', 'Tesco'], ["sainsbury", "Sainsbury's"], ['co-op', 'Co-op'], ['coop', 'Co-op'],
  ['aldi', 'Aldi'], ['asda', 'Asda'], ['morrisons', 'Morrisons'], ['waitrose', 'Waitrose'], ['m&s', 'M&S'], ['marks & spencer', 'M&S'],
  ['iceland', 'Iceland'], ['boots', 'Boots'], ['wilko', 'Wilko'], ['deliveroo', 'Deliveroo'], ['uber eats', 'Uber Eats'], ['just eat', 'Just Eat'],
];
const GROC = /(maxima|rimi|lidl|\biki\b|norfa|aibe|silas|express market|tesco|sainsbury|co-?op|aldi|asda|morrisons|waitrose|m&s|iceland|spar|ocado)/;
const TAKE = /(deliveroo|uber\s*eats|just\s*eat|wolt|bolt food|domino|pizza|pica|kfc|mcdonald|hesburger|nando|burger|kebab|sushi|cafe|kavine|bistro|restoran|picerij|baras|cili|vapiano|coffee|kava latte)/;
const HOUSE = /(wilko|b&q|ikea|boots|superdrug|argos|poundland|screwfix|senukai|ermitazas|jysk|pigu|drogas|eurovaistine|camelia|gintarine)/;

function similar(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 0;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return 1 - d[a.length][b.length] / Math.max(a.length, b.length);
}
const ADDRESS = /\b(g|pr|al|pl|kel|st|rd|road|street|ave)\.?\s*\d|\d+\s*[a-z]?\s*,\s*\p{L}|\b(vilnius|kaunas|klaipeda|siauliai|panevezys|london|manchester)\b/u;
function merchantOf(rows) {
  const top = rows.slice(0, 8).map(r => low(r.text)).join(' \n ');
  for (const [k, name] of BRANDS) if (new RegExp(`(^|[^a-z])${k.replace(/[&+]/g, '\\$&')}([^a-z]|$)`).test(top)) return name;
  // OCR slips in a brand name ("maxlma", "rlmi"): compare single-word brands with the first rows' words
  const words = top.replace(/[^a-z0-9& ]/g, ' ').split(/\s+/).filter(w => w.length >= 4);
  for (const [k, name] of BRANDS) if (!k.includes(' ') && k.length >= 4 && words.some(w => similar(w, k) >= 0.75)) return name;
  const first = rows.slice(0, 6).find(r => /\p{L}{3,}/u.test(r.text) && (r.text.match(/\d/g) || []).length < 3 && !K.meta.test(low(r.text)) && !ADDRESS.test(low(r.text)));
  return first ? cleanName(first.text.replace(/^(uab|mb|ab)\s+/i, '')) : '';
}
function dateOf(text) {
  const t = fixNumbers(text).replace(/(?<=\d)[Oo](?=\d)|(?<=[./-])[Oo](?=\d)/g, '0');
  let m = t.match(/\b(20\d{2})\s?[./-]\s?(\d{1,2})\s?[./-]\s?(\d{1,2})\b/);
  if (m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = t.match(/\b(\d{1,2})\s?[./-]\s?(\d{1,2})\s?[./-]\s?(\d{4}|\d{2})\b/);
  if (m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}

// ---- main -------------------------------------------------------------------------------
export function parseReceipt(ocr) {
  if (typeof ocr === 'string') ocr = { text: ocr };
  const rows = toRows(ocr), C = rows.map(classify);
  const text = rows.map(r => r.text).join('\n'), l = low(text);
  // the bill ends at the first total line; everything after it is payment, VAT and footer
  let end = C.findIndex(c => c.kind === 'total' && c.amt > 0);
  let total = end >= 0 ? C[end].amt : 0;
  if (end < 0) {
    const p = C.findIndex(c => c.kind === 'pay' && c.amt > 0);
    if (p >= 0) { end = p; total = C[p].amt; } else end = C.length;
  }
  const items = [];
  let extra = 0, pending = null, prevItem = false;
  for (let i = 0; i < end; i++) {
    const c = C[i];
    switch (c.kind) {
      case 'name': pending = c.name; prevItem = false; break;
      case 'item':
        if (pending && (c.name.match(/[\p{L}\p{N}]/gu) || []).length <= 5) items.push({ name: cleanName(pending), amt: c.amt });
        else items.push({ name: cleanName(c.name), amt: c.amt });
        pending = null; prevItem = true; break;
      case 'qty': case 'price':
        if (pending || c.kind === 'qty' || items.length) {
          items.push({ name: cleanName(pending || c.name || ''), amt: c.amt });
          pending = null; prevItem = true;
        }
        break;
      case 'discount':
        if (prevItem && items.length && items[items.length - 1].amt + c.amt > 0) items[items.length - 1].amt += c.amt;
        else extra += c.amt;
        pending = null; break;
      case 'service': extra += c.amt; pending = null; prevItem = false; break;
      default: pending = null; prevItem = false;
    }
  }
  let kept = items.filter(i => i.amt > 0 && i.amt < 100000);
  if (total > 0 && kept.length > 1 && kept[kept.length - 1].amt === total && kept.slice(0, -1).reduce((a, i) => a + i.amt, 0) <= total) kept = kept.slice(0, -1);
  if (!kept.length) { const e = new Error('no_items'); e.code = 'no_items'; throw e; }
  kept.forEach((it, k) => { if (!it.name) it.name = `#${k + 1}`; });
  const sum = kept.reduce((a, i) => a + i.amt, 0);
  if (total > 0 && Math.abs(total - sum) <= Math.max(5000, total)) extra = total - sum;
  const cat = GROC.test(l) ? 'Groceries' : TAKE.test(l) ? 'Takeaway' : HOUSE.test(l) ? 'Household' : 'Groceries';
  // printed: the total as printed on the receipt (0 if not found), used to check the read adds up
  return { merchant: merchantOf(rows) || 'Receipt', date: dateOf(text), cat, items: kept, extra, total: total || sum + extra, printed: total };
}
