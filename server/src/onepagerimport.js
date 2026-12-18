// One Pager .docx importer — parses the firm's standard One Pager template (the UNIQUO-style
// Word document: Brief Profile / Key Financial Profile / GST Turnover / Collateral / Top 5
// Buyers & Suppliers / Loan Obligations / Credit Bureau) into the client-scoped datasets the
// app stores. Pure module: buffer in, suggestions out. NOTHING is saved here — the caller
// shows a review screen and only the user's confirmed values are written (house rule:
// suggest-then-confirm, never auto-save; derived figures — growth %, % of Top 5, totals —
// are never imported, the app recomputes them).
//
// Word is ZIP-of-XML, so this reuses readZip() (no new dependency) and walks the tables in
// word/document.xml. Tables are recognised by their HEADER ROW text, not their position, so a
// document with a missing or extra section still imports whatever it has.

import { readZip } from './unzip.js';

// ---------- XML helpers ----------
const decode = (s) => s
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));

// Split every <w:tag>…</w:tag> element out of xml, nesting-aware (tables can nest).
// splitElementsPos also returns each element's character offsets — the bureau section
// needs them to find the person-name paragraph that sits just above each bureau table.
function splitElementsPos(xml, tag) {
  const open = `<w:${tag}`, close = `</w:${tag}>`;
  const isTag = (pos) => {
    const ch = xml[pos + open.length];
    return ch === '>' || ch === ' ' || ch === '/';
  };
  const parts = [];
  let i = 0;
  while (true) {
    const s = xml.indexOf(open, i);
    if (s === -1) break;
    if (!isTag(s)) { i = s + open.length; continue; }
    if (xml.startsWith('/>', xml.indexOf('>', s) - 1)) { i = s + open.length; continue; } // self-closing: no content
    let depth = 0, j = s;
    while (j < xml.length) {
      const no = xml.indexOf(open, j);
      const nc = xml.indexOf(close, j);
      if (nc === -1) { j = xml.length; break; }
      if (no !== -1 && no < nc && isTag(no)) { depth++; j = no + open.length; }
      else if (no !== -1 && no < nc) { j = no + open.length; }
      else { depth--; j = nc + close.length; if (depth === 0) break; }
    }
    parts.push({ content: xml.slice(s, j), start: s, end: j });
    i = j;
  }
  return parts;
}
const splitElements = (xml, tag) => splitElementsPos(xml, tag).map((p) => p.content);

// Text of one paragraph: concatenate its runs; tabs/breaks become a space.
function paraText(pXml) {
  let out = '';
  const re = /<w:(t|tab|br|cr)\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:t>)/g;
  let m;
  while ((m = re.exec(pXml))) out += m[1] === 't' ? decode(m[2] || '') : ' ';
  return out.replace(/[ \t]+/g, ' ').trim();
}

// Text of a table cell: its paragraphs joined with newlines (bureau remarks are multi-paragraph).
const cellText = (tcXml) => splitElements(tcXml, 'p').map(paraText).filter(Boolean).join('\n');

const tableRows = (tblXml) =>
  splitElements(tblXml, 'tr').map((tr) => splitElements(tr, 'tc').map(cellText));

// ---------- value parsers ----------
// Indian-format number. '' / – / — → null (absent — we never invent a figure); Nil → 0.
export function parseNum(s) {
  if (s == null) return null;
  const t = String(s).replace(/[₹,\s]/g, '').trim();
  if (t === '' || /^[–—-]+$/.test(t)) return null;
  if (/^nil$/i.test(t)) return 0;
  const n = Number(t.replace(/[–—]/g, '-'));
  return Number.isFinite(n) ? n : null;
}

// dd/mm/yyyy, dd.mm.yyyy or dd-mm-yyyy → ISO yyyy-mm-dd; anything else → null.
export function parseDate(s) {
  const m = /(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(s || '');
  if (!m) return null;
  const [, d, mo, y] = m;
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// "FY 2022-23 (Audited)" → { fy: '2022-23', kind: 'audited' } · "(Actual up to 30.11.2026)" → actual
function parseFyHeader(s) {
  const m = /FY\s*(\d{4})\s*[–—-]\s*(\d{2,4})/i.exec(s || '');
  if (!m) return null;
  const fy = `${m[1]}-${m[2].slice(-2)}`;
  const paren = (/\(([^)]*)\)/.exec(s) || [])[1] || '';
  const kind = /audit/i.test(paren) ? 'audited'
    : /estimat/i.test(paren) ? 'estimate'
    : /project/i.test(paren) ? 'projection'
    : 'actual';
  return { fy, kind };
}

// "Mrs. Nisha Anupam Shukla (100% ownership), aged 56 years" → { name, shareholding_pct, age }
function parseProprietor(s) {
  const t = (s || '').trim();
  if (!t) return null;
  const pct = (/(\d+(?:\.\d+)?)\s*%/.exec(t) || [])[1];
  const age = (/aged\s+(\d{1,3})/i.exec(t) || [])[1];
  const name = t.split('(')[0].split(/,\s*aged/i)[0].trim().replace(/,$/, '');
  if (!name) return null;
  return { name, shareholding_pct: pct ? Number(pct) : null, age: age ? Number(age) : null };
}

// Collateral "Market Value (₹ Cr)": "7.25 – 7.45" or a single "3.00" → rupees { low, high }
function parseCrRange(s) {
  const t = (s || '').replace(/[₹,]/g, '').trim();
  if (!t || /^[–—-]+$/.test(t)) return { low: null, high: null };
  const m = /(\d+(?:\.\d+)?)\s*(?:[–—-]|to)\s*(\d+(?:\.\d+)?)/.exec(t);
  if (m) return { low: Math.round(+m[1] * 1e7), high: Math.round(+m[2] * 1e7) };
  const n = Number(/(\d+(?:\.\d+)?)/.exec(t)?.[1]);
  return Number.isFinite(n) ? { low: Math.round(n * 1e7), high: null } : { low: null, high: null };
}

const MONTH_TO_FISCAL = { // 1 = April … 12 = March, matching gst_turnover.fiscal_month
  april: 1, may: 2, june: 3, july: 4, august: 5, september: 6,
  october: 7, november: 8, december: 9, january: 10, february: 11, march: 12,
};

const BUREAU_CANON = [
  [/cibil/i, 'CIBIL'], [/crif/i, 'CRIF'], [/experian/i, 'Experian'], [/equifax/i, 'Equifax'],
];

// Profile "Particulars" labels → client columns (Proprietor/Promoter handled separately).
const PROFILE_LABELS = [
  [/name of (the )?borrower/i, 'name'],
  [/constitution/i, 'constitution'],
  [/registered address|^address/i, 'address'],
  [/date of commencement|incorporation/i, 'incorp_date'],
  [/nature of business/i, 'business_nature'],
  [/existing banker/i, 'current_banker'],
  [/bank particulars/i, 'operating_account'],
  [/loan requirement/i, 'loan_requirement'],
];

const FIN_LABELS = [
  [/growth/i, null], // derived — never imported
  [/sales|turnover/i, 'net_sales'],
  [/npbt|profit before tax/i, 'pbt'],
  [/^pat\b|profit after tax/i, 'pat'],
  [/depreciation/i, 'depreciation'],
  [/interest/i, 'interest'],
  [/stock|inventory/i, 'inventory'],
  [/debtors|receivab/i, 'receivables'],
  [/creditors|payab/i, 'creditors'],
  // "Capital", "Proprietor's Capital", "Share Capital"... but never "Working Capital ..."
  [/^(?!.*working).*capital/i, 'capital'],
];

const matchLabel = (pairs, label) => {
  for (const [re, key] of pairs) if (re.test(label)) return key;
  return undefined;
};

// ---------- the parser ----------
export function parseOnePagerDocx(buffer) {
  let files;
  try { files = readZip(buffer).files; } catch { throw new Error('Not a readable Word (.docx) file.'); }
  const doc = files.find((f) => (f.path || f.name) === 'word/document.xml');
  if (!doc) throw new Error('Not a Word (.docx) file — word/document.xml is missing.');
  const xml = doc.data.toString('utf8');

  const warnings = [];
  const out = {
    profile: {}, promoter: null, financials: [], gst: [],
    collaterals: [], buyers: [], suppliers: [], loans: [], bureaus: [], warnings,
  };

  // "as on" dates live in the section headings, not the tables
  const headings = splitElements(xml, 'p').map(paraText).join('\n');
  const asOn = (re) => parseDate((re.exec(headings) || [])[1] || '');
  const buyersAsOn = asOn(/debtors outstanding as on\s+([\d./-]+)/i);
  const suppliersAsOn = asOn(/creditors outstanding as on\s+([\d./-]+)/i);

  const isTotalRow = (cells) => cells.some((c) => /^total\b|^total\s|–\s*top\s*5|Total Collateral/i.test(c.trim())) &&
    !cells[0].trim().match(/^\d+$/);
  const blankRow = (cells) => cells.every((c) => !c.trim());

  // The firm's template puts a person's name on its own line above each Credit Bureau
  // table ("Deepak Mitra" → that table is their report). Detection: the last non-empty
  // top-level paragraph between the previous table and this one, unless it reads like a
  // section heading. Tables without such a line stay unassigned (person = null).
  const tbls = splitElementsPos(xml, 'tbl');
  const topParas = splitElementsPos(xml, 'p')
    .filter((p) => !tbls.some((t) => p.start > t.start && p.end < t.end))
    .map((p) => ({ text: paraText(p.content), start: p.start }));
  // Our own export puts a dates line ("Report as on dd/mm/yyyy · Recorded dd/mm/yyyy")
  // between the person's name and the table, so walk back over it instead of reading it as
  // a name — and take the report date from it while we are there.
  const DATES_LINE = /\bas on\b|\brecorded\b/i;
  const SECTION_WORDS = /credit bureau|loan obligation|collateral|buyer|supplier|gst|turnover|financial profile|brief profile|one pager/i;
  const personAbove = (tblStart) => {
    const prevEnd = Math.max(0, ...tbls.filter((t) => t.end <= tblStart).map((t) => t.end));
    const cands = topParas
      .filter((p) => p.start > prevEnd && p.start < tblStart && p.text)
      .map((p) => p.text);
    let reportDate = null;
    for (let i = cands.length - 1; i >= 0; i--) {
      const cand = cands[i];
      if (DATES_LINE.test(cand)) { reportDate = reportDate || parseDate(cand); continue; }
      if (cand.length > 60) break;
      // A numbered section heading ("8. Credit Bureau Details") is not a name — but a
      // promoter genuinely entered as "1. Deepak Mitra" is. Judge by the words, not the
      // number, or those people come back unassigned on every re-import.
      if (SECTION_WORDS.test(cand.replace(/^\d+\s*[.)]\s*/, ''))) break;
      return { person: cand, report_date: reportDate };
    }
    return { person: null, report_date: reportDate };
  };

  let recognised = 0;
  for (const { content: tbl, start: tblStart } of tbls) {
    const rows = tableRows(tbl);
    if (!rows.length) continue;
    const head = rows[0].map((c) => c.trim());
    const h0 = head[0] || '';
    const body = rows.slice(1);

    // --- Brief Profile: ["Particulars","Details"] ---
    if (/^particulars$/i.test(h0) && /^details$/i.test(head[1] || '')) {
      recognised++;
      for (const r of body) {
        const [label, value] = [r[0]?.trim() || '', (r[1] || '').trim()];
        if (!label || !value) continue;
        if (/proprietor|promoter|partner(?!ship)|director/i.test(label)) {
          out.promoter = parseProprietor(value);
          continue;
        }
        const key = matchLabel(PROFILE_LABELS, label);
        if (key === 'incorp_date') {
          const iso = parseDate(value);
          if (iso) out.profile.incorp_date = iso;
          else warnings.push(`Could not read "${value}" as a date of commencement — left blank.`);
        } else if (key) out.profile[key] = value;
        else warnings.push(`Brief Profile row "${label}" not recognised — skipped.`);
      }
      continue;
    }

    // --- Key Financial Profile: ["Particulars (₹)", "FY 2022-23 (Audited)", …] ---
    if (/^particulars/i.test(h0) && head.slice(1).some((c) => parseFyHeader(c))) {
      recognised++;
      const cols = head.slice(1).map((c) => parseFyHeader(c)); // null where header isn't an FY
      const perFy = cols.map((fy) => (fy ? { ...fy } : null));
      for (const r of body) {
        const key = matchLabel(FIN_LABELS, r[0]?.trim() || '');
        if (!key) continue; // growth (derived) or unknown row
        r.slice(1).forEach((cell, i) => {
          if (!perFy[i]) return;
          const v = parseNum(cell);
          if (v != null) perFy[i][key] = v;
        });
      }
      // keep only FY columns that actually carry a figure
      out.financials = perFy.filter((f) => f && Object.keys(f).length > 2);
      continue;
    }

    // --- GST Turnover: ["Month","FY 2025-26 (₹)","FY 2026-27 (₹)"] ---
    if (/^month$/i.test(h0)) {
      recognised++;
      const fys = head.slice(1).map((c) => parseFyHeader(c)?.fy || null);
      for (const r of body) {
        const fiscal = MONTH_TO_FISCAL[(r[0] || '').trim().toLowerCase()];
        if (!fiscal) continue; // the Total row (derived) and anything unexpected
        r.slice(1).forEach((cell, i) => {
          if (!fys[i]) return;
          const v = parseNum(cell);
          if (v != null) out.gst.push({ fy: fys[i], fiscal_month: fiscal, amount: v });
        });
      }
      continue;
    }

    // --- Collateral: header contains "Property Details" ---
    if (head.some((c) => /property details/i.test(c))) {
      recognised++;
      for (const r of body) {
        if (blankRow(r) || isTotalRow(r)) continue;
        const details = (r[1] || '').trim();
        if (!details) continue;
        const { low, high } = parseCrRange(r[3] || '');
        out.collaterals.push({
          property_details: details, status: (r[2] || '').trim() || null,
          value_low: low, value_high: high,
        });
      }
      continue;
    }

    // --- Top 5 Buyers / Suppliers: header contains "Name of Buyer" / "Name of Supplier" ---
    const buyerCol = head.findIndex((c) => /name of buyer/i.test(c));
    const supplierCol = head.findIndex((c) => /name of supplier/i.test(c));
    if (buyerCol !== -1 || supplierCol !== -1) {
      recognised++;
      const nameCol = buyerCol !== -1 ? buyerCol : supplierCol;
      const list = buyerCol !== -1 ? out.buyers : out.suppliers;
      const as_on = buyerCol !== -1 ? buyersAsOn : suppliersAsOn;
      for (const r of body) {
        if (blankRow(r) || isTotalRow(r)) continue;
        const name = (r[nameCol] || '').trim();
        if (!name) continue;
        list.push({ name, outstanding: parseNum(r[nameCol + 1]), as_on }); // % of Top 5 is derived — ignored
      }
      continue;
    }

    // --- Loan Obligations: ["Bank","Type of Loan","Loan Amount (₹)",("Outstanding Amt",)"EMI (₹)",…] ---
    // Columns are matched by header text so templates with and without "Outstanding Amt" both parse.
    if (/^bank$/i.test(h0) && head.some((c) => /emi/i.test(c))) {
      recognised++;
      const col = (re) => head.findIndex((c) => re.test(c || ''));
      const cols = {
        loan_type: col(/type/i),
        amount: col(/loan\s*amount/i),
        outstanding_amount: col(/outstanding/i),
        emi: col(/emi/i),
        start_date: col(/start/i),
        collateral_value: col(/collateral/i),
      };
      const cell = (r, k) => (cols[k] === -1 ? undefined : r[cols[k]]);
      for (const r of body) {
        if (blankRow(r) || isTotalRow(r)) continue;
        const bank = (r[0] || '').trim();
        if (!bank) continue;
        out.loans.push({
          bank, loan_type: (cell(r, 'loan_type') || '').trim() || null,
          amount: parseNum(cell(r, 'amount')),
          outstanding_amount: parseNum(cell(r, 'outstanding_amount')),
          emi: parseNum(cell(r, 'emi')),
          start_date: parseDate(cell(r, 'start_date')) || ((cell(r, 'start_date') || '').trim() || null),
          collateral_value: parseNum(cell(r, 'collateral_value')),
        });
      }
      continue;
    }

    // --- Credit Bureau: ["Credit Bureau","Score",…] — one table per person in the
    //     template; the person's name sits on the line above the table. ---
    if (/credit bureau/i.test(h0)) {
      recognised++;
      const { person, report_date } = personAbove(tblStart);
      for (const r of body) {
        const canon = BUREAU_CANON.find(([re]) => re.test(r[0] || ''))?.[1];
        if (!canon) continue;
        const [score, lt, gt, remarks] = [r[1], r[2], r[3], r[4]].map((c) => (c || '').trim() || null);
        if (!score && !lt && !gt && !remarks) continue; // an empty template row
        out.bureaus.push({ person, bureau: canon, score, dpd_lt_90: lt, dpd_gt_90: gt, remarks, report_date });
      }
      continue;
    }

    warnings.push(`A table headed "${head.filter(Boolean).slice(0, 3).join(' / ').slice(0, 60)}" was not recognised — skipped.`);
  }

  if (!recognised) {
    throw new Error('No One Pager sections found — this does not look like the firm\'s One Pager template. Upload the Word (.docx) One Pager.');
  }
  return out;
}
