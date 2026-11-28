// Pendency-list parser — turns an uploaded list of required documents (plain text, CSV,
// Excel .xlsx, or Word .docx) into suggested pendency rows for the partner to review.
//
// Pure + defensive: never throws on malformed input (returns []). It only SUGGESTS — the
// partner edits and confirms in the Raise modal before anything is actually raised. Excel
// and Word are just ZIP-of-XML, so we reuse the existing readZip() — no new dependency.
import { readZip } from './unzip.js';

const MAX_ITEMS = 25;        // matches the bulk-raise endpoint cap
const MAX_TITLE = 200;
const MAX_DESC = 1000;

// header / boilerplate lines that are not themselves a document request
const STOP = /^(document\s*list|list of documents|documents?\s*(required|checklist|list)|required documents?|kyc documents?|sr\.?\s*no\.?|s\.?\s*no\.?|serial(\s*no)?|checklist|annexure|index|particulars?|description|remarks?|needed by|due date|page \d+)$/i;

const unescapeXml = (s) => String(s == null ? '' : s)
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');

// strip leading list markers: "1." "1)" "a)" "iv)" "-", "•", "*", ">" etc.
function cleanTitle(s) {
  return String(s == null ? '' : s)
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[>\-–—•*·.)\]\s]+/, '')
    .replace(/^(\d{1,3}|[a-z]|[ivxlcdm]{1,6})[.)\]]\s+/i, '')
    .trim()
    .slice(0, MAX_TITLE)
    .trim();
}

const isJunk = (s) => !s || s.length < 3 || /^\d+$/.test(s) || STOP.test(s);

function finalize(items) {
  const seen = new Set();
  const out = [];
  for (const it of items || []) {
    const title = cleanTitle(it.title);
    if (isJunk(title)) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title, description: String(it.description || '').replace(/\s+/g, ' ').trim().slice(0, MAX_DESC), due_date: it.due_date || null });
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}

// ---- dates ----
function toDateInput(v) {
  const t = String(v == null ? '' : v).trim();
  if (!t) return null;
  // Excel date serial (epoch 1899-12-30), a plausible 2000s–2100s range
  if (/^\d{5}$/.test(t)) { const n = +t; if (n >= 20000 && n <= 80000) return new Date(Date.UTC(1899, 11, 30) + n * 86400000).toISOString().slice(0, 10); }
  // DD/MM/YYYY or DD-MM-YYYY (Indian convention)
  let m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) { let a = +m[1], b = +m[2], y = +m[3]; if (y < 100) y += 2000; const dt = new Date(Date.UTC(y, b - 1, a)); return isNaN(dt.getTime()) ? null : dt.toISOString().slice(0, 10); }
  // ISO-ish YYYY-MM-DD
  m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) { const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return isNaN(dt.getTime()) ? null : dt.toISOString().slice(0, 10); }
  // "01 Nov 2026" and friends
  const dt = new Date(t);
  return isNaN(dt.getTime()) ? null : dt.toISOString().slice(0, 10);
}

// ---- plain text / line lists ----
export function linesToItems(text) {
  return finalize(String(text || '').split(/\r?\n/).map((l) => ({ title: l })));
}

// ---- tabular (CSV + xlsx): auto-detect the title / details / needed-by columns ----
export function rowsToItems(rows) {
  let r = (rows || []).map((row) => (row || []).map((c) => String(c == null ? '' : c).trim()));
  r = r.filter((row) => row.some((c) => c));
  if (!r.length) return [];
  const ncol = Math.max(...r.map((row) => row.length));

  // treat the first row as a header when it reads like one
  const head = r[0].map((c) => c.toLowerCase());
  const looksHeader = head.some((c) => /document|particular|remark|note|detail|desc|needed|due|date|name|title/i.test(c));
  const body = looksHeader ? r.slice(1) : r;
  if (!body.length) return [];

  // per-column stats
  const cols = [];
  for (let c = 0; c < ncol; c++) {
    let text = 0, num = 0, date = 0, len = 0, n = 0;
    for (const row of body) { const v = row[c] || ''; if (!v) continue; n++; len += v.length;
      if (/^\d+(\.\d+)?$/.test(v)) num++; else if (toDateInput(v)) date++; else text++; }
    cols.push({ c, n, avgLen: n ? len / n : 0, text, num, date });
  }
  const titleCol = cols.filter((x) => x.text > 0).sort((a, b) => b.text - a.text || b.avgLen - a.avgLen)[0];
  if (!titleCol) return [];
  const dateCol = cols.filter((x) => x.c !== titleCol.c && x.date > 0).sort((a, b) => b.date - a.date)[0] || null;
  // only map a details column when a header clearly names it (avoid polluting with a random column)
  let remarkCol = null;
  if (looksHeader) for (let c = 0; c < ncol; c++) { if (c !== titleCol.c && /remark|note|detail|desc/i.test(head[c] || '')) { remarkCol = cols[c]; break; } }

  return finalize(body.map((row) => ({
    title: row[titleCol.c] || '',
    description: remarkCol ? (row[remarkCol.c] || '') : '',
    due_date: dateCol ? toDateInput(row[dateCol.c] || '') : null,
  })));
}

// a small CSV reader (handles quoted cells + escaped quotes)
function parseCsv(text) {
  const s = String(text || '');
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (ch !== '\r') cell += ch;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

export function csvToItems(text) { return rowsToItems(parseCsv(text)); }

// txt that is actually comma-separated → CSV; otherwise one item per line
export function textToItems(text) {
  const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim());
  const commaLines = lines.filter((l) => l.includes(',')).length;
  if (lines.length >= 2 && commaLines >= Math.max(2, lines.length * 0.5)) return csvToItems(text);
  return linesToItems(text);
}

// ---- Excel .xlsx (ZIP of XML) ----
const colIndex = (ref) => { let n = 0; for (const ch of String(ref).toUpperCase()) { if (ch < 'A' || ch > 'Z') break; n = n * 26 + (ch.charCodeAt(0) - 64); } return n - 1; };

export function xlsxRows(buffer) {
  let files;
  try { files = readZip(buffer).files; } catch { return []; }
  const find = (re) => files.find((f) => re.test(f.path || f.name));

  // shared strings table (cells of type "s" reference it by index)
  const shared = [];
  const ss = find(/xl\/sharedStrings\.xml$/i);
  if (ss) { const xml = ss.data.toString('utf8'); let m; const reSi = /<si>([\s\S]*?)<\/si>/g;
    while ((m = reSi.exec(xml))) shared.push([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => unescapeXml(x[1])).join('')); }

  const sheet = find(/xl\/worksheets\/sheet1\.xml$/i) || find(/xl\/worksheets\/.*\.xml$/i);
  if (!sheet) return [];
  const xml = sheet.data.toString('utf8');
  const rows = [];
  let rm; const reRow = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  while ((rm = reRow.exec(xml))) {
    const cells = []; const inner = rm[1];
    let cm; const reCell = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    while ((cm = reCell.exec(inner))) {
      const attrs = cm[1] || '', body = cm[2] || '';
      const ref = (attrs.match(/\br="([A-Z]+)\d+"/) || [])[1];
      const type = (attrs.match(/\bt="([^"]+)"/) || [])[1];
      const ci = ref ? colIndex(ref) : cells.length;
      let val = '';
      if (type === 's') { const vi = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1]; val = shared[+vi] || ''; }
      else if (type === 'inlineStr' || type === 'str') { const t = (body.match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1]; val = unescapeXml(t != null ? t : (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1] || ''); }
      else { const vi = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1]; val = vi != null ? unescapeXml(vi) : ''; }
      if (ci >= 0) cells[ci] = val;
    }
    rows.push(cells);
  }
  return rowsToItems(rows);
}

// ---- Word .docx (ZIP of XML) ----
export function docxText(buffer) {
  let files;
  try { files = readZip(buffer).files; } catch { return []; }
  const doc = files.find((f) => /word\/document\.xml$/i.test(f.path || f.name));
  if (!doc) return [];
  const text = unescapeXml(doc.data.toString('utf8').replace(/<\/w:p>/gi, '\n').replace(/<[^>]+>/g, ''));
  return linesToItems(text);
}
