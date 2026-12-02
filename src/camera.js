// Live receipt camera with auto capture.
// Every ~220 ms a small grey copy of the frame is analysed: the largest bright,
// roughly rectangular region with dark marks inside is taken to be the receipt.
// When it fills enough of the frame and the picture holds still for ~1 s, the full
// resolution frame is grabbed and cropped to the receipt.
const SAMPLE = 120, NEED = 5, TICK = 220;
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };

export const cameraSupported = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

function otsu(hist, n) {
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sB = 0, wB = 0, best = 0, t = 127;
  for (let i = 0; i < 256; i++) {
    wB += hist[i]; if (!wB) continue;
    const wF = n - wB; if (!wF) break;
    sB += i * hist[i];
    const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2;
    if (v > best) { best = v; t = i; }
  }
  return t;
}

// Largest 4-connected component of pixels brighter than t.
function largestBright(gray, w, h, t) {
  const n = w * h, seen = new Uint8Array(n), stack = new Int32Array(n);
  let best = null;
  for (let s = 0; s < n; s++) {
    if (seen[s] || gray[s] <= t) continue;
    let top = 0, area = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    stack[top++] = s; seen[s] = 1;
    while (top) {
      const p = stack[--top], x = p % w, y = (p - x) / w;
      area++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && !seen[p - 1] && gray[p - 1] > t) { seen[p - 1] = 1; stack[top++] = p - 1; }
      if (x < w - 1 && !seen[p + 1] && gray[p + 1] > t) { seen[p + 1] = 1; stack[top++] = p + 1; }
      if (y > 0 && !seen[p - w] && gray[p - w] > t) { seen[p - w] = 1; stack[top++] = p - w; }
      if (y < h - 1 && !seen[p + w] && gray[p + w] > t) { seen[p + w] = 1; stack[top++] = p + w; }
    }
    if (!best || area > best.area) best = { area, x0, x1, y0, y1 };
  }
  return best;
}

// Analyse one sampled frame. Exported for tests.
export function analyse(gray, w, h, prev, prevBox) {
  const n = w * h, hist = new Uint32Array(256);
  let sum = 0;
  for (let i = 0; i < n; i++) { hist[gray[i]]++; sum += gray[i]; }
  const mean = sum / n;
  let motion = 99;
  if (prev && prev.length === n) { let d = 0; for (let i = 0; i < n; i += 2) d += Math.abs(gray[i] - prev[i]); motion = d / (n / 2); }
  if (mean < 40) return { state: 'dark', motion };
  const t = otsu(hist, n);
  let bS = 0, bN = 0, dS = 0, dN = 0;
  for (let i = 0; i < 256; i++) { if (i > t) { bS += i * hist[i]; bN += hist[i]; } else { dS += i * hist[i]; dN += hist[i]; } }
  const contrast = (bN ? bS / bN : 0) - (dN ? dS / dN : 0);
  const c = largestBright(gray, w, h, t);
  if (!c || contrast < 45 || c.area / n < 0.08) return { state: 'none', motion };
  const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1, bArea = bw * bh;
  const box = { x: c.x0, y: c.y0, w: bw, h: bh };
  let ink = 0;
  for (let y = c.y0; y <= c.y1; y++) for (let x = c.x0; x <= c.x1; x++) if (gray[y * w + x] <= t) ink++;
  ink /= bArea;
  const fill = c.area / bArea, cover = bArea / n;
  if (fill < 0.55 || ink < 0.006 || ink > 0.45) return { state: 'none', motion, box };
  if (cover < 0.16) return { state: 'far', motion, box };
  const moved = prevBox ? (Math.abs(prevBox.x - box.x) + Math.abs(prevBox.y - box.y) + Math.abs(prevBox.w - box.w) + Math.abs(prevBox.h - box.h)) / (w + h) : 1;
  if (motion > 6 || moved > 0.04) return { state: 'moving', motion, box };
  return { state: 'ready', motion, box };
}

const EN = {
  starting: 'Starting camera…', dark: 'Too dark. Try the flash or more light.', none: 'Point at a receipt. A darker surface helps.',
  far: 'Move a little closer', moving: 'Hold still…', ready: 'Hold still…', manual: 'Line up the receipt and tap the button',
  autoOn: 'Auto: on', autoOff: 'Auto: off', close: 'Close camera', flash: 'Flash', shoot: 'Take photo'
};

export async function openCamera({ host, onCapture, onError, text = {} }) {
  const HINT = { ...EN, ...text };
  const el = document.createElement('div');
  el.className = 'cam';
  el.innerHTML = `<video playsinline muted autoplay></video>
    <svg class="cam-ov" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect class="cam-box" rx="2" hidden/></svg>
    <div class="cam-flash"></div>
    <div class="cam-top"><button class="cam-btn" data-c="close" aria-label="${HINT.close}"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      <button class="cam-btn" data-c="torch" aria-label="${HINT.flash}" hidden><svg viewBox="0 0 24 24"><path d="M13 3L5 14h6l-1 7 8-11h-6z"/></svg></button></div>
    <div class="cam-bot"><p class="cam-hint" role="status">${HINT.starting}</p>
      <div class="cam-row"><button class="cam-chip" data-c="auto"></button>
        <button class="cam-shut" data-c="shoot" aria-label="${HINT.shoot}"><svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="36" class="cam-ring"/><circle cx="40" cy="40" r="36" class="cam-prog"/><circle cx="40" cy="40" r="29" class="cam-dot"/></svg></button>
        <span class="cam-chip ghost"></span></div></div>`;
  host.appendChild(el);
  const video = el.querySelector('video'), ov = el.querySelector('svg.cam-ov'), rect = el.querySelector('.cam-box'),
    hint = el.querySelector('.cam-hint'), prog = el.querySelector('.cam-prog'), autoBtn = el.querySelector('[data-c=auto]'), torchBtn = el.querySelector('[data-c=torch]');
  let auto = ls.get('splitly-autocap', true), stream = null, timer = null, closed = false, steady = 0, prev = null, prevBox = null, lastBox = null, shown = null, torch = false;
  const sc = document.createElement('canvas'), g = sc.getContext('2d', { willReadFrequently: true });
  const setAuto = () => { autoBtn.textContent = auto ? HINT.autoOn : HINT.autoOff; autoBtn.classList.toggle('on', auto); };
  const setProg = p => { prog.style.strokeDashoffset = String(226.2 * (1 - p)); };
  setAuto(); setProg(0);

  const close = () => {
    if (closed) return; closed = true;
    clearInterval(timer); stream?.getTracks().forEach(t => t.stop()); el.remove();
    document.removeEventListener('visibilitychange', vis);
  };
  const vis = () => { if (document.hidden) close(); };
  document.addEventListener('visibilitychange', vis);

  function capture(box) {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw) return;
    clearInterval(timer);
    const k = vw / sc.width;
    let x = 0, y = 0, w = vw, h = vh;
    if (box) {
      const m = 0.03 * Math.max(vw, vh);
      x = Math.max(0, box.x * k - m); y = Math.max(0, box.y * k - m);
      w = Math.min(vw - x, box.w * k + 2 * m); h = Math.min(vh - y, box.h * k + 2 * m);
    }
    const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h);
    c.getContext('2d').drawImage(video, x, y, w, h, 0, 0, c.width, c.height);
    el.classList.add('flashing');
    navigator.vibrate?.(30);
    c.toBlob(b => { setTimeout(() => { close(); b && onCapture(b); }, 180); }, 'image/jpeg', 0.92);
  }

  function tick() {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || closed) return;
    const w = SAMPLE, h = Math.max(1, Math.round(SAMPLE * vh / vw));
    if (sc.width !== w || sc.height !== h) { sc.width = w; sc.height = h; ov.setAttribute('viewBox', `0 0 ${w} ${h}`); prev = null; }
    g.drawImage(video, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data, gray = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = (px[j] * 77 + px[j + 1] * 150 + px[j + 2] * 29) >> 8;
    const r = analyse(gray, w, h, prev, prevBox);
    prev = gray; prevBox = r.box || null;
    if (r.box) {
      lastBox = r.box;
      shown = shown ? { x: shown.x + (r.box.x - shown.x) * .5, y: shown.y + (r.box.y - shown.y) * .5, w: shown.w + (r.box.w - shown.w) * .5, h: shown.h + (r.box.h - shown.h) * .5 } : { ...r.box };
      rect.setAttribute('x', shown.x); rect.setAttribute('y', shown.y); rect.setAttribute('width', shown.w); rect.setAttribute('height', shown.h);
      rect.hidden = false; rect.classList.toggle('good', r.state === 'ready' || r.state === 'moving');
    } else { rect.hidden = true; shown = null; if (r.state !== 'dark') lastBox = null; }
    steady = r.state === 'ready' ? steady + 1 : 0;
    hint.textContent = auto ? HINT[r.state] : HINT.manual;
    setProg(auto ? Math.min(1, steady / NEED) : 0);
    if (auto && steady >= NEED) capture(r.box);
  }

  el.addEventListener('click', e => {
    const b = e.target.closest('[data-c]'); if (!b) return;
    const c = b.dataset.c;
    if (c === 'close') close();
    if (c === 'shoot') capture(lastBox);
    if (c === 'auto') { auto = !auto; ls.set('splitly-autocap', auto); steady = 0; setAuto(); setProg(0); }
    if (c === 'torch') {
      torch = !torch;
      stream?.getVideoTracks()[0]?.applyConstraints({ advanced: [{ torch }] }).then(() => torchBtn.classList.toggle('on', torch), () => { torch = false; });
    }
  });

  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } } });
  } catch (e) { close(); onError(e); return close; }
  if (closed) { stream.getTracks().forEach(t => t.stop()); return close; }
  video.srcObject = stream;
  try { await video.play(); } catch (e) {}
  const track = stream.getVideoTracks()[0];
  try { if (track.getCapabilities?.().torch) torchBtn.hidden = false; } catch (e) {}
  timer = setInterval(tick, TICK);
  return close;
}
