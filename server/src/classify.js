// Document-type classifier (Phase 1) — a pure, synchronous heuristic engine.
//
// Given the text of a document (from extract.js / OCR), the identifiers detected on it,
// and its filename, it guesses WHICH kind of financial/KYC document it is, so the intake
// flow can suggest the right checklist "folder". Everything here is a SUGGESTION for a
// human to confirm — nothing auto-files.
//
// No I/O, no dependencies → trivially unit-testable.

// Canonical document types. `label` is the standard folder name (aligned to the seed
// taxonomy in seed.js) used when a checklist row has to be auto-created. `tokens` are the
// substrings used to match an EXISTING per-case checklist row (tried in order).
export const TYPES = {
  GST_RETURNS:      { label: 'GST returns (12 months)',     tokens: ['gst return', 'gstr'] },
  GST_CERT:         { label: 'GST certificate',             tokens: ['gst certificate', 'gst registration', 'gst cert'] },
  ITR:              { label: 'ITR + computation (3 yrs)',   tokens: ['itr', 'income tax return', 'computation'] },
  AUDITED_FIN:      { label: 'Audited financials (3 yrs)',  tokens: ['audited financ', 'audited'] },
  PROVISIONAL_FIN:  { label: 'Provisional financials',      tokens: ['provisional'] },
  BANK_STMT:        { label: 'Bank statements (12 months)', tokens: ['bank statement', 'bank stmt'] },
  CMA:              { label: 'CMA data',                    tokens: ['cma'] },
  SANCTION_LETTER:  { label: 'Existing sanction letters',   tokens: ['sanction'] },
  CIBIL_CONSENT:    { label: 'CIBIL consent',               tokens: ['cibil'] },
  LOAN_APP:         { label: 'Loan application form',       tokens: ['loan application', 'application form'] },
  PAN:              { label: 'PAN',                         tokens: ['pan'] },
  AADHAAR:          { label: 'Aadhaar',                     tokens: ['aadhaar', 'individual kyc', 'promoter kyc'] },
  COI:              { label: 'Certificate of incorporation',tokens: ['incorporation', 'certificate of incorp'] },
  MOA_AOA:          { label: 'MOA & AOA',                   tokens: ['moa', 'aoa', 'memorandum', 'articles of assoc'] },
  BOARD_RESOLUTION: { label: 'Board resolution',            tokens: ['board resolution', 'resolution to borrow'] },
  ROC_FILING:       { label: 'ROC filings',                 tokens: ['roc filing', 'roc', 'mca filing', 'mca'] },
  PARTNERSHIP_DEED: { label: 'Registered partnership deed', tokens: ['partnership deed', 'partnership'] },
  LLP_AGREEMENT:    { label: 'LLP agreement',               tokens: ['llp agreement', 'llp'] },
  UDYAM:            { label: 'Udyam / Trade license',       tokens: ['udyam', 'trade license', 'msme'] },
  ENTITY_KYC:       { label: 'Entity KYC',                  tokens: ['entity kyc', 'company kyc', 'firm pan'] },
  PROMOTER_KYC:     { label: 'Promoter KYC',                tokens: ['promoter kyc', 'partner kyc', 'director kyc', 'individual kyc'] },
};

export const UNCLASSIFIED = 'UNCLASSIFIED';
export const UNCLASSIFIED_LABEL = 'Needs review / Unclassified';

// ---- scoring rules: one entry per type ----
// kw: [regex, weight] keyword hits in the text (the dominant signal)
// id: [field, weight] a detected identifier is present (a confirmer, often ambiguous alone)
// fn: [regex, weight] filename hint
// not: [regex, weight] negative signal (subtracts) — disambiguates close cousins
const RULES = {
  GST_RETURNS: {
    kw: [[/GSTR[-\s]?3B/i, 6], [/GSTR[-\s]?1\b/i, 6], [/GSTR[-\s]?9C?\b/i, 5], [/outward suppl/i, 3], [/return period/i, 3], [/tax period/i, 2], [/summary of outward/i, 3]],
    id: [['gstin', 2]], not: [[/registration certificate|REG[-\s]?06/i, 3]], fn: [[/gstr|gst.?return/i, 3]],
  },
  GST_CERT: {
    kw: [[/form\s*gst\s*reg[-\s]?06/i, 7], [/goods and services tax identification/i, 4], [/registration certificate/i, 2], [/certificate of registration/i, 2]],
    id: [['gstin', 2]], not: [[/GSTR/i, 4]],
  },
  ITR: {
    kw: [[/ITR[-\s]?V/i, 7], [/indian income tax return/i, 5], [/acknowledgement number/i, 4], [/assessment year/i, 2], [/computation of (total )?income/i, 5], [/form\s*ITR[-\s]?\d/i, 5], [/gross total income/i, 2], [/form 26as/i, 4], [/annual information statement|\bAIS\b/i, 3], [/return of income/i, 3]],
    fn: [[/itr|comput|26as/i, 3]],
  },
  AUDITED_FIN: {
    kw: [[/balance sheet/i, 3], [/profit and loss/i, 3], [/statement of profit/i, 3], [/auditor'?s report/i, 5], [/independent auditor/i, 5], [/\bCARO\b/i, 4], [/notes to (the )?(financial )?accounts/i, 3], [/\bUDIN\b/i, 3], [/cash flow statement/i, 2]],
    not: [[/provisional|estimated|projected/i, 4]],
  },
  PROVISIONAL_FIN: {
    kw: [[/provisional (balance sheet|financ|profit)/i, 6], [/\bprovisional\b/i, 3], [/estimated financ/i, 3]],
    fn: [[/provisional|provl/i, 3]],
  },
  BANK_STMT: {
    kw: [[/statement of account/i, 5], [/account statement/i, 5], [/closing balance/i, 3], [/\bIFSC\b/i, 3], [/value date/i, 3], [/withdrawal.*deposit|debit.*credit.*balance/i, 3], [/transaction (date|details)/i, 2], [/(account|a\/c)\s*(no|number)/i, 2]],
    not: [[/balance sheet|profit and loss|\bGSTR\b|sanction letter/i, 3]],
    fn: [[/bank|stmt|statement|passbook/i, 3]],
  },
  CMA: {
    kw: [[/\bCMA\b/i, 4], [/credit monitoring arrangement/i, 6], [/maximum permissible bank finance/i, 6], [/\bMPBF\b/i, 5], [/assessment of working capital/i, 4], [/form\s*(II|III|IV|V|VI)\b/i, 2]],
    fn: [[/cma/i, 3]],
  },
  SANCTION_LETTER: {
    kw: [[/sanction letter/i, 6], [/letter of sanction/i, 6], [/sanctioned (limit|amount|facilit)/i, 5], [/we are pleased to sanction/i, 6], [/terms and conditions.*facilit/i, 3], [/rate of interest/i, 2]],
    fn: [[/sanction/i, 3]],
  },
  CIBIL_CONSENT: {
    kw: [[/\bCIBIL\b/i, 4], [/credit information (company|report|bureau)/i, 4], [/consent/i, 2], [/authorise.*(cibil|credit bureau)/i, 5]],
    fn: [[/cibil|consent/i, 3]],
  },
  LOAN_APP: {
    kw: [[/loan application (form)?/i, 6], [/application for (credit|loan|working capital)/i, 5], [/applicant details/i, 3]],
    fn: [[/loan.?app|application/i, 3]],
  },
  PAN: {
    kw: [[/permanent account number/i, 5], [/income tax department/i, 3], [/\bgovt\.? of india\b.*income tax/i, 3]],
    id: [['pan', 2]], not: [[/GSTIN|GSTR|balance sheet|income tax return|\bITR\b|26as|annual tax statement|form 16/i, 3]], fn: [[/pan(?!el)/i, 2]],
  },
  AADHAAR: {
    kw: [[/aadhaar/i, 6], [/unique identification/i, 5], [/\bUIDAI\b/i, 5], [/enrol(l)?ment (no|id)/i, 3]],
    id: [['aadhaar', 4]], fn: [[/aadhaar|aadhar|uid/i, 3]],
  },
  COI: {
    kw: [[/certificate of incorporation/i, 7], [/corporate identity number/i, 4], [/incorporated on/i, 3], [/is incorporated under/i, 4], [/registrar of companies/i, 2]],
    id: [['cin', 2]], not: [[/memorandum|articles of assoc/i, 2]], fn: [[/incorp|coi/i, 3]],
  },
  MOA_AOA: {
    kw: [[/memorandum of association/i, 6], [/articles of association/i, 6], [/\bMOA\b/i, 3], [/\bAOA\b/i, 3], [/the objects for which the company/i, 4]],
    id: [['cin', 1]], fn: [[/moa|aoa|memorand/i, 3]],
  },
  BOARD_RESOLUTION: {
    kw: [[/certified true copy/i, 4], [/resolved that/i, 5], [/board of directors/i, 3], [/resolution (passed|to borrow)/i, 5], [/authorised to (borrow|avail)/i, 5], [/extract of (the )?minutes/i, 4]],
    fn: [[/board|resolution/i, 3]],
  },
  ROC_FILING: {
    kw: [[/\bAOC[-\s]?4\b/i, 6], [/\bMGT[-\s]?7\b/i, 6], [/\bform\s*(8|11)\b/i, 4], [/registrar of companies/i, 3], [/ministry of corporate affairs/i, 3], [/annual return/i, 2]],
    fn: [[/aoc|mgt|roc|mca/i, 3]],
  },
  PARTNERSHIP_DEED: {
    kw: [[/partnership deed/i, 7], [/deed of partnership/i, 7], [/partners? hereto/i, 4], [/profit sharing ratio/i, 3]],
    fn: [[/partnership|deed/i, 3]],
  },
  LLP_AGREEMENT: {
    kw: [[/LLP agreement/i, 7], [/limited liability partnership agreement/i, 7], [/designated partner/i, 3]],
    fn: [[/llp/i, 3]],
  },
  UDYAM: {
    kw: [[/udyam registration/i, 6], [/\budyam\b/i, 4], [/micro,? small/i, 2], [/\bMSME\b/i, 2], [/shop (and|&) establishment/i, 4], [/trade licen[cs]e/i, 4]],
    id: [['udyam', 4]], fn: [[/udyam|msme|trade.?lic/i, 3]],
  },
  ENTITY_KYC: {
    kw: [[/know your customer/i, 3], [/\bKYC\b/i, 2], [/constitution of (the )?(business|entity)/i, 2]],
    fn: [[/entity.?kyc|company.?kyc|firm.?kyc/i, 4]],
  },
  PROMOTER_KYC: {
    kw: [[/promoter/i, 2], [/director/i, 1]],
    fn: [[/promoter.?kyc|partner.?kyc|director.?kyc|individual.?kyc/i, 4]],
  },
};

const CONF_FULL = 8;   // raw score that maps to confidence 1.0
const MIN_SCORE = 3;   // below this, it's Unclassified
const band = (c) => (c >= 0.62 ? 'high' : c >= 0.34 ? 'medium' : 'low');

// text/identifiers/filename in → best-guess document type out.
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function classify({ text = '', fields = {}, filename = '' } = {}) {
  const t = text || '';
  const head = t.slice(0, 800);                 // the title / header region (first ~page)
  const fn = (filename || '').toLowerCase();    // may include the uploaded folder path
  const scores = [];
  for (const [type, rule] of Object.entries(RULES)) {
    let s = 0; const sig = [];
    // keyword hits, with a bonus when the keyword appears in the title/header (not buried deep)
    for (const [re, w] of rule.kw || []) if (re.test(t)) { s += w; if (re.test(head)) s += 2; sig.push(re.source.slice(0, 40)); }
    for (const [id, w] of rule.id || []) if (fields[id]) { s += w; sig.push(`id:${id}`); }
    for (const [re, w] of rule.fn || []) if (re.test(fn)) { s += w; sig.push(`fn:${re.source.slice(0, 24)}`); }
    // strong signal: the filename / folder path literally names this type (e.g. "Bank Statements/…")
    for (const tok of TYPES[type]?.tokens || []) {
      if (new RegExp('\\b' + esc(tok)).test(fn)) { s += 5; sig.push(`path:${tok}`); break; }
    }
    for (const [re, w] of rule.not || []) if (re.test(t)) { s -= w; }
    if (s > 0) scores.push({ type, score: s, signals: sig });
  }
  scores.sort((a, b) => b.score - a.score);
  const top = scores[0];
  if (!top || top.score < MIN_SCORE) {
    return { type: UNCLASSIFIED, label: UNCLASSIFIED_LABEL, confidence: 0, band: 'low', signals: top ? top.signals : [], runners: scores.slice(0, 3) };
  }
  const confidence = Math.min(1, top.score / CONF_FULL);
  return {
    type: top.type,
    label: TYPES[top.type].label,
    confidence: Math.round(confidence * 100) / 100,
    band: band(confidence),
    signals: top.signals,
    runners: scores.slice(1, 3).map((r) => ({ type: r.type, label: TYPES[r.type]?.label, score: r.score })),
  };
}

// Normalise a checklist label for fuzzy comparison: lowercase, drop parentheticals/punctuation.
const norm = (s) => (s || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

// Map a classified type to one of THIS case's existing checklist rows, or propose a new one.
// Returns { doc_type, existing }. caseDocTypes = the case's current `documents.doc_type` strings.
export function mapToChecklist(type, caseDocTypes = []) {
  if (type === UNCLASSIFIED || !TYPES[type]) {
    const found = caseDocTypes.find((d) => /unclass*|needs review|unsorted|other/i.test(norm(d)));
    return { doc_type: found || UNCLASSIFIED_LABEL, existing: !!found };
  }
  const normed = caseDocTypes.map((d) => ({ raw: d, n: norm(d) }));
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const token of TYPES[type].tokens) {
    // match the token at a WORD START (prefix) so "pan" doesn't match "comPANy"
    const re = new RegExp('\\b' + esc(token));
    const hit = normed.find((d) => re.test(d.n));
    if (hit) return { doc_type: hit.raw, existing: true };
  }
  return { doc_type: TYPES[type].label, existing: false };   // auto-create this row on confirm
}
