// Choosing between reads of the same receipt. A receipt carries its own checksum: the items
// should add up to the printed total. Used by ocr.js (two-pass reading) and eval/score.mjs.
export const itemsSum = r => r.items.reduce((a, i) => a + i.amt, 0);
export const consistent = r => !r.err && r.items.length > 0 && r.printed > 0 && itemsSum(r) === r.printed;

// index of the best result: one whose items add up to the printed total, else the closest, else the most items
export function choose(results) {
  let best = 0, bs = -Infinity;
  results.forEach((r, i) => {
    if (r.err || !r.items.length) return;
    const diff = r.printed > 0 ? Math.abs(itemsSum(r) - r.printed) : null;
    const s = (diff === 0 ? 1e6 : 0) + (diff === null ? -5e3 : -Math.min(diff, 5e3)) + r.items.length * 10 - i;  // ties go to the earlier, cheaper pass
    if (s > bs) { bs = s; best = i; }
  });
  return best;
}
