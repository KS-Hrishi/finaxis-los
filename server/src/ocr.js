// Offline OCR for scanned documents — wraps tesseract.js (WASM, English).
//
// Runs fully on-prem: the WASM core loads from node_modules/tesseract.js-core and the
// English model from server/ocr-assets/ (fetched once by `npm run fetch-ocr-assets`).
// Nothing is sent to any network. OCR output is used ONLY as a classification signal
// (we need keywords, not perfect text), so moderate accuracy is fine.
import { createWorker } from 'tesseract.js';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ASSET_DIR = join(__dirname, '..', 'ocr-assets');                 // eng.traineddata.gz
const CORE_DIR = join(__dirname, '..', 'node_modules', 'tesseract.js-core');  // WASM core (offline)

// OCR only works once the English model has been fetched.
export function ocrAvailable() {
  return existsSync(join(ASSET_DIR, 'eng.traineddata.gz')) || existsSync(join(ASSET_DIR, 'eng.traineddata'));
}

// One shared worker (init ~1–2 s). Reused across files, then terminated on idle to free memory.
let workerPromise = null;
let idleTimer = null;

async function getWorker() {
  if (!workerPromise) {
    workerPromise = createWorker('eng', 1, {
      langPath: ASSET_DIR,
      corePath: CORE_DIR,
      cachePath: ASSET_DIR,
      gzip: true,
    });
  }
  return workerPromise;
}

function scheduleIdleTerminate() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(async () => {
    const wp = workerPromise; workerPromise = null;
    if (wp) { try { (await wp).terminate(); } catch { /* already gone */ } }
  }, 60000);
}

// OCR a single image buffer (JPG/PNG/WEBP/…) → text ('' on any failure, never throws).
export async function ocrImage(buffer) {
  if (!ocrAvailable()) return '';
  try {
    const worker = await getWorker();
    const { data } = await worker.recognize(buffer);
    return (data && data.text) || '';
  } catch { return ''; }
  finally { scheduleIdleTerminate(); }
}

// Pull the embedded JPEG page images out of a scanned (image-only) PDF — no native canvas.
// Most scanners store one DCTDecode (JPEG) image per page; we slice each JPEG from its
// SOI (FFD8) to EOI (FFD9). Non-JPEG-encoded scans yield nothing (→ Needs review).
export function pdfPageImages(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const s = buf.toString('latin1');            // 1 byte ↔ 1 char, so indices are byte offsets
  const imgs = [];
  const re = /\/DCTDecode\b/g;
  let m;
  while ((m = re.exec(s)) && imgs.length < 20) {
    const streamKw = s.indexOf('stream', m.index);
    if (streamKw < 0) continue;
    const soi = s.indexOf('\xff\xd8', streamKw);                 // JPEG start
    if (soi < 0 || soi - streamKw > 64) continue;                // SOI must be right after 'stream'
    const endStream = s.indexOf('endstream', soi);
    const eoi = s.lastIndexOf('\xff\xd9', endStream > 0 ? endStream : s.length);  // JPEG end
    if (eoi <= soi) continue;
    imgs.push(buf.subarray(soi, eoi + 2));
  }
  return imgs;
}

// OCR a buffer that readText flagged needsOcr: an image directly, or a scanned PDF's pages.
export async function ocrBuffer(buffer, mime = '', filename = '') {
  if (!ocrAvailable()) return '';
  const isPdf = mime === 'application/pdf' || /\.pdf$/i.test(filename);
  if (isPdf) {
    const pages = pdfPageImages(buffer).slice(0, 10);   // cap pages per doc
    let text = '';
    for (const img of pages) text += (await ocrImage(img)) + '\n';
    return text;
  }
  return ocrImage(buffer);
}
