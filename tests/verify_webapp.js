const fs = require('fs');
const path = require('path');

const appDir = fs.existsSync(path.resolve(__dirname, '..', 'index.html'))
  ? path.resolve(__dirname, '..')
  : path.resolve(__dirname, '..', 'pilot-retirement-app');
const html = fs.readFileSync(path.join(appDir, 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(appDir, 'js/app.js'), 'utf8');
const chartsJs = fs.readFileSync(path.join(appDir, 'js/charts.js'), 'utf8');
const css = fs.readFileSync(path.join(appDir, 'css/styles.css'), 'utf8');

// 1. Check every $('id') in app.js exists in index.html
const htmlIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]));
const appIdRefs = [...appJs.matchAll(/\$\(['"]([^'"]+)['"]\)/g)].map(m => m[1]);
const missingIds = [...new Set(appIdRefs)].filter(id => !htmlIds.has(id));
console.log(`DOM ID Wiring Check: ${appIdRefs.length} references, ${missingIds.length} missing`);
if (missingIds.length) {
  console.error('MISSING IDs in index.html:', missingIds);
  process.exit(1);
}

// 2. Check all PCT_FIELDS & NUM_FIELDS IDs exist in index.html
const fieldIds = [...appJs.matchAll(/['"]((?:in|sl)-[A-Za-z0-9]+)['"]/g)].map(m => m[1]);
const missingFieldIds = [...new Set(fieldIds)].filter(id => !htmlIds.has(id));
console.log(`Input/Slider ID Check: ${new Set(fieldIds).size} unique IDs, ${missingFieldIds.length} missing`);
if (missingFieldIds.length) {
  console.error('MISSING input/slider IDs:', missingFieldIds);
  process.exit(1);
}

// 3. Check all local file links in index.html exist on disk (strip optional ?v= cache-buster)
const assetRefs = [...html.matchAll(/(?:href|src)="((?!http|data:)[^"]+)"/g)].map(m => m[1]);
const missingAssets = assetRefs.filter(rel => !fs.existsSync(path.join(appDir, rel.split('?')[0])));
console.log(`Local Asset Check: ${assetRefs.join(', ')} -> ${missingAssets.length} missing`);
if (missingAssets.length) {
  console.error('MISSING assets:', missingAssets);
  process.exit(1);
}

// 4. Test charts.js SVG generation with a minimal DOM mock
require(path.join(appDir, 'js/data.js'));
require(path.join(appDir, 'js/engine.js'));
require(path.join(appDir, 'js/charts.js'));

const model = globalThis.PilotEngine.runModel(
  globalThis.PilotData.cloneDefaults(),
  globalThis.PilotData.clonePayScales()
);

const mockListeners = {};
const mockHit = {
  addEventListener(ev, fn) { mockListeners[ev] = fn; },
  getBoundingClientRect() { return { left: 208, width: 730, top: 18, height: 258 }; }
};
const mockPlotBox = {
  getBoundingClientRect() { return { left: 208, width: 730, top: 18, height: 258 }; }
};
const mockElem = { setAttribute() {} };
const mockSvg = {
  attrs: {},
  innerHTML: '',
  parentElement: { getBoundingClientRect() { return { left: 0, width: 1104 }; } },
  getBoundingClientRect() { return { left: 0, width: 1104 }; },
  setAttribute(k, v) { this.attrs[k] = v; },
  querySelector(sel) {
    if (sel === '#chart-hit') return mockHit;
    if (sel === '#chart-plot-box') return mockPlotBox;
    return mockElem;
  }
};
const mockTooltip = { innerHTML: '', style: {}, offsetWidth: 230, classList: { add() {}, remove() {} } };
globalThis.PilotCharts.renderWealthChart(mockSvg, mockTooltip, model, { useReal: true, showBands: true });

if (!mockSvg.innerHTML.includes('<polygon') || !mockSvg.innerHTML.includes('<path') || mockSvg.innerHTML.includes('NaN')) {
  console.error('SVG chart render check FAILED! Contains NaN or missing paths.');
  process.exit(1);
}
// Simulate full-screen Edge hover at far right edge of plotBox (208 + 730 = 938 inside 1104px SVG!)
mockListeners.mousemove({ clientX: 938 });
if (!mockTooltip.innerHTML.includes('Age 67')) {
  console.error('SVG full-screen right-edge hover check FAILED! Expected Age 67, got:', mockTooltip.innerHTML);
  process.exit(1);
}
console.log(`SVG Wealth Chart Render & Full-Screen Hover Check: PASS (${mockSvg.innerHTML.length} chars, viewBox=${mockSvg.attrs.viewBox}, right-edge=Age 67, 0 NaN)`);

// 4b. Check live defaults, default seat path (5yr 737 FO -> 20yr 787 FO -> 777 CA), 12 fleets, 2026/2027 UPA 3% audit, ±1.5% band, IRA 2% steps, tab order, and help bubbles
const testDate26 = new Date(2026, 11, 5); // Dec 2026
const liveDef26 = globalThis.PilotData.getLiveDefaults(testDate26);
if (
  liveDef26.currentYear !== 2026 || liveDef26.currentMonth !== 12 || liveDef26.yearHired !== 2024 || liveDef26.hireMonth !== 2 ||
  liveDef26.coRothMode !== 'never' ||
  liveDef26.irs401a17 !== 360000 || liveDef26.irs415c !== 72000 || liveDef26.irs402g !== 24500 ||
  liveDef26.irs50Catchup !== 8000 || liveDef26.coRothCap !== 211400
) {
  console.error('Live defaults (Dec 2026) IRS check FAILED!', liveDef26);
  process.exit(1);
}

const testDate = new Date(2028, 7, 15); // Aug 2028
const liveDef = globalThis.PilotData.getLiveDefaults(testDate);
if (
  liveDef.currentYear !== 2028 || liveDef.currentMonth !== 8 || liveDef.yearHired !== 2024 || liveDef.hireMonth !== 2 ||
  liveDef.coRothMode !== 'never' ||
  liveDef.irs401a17 !== 375000 || liveDef.irs415c !== 75000 || liveDef.irs402g !== 25500 || liveDef.coRothCap !== 218250
) {
  console.error('Live defaults (2028) check FAILED!', liveDef);
  process.exit(1);
}
const ms = liveDef.seatMilestones;
if (ms.length !== 4 || ms[0].year !== 2024 || ms[0].seat !== 'Narrowbody FO' || ms[1].year !== 2030 || ms[1].seat !== 'Widebody FO' || ms[2].year !== 2036 || ms[2].seat !== 'Narrowbody CA' || ms[3].year !== 2049 || ms[3].seat !== 'Widebody CA') {
  console.error('Default seat progression check FAILED! Expected 2024 NB FO -> 2030 WB FO -> 2036 NB CA -> 2049 WB CA from yearHired, got:', ms);
  process.exit(1);
}
const ms2015 = globalThis.PilotData.buildDefaultSeatMilestones(2015);
if (ms2015.length !== 4 || ms2015[0].year !== 2015 || ms2015[0].seat !== 'Narrowbody FO' || ms2015[1].year !== 2021 || ms2015[1].seat !== 'Widebody FO' || ms2015[2].year !== 2027 || ms2015[2].seat !== 'Narrowbody CA' || ms2015[3].year !== 2040 || ms2015[3].seat !== 'Widebody CA') {
  console.error('2015 Year Hired seat progression check FAILED!', ms2015);
  process.exit(1);
}

// Verify 3 aircraft families (Narrowbody, 757/767, Widebody), 6 seats, 30 PayScale rows (2023-2027), and exact UPA23 multipliers across ALL 384 transitions
const { AIRCRAFT_FAMILIES, SEAT_LIST, DEFAULT_PAYSCALES, RAW_2023, RAW_2024, RAW_2025, RAW_2026, RAW_2027, normalizeSeatName } = globalThis.PilotData;
if (
  AIRCRAFT_FAMILIES.join(',') !== 'Narrowbody,757/767,Widebody' ||
  SEAT_LIST.length !== 6 ||
  DEFAULT_PAYSCALES.length !== 30
) {
  console.error('Fleet/PayScale counts check FAILED!', { fams: AIRCRAFT_FAMILIES, seats: SEAT_LIST.length, rows: DEFAULT_PAYSCALES.length });
  process.exit(1);
}
if (
  normalizeSeatName('NB FO') !== 'Narrowbody FO' ||
  normalizeSeatName('Narrow Body FO') !== 'Narrowbody FO' ||
  normalizeSeatName('WB CA') !== 'Widebody CA' ||
  normalizeSeatName('Wide Body CA') !== 'Widebody CA' ||
  normalizeSeatName('737 FO') !== 'Narrowbody FO' ||
  normalizeSeatName('A320/A321 CA') !== 'Narrowbody CA' ||
  normalizeSeatName('757/767-300 FO') !== '757/767 FO' ||
  normalizeSeatName('767-400 CA') !== 'Widebody CA' ||
  normalizeSeatName('777/787 CA') !== 'Widebody CA' ||
  normalizeSeatName('A330/A350 CA') !== 'Widebody CA' ||
  normalizeSeatName('A220 FO') !== 'Narrowbody FO'
) {
  console.error('Legacy seat fallback check FAILED!');
  process.exit(1);
}
const upaSteps = [
  { from: RAW_2023, to: RAW_2024, mult: 1.05, lbl: '2023->2024 (+5%)' },
  { from: RAW_2024, to: RAW_2025, mult: 1.04, lbl: '2024->2025 (+4%)' },
  { from: RAW_2025, to: RAW_2026, mult: 1.04, lbl: '2025->2026 (+4%)' },
  { from: RAW_2026, to: RAW_2027, mult: 1.03, lbl: '2026->2027 (+3%)' }
];
let rawRateChecks = 0;
for (const step of upaSteps) {
  for (const bandKey of Object.keys(step.from)) {
    const arrA = step.from[bandKey];
    const arrB = step.to[bandKey];
    if (!arrB || arrA.length !== 12 || arrB.length !== 12) {
      console.error(`Pay band length mismatch for ${step.lbl} ${bandKey}`);
      process.exit(1);
    }
    for (let i = 0; i < 12; i++) {
      const expected = Math.round(arrA[i] * step.mult * 100) / 100;
      if (Math.abs(arrB[i] - expected) > 0.025) {
        console.error(`UPA rate audit FAILED on ${step.lbl} ${bandKey} Yr ${i + 1}: from=${arrA[i]}, expected=${expected}, got=${arrB[i]}`);
        process.exit(1);
      }
      rawRateChecks++;
    }
  }
}
// Verify Narrowbody blended, 757/767 (757-200/300 & 767-300ER), and Widebody (767-400/777/787) Yr12 CA rates
const rNb_27_ca = DEFAULT_PAYSCALES.find(r => r.year === 2027 && r.seat === 'Narrowbody CA').rates;
const r756_27_ca = DEFAULT_PAYSCALES.find(r => r.year === 2027 && r.seat === '757/767 CA').rates;
const rWb_27_ca = DEFAULT_PAYSCALES.find(r => r.year === 2027 && r.seat === 'Widebody CA').rates;
if (
  Math.abs(rNb_27_ca[11] - 400.97) > 0.01 ||
  Math.abs(r756_27_ca[11] - 417.07) > 0.01 ||
  Math.abs(rWb_27_ca[11] - 498.25) > 0.01 ||
  rawRateChecks !== 384
) {
  console.error('6-seat Yr12 CA rate check FAILED!', { nb: rNb_27_ca[11], m756: r756_27_ca[11], wb: rWb_27_ca[11], rawRateChecks });
  process.exit(1);
}
console.log(`PayScale & 2023->2027 UPA23 Multi-Year Rate Audit: PASS (3 tiers: Narrowbody/757-767/Widebody, 6 seats, 30 rows, ${rawRateChecks}/384 transitions verified exact)`);

if (liveDef.sensitivityBand !== 0.015) {
  console.error('Default sensitivityBand check FAILED! Expected 0.015, got:', liveDef.sensitivityBand);
  process.exit(1);
}
if (Math.abs(liveDef.cola - 0.0275) > 1e-9) {
  console.error('Default COLA check FAILED! Expected 0.0275, got:', liveDef.cola);
  process.exit(1);
}
if (!html.includes('+ Add Seat Change') || html.includes('+ Add Seat Upgrade')) {
  console.error('Seat Change button label check FAILED!');
  process.exit(1);
}
if (!html.includes('id="btn-add-aircraft"') || !html.includes('+ Add Aircraft')) {
  console.error('Add Aircraft button check FAILED!');
  process.exit(1);
}
if (!html.includes('id="in-pct764"') || !html.includes('id="in-ps-pct764"') || globalThis.PilotData.formatSeatLabel('757/767 CA', 0.25) !== '757/764 CA' || globalThis.PilotData.formatSeatLabel('757/767 CA', 0) !== '757/767 CA') {
  console.error('767-400 Blend / 757/764 label check FAILED!');
  process.exit(1);
}
if (!html.includes('id="in-milLeaveEnabled"') || !html.includes('id="in-milLeaveStart"') || !html.includes('id="in-milLeaveEnd"') || !html.includes('id="mil-leave-hint"')) {
  console.error('Military Leave (AGR / Orders) Section 5 DOM check FAILED!');
  process.exit(1);
}
if (!html.includes('v27.2') || !html.includes('js/app.js?v=27.2') || !html.includes('css/styles.css?v=27.2')) {
  console.error('v27.2 version & cache-busting check FAILED!');
  process.exit(1);
}
if (!html.includes('<details class="input-card" id="card-realestate">') || !html.includes('id="btn-add-property"') || !html.includes('id="in-reReinvestCashFlow"')) {
  console.error('Section 6 Real Estate collapsed DOM check FAILED!');
  process.exit(1);
}
if (!html.includes('Company 401(k) Contribution Rate') || html.includes('Company B/C Contribution Rate')) {
  console.error('Company 401(k) Contribution Rate label check FAILED!');
  process.exit(1);
}
const bandBtns = [...html.matchAll(/data-sens-band="([^"]+)"/g)].map(m => m[1]).join(',');
if (bandBtns !== '0.01,0.015,0.02') {
  console.error('Sensitivity band selector buttons check FAILED! Got:', bandBtns);
  process.exit(1);
}
const rothCaps26 = [...html.matchAll(/data-roth-cap="([^"]+)"/g)].map(m => m[1]).join(',');
const rothCaps27 = globalThis.PilotData.getRothPresetsForYear(2027).map(p => p.cap).join(',');
if (rothCaps26 !== '50400,105700,201775,100800,211400,403550' || rothCaps27 !== '52025,109125,208325,104050,218250,416650') {
  console.error('Roth cap presets check FAILED!', { rothCaps26, rothCaps27 });
  process.exit(1);
}
const iraVals = globalThis.PilotData.IRA_MODES.map(o => o.value).join(',');
if (iraVals !== 'Max,0.10,0.08,0.06,0.04,0.02,0') {
  console.error('IRA_MODES 2% step check FAILED! Got:', iraVals);
  process.exit(1);
}
const psVals = globalThis.PilotData.PROFIT_SHARING_OPTIONS.map(o => o.value).join(',');
if (psVals !== '0,0.02,0.04,0.06,0.08,0.1') {
  console.error('PROFIT_SHARING_OPTIONS 2% step check FAILED! Got:', psVals);
  process.exit(1);
}
if (!html.includes('MFJ (Married Filing Jointly)')) {
  console.error('MFJ explanation note check FAILED!');
  process.exit(1);
}
if (html.includes('id="brand-sub"') || appJs.includes("$('brand-sub')")) {
  console.error('Header subtitle removal check FAILED!');
  process.exit(1);
}
if (html.includes('PayScale')) {
  console.error('User-facing PayScale -> Pay Scale wording check FAILED!');
  process.exit(1);
}
if (/Early Out/i.test(html) || /Early Out/i.test(appJs) || /Early Out/i.test(chartsJs)) {
  console.error('Early Out language removal check FAILED!');
  process.exit(1);
}
if (html.includes('+250000') || appJs.includes('+250000')) {
  console.error('Strict +250000 phrasing removal check FAILED!');
  process.exit(1);
}
const rulesIdx = html.indexOf('class="rules-grid"');
const discIdx = html.indexOf('class="disclaimer-banner"');
if (!html.includes('class="rule-card about-card"') || !html.includes('<h3>About This Calculator</h3>') || !(discIdx > rulesIdx)) {
  console.error('About two-line & bottom Disclaimer placement check FAILED!');
  process.exit(1);
}
const renamedPs = globalThis.PilotData.clonePayScales().map(r => (
  r.seat === 'Narrowbody FO' ? Object.assign({}, r, { seat: 'B737-800 FO' })
    : (r.seat === 'Narrowbody CA' ? Object.assign({}, r, { seat: 'B737-800 CA' }) : r)
));
// Also test a user-added custom aircraft (e.g., 767-400 copied from Widebody)
const addedPs = renamedPs.concat(
  renamedPs.filter(r => r.seat === 'Widebody FO' || r.seat === 'Widebody CA').map(r =>
    Object.assign({}, r, { seat: r.seat.replace(/^Widebody /, '767-400 ') })
  )
);
const renamedInp = Object.assign(globalThis.PilotData.cloneDefaults(), {
  seatMilestones: [{ year: 2027, seat: 'B737-800 FO' }, { year: 2032, seat: '767-400 CA' }]
});
const renamedModel = globalThis.PilotEngine.runModel(renamedInp, addedPs);
const addedRow32 = renamedModel.rows.find(r => r.year === 2032);
if (!renamedModel.rows[0].payRate || renamedModel.rows[0].seat !== 'B737-800 FO' || !addedRow32 || addedRow32.seat !== '767-400 CA' || addedRow32.payRate <= 0) {
  console.error('Custom renamed/added aircraft Pay Scale check FAILED!');
  process.exit(1);
}
const tabOrder = [...html.matchAll(/data-tab="([^"]+)"/g)].map(m => m[1]);
if (tabOrder.indexOf('payscale') >= tabOrder.indexOf('ledger') || tabOrder.indexOf('goal') <= tabOrder.indexOf('ledger')) {
  console.error('Tab order check FAILED! Expected overview > payscale > ledger > goal, got:', tabOrder);
  process.exit(1);
}
const helpDots = [...html.matchAll(/class="help-dot"[^>]*data-tip="([^"]+)"/g)];
if (helpDots.length < 25) {
  console.error(`Help bubbles check FAILED! Expected >= 25 data-tip bubbles, got ${helpDots.length}`);
  process.exit(1);
}
console.log(`UI Polish Checks: PASS (liveDefaults=2026+2028 OK, seats=Yr+6 WB FO->Yr+12 NB CA->Yr+25 WB CA, bands=${bandBtns}, IRA=${iraVals}, tabs=${tabOrder.join('>')}, helpBubbles=${helpDots.length})`);

const mockBar = { innerHTML: '' };
globalThis.PilotCharts.renderBucketBar(mockBar, model.age65TaxBuckets);
if (!mockBar.innerHTML.includes('bucket-seg') || mockBar.innerHTML.includes('NaN')) {
  console.error('Tax Bucket Bar check FAILED!');
  process.exit(1);
}
console.log(`Tax Bucket Bar Check: PASS (${mockBar.innerHTML.length} chars, 0 NaN)`);

// 4c. Check header subtitle cleanup & Overview PNG canvas renderer (0 NaN across both Light and Dark themes)
if (html.includes('Airline 401(k) + MBCBP Spill') || html.includes('Exact Birth &amp; Hire Month Timing')) {
  console.error('Header subtitle cleanup check FAILED!');
  process.exit(1);
}
let canvasBadCoords = 0;
let canvasTextCalls = 0;
function checkFiniteArgs(...args) {
  for (const a of args) {
    if (typeof a === 'number' && !Number.isFinite(a)) canvasBadCoords++;
  }
}
const mockCtx = {
  scale: checkFiniteArgs,
  fillRect: checkFiniteArgs,
  beginPath() {},
  closePath() {},
  moveTo: checkFiniteArgs,
  lineTo: checkFiniteArgs,
  arcTo: checkFiniteArgs,
  fill() {},
  stroke() {},
  save() {},
  restore() {},
  clip() {},
  setLineDash() {},
  createLinearGradient: () => ({ addColorStop() {} }),
  measureText: s => ({ width: String(s || '').length * 7 }),
  fillText(txt, x, y) { canvasTextCalls++; checkFiniteArgs(x, y); }
};
const mockCanvas = { width: 0, height: 0, getContext: () => mockCtx };
const pngLight = globalThis.PilotCharts.renderOverviewCanvas(mockCanvas, model, {
  inputs: globalThis.PilotData.cloneDefaults(),
  heroAge: 65, useReal: true, showBands: true, isDark: false
});
const pngDark = globalThis.PilotCharts.renderOverviewCanvas(mockCanvas, model, {
  inputs: globalThis.PilotData.cloneDefaults(),
  heroAge: 60, useReal: false, showBands: true, isDark: true
});
if (!pngLight || !pngDark || canvasBadCoords > 0 || mockCanvas.width !== 2480 || canvasTextCalls < 100) {
  console.error('Overview PNG Canvas Render check FAILED!', { pngLight, pngDark, canvasBadCoords, w: mockCanvas.width, canvasTextCalls });
  process.exit(1);
}
console.log(`Overview PNG Screenshot Renderer Check: PASS (${mockCanvas.width}x${mockCanvas.height}px @2x Retina, ${canvasTextCalls} text draws, 0 NaN)`);

// 4d. Check Goal Solver PNG canvas renderer (0 NaN across Light & Dark themes)
let gsTextCalls = 0;
canvasBadCoords = 0;
const origFillText = mockCtx.fillText;
mockCtx.fillText = (txt, x, y) => { gsTextCalls++; checkFiniteArgs(x, y); };
const goalRes = globalThis.PilotEngine.solveRetirementGoal(
  globalThis.PilotData.cloneDefaults(),
  globalThis.PilotData.clonePayScales(),
  15000,
  60
);
const gsLight = globalThis.PilotCharts.renderGoalSolverCanvas(mockCanvas, goalRes, {
  inputs: globalThis.PilotData.cloneDefaults(), currentNW: 0, isDark: false
});
const gsDark = globalThis.PilotCharts.renderGoalSolverCanvas(mockCanvas, goalRes, {
  inputs: globalThis.PilotData.cloneDefaults(), currentNW: 0, isDark: true
});
mockCtx.fillText = origFillText;
if (!gsLight || !gsDark || canvasBadCoords > 0 || mockCanvas.width !== 2480 || gsTextCalls < 80) {
  console.error('Goal Solver PNG Canvas Render check FAILED!', { gsLight, gsDark, canvasBadCoords, w: mockCanvas.width, gsTextCalls });
  process.exit(1);
}
console.log(`Goal Solver PNG Screenshot Renderer Check: PASS (${mockCanvas.width}x${mockCanvas.height}px @2x Retina, ${gsTextCalls} text draws, 0 NaN)`);

// 4e. Check Year-by-Year PNG canvas renderer across all 4 sub-tabs (Balances, Contributions, Income & Seats, IRS Limits)
let ledgerTextCalls = 0;
canvasBadCoords = 0;
mockCtx.fillText = (txt, x, y) => { ledgerTextCalls++; checkFiniteArgs(x, y); };
for (const lMode of ['balances', 'contributions', 'income', 'limits']) {
  const lr = globalThis.PilotCharts.renderLedgerCanvas(mockCanvas, model, {
    inputs: Object.assign(globalThis.PilotData.cloneDefaults(), {
      balanceOverrides: { '2035': { brokerage: '+250000' } },
      contribOverrides: { '2028': { emp401k: 5000 } },
      seatOverrides: { '2035': 'Narrowbody CA' }
    }),
    ledgerMode: lMode,
    isDark: lMode === 'limits'
  });
  if (!lr || canvasBadCoords > 0 || mockCanvas.width !== 2480) {
    console.error(`Year-by-Year PNG Canvas check FAILED for mode=${lMode}!`, { lr, canvasBadCoords });
    process.exit(1);
  }
}
mockCtx.fillText = origFillText;
console.log(`Year-by-Year PNG Screenshot Renderer Check: PASS (all 4 sub-tabs @2480px Retina, ${ledgerTextCalls} text draws, 0 NaN)`);

// 4e2. Check Section 6 (Other Assets & Income) + HYSA: Real Estate + Pensions + HYSA SVG, Overview PNG, Goal Solver PNG & Ledger PNG (0 NaN)
{
  if (!html.includes('6. Other Assets &amp; Income') || !html.includes('id="pensions-list"') || !html.includes('id="btn-add-pension"') || !html.includes('id="in-balHYSA"') || !html.includes('id="in-hysaReturn"') || !html.includes('id="in-hysaFixedAmount"') || !html.includes('id="in-hysaAnnualIncrease"') || !/or money market/i.test(html)) {
    console.error('Section 6 / HYSA DOM check FAILED!');
    process.exit(1);
  }
  const comboInputs = Object.assign(globalThis.PilotData.cloneDefaults(), {
    balHYSA: 50000,
    hysaReturn: 0.038,
    hysaFixedAmount: 5000,
    hysaAnnualIncrease: 0.03,
    spouse401kEnabled: true,
    reReinvestCashFlow: true,
    properties: [
      { name: 'Primary Home', type: 'primary', value: 600000, balance: 400000, rate: 0.06, yearsLeft: 20, appreciation: 0.03, monthlyCashFlow: 0 },
      { name: 'Rental #1', type: 'investment', value: 450000, balance: 320000, rate: 0.0625, yearsLeft: 25, appreciation: 0.03, monthlyCashFlow: 400 }
    ],
    pensions: [
      { name: 'Military Pension', monthlyAmount: 3500, startAge: 60, cola: true, reinvest: false },
      { name: 'Social Security', monthlyAmount: 2800, startAge: 67, cola: true, reinvest: false }
    ]
  });
  const reModel = globalThis.PilotEngine.runModel(comboInputs, globalThis.PilotData.clonePayScales());
  const bridgeGoal = globalThis.PilotEngine.solveRetirementGoal(comboInputs, globalThis.PilotData.clonePayScales(), 15000, 55);
  globalThis.PilotCharts.renderWealthChart(mockSvg, mockTooltip, reModel, { useReal: true, showBands: true });
  canvasBadCoords = 0;
  const reOvPng = globalThis.PilotCharts.renderOverviewCanvas(mockCanvas, reModel, {
    inputs: comboInputs, heroAge: 65, useReal: true, showBands: true, isDark: false, monthNames: globalThis.PilotData.MONTH_NAMES
  });
  const reGsPng = globalThis.PilotCharts.renderGoalSolverCanvas(mockCanvas, bridgeGoal, {
    inputs: comboInputs, currentNW: reModel.currently.nw, isDark: false
  });
  const reBalPng = globalThis.PilotCharts.renderLedgerCanvas(mockCanvas, reModel, {
    inputs: comboInputs, ledgerMode: 'balances', isDark: false
  });
  const reConPng = globalThis.PilotCharts.renderLedgerCanvas(mockCanvas, reModel, {
    inputs: comboInputs, ledgerMode: 'contributions', isDark: false
  });
  const reIncPng = globalThis.PilotCharts.renderLedgerCanvas(mockCanvas, reModel, {
    inputs: comboInputs, ledgerMode: 'income', isDark: false
  });
  if (mockSvg.innerHTML.includes('NaN') || !reOvPng || !reGsPng || !reBalPng || !reConPng || !reIncPng || canvasBadCoords > 0) {
    console.error('Other Assets & Income + HYSA SVG/PNG render check FAILED!', { canvasBadCoords, reOvPng, reGsPng, reBalPng, reConPng, reIncPng });
    process.exit(1);
  }
  console.log(`Other Assets & Income + HYSA SVG & PNG Render Check: PASS (7-layer chart, Goal Bridge PNG, HYSA+Spouse+RE+Pension Ledger PNGs, 0 NaN)`);
}

// 4f. Stress Test Dataset (1928-2025), Linear Parity, Shock Mechanics, Rolling Backtest, SVG & PNG checks
const hist = globalThis.PilotData.HISTORICAL_MARKETS;
if (!Array.isArray(hist) || hist.length !== 98 || hist[0][0] !== 1928 || hist[97][0] !== 2025) {
  console.error('Historical market dataset length/bounds check FAILED!', hist && hist.length);
  process.exit(1);
}
let spProd = 1, bondProd = 1, cpiProd = 1;
for (let i = 0; i < hist.length; i++) {
  if (hist[i][0] !== 1928 + i) { console.error(`Year gap at idx ${i}: ${hist[i][0]}`); process.exit(1); }
  spProd *= (1 + hist[i][1]);
  bondProd *= (1 + hist[i][2]);
  cpiProd *= (1 + hist[i][3]);
}
const spCagr = Math.pow(spProd, 1 / hist.length) - 1;
const bondCagr = Math.pow(bondProd, 1 / hist.length) - 1;
const cpiCagr = Math.pow(cpiProd, 1 / hist.length) - 1;
if (spCagr < 0.095 || spCagr > 0.105 || bondCagr < 0.044 || bondCagr > 0.052 || cpiCagr < 0.028 || cpiCagr > 0.034) {
  console.error('98-year historical CAGR sanity check FAILED!', { spCagr, bondCagr, cpiCagr });
  process.exit(1);
}

// Verify zero-drift parity when useHistorical=false vs core runModel()
const linearStress = globalThis.PilotEngine.runStressScenario(
  globalThis.PilotData.cloneDefaults(),
  globalThis.PilotData.clonePayScales(),
  { useHistorical: false, aviationShock: 'none', targetAge: 65 }
);
const baseA65 = model.milestones.find(m => m.age === 65);
const stressLinearErr = Math.abs(linearStress.atTarget.nw - baseA65.nw) + Math.abs(linearStress.atTarget.realNW - baseA65.realNW);
if (stressLinearErr > 0.05) {
  console.error('Stress engine linear parity check FAILED! Err:', stressLinearErr);
  process.exit(1);
}

// Verify full Stress Suite, 2008 60/40 drawdown cushioning, aviation shocks, and rolling cohort ordering
const t0 = Date.now();
const stressSuite100 = globalThis.PilotEngine.runStressSuite(
  globalThis.PilotData.cloneDefaults(),
  globalThis.PilotData.clonePayScales(),
  { scenarioId: 'gfc_2008', timing: 'pre_retire', equityWeight: 1.0, aviationShock: 'none', targetAge: 65 }
);
const stressMs = Date.now() - t0;
const stressSuite60 = globalThis.PilotEngine.runStressSuite(
  globalThis.PilotData.cloneDefaults(),
  globalThis.PilotData.clonePayScales(),
  { scenarioId: 'gfc_2008', timing: 'pre_retire', equityWeight: 0.6, aviationShock: 'none', targetAge: 65 }
);
const bt = stressSuite100.backtest;
if (
  bt.cohortCount < 50 ||
  !(bt.worst.realNW <= bt.p10RealNW && bt.p10RealNW <= bt.p50RealNW && bt.p50RealNW <= bt.p90RealNW && bt.p90RealNW <= bt.best.realNW) ||
  !(stressSuite60.selected.sim.maxRealDrawdown > stressSuite100.selected.sim.maxRealDrawdown)
) {
  console.error('Stress suite cohort ordering or 60/40 bond cushion check FAILED!', {
    cohorts: bt.cohortCount, dd100: stressSuite100.selected.sim.maxRealDrawdown, dd60: stressSuite60.selected.sim.maxRealDrawdown
  });
  process.exit(1);
}
// Verify Career Shock Only is first in STRESS_SCENARIOS & exact UPA 23.3 § 24-H-3 LTD caps
if (
  globalThis.PilotData.STRESS_SCENARIOS[0].id !== 'linear_only' ||
  globalThis.PilotData.LTD_MONTHLY_CAP_BY_YEAR[2023] !== 13656.70 ||
  globalThis.PilotData.LTD_MONTHLY_CAP_BY_YEAR[2027] !== 15975.14
) {
  console.error('STRESS_SCENARIOS order or UPA 23.3 LTD cap table check FAILED!');
  process.exit(1);
}
// UPA 23.3 § 24-H-3 / 24-H-3-a Loss of Medical (permanent Age 60-65 LTD: rate, cap & 2x DC locked at disability date; stops at Age 65)
const medPerm = globalThis.PilotEngine.runStressScenario(
  globalThis.PilotData.cloneDefaults(),
  globalThis.PilotData.clonePayScales(),
  { useHistorical: false, aviationShock: 'medical', medStartAge: 60, targetAge: 65 }
);
if (
  !medPerm.byAge[60].shockFlags.medicalLtd ||
  medPerm.byAge[60].annualPay <= 0 ||
  Math.abs(medPerm.byAge[60].annualPay - medPerm.byAge[64].annualPay) > 0.01 ||
  Math.abs(medPerm.byAge[60].contribMbc - medPerm.byAge[64].contribMbc) > 0.01 ||
  Math.abs(medPerm.byAge[60].contribMbc - medPerm.byAge[60].annualPay * 0.36) > 1 ||
  Math.abs(medPerm.byAge[60].contribTotal - medPerm.byAge[60].contribMbc) > 0.01 ||
  medPerm.byAge[65].annualPay !== 0 || medPerm.byAge[65].contribTotal !== 0
) {
  console.error('Aviation shock UPA 23.3 permanent Loss of Medical check FAILED!', {
    a60: medPerm.byAge[60], a64: medPerm.byAge[64], a65: medPerm.byAge[65]
  });
  process.exit(1);
}
// Verify 2025 onset locks 34% (2x 17%) into 2026+ per "as determined on the Pilot's date of disability"
const def25Med = Object.assign(globalThis.PilotData.getLiveDefaults(new Date(2025, 0, 15)), { birthYear: 1965 });
const med25 = globalThis.PilotEngine.runStressScenario(
  def25Med,
  globalThis.PilotData.clonePayScales(),
  { useHistorical: false, aviationShock: 'medical', medStartAge: 60, targetAge: 65 }
);
if (Math.abs(med25.byAge[61].contribMbc - med25.byAge[61].annualPay * 0.34) > 1) {
  console.error('UPA 23.3 2025 disability onset 34% DC lock check FAILED!', med25.byAge[61]);
  process.exit(1);
}
// UPA23 Temporary Loss of Medical range (Ages 50-53 on LTD, return to flying at Age 54)
const medRange = globalThis.PilotEngine.runStressScenario(
  globalThis.PilotData.cloneDefaults(),
  globalThis.PilotData.clonePayScales(),
  { useHistorical: false, aviationShock: 'medical', medStartAge: 50, medEndAge: 54, targetAge: 65 }
);
const medPerm50 = globalThis.PilotEngine.runStressScenario(
  globalThis.PilotData.cloneDefaults(),
  globalThis.PilotData.clonePayScales(),
  { useHistorical: false, aviationShock: 'medical', medStartAge: 50, targetAge: 65 }
);
if (
  !medRange.byAge[50].shockFlags.medicalLtd || !medRange.byAge[53].shockFlags.medicalLtd ||
  medRange.byAge[54].shockFlags.medicalLtd || medRange.byAge[54].contribTotal <= medRange.byAge[53].contribTotal ||
  !(medRange.atTarget.realNW > medPerm50.atTarget.realNW)
) {
  console.error('Aviation shock UPA23 temporary Loss of Medical range check FAILED!');
  process.exit(1);
}
// Custom Furlough length (4 yrs starting at Age 40) & Custom Stagnation length (8 yrs starting at Age 42)
const furl4 = globalThis.PilotEngine.runStressScenario(
  globalThis.PilotData.cloneDefaults(),
  globalThis.PilotData.clonePayScales(),
  { useHistorical: false, aviationShock: 'furlough2', furloughYears: 4, shockCustomAge: 40, targetAge: 65 }
);
if (
  furl4.byAge[39].annualPay <= 0 ||
  furl4.byAge[40].annualPay !== 0 || furl4.byAge[43].annualPay !== 0 ||
  furl4.byAge[44].annualPay <= 0
) {
  console.error('Custom 4-yr Furlough timeline check FAILED!');
  process.exit(1);
}
const stag8 = globalThis.PilotEngine.runStressScenario(
  globalThis.PilotData.cloneDefaults(),
  globalThis.PilotData.clonePayScales(),
  { useHistorical: false, aviationShock: 'stagnate5', stagnateYears: 8, shockCustomAge: 42, targetAge: 65 }
);
if (
  stag8.byAge[41].shockFlags.stagnate || !stag8.byAge[42].shockFlags.stagnate ||
  !stag8.byAge[49].shockFlags.stagnate || stag8.byAge[50].shockFlags.stagnate
) {
  console.error('Custom 8-yr Industry Stagnation timeline check FAILED!');
  process.exit(1);
}

// Stress SVG chart + Stress PNG canvas checks
const mockStressListeners = {};
const mockStressHit = {
  addEventListener(ev, fn) { mockStressListeners[ev] = fn; },
  getBoundingClientRect() { return { left: 208, width: 730, top: 20, height: 256 }; }
};
const mockStressSvg = {
  attrs: {}, innerHTML: '',
  parentElement: { getBoundingClientRect() { return { left: 0, width: 1104 }; } },
  getBoundingClientRect() { return { left: 0, width: 1104 }; },
  setAttribute(k, v) { this.attrs[k] = v; },
  querySelector(sel) {
    if (sel === '#stress-hit') return mockStressHit;
    if (sel === '#stress-plot-box') return mockPlotBox;
    return mockElem;
  }
};
const mockStressTooltip = { innerHTML: '', style: {}, offsetWidth: 245, classList: { add() {}, remove() {} } };
globalThis.PilotCharts.renderStressChart(mockStressSvg, mockStressTooltip, stressSuite100, { showBand: true });
if (!mockStressSvg.innerHTML.includes('<path') || mockStressSvg.innerHTML.includes('NaN')) {
  console.error('Stress SVG chart render check FAILED!');
  process.exit(1);
}
mockStressListeners.mousemove({ clientX: 938 });
if (!mockStressTooltip.innerHTML.includes('Stressed (Today')) {
  console.error('Stress SVG hover tooltip check FAILED!');
  process.exit(1);
}
let stTextCalls = 0;
canvasBadCoords = 0;
mockCtx.fillText = (txt, x, y) => { stTextCalls++; checkFiniteArgs(x, y); };
const stLight = globalThis.PilotCharts.renderStressCanvas(mockCanvas, stressSuite100, { inputs: globalThis.PilotData.cloneDefaults(), showBand: true, isDark: false });
const stDark = globalThis.PilotCharts.renderStressCanvas(mockCanvas, stressSuite60, { inputs: globalThis.PilotData.cloneDefaults(), showBand: true, isDark: true });
const stressCareerOnly = globalThis.PilotEngine.runStressSuite(
  globalThis.PilotData.cloneDefaults(),
  globalThis.PilotData.clonePayScales(),
  { scenarioId: 'linear_only', timing: 'mid', equityWeight: 1.0, aviationShock: 'furlough2', targetAge: 65 }
);
const stCareerPng = globalThis.PilotCharts.renderStressCanvas(mockCanvas, stressCareerOnly, { inputs: globalThis.PilotData.cloneDefaults(), showBand: true, isDark: false });
mockCtx.fillText = origFillText;
if (!stLight || !stDark || !stCareerPng || !stressCareerOnly.selected || stressCareerOnly.selected.sim.histYearsApplied !== 0 || stressCareerOnly.selected.diffPct >= 0 || canvasBadCoords > 0 || mockCanvas.width !== 2480 || stTextCalls < 120) {
  console.error('Stress PNG Canvas render check FAILED!', { stLight, stDark, stCareerPng, canvasBadCoords, stTextCalls });
  process.exit(1);
}
console.log(`Stress Test Engine, Chart & PNG Check: PASS (98yr S&P=${(spCagr*100).toFixed(2)}% Bond=${(bondCagr*100).toFixed(2)}% CPI=${(cpiCagr*100).toFixed(2)}%, linearErr=$${stressLinearErr.toFixed(4)}, ${bt.cohortCount} cohorts in ${stressMs}ms, 100%Eq DD=${(stressSuite100.selected.sim.maxRealDrawdown*100).toFixed(1)}% vs 60/40 DD=${(stressSuite60.selected.sim.maxRealDrawdown*100).toFixed(1)}%, PNG 0 NaN)`);

// 4g. AGR / Mil-Leave Timing (3-Way Comparison Mode) DOM & SVG Chart check
{
  const agrIds = ['stress-agr-view', 'btn-agr-png', 'in-agrTAFMS', 'in-agrRank', 'in-agrRetireRank', 'in-agrPayYOS', 'in-agrPoints', 'in-agrReinvest', 'sl-agrReinvest', 'in-agrBirthYear', 'in-agrPathCPoints', 'in-agrReserveAge', 'agr-cards-grid', 'agr-svg', 'agr-notes-footer'];
  const missingAgr = agrIds.filter(id => !html.includes(`id="${id}"`));
  if (missingAgr.length || !html.includes('Military Transition Planner')) {
    console.error('Military Transition Planner DOM check FAILED! Missing:', missingAgr);
    process.exit(1);
  }
  const agrSuite = globalThis.PilotEngine.runAgrTimingSuite(
    globalThis.PilotData.cloneDefaults(),
    globalThis.PilotData.clonePayScales(),
    { currentTAFMS: 13.0, rank: 'O-4', payYOS: 16, totalPoints: 4745, milSystem: 'legacy', reinvestPct: 25, highestSeat: 'Widebody CA', targetAge: 65 }
  );
  const mockAgrListeners = {};
  const mockAgrHit = {
    addEventListener(ev, fn) { mockAgrListeners[ev] = fn; },
    getBoundingClientRect() { return { left: 208, width: 730, top: 20, height: 256 }; }
  };
  const mockAgrSvg = {
    attrs: {}, innerHTML: '',
    parentElement: { getBoundingClientRect() { return { left: 0, width: 1104 }; } },
    getBoundingClientRect() { return { left: 0, width: 1104 }; },
    setAttribute(k, v) { this.attrs[k] = v; },
    querySelector(sel) {
      if (sel === '#agr-hit') return mockAgrHit;
      if (sel === '#agr-plot-box') return mockPlotBox;
      return mockElem;
    }
  };
  const mockAgrTooltip = { innerHTML: '', style: {}, offsetWidth: 250, classList: { add() {}, remove() {} } };
  globalThis.PilotCharts.renderAgrTimingChart(mockAgrSvg, mockAgrTooltip, agrSuite, { useReal: true });
  const agrRealSvg = mockAgrSvg.innerHTML;
  mockAgrListeners.mousemove({ clientX: 938 });
  if (!mockAgrTooltip.innerHTML.includes('Path A') || !mockAgrTooltip.innerHTML.includes('Path B') || !mockAgrTooltip.innerHTML.includes('Path C')) {
    console.error('AGR / Mil-Leave Timing SVG hover tooltip check FAILED!');
    process.exit(1);
  }
  globalThis.PilotCharts.renderAgrTimingChart(mockAgrSvg, mockAgrTooltip, agrSuite, { useReal: false });
  const agrNomSvg = mockAgrSvg.innerHTML;
  if (!agrRealSvg.includes('<path') || agrRealSvg.includes('NaN') || !agrNomSvg.includes('<path') || agrNomSvg.includes('NaN')) {
    console.error('AGR / Mil-Leave Timing SVG chart render check FAILED!');
    process.exit(1);
  }
  canvasBadCoords = 0;
  let agrPngCalls = 0;
  const origAgrFillText = mockCtx.fillText;
  mockCtx.fillText = (txt, x, y) => { checkFiniteArgs(x, y); agrPngCalls++; };
  const agrPngLight = globalThis.PilotCharts.renderAgrCanvas(mockCanvas, agrSuite, { useReal: true, isDark: false });
  const agrPngDark = globalThis.PilotCharts.renderAgrCanvas(mockCanvas, agrSuite, { useReal: false, isDark: true });
  mockCtx.fillText = origAgrFillText;
  if (!agrPngLight || !agrPngDark || canvasBadCoords > 0 || mockCanvas.width !== 2480 || agrPngCalls < 70) {
    console.error('AGR / Mil-Leave Timing PNG Canvas render check FAILED!', { agrPngLight, agrPngDark, canvasBadCoords, agrPngCalls });
    process.exit(1);
  }
  console.log(`AGR / Mil-Leave Timing (3-Way) DOM, SVG & PNG Check: PASS (Path A=$${Math.round(agrSuite.pathA.combinedWealthReal).toLocaleString()} | B=$${Math.round(agrSuite.pathB.combinedWealthReal).toLocaleString()} | C=$${Math.round(agrSuite.pathC.combinedWealthReal).toLocaleString()}, Real & Nominal SVG + 2x PNG 0 NaN)`);
}

// 5. Check fictional mid-career pilot scenario (Birth 1994, Hired 2024, $600k starting balances, NB FO -> WB FO -> WB CA, 24% bracket, 3.5% SWR)
const samplePilotInputs = Object.assign(globalThis.PilotData.cloneDefaults(), {
  currentYear: 2027,
  currentMonth: 1,
  yearHired: 2024,
  hireMonth: 3,
  birthYear: 1994,
  birthMonth: 6,
  balIRA: 200000,
  balRoth401k: 300000,
  balTrad401k: 0,
  balBrokerage: 100000,
  balMBCBP: 0,
  withdrawalRate: 0.035,
  emp401kMode: 'Max First',
  coRothMode: 'under_cap',
  coRothCap: 416650,
  seatMilestones: [
    { year: 2027, seat: 'NB FO' },
    { year: 2031, seat: 'WB FO' },
    { year: 2050, seat: 'WB CA' }
  ]
});
const samplePilotModel = globalThis.PilotEngine.runModel(samplePilotInputs, globalThis.PilotData.clonePayScales());
const a65 = samplePilotModel.milestones.find(m => m.age === 65);
console.log(`Sample Fictional Pilot Scenario Check: Age 65 NW=$${Math.round(a65.nw).toLocaleString()} | Real=$${Math.round(a65.realNW).toLocaleString()} | RealMo=$${Math.round(a65.realMo).toLocaleString()}/mo`);

// 6. Check CSS syntax balance (braces)
const openBraces = (css.match(/\{/g) || []).length;
const closeBraces = (css.match(/\}/g) || []).length;
console.log(`CSS Brace Balance Check: ${openBraces} open / ${closeBraces} close -> ${openBraces === closeBraces ? 'PASS' : 'FAIL'}`);
if (openBraces !== closeBraces) process.exit(1);

// 7. Check literal escaped \$ accidentally pasted into index.html (should NOT have \$ in HTML!)
const badEscapes = html.match(/\\\$/g);
console.log(`HTML Escaped Dollar Check: ${badEscapes ? badEscapes.length + ' FOUND!' : '0 (clean)'}`);
if (badEscapes) {
  console.error('Found accidental \\$ in index.html!');
  process.exit(1);
}

// 8. Check all currency inputs use type="text" inputmode="numeric" for comma formatting
const currencyIds = [
  'in-balIRA', 'in-balHSA', 'in-balRoth401k', 'in-balTrad401k', 'in-balBrokerage', 'in-balMBCBP', 'in-balRHA', 'in-balHYSA',
  'in-afterTax401kAmount', 'in-coRothCap', 'in-hsaFixedAmount', 'in-brokerageFixedAmount', 'in-hysaFixedAmount', 'in-spouseFixedAmount',
  'in-goalMonthly'
];
const badCurrencyInputs = currencyIds.filter(id => {
  const m = html.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`));
  return !m || !m[0].includes('type="text"') || !m[0].includes('inputmode="numeric"');
});
console.log(`Currency Comma Inputs Check: ${currencyIds.length - badCurrencyInputs.length}/${currencyIds.length} OK -> ${badCurrencyInputs.length === 0 ? 'PASS' : 'FAIL'}`);
if (badCurrencyInputs.length) {
  console.error('Bad currency inputs:', badCurrencyInputs);
  process.exit(1);
}

// 9. Check HSA DOM controls + Overview & Ledger PNG rendering with HSA enabled (0 NaN)
{
  if (!html.includes('id="in-balHSA"') || !html.includes('id="in-hsaScope"') || !html.includes('id="in-hsaMode"') || !html.includes('id="in-hsaFixedAmount"')) {
    console.error('HSA DOM controls check FAILED!');
    process.exit(1);
  }
  const hsaInputs = Object.assign(globalThis.PilotData.cloneDefaults(), { balHSA: 15000, hsaScope: 'family', hsaMode: 'max' });
  const hsaModel = globalThis.PilotEngine.runModel(hsaInputs, globalThis.PilotData.clonePayScales());
  const hsaOvPng = globalThis.PilotCharts.renderOverviewCanvas(mockCanvas, hsaModel, { inputs: hsaInputs, heroAge: 65, useReal: true, showBands: true, isDark: false });
  const hsaBalPng = globalThis.PilotCharts.renderLedgerCanvas(mockCanvas, hsaModel, { inputs: hsaInputs, ledgerMode: 'balances', isDark: false });
  const hsaConPng = globalThis.PilotCharts.renderLedgerCanvas(mockCanvas, hsaModel, { inputs: hsaInputs, ledgerMode: 'contributions', isDark: true });
  const hsaLimPng = globalThis.PilotCharts.renderLedgerCanvas(mockCanvas, hsaModel, { inputs: hsaInputs, ledgerMode: 'limits', isDark: false });
  if (!hsaModel.meta.hasHSA || !hsaOvPng || !hsaBalPng || !hsaConPng || !hsaLimPng || canvasBadCoords > 0) {
    console.error('HSA PNG render check FAILED!', { hasHSA: hsaModel.meta.hasHSA, canvasBadCoords });
    process.exit(1);
  }
  console.log(`HSA DOM & 2x PNG Check: PASS (Overview + Balances/Contribs/Limits PNGs 0 NaN)`);
}

console.log('\nALL WEB APP INTEGRITY CHECKS PASSED!');
