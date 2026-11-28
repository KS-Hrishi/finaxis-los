// KYC autofill — Phase 1.
//
// Reads the TEXT LAYER of an uploaded PDF (no OCR) and pulls out the fixed-format
// identifiers that appear on Indian statutory documents: PAN, GSTIN, Udyam, CIN,
// DIN, plus a best-effort entity name / constitution / address.
//
// These identifiers have strict formats, so regex is highly reliable. Everything
// returned is a SUGGESTION for a human to confirm — nothing is auto-saved.
import { readFile } from 'node:fs/promises';

// ---- format patterns (all uppercase; text is upper-cased before matching) ----
const RE_PAN   = /\b([A-Z]{5}[0-9]{4}[A-Z])\b/g;                                   // ABCDE1234F
const RE_GSTIN = /\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z])\b/g;          // 27AABCS1234Q1Z5
const RE_UDYAM = /\b(UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7})\b/g;                          // UDYAM-MH-03-0012345
const RE_CIN   = /\b([LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6})\b/g;             // U17110MH2012PTC098765
const RE_PIN   = /\b([1-9][0-9]{5})\b/g;                                             // 400093
const RE_AADHAAR = /\b(\d{4}\s\d{4}\s\d{4})\b/;                                      // 1234 5678 9012 (signal only)

const uniq = (arr) => [...new Set(arr)];
const matchAll = (text, re) => uniq([...text.matchAll(re)].map((m) => m[1]));

// The PAN is embedded in a GSTIN (characters 3–12), so one GST certificate yields both.
const panFromGstin = (g) => (g && g.length === 15 ? g.slice(2, 12) : null);

// PAN's 4th character encodes the holder type — a strong constitution hint.
const PAN_TYPE = { C: 'Pvt Ltd', P: 'Proprietorship', H: 'Proprietorship', F: 'Partnership', L: 'LLP', T: 'Ltd', A: 'Ltd', B: 'Ltd', G: 'Ltd', J: 'Ltd' };

function detectConstitution(text, pan) {
  const t = text.toUpperCase();
  if (/LIMITED LIABILITY PARTNERSHIP|\bLLP\b/.test(t)) return 'LLP';
  if (/PRIVATE LIMITED|PVT\.? LTD|\bPTC\b/.test(t)) return 'Pvt Ltd';
  if (/PARTNERSHIP/.test(t)) return 'Partnership';
  if (/PROPRIETOR/.test(t)) return 'Proprietorship';
  if (/PUBLIC LIMITED|\bPLC\b/.test(t)) return 'Ltd';
  if (/\bLIMITED\b/.test(t)) return 'Ltd';
  if (pan) return PAN_TYPE[pan[3]] || null;   // fall back to the PAN holder-type letter
  return null;
}

// pdfjs joins a document's fields onto one line, so a value must stop at the NEXT
// label rather than running to end-of-line. These are the labels a value can bump into.
const NEXT_LABEL = '(?=\\s+(?:Trade Name|Legal Name|Constitution|Address|GSTIN|PAN|CIN|DIN|Date|Registration|Signature|Valid|Period|Type of)\\b|$)';

// Best-effort entity name from labelled lines on GST / incorporation certificates.
function detectName(text) {
  const patterns = [
    new RegExp('Legal Name of Business\\s*[:\\-]?\\s*(.+?)' + NEXT_LABEL, 'i'),
    /(?:the )?name of the company is\s+([A-Z][^\n.]+?)(?:\s+and\b|\.|$)/i,
    new RegExp('Name of (?:Company|Business|Entity|Applicant)\\s*[:\\-]?\\s*(.+?)' + NEXT_LABEL, 'i'),
    new RegExp('Trade Name(?:,? if any)?\\s*[:\\-]?\\s*(.+?)' + NEXT_LABEL, 'i'),
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m && m[1]) {
      const name = m[1].replace(/\s{2,}/g, ' ').trim().replace(/[.,;:]+$/, '');
      if (name.length > 2 && name.length < 100) return name;
    }
  }
  return null;
}

// Grab an address block if the document labels one.
function detectAddress(text) {
  const re = new RegExp('Address(?: of (?:Principal Place of Business|the (?:Company|Business)))?\\s*[:\\-]?\\s*(.+?)' + NEXT_LABEL, 'i');
  const m = text.match(re);
  if (m && m[1]) {
    const addr = m[1].replace(/\s{2,}/g, ' ').trim();
    if (addr.length > 8) return addr.slice(0, 200);
  }
  return null;
}

function labelledNumber(text, label, digits) {
  const re = new RegExp(label + '\\D{0,12}([0-9]{' + digits + '})', 'i');
  const m = text.match(re);
  return m ? m[1] : null;
}

// Turn a block of extracted text into structured, confidence-tagged suggestions.
export function extractFields(rawText) {
  const text = (rawText || '').replace(/\r/g, '');
  const upper = text.toUpperCase();

  const gstins = matchAll(upper, RE_GSTIN);
  const pansRaw = matchAll(upper, RE_PAN);
  // a PAN embedded inside a GSTIN isn't a separate standalone PAN
  const embedded = new Set(gstins.map(panFromGstin));
  const standalonePans = pansRaw.filter((p) => !embedded.has(p));

  const gstin = gstins[0] || null;
  const pan = standalonePans[0] || panFromGstin(gstin) || null;
  const cin = matchAll(upper, RE_CIN)[0] || null;
  const udyam = matchAll(upper, RE_UDYAM)[0] || null;
  const din = labelledNumber(text, 'DIN', 8);
  const pincode = matchAll(upper, RE_PIN)[0] || null;
  const name = detectName(text);
  const constitution = detectConstitution(text, pan);
  const address = detectAddress(text);
  // Aadhaar is a CLASSIFICATION signal only — store a masked value, never the full number (PII).
  const aadhaarMatch = text.match(RE_AADHAAR);
  const aadhaar = aadhaarMatch ? 'XXXX XXXX ' + aadhaarMatch[1].slice(-4) : null;

  const fields = {};
  const add = (k, v, confidence, note) => { if (v) fields[k] = { value: v, confidence, note }; };
  add('name', name, name ? 'medium' : null, 'From a labelled name line — check spelling');
  add('constitution', constitution, 'medium', 'Inferred from keywords / PAN type');
  add('pan', pan, 'high', standalonePans[0] ? 'PAN found in document' : 'Derived from GSTIN');
  add('gstin', gstin, 'high', gstins.length > 1 ? `${gstins.length} GSTINs found — first shown` : 'GSTIN found');
  add('cin', cin, 'high', 'Corporate Identity Number');
  add('udyam', udyam, 'high', 'Udyam registration number');
  add('din', din, 'medium', 'Director Identification Number');
  add('address', address, 'low', 'Best-effort — review carefully');
  add('pincode', pincode, 'low', 'PIN code');
  add('aadhaar', aadhaar, 'high', 'Aadhaar detected (masked)');   // classification signal; masked for PII

  return {
    fields,
    all_gstins: gstins,
    all_pans: uniq([...standalonePans, ...gstins.map(panFromGstin)].filter(Boolean)),
    detected_count: Object.keys(fields).length,
  };
}

// Pull the text layer out of a PDF buffer (no OCR, no rendering, no canvas).
export async function pdfText(buffer) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true, isEvalSupported: false }).promise;
  let text = '';
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    text += content.items.map((i) => i.str).join(' ') + '\n';
  }
  await doc.destroy();
  return text;
}

// Main entry: buffer + mimetype -> suggestions (or a clear reason why not).
export async function extractFromFile(buffer, mimetype, filename = '') {
  const isPdf = mimetype === 'application/pdf' || /\.pdf$/i.test(filename);
  if (!isPdf) {
    return {
      ok: false,
      reason: 'image',
      message: 'This looks like a scanned image. Autofill currently reads text-based PDFs only — for scans, enter the details manually (image OCR is a planned enhancement).',
    };
  }
  let text;
  try {
    text = await pdfText(buffer);
  } catch (e) {
    return { ok: false, reason: 'unreadable', message: 'Could not read this PDF. It may be corrupt or password-protected.' };
  }
  if (text.replace(/\s/g, '').length < 20) {
    return {
      ok: false,
      reason: 'no_text_layer',
      message: 'This PDF has no readable text — it is probably a scan. Enter the details manually (image OCR is a planned enhancement).',
    };
  }
  const result = extractFields(text);
  return {
    ok: true,
    ...result,
    text_length: text.length,
    snippet: text.replace(/\s+/g, ' ').trim().slice(0, 240),
  };
}

// Convenience for CLI/testing.
export async function extractFromPath(path) {
  return extractFromFile(await readFile(path), 'application/pdf', path);
}

// Plain-text file → text (strip control chars so classifier keywords stay intact).
export function plainText(buffer) {
  return Buffer.from(buffer).toString('utf8').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ');
}

// Unified text reader for the auto-sort intake. Returns text when readable, else a typed
// reason + a `needsOcr` flag for images / scanned PDFs (handled by ocr.js), or
// reason:'office' for Word/Excel (a later phase). Never throws — never drops a file.
export async function readText(buffer, mimetype = '', filename = '') {
  const isPdf = mimetype === 'application/pdf' || /\.pdf$/i.test(filename);
  const isTxt = mimetype === 'text/plain' || /\.(txt|csv)$/i.test(filename);
  const isImg = /^image\//.test(mimetype) || /\.(jpe?g|png|webp|tiff?|bmp|gif)$/i.test(filename);
  if (isTxt) return { ok: true, text: plainText(buffer) };
  if (isPdf) {
    let text;
    try { text = await pdfText(buffer); }
    catch { return { ok: false, reason: 'unreadable', needsOcr: false }; }   // corrupt / password-protected
    if (text.replace(/\s/g, '').length < 20) return { ok: false, reason: 'no_text_layer', needsOcr: true }; // a scan
    return { ok: true, text };
  }
  if (isImg) return { ok: false, reason: 'image', needsOcr: true };
  return { ok: false, reason: 'office', needsOcr: false };   // doc/docx/xls/xlsx — not read yet
}
