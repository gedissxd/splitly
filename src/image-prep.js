// Photo clean-up before OCR. Geometry (crop, rotate, scale) runs on a canvas;
// pixel work runs on plain grey arrays so it stays fast and testable.
//   1. find the receipt (largest bright, paper-like region) and crop to it
//   2. measure the tilt from the text lines and straighten it
//   3. scale so the text is a size Tesseract reads well
//   4. even out shadows and uneven light, and darken faded print

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function grey(ctx, w, h) {
  const px = ctx.getImageData(0, 0, w, h).data, g = new Uint8ClampedArray(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (px[j] * 77 + px[j + 1] * 150 + px[j + 2] * 29) >> 8;
  return g;
}

export function otsu(g) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < g.length; i++) hist[g[i]]++;
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sB = 0, wB = 0, best = 0, t = 127;
  for (let i = 0; i < 256; i++) {
    wB += hist[i]; if (!wB) continue;
    const wF = g.length - wB; if (!wF) break;
    sB += i * hist[i];
    const v = wB * wF * (sB / wB - (sum - sB) / wF) ** 2;
    if (v > best) { best = v; t = i; }
  }
  return t;
}

// Bounding box of the largest bright 4-connected region (the paper) in a small grey image.
export function paperBox(g, w, h) {
  const t = otsu(g), seen = new Uint8Array(w * h), stack = new Int32Array(w * h);
  let best = null, inS = 0, inN = 0;
  for (let s = 0; s < g.length; s++) {
    if (seen[s] || g[s] <= t) continue;
    let top = 0, area = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    stack[top++] = s; seen[s] = 1;
    while (top) {
      const p = stack[--top], x = p % w, y = (p - x) / w;
      area++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && !seen[p - 1] && g[p - 1] > t) { seen[p - 1] = 1; stack[top++] = p - 1; }
      if (x < w - 1 && !seen[p + 1] && g[p + 1] > t) { seen[p + 1] = 1; stack[top++] = p + 1; }
      if (y > 0 && !seen[p - w] && g[p - w] > t) { seen[p - w] = 1; stack[top++] = p - w; }
      if (y < h - 1 && !seen[p + w] && g[p + w] > t) { seen[p + w] = 1; stack[top++] = p + w; }
    }
    if (!best || area > best.area) best = { area, x0, x1, y0, y1 };
  }
  if (!best || best.area < 0.12 * w * h) return null;
  // only crop when the paper is clearly brighter than what surrounds it
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < best.x0 || x > best.x1 || y < best.y0 || y > best.y1) { inS += g[y * w + x]; inN++; }
  let pS = 0, pN = 0;
  for (let y = best.y0; y <= best.y1; y += 2) for (let x = best.x0; x <= best.x1; x += 2) { pS += g[y * w + x]; pN++; }
  if (inN > 0.04 * w * h && pS / pN - inS / inN < 35) return null;
  return { x: best.x0, y: best.y0, w: best.x1 - best.x0 + 1, h: best.y1 - best.y0 + 1 };
}

// Text tilt in degrees: the angle at which dark pixels stack into the sharpest horizontal rows.
export function skewAngle(g, w, h) {
  const t = Math.min(otsu(g), 150), xs = [], ys = [];
  const mx = Math.floor(w * 0.12), my = Math.floor(h * 0.04);
  for (let y = my; y < h - my; y++) for (let x = mx; x < w - mx; x++) if (g[y * w + x] < t) { xs.push(x - w / 2); ys.push(y); }
  if (xs.length < 200) return 0;
  const step = Math.max(1, Math.floor(xs.length / 40000));
  const score = deg => {
    const a = deg * Math.PI / 180, s = Math.sin(a), c = Math.cos(a), bins = new Float64Array(h * 2 + 2);
    for (let i = 0; i < xs.length; i += step) { const b = Math.round(ys[i] * c + xs[i] * s) + h; if (b >= 0 && b < bins.length) bins[b]++; }
    let v = 0; for (let i = 0; i < bins.length; i++) v += bins[i] * bins[i];
    return v;
  };
  let best = 0, bv = -1;
  for (let d = -10; d <= 10; d += 0.5) { const v = score(d); if (v > bv) { bv = v; best = d; } }
  for (let d = best - 0.5; d <= best + 0.5; d += 0.1) { const v = score(d); if (v > bv) { bv = v; best = d; } }
  return Math.abs(best) < 0.3 ? 0 : best;
}

// Divide out the paper's brightness (shadows, gradients), then stretch and darken faded strokes.
export function flatten(g, w, h, gamma = 1.4) {
  const B = 24, bw = Math.ceil(w / B), bh = Math.ceil(h / B), bg = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    // a high percentile of each block, not the max, so specks of glare don't dominate
    const hist = new Uint16Array(256); let n = 0;
    for (let y = by * B; y < Math.min(h, by * B + B); y++) for (let x = bx * B; x < Math.min(w, bx * B + B); x++) { hist[g[y * w + x]]++; n++; }
    let k = n * 0.1, v = 255; while (v > 0 && (k -= hist[v]) > 0) v--;
    bg[by * bw + bx] = v;
  }
  // grow the paper brightness over text-heavy blocks, then smooth
  for (let pass = 0; pass < 2; pass++) {
    const nb = bg.slice();
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      let m = bg[y * bw + x];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x + dx; if (yy >= 0 && yy < bh && xx >= 0 && xx < bw) m = Math.max(m, bg[yy * bw + xx]); }
      nb[y * bw + x] = m;
    }
    bg.set(nb);
  }
  for (let pass = 0; pass < 2; pass++) {
    const nb = bg.slice();
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x + dx; if (yy >= 0 && yy < bh && xx >= 0 && xx < bw) { s += bg[yy * bw + xx]; n++; } }
      nb[y * bw + x] = s / n;
    }
    bg.set(nb);
  }
  const out = new Uint8ClampedArray(w * h), lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lut[v] = 255 * Math.pow(v / 255, gamma);
  for (let y = 0; y < h; y++) {
    const fy = clamp(y / B - 0.5, 0, bh - 1), y0 = Math.floor(fy), y1 = Math.min(bh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = clamp(x / B - 0.5, 0, bw - 1), x0 = Math.floor(fx), x1 = Math.min(bw - 1, x0 + 1), tx = fx - x0;
      const b = (bg[y0 * bw + x0] * (1 - tx) + bg[y0 * bw + x1] * tx) * (1 - ty) + (bg[y1 * bw + x0] * (1 - tx) + bg[y1 * bw + x1] * tx) * ty;
      out[y * w + x] = lut[clamp(Math.round(g[y * w + x] * 255 / Math.max(b, 40)), 0, 255)];
    }
  }
  return out;
}

// Paint white whatever isn't paper: dark areas joined to the image edge (table, background).
// A solid dark band beside the receipt otherwise gets read as part of every line and garbles the prices.
export function whitenOutside(g, w, h) {
  const B = 4, bw = Math.ceil(w / B), bh = Math.ceil(h / B), dark = new Uint8Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    let s = 0, n = 0;
    for (let y = by * B; y < Math.min(h, by * B + B); y++) for (let x = bx * B; x < Math.min(w, bx * B + B); x++) { s += g[y * w + x]; n++; }
    dark[by * bw + bx] = s / n < 140 ? 1 : 0;
  }
  const out = new Uint8Array(bw * bh), stack = [];
  for (let x = 0; x < bw; x++) { stack.push(x, (bh - 1) * bw + x); }
  for (let y = 0; y < bh; y++) { stack.push(y * bw, y * bw + bw - 1); }
  while (stack.length) {
    const p = stack.pop();
    if (out[p] || !dark[p]) continue;
    out[p] = 1;
    const x = p % bw, y = (p - x) / bw;
    if (x > 0) stack.push(p - 1); if (x < bw - 1) stack.push(p + 1); if (y > 0) stack.push(p - bw); if (y < bh - 1) stack.push(p + bw);
  }
  let any = false;
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    // grow by one block so the soft edge of the shadow goes too
    let o = 0;
    for (let dy = -1; dy <= 1 && !o; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x + dx; if (yy >= 0 && yy < bh && xx >= 0 && xx < bw && out[yy * bw + xx]) { o = 1; break; } }
    if (!o) continue;
    any = true;
    for (let yy = y * B; yy < Math.min(h, y * B + B); yy++) for (let xx = x * B; xx < Math.min(w, x * B + B); xx++) g[yy * w + xx] = 255;
  }
  return any;
}

// Sauvola local threshold -> black text on white.
export function sauvola(g, w, h, win = 25, k = 0.25) {
  const W = w + 1, S = new Float64Array(W * (h + 1)), Q = new Float64Array(W * (h + 1));
  for (let y = 1; y <= h; y++) {
    let rs = 0, rq = 0;
    for (let x = 1; x <= w; x++) { const v = g[(y - 1) * w + x - 1]; rs += v; rq += v * v; S[y * W + x] = S[(y - 1) * W + x] + rs; Q[y * W + x] = Q[(y - 1) * W + x] + rq; }
  }
  const out = new Uint8ClampedArray(w * h), r = win >> 1;
  for (let y = 0; y < h; y++) {
    const ya = Math.max(0, y - r), yb = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const xa = Math.max(0, x - r), xb = Math.min(w, x + r + 1), n = (yb - ya) * (xb - xa);
      const s = S[yb * W + xb] - S[ya * W + xb] - S[yb * W + xa] + S[ya * W + xa];
      const q = Q[yb * W + xb] - Q[ya * W + xb] - Q[yb * W + xa] + Q[ya * W + xa];
      const m = s / n, sd = Math.sqrt(Math.max(0, q / n - m * m));
      out[y * w + x] = g[y * w + x] > m * (1 + k * (sd / 128 - 1)) ? 255 : 0;
    }
  }
  return out;
}

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

// opts: { mode: 'legacy' | 'flat' | 'binary', crop, deskew, width }
export async function prepare(file, opts = {}) {
  const { mode = 'flat', crop = true, deskew = true, width = 1400, maxPixels = 7e6, flat = true, gamma = 1.4, whiten = true, minAngle = 0.3, upOnly = false } = opts;
  const bmp = await createImageBitmap(file);
  if (mode === 'legacy') {           // what Splitly shipped with: grey + contrast, longest side <= 1800
    const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height)), c = canvas(Math.round(bmp.width * k), Math.round(bmp.height * k)), x = c.getContext('2d');
    x.filter = 'grayscale(1) contrast(1.35)'; x.drawImage(bmp, 0, 0, c.width, c.height);
    return { canvas: c, info: { mode } };
  }
  // small copy for finding the paper and the tilt
  const sk = 320 / Math.max(bmp.width, bmp.height), sw = Math.max(1, Math.round(bmp.width * sk)), sh = Math.max(1, Math.round(bmp.height * sk));
  const sc = canvas(sw, sh), sx = sc.getContext('2d', { willReadFrequently: true });
  sx.drawImage(bmp, 0, 0, sw, sh);
  let box = { x: 0, y: 0, w: bmp.width, h: bmp.height };
  if (crop) {
    const b = paperBox(grey(sx, sw, sh), sw, sh);
    if (b) {
      const m = 0.015 * Math.max(sw, sh);
      box = { x: Math.max(0, (b.x - m) / sk), y: Math.max(0, (b.y - m) / sk) };
      box.w = Math.min(bmp.width - box.x, (b.w + 2 * m) / sk); box.h = Math.min(bmp.height - box.y, (b.h + 2 * m) / sk);
    }
  }
  let angle = 0;
  if (deskew) {                      // measure tilt on a medium copy of the cropped paper
    const k = Math.min(1, 700 / box.w), mw = Math.max(1, Math.round(box.w * k)), mh = Math.max(1, Math.round(box.h * k));
    const mc = canvas(mw, mh), mx = mc.getContext('2d', { willReadFrequently: true });
    mx.drawImage(bmp, box.x, box.y, box.w, box.h, 0, 0, mw, mh);
    angle = skewAngle(grey(mx, mw, mh), mw, mh);
    if (Math.abs(angle) < minAngle) angle = 0;      // Tesseract copes with small tilts; rotating blurs
  }
  const a = angle * Math.PI / 180, cos = Math.abs(Math.cos(a)), sin = Math.abs(Math.sin(a));
  let scale = width ? clamp(width / box.w, 0.3, 4) : 1;
  if (upOnly && scale < 1) scale = 1;
  const area = s => (box.w * cos + box.h * sin) * (box.w * sin + box.h * cos) * s * s;
  if (area(scale) > maxPixels) scale = Math.sqrt(maxPixels / area(1));
  const W = Math.round((box.w * cos + box.h * sin) * scale), H = Math.round((box.w * sin + box.h * cos) * scale);
  const out = canvas(W, H), ox = out.getContext('2d', { willReadFrequently: true });
  ox.fillStyle = '#fff'; ox.fillRect(0, 0, W, H);
  ox.translate(W / 2, H / 2); ox.rotate(a); ox.scale(scale, scale);   // canvas turns clockwise: undoes a counter-clockwise tilt
  ox.imageSmoothingQuality = 'high';
  ox.drawImage(bmp, box.x, box.y, box.w, box.h, -box.w / 2, -box.h / 2, box.w, box.h);
  ox.setTransform(1, 0, 0, 1, 0, 0);
  let g = grey(ox, W, H);
  if (flat) g = flatten(g, W, H, gamma);
  const whitened = whiten && flat ? whitenOutside(g, W, H) : false;
  if (mode === 'binary') g = sauvola(g, W, H, Math.max(15, Math.round(W / 40) | 1));
  const img = ox.createImageData(W, H);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) { img.data[j] = img.data[j + 1] = img.data[j + 2] = g[i]; img.data[j + 3] = 255; }
  ox.putImageData(img, 0, 0);
  return { canvas: out, info: { mode, box: [box.x, box.y, box.w, box.h].map(Math.round), angle: +angle.toFixed(2), scale: +scale.toFixed(2), size: [W, H], whitened } };
}
