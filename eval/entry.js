// Browser entry for the receipt-reader eval: exposes the real OCR step to Playwright.
import { ocrImage } from '../src/ocr.js';
import { prepare } from '../src/image-prep.js';

window.ocrImage = ocrImage;
window.prepareDebug = async (blob, opts) => {
  const { canvas, info } = await prepare(blob, opts);
  return { info, jpg: canvas.toDataURL('image/jpeg', 0.85) };
};
window.evalReady = true;
