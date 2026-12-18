// CMA (Credit Monitoring Arrangement) computations.
//
// Everything here is derived from the per-year rows in the `financials` table —
// nothing is invented. If a year hasn't been entered, it simply isn't reported.
//
// Follows the Tandon Committee framework used by Indian banks:
//   Working Capital Gap = Total Current Assets − Other Current Liabilities
//   MPBF Method I       = 0.75 × (TCA − OCL)          [borrower brings 25% of the gap]
//   MPBF Method II      = 0.75 × TCA − OCL            [borrower brings 25% of TCA]
// where OCL = current liabilities EXCLUDING existing bank borrowings.

const n = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0);
const round = (v) => Math.round(v * 100) / 100;
const safeDiv = (a, b) => (b ? round(a / b) : null);

// Derive every figure a CMA form needs from one year's raw row.
export function deriveYear(row) {
  const netSales = n(row.net_sales);
  const otherIncome = n(row.other_income);
  const totalIncome = netSales + otherIncome;

  const cogs = n(row.cogs);
  const opex = n(row.operating_expenses);
  const depreciation = n(row.depreciation);
  const interest = n(row.interest);

  // Prefer stored PBT/PAT when supplied; otherwise derive them.
  const ebitda = totalIncome - cogs - opex;
  const pbt = row.pbt !== null && row.pbt !== undefined && row.pbt !== ''
    ? n(row.pbt) : ebitda - depreciation - interest;
  const tax = n(row.tax);
  const pat = row.pat !== null && row.pat !== undefined && row.pat !== ''
    ? n(row.pat) : pbt - tax;

  const inventory = n(row.inventory);
  const receivables = n(row.receivables);
  const cashBank = n(row.cash_bank);
  const otherCA = n(row.other_current_assets);
  const totalCurrentAssets = inventory + receivables + cashBank + otherCA;

  const creditors = n(row.creditors);
  const bankBorrowings = n(row.bank_borrowings);
  const otherCL = n(row.other_current_liabilities);
  // "Other current liabilities" for Tandon purposes excludes bank borrowings
  const otherCurrentLiabilities = creditors + otherCL;
  const totalCurrentLiabilities = otherCurrentLiabilities + bankBorrowings;

  const netWorth = n(row.net_worth);
  const termLiabilities = n(row.term_liabilities);
  const fixedAssets = n(row.fixed_assets);
  const otherNCA = n(row.other_non_current_assets);

  const workingCapitalGap = totalCurrentAssets - otherCurrentLiabilities;
  const mpbfMethod1 = 0.75 * workingCapitalGap;
  const mpbfMethod2 = 0.75 * totalCurrentAssets - otherCurrentLiabilities;
  const netWorkingCapital = totalCurrentAssets - totalCurrentLiabilities;

  // Drawing power: stock + receivables less creditors, after a 25% margin
  const drawingPower = Math.max(0, (inventory + receivables - creditors) * 0.75);

  const totalOutsideLiabilities = totalCurrentLiabilities + termLiabilities;
  const debtService = interest + n(row.term_loan_instalment);

  return {
    fy: row.fy,
    kind: row.kind,
    // P&L
    net_sales: round(netSales), other_income: round(otherIncome), total_income: round(totalIncome),
    cogs: round(cogs), operating_expenses: round(opex), ebitda: round(ebitda),
    depreciation: round(depreciation), interest: round(interest),
    pbt: round(pbt), tax: round(tax), pat: round(pat),
    // Current assets / liabilities
    inventory: round(inventory), receivables: round(receivables), cash_bank: round(cashBank),
    other_current_assets: round(otherCA), total_current_assets: round(totalCurrentAssets),
    creditors: round(creditors), bank_borrowings: round(bankBorrowings),
    other_current_liabilities_raw: round(otherCL),
    other_current_liabilities: round(otherCurrentLiabilities),
    total_current_liabilities: round(totalCurrentLiabilities),
    // Balance sheet
    net_worth: round(netWorth), term_liabilities: round(termLiabilities),
    fixed_assets: round(fixedAssets), other_non_current_assets: round(otherNCA),
    // Entered for the One Pager only; feeds no ratio. Blank stays null so the brief
    // prints an empty cell instead of an invented zero.
    capital: row.capital === null || row.capital === undefined || row.capital === '' ? null : round(n(row.capital)),
    // Assessment
    working_capital_gap: round(workingCapitalGap),
    mpbf_method_1: round(mpbfMethod1),
    mpbf_method_2: round(mpbfMethod2),
    net_working_capital: round(netWorkingCapital),
    drawing_power: round(drawingPower),
    // Ratios
    ebitda_margin: netSales ? round((ebitda / netSales) * 100) : null,
    pat_margin: netSales ? round((pat / netSales) * 100) : null,
    current_ratio: safeDiv(totalCurrentAssets, totalCurrentLiabilities),
    tol_tnw: safeDiv(totalOutsideLiabilities, netWorth),
    interest_coverage: safeDiv(ebitda, interest),
    dscr: safeDiv(pat + depreciation + interest, debtService),
    inventory_days: netSales ? Math.round((inventory / netSales) * 365) : null,
    receivable_days: netSales ? Math.round((receivables / netSales) * 365) : null,
    creditor_days: cogs ? Math.round((creditors / cogs) * 365) : null,
  };
}

// Year-on-year sales growth, so the CMA can show a trend without guessing.
export function withGrowth(years) {
  return years.map((y, i) => ({
    ...y,
    sales_growth_pct: i > 0 && years[i - 1].net_sales
      ? round(((y.net_sales - years[i - 1].net_sales) / years[i - 1].net_sales) * 100)
      : null,
  }));
}

export function buildCma(rows) {
  const years = withGrowth(rows.map(deriveYear));
  const latest = years[years.length - 1] || null;
  const projection = [...years].reverse().find((y) => y.kind === 'projection') || latest;
  return {
    years,
    latest,
    // the assessment is normally based on the projected year
    assessment: projection ? {
      fy: projection.fy,
      total_current_assets: projection.total_current_assets,
      other_current_liabilities: projection.other_current_liabilities,
      working_capital_gap: projection.working_capital_gap,
      net_working_capital: projection.net_working_capital,
      mpbf_method_1: projection.mpbf_method_1,
      mpbf_method_2: projection.mpbf_method_2,
      drawing_power: projection.drawing_power,
      current_ratio: projection.current_ratio,
      tol_tnw: projection.tol_tnw,
      dscr: projection.dscr,
    } : null,
  };
}
