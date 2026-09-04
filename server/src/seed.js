import { db, initSchema } from './db.js';
import { STAGES, stageBySeq, STAGE_SUBTASKS } from './stages.js';
import { hashPassword } from './auth.js';

const DEMO_PASSWORD = 'finaxis@123';
const demoHash = hashPassword(DEMO_PASSWORD);

initSchema();

// ---- reset ----
for (const t of ['tasks', 'queries', 'documents', 'stage_history', 'cases', 'promoters', 'clients', 'stages', 'users']) {
  db.exec(`DELETE FROM ${t};`);
}

const now = new Date();
const iso = (d) => new Date(d).toISOString();
const hoursAgo = (h) => new Date(now.getTime() - h * 3600 * 1000);
const daysAgo = (d) => new Date(now.getTime() - d * 24 * 3600 * 1000);

// ---- stages reference ----
const insStage = db.prepare(
  'INSERT INTO stages (seq,name,phase,owner_role,sla_hours,wait,approval) VALUES (?,?,?,?,?,?,?)'
);
for (const s of STAGES) insStage.run(s.seq, s.name, s.phase, s.ownerRole, s.slaHours, s.wait, s.approval ? 1 : 0);

// ---- users ----
const users = [
  ['Rajesh Menon', 'CEO', 'Management', 'ceo@finaxis.co.in'],
  ['Anita Desai', 'BusinessHead', 'Management', 'anita@finaxis.co.in'],
  ['Vikram Rao', 'SalesHead', 'Sales', 'vikram@finaxis.co.in'],
  ['Suresh Iyer', 'CreditHead', 'Credit', 'suresh@finaxis.co.in'],
  ['Priya Nair', 'CreditManager', 'Credit', 'priya@finaxis.co.in'],
  ['Sunil Kumar', 'RM', 'Sales', 'sunil@finaxis.co.in'],
  ['Ria Shah', 'RM', 'Sales', 'ria@finaxis.co.in'],
  ['Amit Verma', 'RM', 'Sales', 'amit@finaxis.co.in'],
  ['Neha Gupta', 'RM', 'Sales', 'neha@finaxis.co.in'],
  ['Deepak Joshi', 'CA', 'Underwriting', 'deepak@finaxis.co.in'],
  ['Kavita Reddy', 'CA', 'Underwriting', 'kavita@finaxis.co.in'],
  ['Manish Agarwal', 'CA', 'Underwriting', 'manish@finaxis.co.in'],
  ['Pooja Singh', 'CreditAnalyst', 'Credit', 'pooja@finaxis.co.in'],
  ['Rahul Mehta', 'Ops', 'Operations', 'rahul@finaxis.co.in'],
  ['Arjun Kapoor', 'Legal', 'Operations', 'arjun@finaxis.co.in'],
  ['Sneha Pillai', 'RelationshipManager', 'Relationship', 'sneha@finaxis.co.in'],
];
const insUser = db.prepare('INSERT INTO users (name,role,department,email,password_hash,active) VALUES (?,?,?,?,?,1)');
const userId = {};
for (const [name, role, dept, email] of users) {
  const info = insUser.run(name, role, dept, email, demoHash);
  userId[name] = Number(info.lastInsertRowid);
}
const RMs = ['Sunil Kumar', 'Ria Shah', 'Amit Verma', 'Neha Gupta'];
const CAs = ['Deepak Joshi', 'Kavita Reddy', 'Manish Agarwal'];

// ---- document checklists by constitution ----
const COMMON_DOCS = [
  'Loan application form', 'Entity KYC', 'Promoter KYC', 'Audited financials (3 yrs)',
  'ITR + computation (3 yrs)', 'GST returns (12 months)', 'Bank statements (12 months)',
  'Existing sanction letters', 'Provisional financials', 'CMA data', 'CIBIL consent',
];
const CONSTITUTION_DOCS = {
  Proprietorship: ['Proprietor PAN & Aadhaar', 'Udyam / Trade license', 'GST certificate'],
  Partnership: ['Registered partnership deed', 'Firm PAN', 'Partner KYC (all)', 'Authority letter'],
  LLP: ['LLP agreement', 'Certificate of incorporation', 'LLP PAN', 'MCA filings (Form 8 & 11)'],
  'Pvt Ltd': ['Certificate of incorporation', 'MOA & AOA', 'Board resolution to borrow', 'ROC filings (AOC-4, MGT-7)'],
  Ltd: ['Certificate of incorporation', 'MOA & AOA', 'Board resolution', 'Annual report', 'Credit rating rationale'],
};

// ---- client + case specs ----
// stageSeq drives where the case sits; enteredHoursAgo controls the SLA light.
const specs = [
  { name: 'Shivam Textiles', cons: 'Pvt Ltd', ind: 'Textiles', vint: 12, to: 480000000, ebitdaM: 11, nw: 120000000, cibil: 6, pcibil: 762, gst: 'Regular', itr: 'Filed', product: 'CC', amt: 60000000, urg: 'Priority', stage: 10, hago: 110, rm: 'Sunil Kumar', ca: 'Deepak Joshi', bank: 'SBI' },
  { name: 'ABC Traders', cons: 'Proprietorship', ind: 'Trading', vint: 6, to: 90000000, ebitdaM: 7, nw: 15000000, cibil: 5, pcibil: 731, gst: 'Regular', itr: 'Filed', product: 'OD', amt: 12000000, urg: 'Standard', stage: 6, hago: 120, rm: 'Sunil Kumar', ca: 'Kavita Reddy', bank: '' },
  { name: 'XYZ Steel Industries', cons: 'Pvt Ltd', ind: 'Steel & Metals', vint: 15, to: 720000000, ebitdaM: 13, nw: 210000000, cibil: 3, pcibil: 788, gst: 'Regular', itr: 'Filed', product: 'CC', amt: 90000000, urg: 'Priority', stage: 18, hago: 6, rm: 'Ria Shah', ca: 'Manish Agarwal', bank: 'HDFC' },
  { name: 'PQR Foods', cons: 'Partnership', ind: 'Food Processing', vint: 9, to: 210000000, ebitdaM: 9, nw: 42000000, cibil: 5, pcibil: 704, gst: 'Regular', itr: 'Filed', product: 'CC', amt: 25000000, urg: 'Critical', stage: 27, hago: 200, rm: 'Ria Shah', ca: 'Deepak Joshi', bank: 'Bank of Baroda' },
  { name: 'LMN Auto Components', cons: 'Pvt Ltd', ind: 'Auto Ancillary', vint: 18, to: 560000000, ebitdaM: 12, nw: 175000000, cibil: 4, pcibil: 771, gst: 'Regular', itr: 'Filed', product: 'CC', amt: 70000000, urg: 'Standard', stage: 15, hago: 30, rm: 'Amit Verma', ca: 'Kavita Reddy', bank: '' },
  { name: 'Sunrise Pharma', cons: 'Pvt Ltd', ind: 'Pharmaceuticals', vint: 11, to: 340000000, ebitdaM: 16, nw: 130000000, cibil: 3, pcibil: 795, gst: 'Regular', itr: 'Filed', product: 'CC', amt: 45000000, urg: 'Priority', stage: 22, hago: 10, rm: 'Neha Gupta', ca: 'Manish Agarwal', bank: 'ICICI' },
  { name: 'Gupta Electricals', cons: 'Proprietorship', ind: 'Electrical Goods', vint: 4, to: 65000000, ebitdaM: 8, nw: 9000000, cibil: 6, pcibil: 688, gst: 'Regular', itr: 'Filed', product: 'OD', amt: 8000000, urg: 'Standard', stage: 5, hago: 12, rm: 'Amit Verma', ca: 'Kavita Reddy', bank: '' },
  { name: 'Metro Logistics', cons: 'LLP', ind: 'Logistics', vint: 8, to: 180000000, ebitdaM: 10, nw: 38000000, cibil: 5, pcibil: 742, gst: 'Regular', itr: 'Filed', product: 'CC', amt: 30000000, urg: 'Standard', stage: 30, hago: 20, rm: 'Sunil Kumar', ca: 'Deepak Joshi', bank: 'Axis' },
  { name: 'Green Agro Exports', cons: 'Partnership', ind: 'Agri Exports', vint: 14, to: 410000000, ebitdaM: 11, nw: 88000000, cibil: 4, pcibil: 758, gst: 'Regular', itr: 'Filed', product: 'CC', amt: 55000000, urg: 'Priority', stage: 21, hago: 30, rm: 'Neha Gupta', ca: 'Manish Agarwal', bank: 'SBI' },
  { name: 'Royal Garments', cons: 'Pvt Ltd', ind: 'Apparel', vint: 7, to: 150000000, ebitdaM: 9, nw: 34000000, cibil: 6, pcibil: 715, gst: 'Regular', itr: 'Filed', product: 'CC', amt: 20000000, urg: 'Standard', stage: 8, hago: 8, rm: 'Ria Shah', ca: 'Kavita Reddy', bank: '' },
  { name: 'Deccan Ceramics', cons: 'Pvt Ltd', ind: 'Ceramics', vint: 20, to: 620000000, ebitdaM: 14, nw: 240000000, cibil: 3, pcibil: 802, gst: 'Regular', itr: 'Filed', product: 'CC', amt: 80000000, urg: 'Standard', stage: 34, hago: 5, rm: 'Amit Verma', ca: 'Deepak Joshi', bank: 'HDFC' },
  { name: 'Nova Plastics', cons: 'Proprietorship', ind: 'Plastics', vint: 5, to: 72000000, ebitdaM: 7, nw: 12000000, cibil: 7, pcibil: 672, gst: 'Composition', itr: 'Pending', product: 'OD', amt: 9000000, urg: 'Standard', stage: 5, hago: 20, rm: 'Sunil Kumar', ca: 'Kavita Reddy', bank: '', reject: true },
  { name: 'Sterling Hardware', cons: 'Partnership', ind: 'Hardware', vint: 10, to: 130000000, ebitdaM: 8, nw: 28000000, cibil: 5, pcibil: 728, gst: 'Regular', itr: 'Filed', product: 'CC', amt: 18000000, urg: 'Priority', stage: 12, hago: 96, rm: 'Neha Gupta', ca: 'Manish Agarwal', bank: '' },
  { name: 'Apex Engineering', cons: 'Pvt Ltd', ind: 'Engineering', vint: 16, to: 490000000, ebitdaM: 12, nw: 160000000, cibil: 4, pcibil: 766, gst: 'Regular', itr: 'Filed', product: 'CC', amt: 65000000, urg: 'Priority', stage: 26, hago: 60, rm: 'Amit Verma', ca: 'Deepak Joshi', bank: 'ICICI' },
  { name: 'Coastal Seafoods', cons: 'LLP', ind: 'Seafood Exports', vint: 9, to: 260000000, ebitdaM: 10, nw: 55000000, cibil: 5, pcibil: 749, gst: 'Regular', itr: 'Filed', product: 'CC', amt: 35000000, urg: 'Priority', stage: 24, hago: 40, rm: 'Ria Shah', ca: 'Kavita Reddy', bank: 'Bank of Baroda' },
  { name: 'Vardhman Spinning', cons: 'Ltd', ind: 'Textiles', vint: 22, to: 980000000, ebitdaM: 13, nw: 380000000, cibil: 2, pcibil: 815, gst: 'Regular', itr: 'Filed', product: 'CC', amt: 120000000, urg: 'Standard', stage: 36, hago: 30, rm: 'Sunil Kumar', ca: 'Manish Agarwal', bank: 'SBI', disbursed: true },
  { name: 'Bright Packaging', cons: 'Pvt Ltd', ind: 'Packaging', vint: 8, to: 190000000, ebitdaM: 10, nw: 44000000, cibil: 5, pcibil: 737, gst: 'Regular', itr: 'Filed', product: 'CC', amt: 28000000, urg: 'Standard', stage: 2, hago: 2, rm: 'Neha Gupta', ca: 'Deepak Joshi', bank: '' },
  { name: 'Orient Chemicals', cons: 'Pvt Ltd', ind: 'Chemicals', vint: 13, to: 450000000, ebitdaM: 15, nw: 150000000, cibil: 3, pcibil: 781, gst: 'Regular', itr: 'Filed', product: 'CC', amt: 60000000, urg: 'Priority', stage: 17, hago: 5, rm: 'Amit Verma', ca: 'Kavita Reddy', bank: '' },
  { name: 'Hind Timbers', cons: 'Proprietorship', ind: 'Timber Trading', vint: 6, to: 85000000, ebitdaM: 7, nw: 14000000, cibil: 6, pcibil: 709, gst: 'Regular', itr: 'Filed', product: 'OD', amt: 10000000, urg: 'Standard', stage: 7, hago: 90, rm: 'Sunil Kumar', ca: 'Manish Agarwal', bank: '' },
  { name: 'Zenith Infratech', cons: 'Pvt Ltd', ind: 'Infrastructure', vint: 10, to: 380000000, ebitdaM: 11, nw: 95000000, cibil: 4, pcibil: 753, gst: 'Regular', itr: 'Filed', product: 'CC', amt: 50000000, urg: 'Critical', stage: 22, hago: 30, rm: 'Ria Shah', ca: 'Deepak Joshi', bank: 'Axis' },
  { name: 'Sagar Marine', cons: 'Partnership', ind: 'Shipping', vint: 12, to: 300000000, ebitdaM: 12, nw: 70000000, cibil: 4, pcibil: 760, gst: 'Regular', itr: 'Filed', product: 'CC', amt: 40000000, urg: 'Standard', stage: 39, hago: 48, rm: 'Sneha Pillai', ca: 'Kavita Reddy', bank: 'ICICI', disbursed: true },
  { name: 'Krishna Dairy', cons: 'LLP', ind: 'Dairy', vint: 9, to: 220000000, ebitdaM: 9, nw: 46000000, cibil: 5, pcibil: 744, gst: 'Regular', itr: 'Filed', product: 'CC', amt: 32000000, urg: 'Standard', stage: 14, hago: 10, rm: 'Neha Gupta', ca: 'Manish Agarwal', bank: '' },
  { name: 'Elite Furnishings', cons: 'Pvt Ltd', ind: 'Furniture', vint: 7, to: 140000000, ebitdaM: 8, nw: 30000000, cibil: 6, pcibil: 718, gst: 'Regular', itr: 'Filed', product: 'CC', amt: 22000000, urg: 'Standard', stage: 3, hago: 6, rm: 'Amit Verma', ca: 'Deepak Joshi', bank: '' },
  { name: 'Prime Cables', cons: 'Pvt Ltd', ind: 'Cables & Wires', vint: 14, to: 520000000, ebitdaM: 12, nw: 170000000, cibil: 3, pcibil: 776, gst: 'Regular', itr: 'Filed', product: 'CC', amt: 72000000, urg: 'Priority', stage: 31, hago: 26, rm: 'Sunil Kumar', ca: 'Kavita Reddy', bank: 'HDFC' },
  { name: 'Sunshine Solar', cons: 'Pvt Ltd', ind: 'Renewable Energy', vint: 6, to: 160000000, ebitdaM: 14, nw: 40000000, cibil: 5, pcibil: 739, gst: 'Regular', itr: 'Filed', product: 'CC', amt: 38000000, urg: 'Priority', stage: 9, hago: 4, rm: 'Ria Shah', ca: 'Manish Agarwal', bank: '' },
];

// ---- inserts ----
const insClient = db.prepare(`INSERT INTO clients
  (name,constitution,industry,incorp_date,vintage_years,pan,gstin,udyam,address,contact_person,email,mobile,
   turnover,ebitda,ebitda_margin,net_worth,current_ratio,tol_tnw,dscr,wc_gap,mpbf,drawing_power,
   gst_status,itr_status,credit_rating,commercial_cibil,promoter_cibil,banking_vintage,existing_cc_od,cc_od_utilization,
   current_banker,existing_exposure,security_available,collateral_details,created_at)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?, ?,?,?,?,?,?,?,?,?,?, ?,?,?,?,?,?,?,?, ?,?,?,?,?)`);

const insPromoter = db.prepare('INSERT INTO promoters (client_id,name,pan,din,shareholding_pct,net_worth,cibil,guarantor) VALUES (?,?,?,?,?,?,?,?)');
const insCase = db.prepare(`INSERT INTO cases
  (code,client_id,product,amount_sought,fund_based,non_fund_based,purpose,urgency,source,rm_id,ca_id,credit_mgr_id,bank,
   current_stage_seq,stage_entered_at,sla_due,approval_pending,risk_grade,sanctioned_amount,sanction_date,
   disbursed_amount,disbursed_date,fee_status,outcome,next_action,remarks,created_at,closed_at)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, ?,?,?,?,?,?,?, ?,?,?,?,?,?,?,?)`);
const insHist = db.prepare('INSERT INTO stage_history (case_id,from_seq,to_seq,moved_by,note,sla_met,created_at) VALUES (?,?,?,?,?,?,?)');
const insDoc = db.prepare('INSERT INTO documents (case_id,doc_type,mandatory,status,received_at) VALUES (?,?,?,?,?)');
const insQuery = db.prepare(`INSERT INTO queries (code,case_id,type,category,description,raised_by,responsible_id,priority,expected_resolution,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
const insTask = db.prepare('INSERT INTO tasks (case_id,stage_seq,title,owner_id,done,created_at) VALUES (?,?,?,?,?,?)');

const purposes = { CC: 'Working capital gap funding', OD: 'Overdraft for cash flow', WCDL: 'Working capital demand loan', LC: 'Letter of credit', BG: 'Bank guarantee' };
const risk = (c) => (c <= 3 ? 'Low' : c <= 5 ? 'Moderate' : 'High');
let caseCounter = 1;

for (let i = 0; i < specs.length; i++) {
  const s = specs[i];
  const ebitda = Math.round((s.to * s.ebitdaM) / 100);
  const clientInfo = insClient.run(
    s.name, s.cons, s.ind, iso(daysAgo(s.vint * 365)), s.vint,
    `AABC${1000 + i}Q`, `27AABC${1000 + i}Q1Z5`, `UDYAM-MH-03-${100000 + i}`,
    `${['Mumbai', 'Pune', 'Ahmedabad', 'Surat', 'Nagpur'][i % 5]}, India`,
    s.name.split(' ')[0] + ' (Promoter)', s.name.toLowerCase().replace(/[^a-z]/g, '') + '@example.com',
    `98${(20000000 + i * 137).toString().slice(0, 8)}`,
    s.to, ebitda, s.ebitdaM, s.nw,
    +(1.1 + (i % 5) * 0.12).toFixed(2), +(2.2 + (i % 6) * 0.35).toFixed(2), +(1.4 + (i % 4) * 0.25).toFixed(2),
    Math.round(s.to * 0.18), Math.round(s.to * 0.15), Math.round(s.to * 0.13),
    s.gst, s.itr, s.cibil <= 3 ? 'CRISIL BBB+' : s.cibil <= 5 ? 'CRISIL BB' : 'Unrated',
    `CMR-${s.cibil}`, s.pcibil, s.vint - 1, Math.round(s.amt * 0.7), 60 + (i % 30),
    s.bank || ['SBI', 'HDFC', 'ICICI', 'Axis'][i % 4], Math.round(s.amt * 0.5),
    ['Stock', 'Book Debts', 'Property'].slice(0, 2 + (i % 2)).join(', '),
    `${['Commercial', 'Residential', 'Industrial'][i % 3]} property, market value ₹${(s.amt / 10000000 * 1.3).toFixed(1)}Cr`,
    iso(daysAgo(s.vint * 365))
  );
  const clientId = Number(clientInfo.lastInsertRowid);

  insPromoter.run(clientId, s.name.split(' ')[0] + ' Kumar', `ABCPK${2000 + i}L`, s.cons.includes('Ltd') ? `0${7000000 + i}` : null, s.cons.includes('Ltd') ? 60 : 100, Math.round(s.nw * 0.6), s.pcibil, 1);
  if (s.cons.includes('Ltd') || s.cons === 'LLP' || s.cons === 'Partnership') {
    insPromoter.run(clientId, s.name.split(' ')[0] + ' Sharma', `ABCPS${3000 + i}M`, s.cons.includes('Ltd') ? `0${7100000 + i}` : null, s.cons.includes('Ltd') ? 40 : 0, Math.round(s.nw * 0.3), s.pcibil - 20, 1);
  }

  const stage = stageBySeq[s.stage];
  const enteredAt = hoursAgo(s.hago);
  // waits pause the SLA clock -> no active due date pressure
  const slaDue = stage.wait === 'none' ? new Date(enteredAt.getTime() + stage.slaHours * 3600 * 1000) : null;
  const createdAt = daysAgo(5 + s.stage * 1.2 + (i % 6));
  const rmId = userId[s.rm];
  const caId = userId[s.ca];

  let outcome = null, closedAt = null, sanctionedAmount = null, sanctionDate = null, disbursedAmount = null, disbursedDate = null, feeStatus = 'Pending';
  if (s.disbursed) { outcome = 'disbursed'; sanctionedAmount = Math.round(s.amt * 0.95); sanctionDate = iso(daysAgo(20)); disbursedAmount = sanctionedAmount; disbursedDate = iso(daysAgo(s.stage >= 39 ? 15 : 3)); feeStatus = 'Realized'; if (s.stage >= 37) closedAt = iso(daysAgo(2)); }
  if (s.reject) { outcome = 'rejected'; closedAt = iso(daysAgo(1)); feeStatus = 'Waived'; }

  const code = `WC-2026-${String(caseCounter++).padStart(4, '0')}`;
  const caseInfo = insCase.run(
    code, clientId, s.product, s.amt, Math.round(s.amt * 0.85), Math.round(s.amt * 0.15),
    purposes[s.product], s.urg, ['Referral', 'Digital', 'DSA', 'Walk-in'][i % 4],
    rmId, caId, userId['Priya Nair'], s.bank || null,
    s.stage, iso(enteredAt), slaDue ? iso(slaDue) : null,
    stage.approval && !outcome ? 1 : 0, risk(s.cibil),
    sanctionedAmount, sanctionDate, disbursedAmount, disbursedDate, feeStatus, outcome,
    stage.name === 'Bank Query Received' ? 'Reply to bank query' : `Complete: ${stage.name}`,
    s.urg === 'Critical' ? 'High priority — client escalation' : '',
    iso(createdAt), closedAt
  );
  const caseId = Number(caseInfo.lastInsertRowid);

  // stage history: walk from 1 to current stage
  for (let sq = 1; sq < s.stage; sq++) {
    const st = stageBySeq[sq];
    insHist.run(caseId, sq === 1 ? null : sq - 1, sq, rmId, `Moved to ${st.name}`, Math.random() > 0.2 ? 1 : 0, iso(daysAgo(s.stage - sq + 3)));
  }
  insHist.run(caseId, s.stage - 1, s.stage, rmId, `Currently at ${stage.name}`, null, iso(enteredAt));

  // documents
  const docList = [...COMMON_DOCS, ...(CONSTITUTION_DOCS[s.cons] || [])];
  docList.forEach((d, di) => {
    let status = 'pending';
    if (s.stage >= 8) status = 'verified';
    else if (s.stage >= 6) status = di < Math.ceil(docList.length * 0.6) ? 'received' : 'pending';
    insDoc.run(caseId, d, 1, status, status === 'pending' ? null : iso(daysAgo(2)));
  });

  // tasks for current stage
  const subs = STAGE_SUBTASKS[s.stage] || [`Complete ${stage.name}`];
  subs.forEach((t, ti) => insTask.run(caseId, s.stage, t, stage.ownerRole === 'CA' ? caId : rmId, ti < Math.floor(subs.length / 2) ? 1 : 0, iso(enteredAt)));

  // queries on select cases
  if (stage.name === 'Bank Query Received') {
    insQuery.run(`Q-2026-${String(i + 1).padStart(4, '0')}`, caseId, 'Bank', 'Financial', 'Bank seeks clarification on debtor ageing and top-5 customer concentration.', s.bank, rmId, 'High', iso(hoursAgo(-12)), 'open', iso(hoursAgo(s.hago)));
  }
  if (s.stage === 6 || s.stage === 7) {
    insQuery.run(`Q-2026-${String(100 + i).padStart(4, '0')}`, caseId, 'Client', 'Document', 'Awaiting last 6 months GST returns and current-year provisional balance sheet.', 'Internal', rmId, 'Medium', iso(hoursAgo(-24)), 'open', iso(hoursAgo(s.hago)));
  }
}

const counts = ['users', 'clients', 'cases', 'documents', 'queries', 'tasks', 'stage_history']
  .map((t) => `${t}=${db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c}`).join('  ');
console.log('Seed complete:', counts);
