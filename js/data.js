/* ==========================================================================
   Airlines Retirement & Earnings Model v27.0 — Default Data & Constants
   Matches Airlines Retirement & Earnings Model v27.0 (Shared)
   ========================================================================== */
(function (root) {
  'use strict';

  const SEAT_LIST = ['NB FO', '757 FO', 'WB FO', 'NB CA', '757 CA', 'WB CA'];

  const DEFAULT_PAYSCALES = [
    { year: 2027, seat: 'NB FO',  rates: [129.29, 198.81, 232.64, 238.26, 243.99, 250.20, 257.19, 263.13, 265.96, 269.58, 272.05, 274.58] },
    { year: 2027, seat: '757 FO', rates: [129.29, 204.58, 239.39, 245.24, 251.24, 257.52, 264.63, 270.83, 273.57, 278.11, 281.54, 284.86] },
    { year: 2027, seat: 'WB FO',  rates: [129.29, 246.59, 288.55, 295.55, 302.60, 310.28, 318.90, 326.22, 329.78, 334.26, 337.24, 340.35] },
    { year: 2027, seat: 'NB CA',  rates: [368.76, 371.65, 374.57, 377.61, 380.68, 383.74, 386.74, 389.77, 392.87, 395.80, 398.90, 402.01] },
    { year: 2027, seat: '757 CA', rates: [379.18, 382.40, 385.50, 388.63, 391.93, 394.98, 397.92, 401.21, 404.06, 408.40, 412.79, 417.07] },
    { year: 2027, seat: 'WB CA',  rates: [457.17, 460.87, 464.65, 468.40, 472.15, 475.86, 479.61, 483.30, 487.06, 490.76, 494.49, 498.25] }
  ];

  // 2027 IRS Rev. Proc. 2026-35 Quick-Fill Reference Thresholds (for Company 401(k) Roth Conversion)
  const ROTH_CAP_PRESETS = [
    { label: 'Single 12% ($52k)',  cap: 52025 },
    { label: 'Single 22% ($109k)', cap: 109125 },
    { label: 'Single 24% ($208k)', cap: 208325 },
    { label: 'MFJ 12% ($104k)',    cap: 104050 },
    { label: 'MFJ 22% ($218k)',    cap: 218250 },
    { label: 'MFJ 24% ($417k)',    cap: 416650 }
  ];

  // Legacy v27.0 MFJ bracket map (retained for backward-compatible JSON backup / test imports)
  const MFJ_TAX_BRACKETS = [
    { label: 'None ($0)',       cap: 0 },
    { label: '10% ($25,600)',   cap: 25600 },
    { label: '12% ($104,050)',  cap: 104050 },
    { label: '22% ($218,250)',  cap: 218250 },
    { label: '24% ($416,650)',  cap: 416650 },
    { label: '32% ($529,100)',  cap: 529100 },
    { label: '35% ($793,650)',  cap: 793650 },
    { label: '37% (No Limit)',  cap: 999999999 }
  ];

  const CO_ROTH_MODES = [
    { value: 'never',     label: 'Never (Keep All Pre-Tax)' },
    { value: 'under_cap', label: 'Convert Under Income Cap' },
    { value: 'always',    label: 'Always (100% Roth)' }
  ];

  const SENSITIVITY_BANDS = [
    { value: 0.01,  label: '±1%' },
    { value: 0.015, label: '±1.5%' },
    { value: 0.02,  label: '±2%' }
  ];

  const EMP_401K_MODES = [
    { value: 'Max First', label: 'Max First (Fill 402(g) first)' },
    { value: 'Max',       label: 'Max (Minimize MBCBP spill)' },
    { value: '0.15',      label: '15% of Income' },
    { value: '0.12',      label: '12% of Income' },
    { value: '0.10',      label: '10% of Income' },
    { value: '0.08',      label: '8% of Income' },
    { value: '0.05',      label: '5% of Income' },
    { value: '0',         label: '0% (Company contrib only)' }
  ];

  const IRA_MODES = [
    { value: 'Max',  label: 'Max (Full IRA Limit)' },
    { value: '0.10', label: '10% of Income' },
    { value: '0.08', label: '8% of Income' },
    { value: '0.06', label: '6% of Income' },
    { value: '0.04', label: '4% of Income' },
    { value: '0.02', label: '2% of Income' },
    { value: '0',    label: '0% (No IRA)' }
  ];

  const PROFIT_SHARING_OPTIONS = [
    { value: 0,    label: '0%' },
    { value: 0.02, label: '2%' },
    { value: 0.04, label: '4%' },
    { value: 0.06, label: '6%' },
    { value: 0.08, label: '8%' },
    { value: 0.10, label: '10%' }
  ];

  const MONTH_NAMES = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
  ];

  const MILESTONE_AGES = [25, 30, 35, 40, 45, 50, 55, 60, 65, 67];

  const DEFAULT_INPUTS = {
    // 1. Current Stats
    currentYear: 2027,
    currentMonth: 1,
    yearHired: 2027,
    hireMonth: 2,
    birthYear: 1996,
    birthMonth: 5,
    bcRate: 0.18,

    // 2. Balances (Current)
    balIRA: 0,
    balRoth401k: 0,
    balTrad401k: 0,
    balBrokerage: 0,
    balMBCBP: 0,

    // 3. Investment Assumptions
    inflationRate: 0.03,
    investmentReturn: 0.10,
    mbcbpReturn: 0.06,
    withdrawalRate: 0.04,
    sensitivityBand: 0.015,       // 0.01 | 0.015 | 0.02

    // 4. Income & Contribution Assumptions
    hoursPerMonth: 75,
    cola: 0.02,
    profitSharing: 0,
    empContribType: 'Roth',       // 'Roth' | 'Traditional'
    emp401kMode: 'Max First',     // 'Max First' | 'Max' | numeric string e.g. '0.10'
    iraMode: 'Max',               // 'Max' | numeric string e.g. '0.06'
    catchup50: true,              // true ('Yes') | false ('No')
    coRothMode: 'under_cap',      // 'never' | 'under_cap' | 'always'
    coRothCap: 218250,            // Today's $ income cap for In-Plan Roth conversion (inflation-indexed)
    brokeragePct: 0,

    // 5. Career Seat Milestones (effective year -> seat: 5 yrs NB FO, 20 yrs WB FO, WB CA at Yr +25)
    seatMilestones: [
      { year: 2027, seat: 'NB FO' },
      { year: 2032, seat: 'WB FO' },
      { year: 2052, seat: 'WB CA' }
    ],
    // Optional per-year manual overrides in Year-by-Year tab
    seatOverrides: {},            // { "2035": "NB CA" }
    balanceOverrides: {},         // { "2038": { brokerage: "+250000" | 500000 } }
    contribOverrides: {},         // { "2028": { emp401k: 5000, ira: 0 } }

    // 6. 2027 IRS Limits (Notice 2026-66)
    irs401a17: 375000,
    irs415c: 75000,
    irs402g: 25500,
    irsIRA: 15000,
    irs50Catchup: 8500,
    irs6063Add: 3250,
    irs50IRA: 1100
  };

  function cloneDefaults() {
    return JSON.parse(JSON.stringify(DEFAULT_INPUTS));
  }

  function getLiveDefaults(nowDate) {
    const d = cloneDefaults();
    const now = nowDate instanceof Date ? nowDate : new Date();
    const yr = now.getFullYear();
    const mo = now.getMonth() + 1;
    d.currentYear = yr;
    d.currentMonth = mo;
    d.yearHired = yr;
    d.hireMonth = mo;
    d.seatMilestones = [
      { year: yr, seat: 'NB FO' },
      { year: yr + 5, seat: 'WB FO' },
      { year: yr + 25, seat: 'WB CA' }
    ];
    return d;
  }

  function clonePayScales() {
    return JSON.parse(JSON.stringify(DEFAULT_PAYSCALES));
  }

  root.PilotData = {
    SEAT_LIST,
    DEFAULT_PAYSCALES,
    ROTH_CAP_PRESETS,
    MFJ_TAX_BRACKETS,
    CO_ROTH_MODES,
    SENSITIVITY_BANDS,
    EMP_401K_MODES,
    IRA_MODES,
    PROFIT_SHARING_OPTIONS,
    MONTH_NAMES,
    MILESTONE_AGES,
    DEFAULT_INPUTS,
    cloneDefaults,
    getLiveDefaults,
    clonePayScales
  };
})(typeof window !== 'undefined' ? window : globalThis);
