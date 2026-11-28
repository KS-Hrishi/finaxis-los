// One-time download of the English OCR model so OCR runs fully offline afterwards.
//   node src/scripts/fetch-ocr-assets.js   (or: npm run fetch-ocr-assets)
// Saves to server/ocr-assets/eng.traineddata.gz. The WASM core ships with tesseract.js-core.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dir = join(__dirname, '..', '..', 'ocr-assets');
mkdirSync(dir, { recursive: true });
const out = join(dir, 'eng.traineddata.gz');

if (existsSync(out)) {
  console.log('OCR model already present →', out);
  process.exit(0);
}

const url = process.env.OCR_MODEL_URL || 'https://tessdata.projectnaptha.com/4.0.0/eng.traineddata.gz';
console.log('Downloading English OCR model (~15 MB)…');
console.log('  from', url);
try {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(out, buf);
  console.log(`Saved ${(buf.length / 1024 / 1024).toFixed(1)} MB → ${out}`);
  console.log('OCR is now available offline.');
} catch (e) {
  console.error('Download failed:', e.message);
  console.error('OCR will stay off until this model is present; the app runs fine without it (scans → "Needs review").');
  process.exit(1);
}
