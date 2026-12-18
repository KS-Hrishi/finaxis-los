// One Pager → Word (.docx) export — the counterpart to onepagerimport.js.
// Builds a real Word file from stored data using the house zip.js (no new dependency):
// a .docx is just a ZIP of WordprocessingML parts. Every table uses the same header row
// the importer recognises, so a generated file round-trips cleanly through
// "Import from .docx". Derived figures (growth %, % of Top 5, totals) are computed here
// from stored data — same rule as the HTML document: nothing is ever estimated.
import { buildZip } from './zip.js';

const FISCAL_MONTHS = ['April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December', 'January', 'February', 'March'];
const BUREAUS = ['CIBIL', 'CRIF', 'Experian', 'Equifax'];

const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (v) => (v == null || v === '' ? '' : Number(v).toLocaleString('en-IN'));
const dmy = (iso) => { // ISO → dd/mm/yyyy, the format the firm's template (and our importer) uses
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || '');
};
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// ₹ text for the composed loan-requirement line (mirrors the client-side inr()).
export function inrText(n) {
  if (n == null) return '';
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(2)} L`;
  return `₹${Number(n).toLocaleString('en-IN')}`;
}

// ---------- WordprocessingML building blocks ----------
const run = (t, b) => `<w:r><w:rPr>${b ? '<w:b/>' : ''}</w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;

const para = (t, { b = false, size, align, before = 0, after = 120 } = {}) =>
  `<w:p><w:pPr><w:spacing w:before="${before}" w:after="${after}"/>${align ? `<w:jc w:val="${align}"/>` : ''}</w:pPr>` +
  (t === '' ? '' : `<w:r><w:rPr>${b ? '<w:b/>' : ''}${size ? `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>` : ''}</w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`) +
  '</w:p>';

// A cell; multi-line values (addresses, bureau remarks) become one paragraph per line.
const cell = (t, { b = false, align, width, shade = false } = {}) => {
  const lines = String(t ?? '').split('\n');
  const paras = lines.map((line) =>
    `<w:p><w:pPr><w:spacing w:after="0"/>${align ? `<w:jc w:val="${align}"/>` : ''}</w:pPr>${line === '' ? '' : run(line, b)}</w:p>`).join('');
  return `<w:tc><w:tcPr><w:tcW w:w="${width || 0}" w:type="${width ? 'dxa' : 'auto'}"/>` +
    `${shade ? '<w:shd w:val="clear" w:color="auto" w:fill="EFEFEF"/>' : ''}<w:vAlign w:val="center"/></w:tcPr>${paras}</w:tc>`;
};

// rows: array of arrays of either strings or {t, b, align} cell specs.
const table = (widths, rows) => {
  const borders = '<w:tblBorders>' +
    ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
      .map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="999999"/>`).join('') +
    '</w:tblBorders>';
  const grid = `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
  const trs = rows.map((r, ri) =>
    `<w:tr>${r.map((c, ci) => {
      const spec = typeof c === 'object' && c !== null ? c : { t: c };
      return cell(spec.t, { b: spec.b ?? ri === 0, align: spec.align, width: widths[ci], shade: ri === 0 });
    }).join('')}</w:tr>`).join('');
  return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/>${borders}` +
    '<w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>' +
    grid + trs + '</w:tbl>' + para('', { after: 60 });
};

const heading = (t) => para(t, { b: true, size: 22, before: 160, after: 80 });
const R = (t) => ({ t, align: 'right' });        // right-aligned number cell
const RB = (t) => ({ t, align: 'right', b: true }); // bold right (totals)
const B = (t) => ({ t, b: true });

// ---------- the document ----------
// data: { client, promoters, years (buildCma(finRows).years), gst, collaterals, parties,
//         loans, bureaus, loanReq (composed by the caller) }
export function buildOnePagerDocx(data) {
  const { client: cl, promoters = [], years = [], gst = [], collaterals = [], parties = [], loans = [], bureaus = [], loanReq = null } = data;
  const body = [];

  body.push(para(`One Pager — ${cl.name}`, { b: true, size: 30, align: 'center', after: 40 }));
  body.push(para('Prepared by FinAxis Wealth & Finance', { size: 18, align: 'center', after: 200 }));

  // --- 1. Brief Profile (importer: header ["Particulars","Details"]) ---
  const promoterLine = promoters
    .map((p) => `${p.name}${p.shareholding_pct != null ? ` (${p.shareholding_pct}% ownership)` : ''}${p.age != null ? `, aged ${p.age} years` : ''}`)
    .join('; ');
  const loanBanks = [...new Set(loans.map((l) => l.bank).filter(Boolean))];
  const bankers = [...new Set([cl.current_banker, ...loanBanks].filter(Boolean))].join(', ');
  body.push(heading('1. Brief Profile'));
  body.push(table([2800, 7400], [
    ['Particulars', 'Details'],
    [B('Name of the Borrower'), cl.name || ''],
    [B('Proprietor / Promoters'), promoterLine],
    [B('Constitution'), cl.constitution || ''],
    [B('Registered Address'), cl.address || ''],
    [B('Date of Commencement'), cl.incorp_date ? dmy(cl.incorp_date) : (cl.vintage_years ? `In business ${cl.vintage_years} years` : '')],
    [B('Nature of Business'), cl.business_nature || cl.industry || ''],
    [B('Existing Bankers'), bankers],
    [B('Bank Particulars'), cl.operating_account || ''],
    [B('Loan Requirement'), loanReq || ''],
  ]));

  // --- 2. Key Financial Profile (header "Particulars (₹)" + "FY … (Kind)" columns) ---
  body.push(heading('2. Key Financial Profile'));
  if (years.length) {
    const fyW = Math.floor((10200 - 2600) / years.length);
    const widths = [2600, ...years.map(() => fyW)];
    const rows = [['Particulars (₹)', ...years.map((y) => `FY ${y.fy} (${cap(y.kind)})`)]];
    const METRICS = [
      ['net_sales', 'Sales'],
      ['sales_growth_pct', 'Sales Growth (%)'], // derived — the importer skips this row
      // No PAT row (removed on request, Dec 2026): with tax left blank PAT is derived and
      // simply repeats NPBT, which misleads on a lender-facing brief. The importer still
      // reads a PAT row from older files, so re-importing those keeps working.
      ['pbt', 'Net Profit Before Tax'],
      ['depreciation', 'Depreciation'], ['interest', 'Interest'],
      ['capital', 'Capital'], // keep the label in step with FIN_LABELS in onepagerimport.js
      ['inventory', 'Stock'], ['receivables', 'Sundry Debtors'], ['creditors', 'Sundry Creditors'],
    ];
    for (const [key, label] of METRICS) {
      rows.push([B(label), ...years.map((y) => {
        const v = y[key];
        if (v == null) return R('');
        return R(key === 'sales_growth_pct' ? `${v}%` : num(v));
      })]);
    }
    body.push(table(widths, rows));
  } else {
    body.push(para('No yearly financials captured.', { size: 18 }));
  }

  // --- 3. GST Turnover (header "Month"; missing months print Nil, per the firm's template) ---
  body.push(heading('3. GST Turnover (GSTR-3B, month-wise)'));
  const gstFys = [...new Set(gst.map((g) => g.fy))].sort().slice(-2);
  if (gstFys.length) {
    const fyW = Math.floor((10200 - 2400) / gstFys.length);
    const rows = [['Month', ...gstFys.map((fy) => `FY ${fy} (₹)`)]];
    const amt = (fy, m) => gst.find((g) => g.fy === fy && g.fiscal_month === m)?.amount;
    FISCAL_MONTHS.forEach((m, i) => {
      rows.push([m, ...gstFys.map((fy) => { const v = amt(fy, i + 1); return R(v == null ? 'Nil' : num(v)); })]);
    });
    rows.push([B('Total'), ...gstFys.map((fy) =>
      RB(num(gst.filter((g) => g.fy === fy && g.amount != null).reduce((s, g) => s + Number(g.amount), 0))))]);
    body.push(table([2400, ...gstFys.map(() => fyW)], rows));
  } else {
    body.push(para('No month-wise GST turnover captured.', { size: 18 }));
  }

  // --- 4. Collateral (header contains "Property Details"; values in ₹ Cr like the firm template) ---
  body.push(heading('4. Collateral Details'));
  const crVal = (low, high) => {
    const c = (v) => (Number(v) / 1e7).toFixed(2);
    if (low == null && high == null) return '';
    if (low != null && high != null) return `${c(low)} – ${c(high)}`;
    return c(low ?? high);
  };
  {
    const rows = [['#', 'Property Details', 'Status', 'Market Value (₹ Cr)']];
    collaterals.forEach((x, i) => rows.push([R(String(i + 1)), x.property_details || '', x.status || '', R(crVal(x.value_low, x.value_high))]));
    if (collaterals.length) {
      const low = collaterals.reduce((s, x) => s + (Number(x.value_low) || 0), 0);
      const high = collaterals.reduce((s, x) => s + (Number(x.value_high ?? x.value_low) || 0), 0);
      rows.push(['', B('Total'), '', RB(high > low ? `${(low / 1e7).toFixed(2)} – ${(high / 1e7).toFixed(2)}` : (low / 1e7).toFixed(2))]);
    } else rows.push(['', '', '', '']);
    body.push(table([500, 5400, 1800, 2500], rows));
  }

  // --- 5/6. Top 5 Buyers & Suppliers (headers "Name of Buyer"/"Name of Supplier";
  //     "as on" goes in the heading text, where the importer looks for it) ---
  const partySection = (kind, idx, title, noun, outWord) => {
    const rows5 = [...parties.filter((p) => p.kind === kind)]
      .sort((a, b) => (Number(b.outstanding) || 0) - (Number(a.outstanding) || 0)).slice(0, 5);
    const total = rows5.reduce((s, p) => s + (Number(p.outstanding) || 0), 0);
    const asOn = rows5.map((p) => p.as_on).find(Boolean);
    body.push(heading(`${idx}. ${title}${asOn ? ` — ${outWord} outstanding as on ${dmy(asOn)}` : ''}`));
    const rows = [['#', `Name of ${noun}`, 'Outstanding (₹)', '% of Top 5']];
    rows5.forEach((p, i) => rows.push([
      R(String(i + 1)), p.name,
      R(num(p.outstanding)),
      R(total && p.outstanding != null ? `${((Number(p.outstanding) / total) * 100).toFixed(2)}%` : ''),
    ]));
    if (rows5.length) rows.push(['', B('Total'), RB(num(total)), RB('100.00%')]);
    else rows.push(['', '', '', '']);
    body.push(table([500, 5700, 2200, 1800], rows));
  };
  partySection('buyer', 5, 'Top 5 Buyers', 'Buyer', 'Debtors');
  partySection('supplier', 6, 'Top 5 Suppliers', 'Supplier', 'Creditors');

  // --- 7. Existing Loan Obligations (header starts with "Bank" + an EMI column) ---
  body.push(heading('7. Existing Loan Obligations'));
  {
    const rows = [['Bank', 'Type of Loan', 'Loan Amount (₹)', 'Outstanding Amt (₹)', 'EMI (₹)', 'Start Date', 'Collateral Value (₹)']];
    loans.forEach((l) => rows.push([
      l.bank || '', l.loan_type || '',
      R(num(l.amount)), R(num(l.outstanding_amount)), R(num(l.emi)),
      l.start_date ? dmy(l.start_date) : '', R(num(l.collateral_value)),
    ]));
    if (loans.length) {
      const t = (k) => loans.filter((l) => l[k] != null).reduce((s, l) => s + Number(l[k]), 0);
      rows.push([B('Total'), '', RB(num(t('amount'))), RB(num(t('outstanding_amount'))), RB(num(t('emi'))), '', RB(num(t('collateral_value')))]);
    } else rows.push(['', '', '', '', '', '', '']);
    body.push(table([1900, 1400, 1500, 1500, 1200, 1200, 1500], rows));
  }

  // --- 8. Credit Bureau — one table PER PERSON (promoter), the person's name on the line
  //     above each table, exactly like the firm's template (and what the importer reads
  //     back). Rows not linked to a person print first, directly under the section heading,
  //     so the importer sees no name line and keeps them unassigned. ---
  body.push(heading('8. Credit Bureau Details (CIBIL / CRIF / Experian / Equifax)'));
  {
    const bureauTable = (rows4) => {
      const rows = [['Credit Bureau', 'Score', 'DPD < 90 days', 'DPD > 90 days', 'Remarks']];
      const canon = BUREAUS.map((b) => rows4.find((r) => String(r.bureau).toLowerCase() === b.toLowerCase()) || { bureau: b });
      const extras = rows4.filter((r) => !BUREAUS.some((b) => b.toLowerCase() === String(r.bureau).toLowerCase()));
      for (const r of [...canon, ...extras]) {
        rows.push([B(r.bureau), R(r.score ?? ''), r.dpd_lt_90 ?? '', r.dpd_gt_90 ?? '', r.remarks ?? '']);
      }
      body.push(table([1700, 1000, 2300, 2300, 2900], rows));
    };
    // The two dates sit on their own line between the name and the table: report_date is
    // when the bureau was pulled (what the bank judges), created_at when staff keyed it in.
    // Keeping them off the name paragraph is what lets the importer still read the person.
    const datesLine = (rows) => {
      const pulled = rows.map((r) => r.report_date).find(Boolean);
      const keyed = rows.map((r) => r.created_at).filter(Boolean).sort()[0];
      const bits = [];
      if (pulled) bits.push(`Report as on ${dmy(pulled)}`);
      if (keyed) bits.push(`Recorded ${dmy(keyed)}`);
      if (bits.length) body.push(para(bits.join(' · '), { size: 16, before: 0, after: 40 }));
    };
    const promoterIds = new Set(promoters.map((p) => p.id));
    const unassigned = bureaus.filter((r) => r.promoter_id == null || !promoterIds.has(r.promoter_id));
    if (unassigned.length) { datesLine(unassigned); bureauTable(unassigned); }
    if (promoters.length) {
      for (const p of promoters) {
        const mine = bureaus.filter((r) => r.promoter_id === p.id);
        body.push(para(p.name, { b: true, before: 80, after: 40 }));
        datesLine(mine);
        bureauTable(mine);
      }
    } else if (!unassigned.length) bureauTable([]); // no promoters, no data: one blank template table
  }

  const documentXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    body.join('') +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
    '<w:pgMar w:top="850" w:right="850" w:bottom="850" w:left="850" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>' +
    '</w:body></w:document>';

  const stylesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:docDefaults><w:rPrDefault><w:rPr>' +
    '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="20"/><w:szCs w:val="20"/>' +
    '</w:rPr></w:rPrDefault></w:docDefaults></w:styles>';

  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '</Types>';

  const rels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>';

  const docRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '</Relationships>';

  const now = new Date();
  return buildZip([
    { name: '[Content_Types].xml', data: Buffer.from(contentTypes), date: now },
    { name: '_rels/.rels', data: Buffer.from(rels), date: now },
    { name: 'word/document.xml', data: Buffer.from(documentXml), date: now },
    { name: 'word/_rels/document.xml.rels', data: Buffer.from(docRels), date: now },
    { name: 'word/styles.xml', data: Buffer.from(stylesXml), date: now },
  ]);
}
