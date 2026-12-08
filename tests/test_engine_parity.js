const fs = require('fs');
const path = require('path');

const appDir = fs.existsSync(path.resolve(__dirname, '..', 'index.html'))
  ? path.resolve(__dirname, '..')
  : path.resolve(__dirname, '..', 'pilot-retirement-app');
require(path.join(appDir, 'js/data.js'));
require(path.join(appDir, 'js/engine.js'));

const bench = JSON.parse(fs.readFileSync(
  path.join(__dirname, 'v27_benchmark.json'),
  'utf8'
));

const v27SheetInputs = Object.assign(globalThis.PilotData.cloneDefaults(), {
  investmentReturn: 0.10,
  mbcbpReturn: 0.06,
  sensitivityBand: 0.02,
  cola: 0.02,
  colaCycle: false,
  emp401kMode: 'Max First',
  coRothMode: 'under_cap',
  coRothCap: 218250,
  spillCbpPct: 1,
  spill415cToRha: false,
  rhaHourlyRate: 0,
  seatMilestones: [
    { year: 2027, seat: 'NB FO' },
    { year: 2032, seat: 'WB FO' },
    { year: 2053, seat: 'WB CA' }
  ]
});
const res = globalThis.PilotEngine.runModel(v27SheetInputs, bench.payscale);

let maxErr = 0;
function check(label, actual, expected) {
  const err = Math.abs(actual - expected);
  if (err > maxErr) maxErr = err;
  const status = err < 0.02 ? 'PASS' : 'FAIL';
  console.log(`  [${status}] ${label.padEnd(32)} actual=$${actual.toFixed(2).padStart(14)} expected=$${expected.toFixed(2).padStart(14)} err=$${err.toFixed(4)}`);
  if (err >= 0.02) process.exitCode = 1;
}

console.log('=== 1. MILESTONE REPORT PARITY vs LIVE v27.0 GOOGLE SHEET ===');
for (const m of res.milestones) {
  const key = `Age ${m.age}`;
  const exp = bench.bench.milestones[key];
  if (!exp) {
    if (m.age === 25 && m.passed) {
      console.log(`  [PASS] ${key.padEnd(32)} "-" (young-pilot milestone, already passed at Age 31)`);
    } else {
      console.error(`FAIL unexpected milestone ${key}`);
      process.exitCode = 1;
    }
  } else if (exp.nw === '-') {
    if (!m.passed) { console.error(`FAIL ${key} should be passed`); process.exitCode = 1; }
    else console.log(`  [PASS] ${key.padEnd(32)} "-" (already passed)`);
  } else {
    check(`${key} Nominal NW`, m.nw, exp.nw);
    check(`${key} Real NW`, m.realNW, exp.realNW);
    check(`${key} Real Monthly Spend`, m.realMo, exp.realMo);
  }
}

console.log('\n=== 2. +/-2% RETURN SENSITIVITY PARITY (Ages 57, 60, 63, 65, 67; MBCBP Shifts With Band) ===');
const sensAgesActual = res.sensitivityLow.map(m => m.age).join(',');
if (sensAgesActual !== '57,60,63,65,67') {
  console.error(`FAIL sensitivity ages expected 57,60,63,65,67, got ${sensAgesActual}`);
  process.exitCode = 1;
}
// Independent full-model verification with BOTH investmentReturn and mbcbpReturn shifted +/-2%
const resFullLow = globalThis.PilotEngine.runModel(
  Object.assign({}, v27SheetInputs, { investmentReturn: v27SheetInputs.investmentReturn - 0.02, mbcbpReturn: v27SheetInputs.mbcbpReturn - 0.02 }),
  bench.payscale
);
const resFullHigh = globalThis.PilotEngine.runModel(
  Object.assign({}, v27SheetInputs, { investmentReturn: v27SheetInputs.investmentReturn + 0.02, mbcbpReturn: v27SheetInputs.mbcbpReturn + 0.02 }),
  bench.payscale
);
function interpLegacyFixedMbc(model, targetAge, which) {
  const r0 = model.byAge[targetAge];
  const r1 = model.byAge[targetAge + 1];
  const frac = (model.meta.birthMonth - 1) / 12;
  const invKey = which === 'low' ? 'investedLow' : 'investedHigh';
  const nw0 = r0.bal[invKey] + r0.bal.mbcbp;
  const nw1 = r1.bal[invKey] + r1.bal.mbcbp;
  const disc0 = Math.pow(1 + model.meta.infl, (r0.year - model.meta.startYear) - (model.meta.currentMonth - 1) / 12);
  const disc1 = Math.pow(1 + model.meta.infl, (r1.year - model.meta.startYear) - (model.meta.currentMonth - 1) / 12);
  return { nw: nw0 + frac * (nw1 - nw0), realNW: (nw0 / disc0) + frac * ((nw1 / disc1) - (nw0 / disc0)) };
}
for (const m of res.sensitivityLow) {
  const expSheet = bench.bench.low[`Age ${m.age}`];
  const expShifted = globalThis.PilotEngine.getMetricsAtAge(resFullLow, m.age, 'base');
  if (expSheet) {
    const leg = interpLegacyFixedMbc(res, m.age, 'low');
    check(`-2% Age ${m.age} LegacySheet NW`, leg.nw, expSheet.nw);
    check(`-2% Age ${m.age} LegacySheet Real`, leg.realNW, expSheet.realNW);
  }
  check(`-2% Age ${m.age} ShiftedMBCBP NW`, m.nw, expShifted.nw);
  check(`-2% Age ${m.age} ShiftedMBCBP Real`, m.realNW, expShifted.realNW);
}
for (const m of res.sensitivityHigh) {
  const expSheet = bench.bench.high[`Age ${m.age}`];
  const expShifted = globalThis.PilotEngine.getMetricsAtAge(resFullHigh, m.age, 'base');
  if (expSheet) {
    const leg = interpLegacyFixedMbc(res, m.age, 'high');
    check(`+2% Age ${m.age} LegacySheet NW`, leg.nw, expSheet.nw);
    check(`+2% Age ${m.age} LegacySheet Real`, leg.realNW, expSheet.realNW);
  }
  check(`+2% Age ${m.age} ShiftedMBCBP NW`, m.nw, expShifted.nw);
  check(`+2% Age ${m.age} ShiftedMBCBP Real`, m.realNW, expShifted.realNW);
}
// Verify MBCBP actually shifts in Age 65 sensitivity (low < base < high)
const a65Row = res.byAge[65];
if (!(a65Row.bal.mbcbpLow < a65Row.bal.mbcbp && a65Row.bal.mbcbp < a65Row.bal.mbcbpHigh)) {
  console.error('FAIL MBCBP did not shift across sensitivity bands!', { low: a65Row.bal.mbcbpLow, base: a65Row.bal.mbcbp, high: a65Row.bal.mbcbpHigh });
  process.exitCode = 1;
} else {
  console.log(`  [PASS] MBCBP shifts with ±2% band @ Age 65: Low=$${Math.round(a65Row.bal.mbcbpLow).toLocaleString()} < Base=$${Math.round(a65Row.bal.mbcbp).toLocaleString()} < High=$${Math.round(a65Row.bal.mbcbpHigh).toLocaleString()}`);
}

console.log('\n=== 3. AGE 65 TAX-BUCKET BREAKDOWN PARITY ===');
const EXPECTED_BUCKET_NAMES = {
  'Traditional 401k/TSP': 'Traditional 401(k)',
  'Roth 401k/TSP': 'Roth 401(k)'
};
for (let i = 0; i < res.age65TaxBuckets.length; i++) {
  const b = res.age65TaxBuckets[i];
  const exp = bench.bench.taxBuckets[i];
  const expName = EXPECTED_BUCKET_NAMES[exp.name] || exp.name;
  if (b.name !== expName) { console.error(`Name mismatch: ${b.name} vs ${expName}`); process.exitCode = 1; }
  check(`Bucket ${b.name} Bal`, b.bal, exp.bal);
  check(`Bucket ${b.name} RealMo`, b.realMo, exp.realMo);
}

console.log('\n=== 4. EDGE-CASE STRESS TESTS ===');
const edgeCases = [
  { name: 'Profit Sharing 9% + Max mode', patch: { profitSharing: 0.09, emp401kMode: 'Max' } },
  { name: 'Traditional + SECURE 2.0 Roth Catchup', patch: { empContribType: 'Traditional', emp401kMode: 'Max First', coRothMode: 'never' } },
  { name: 'Mid-year Dec start + Brokerage 10%', patch: { currentMonth: 12, brokerageMode: 'pct', brokeragePct: 0.10, balRoth401k: 300000, balIRA: 200000 } },
  { name: 'Already Age 66 (past Age 65)', patch: { birthYear: 1961, currentYear: 2027 } },
  { name: 'Stacked Multi-Year PayScale (2027 + 2029 +15%)', patch: {}, extraScale: true },
  { name: 'Company Roth Never vs Always', patch: { coRothMode: 'always', sensitivityBand: 0.015 } }
];
for (const tc of edgeCases) {
  const inp = Object.assign(globalThis.PilotData.cloneDefaults(), tc.patch);
  const ps = globalThis.PilotData.clonePayScales();
  if (tc.extraScale) {
    for (const r of globalThis.PilotData.clonePayScales()) {
      ps.push({ year: 2029, seat: r.seat, rates: r.rates.map(x => +(x * 1.15).toFixed(2)) });
    }
  }
  const r = globalThis.PilotEngine.runModel(inp, ps);
  const bad = r.rows.some(row => !Number.isFinite(row.bal.totalNW) || !Number.isFinite(row.bal.realNW));
  if (bad) { console.error(`  [FAIL] ${tc.name}: NaN/Inf detected!`); process.exitCode = 1; }
  else {
    const a65 = r.milestones.find(m => m.age === 65);
    console.log(`  [PASS] ${tc.name} -> Age 65 NW=${a65.passed ? '-' : '$' + Math.round(a65.nw).toLocaleString()} | LatestContract=${r.meta.latestContractYear}`);
  }
}

console.log('\n=== 5. NEW FEATURE VERIFICATION (CO ROTH, SENS BANDS, YEAR-BY-YEAR OVERRIDES) ===');
// 5a. Company 401(k) Roth Conversion modes (never / under_cap / always / legacy)
const rNever = globalThis.PilotEngine.runModel(Object.assign(globalThis.PilotData.cloneDefaults(), { coRothMode: 'never' }));
const rAlways = globalThis.PilotEngine.runModel(Object.assign(globalThis.PilotData.cloneDefaults(), { coRothMode: 'always' }));
const rLegacy = globalThis.PilotEngine.runModel({ maxRothBracket: '24% ($416,650)' });
if (rNever.rows.some(r => r.contrib.coRoth > 0)) { console.error('  [FAIL] coRothMode=never had coRoth > 0'); process.exitCode = 1; }
else console.log('  [PASS] coRothMode=never keeps 100% of company 401(k) pre-tax');
if (rAlways.rows.some(r => r.contrib.coTrad > 0)) { console.error('  [FAIL] coRothMode=always had coTrad > 0'); process.exitCode = 1; }
else console.log('  [PASS] coRothMode=always converts 100% of company 401(k) to Roth');
if (Math.abs(rLegacy.rows[0].limits.rothCap - 416650) > 0.01) { console.error('  [FAIL] legacy maxRothBracket fallback failed'); process.exitCode = 1; }
else console.log('  [PASS] legacy maxRothBracket fallback maps to $416,650');

// 5b. Selectable sensitivity bands (1% / 1.5% / 2%)
for (const band of [0.01, 0.015, 0.02]) {
  const rb = globalThis.PilotEngine.runModel(Object.assign(globalThis.PilotData.cloneDefaults(), { sensitivityBand: band }));
  if (Math.abs(rb.meta.sensBand - band) > 1e-9 || Math.abs(rb.meta.nomReturnLow - (rb.meta.nomReturnBase - band)) > 1e-9) {
    console.error(`  [FAIL] sensitivityBand ${band} mismatch`); process.exitCode = 1;
  }
}
console.log('  [PASS] Selectable sensitivity bands (±1%, ±1.5%, ±2%) verified');

// 5c. Additive balance override (+250000 inheritance) & absolute balance override
const baseRun = globalThis.PilotEngine.runModel(globalThis.PilotData.cloneDefaults());
const inhRun = globalThis.PilotEngine.runModel(Object.assign(globalThis.PilotData.cloneDefaults(), {
  balanceOverrides: { '2035': { brokerage: '+250000' } }
}));
const base2035 = baseRun.rows.find(r => r.year === 2035);
const inh2035 = inhRun.rows.find(r => r.year === 2035);
if (
  Math.abs((inh2035.bal.totalNW - base2035.bal.totalNW) - 250000) > 0.01 ||
  Math.abs((inh2035.bal.totalNWLow - base2035.bal.totalNWLow) - 250000) > 0.01 ||
  Math.abs((inh2035.bal.totalNWHigh - base2035.bal.totalNWHigh) - 250000) > 0.01
) {
  console.error('  [FAIL] Additive +250000 inheritance override did not shift base/low/high by $250k');
  process.exitCode = 1;
} else {
  console.log('  [PASS] Additive balance override (+$250k inheritance in 2035) shifts Base, Low & High cleanly');
}

// 5d. Early-career contribution overrides
const lowContribRun = globalThis.PilotEngine.runModel(Object.assign(globalThis.PilotData.cloneDefaults(), {
  contribOverrides: { '2027': { emp401k: 5000, ira: 0 }, '2028': { emp401k: 8000, ira: 2000 } }
}));
if (
  lowContribRun.rows[0].contrib.emp401k !== 5000 ||
  lowContribRun.rows[0].contrib.ira !== 0 ||
  lowContribRun.rows[1].contrib.emp401k !== 8000 ||
  lowContribRun.rows[1].contrib.ira !== 2000 ||
  lowContribRun.rows[2].bal.totalNW >= baseRun.rows[2].bal.totalNW
) {
  console.error('  [FAIL] Contribution overrides did not apply and compound properly');
  process.exitCode = 1;
} else {
  console.log('  [PASS] Contribution overrides (2027/2028) apply cleanly and propagate into future compounding');
}

// 5e. Age 25 milestone shows for young pilots (e.g. Age 22)
const youngRun = globalThis.PilotEngine.runModel(Object.assign(globalThis.PilotData.cloneDefaults(), {
  birthYear: 2005, currentYear: 2027
}));
const ms25 = youngRun.milestones.find(m => m.age === 25);
if (!ms25 || ms25.passed || !Number.isFinite(ms25.nw) || ms25.nw <= 0) {
  console.error('  [FAIL] Age 25 milestone should be active with positive NW for Age 22 pilot');
  process.exitCode = 1;
} else {
  console.log(`  [PASS] Age 25 milestone active for Age 22 pilot (NW=$${Math.round(ms25.nw).toLocaleString()})`);
}

// 5f. Low credit hours (5 hrs/mo) never contributes more Employee 401(k) than annual airline pay
//     and keeps base non-catchup 415(c) additions <= 100% of pay
const lowHrsFirst = globalThis.PilotEngine.runModel(Object.assign(globalThis.PilotData.cloneDefaults(), {
  hoursPerMonth: 5, emp401kMode: 'Max First'
}));
const lowHrsMax = globalThis.PilotEngine.runModel(Object.assign(globalThis.PilotData.cloneDefaults(), {
  hoursPerMonth: 5, emp401kMode: 'Max'
}));
const badFirst = lowHrsFirst.rows.some(r => r.contrib.emp401k > r.annualPay + 0.01);
const badMaxEmp = lowHrsMax.rows.some(r => r.contrib.emp401k > r.annualPay + 0.01);
const badUnder50Total = lowHrsMax.rows.some(r => r.age < 50 && (r.contrib.emp401k + r.contrib.coTrad + r.contrib.coRoth) > r.annualPay + 0.01);
if (badFirst || badMaxEmp || badUnder50Total) {
  console.error('  [FAIL] Low credit hours 401(k) contribution exceeded annual pay!', { badFirst, badMaxEmp, badUnder50Total });
  process.exitCode = 1;
} else {
  console.log(`  [PASS] Low credit hours (5 hrs/mo, Yr1 pay=$${Math.round(lowHrsFirst.rows[0].annualPay).toLocaleString()}): Max First 401k=$${Math.round(lowHrsFirst.rows[0].contrib.emp401k).toLocaleString()}, Max 401k=$${Math.round(lowHrsMax.rows[0].contrib.emp401k).toLocaleString()} + Co=$${Math.round(lowHrsMax.rows[0].contrib.coTrad + lowHrsMax.rows[0].contrib.coRoth).toLocaleString()} (never exceeds pay)`);
}

// 5g. 2026 -> 2027 dual-year IRS Notice 2025-67 -> Notice 2026-66 & PayScale automatic transition
const dec2026Def = Object.assign(globalThis.PilotData.getLiveDefaults(new Date(2026, 11, 5)), {
  yearHired: 2026,
  hireMonth: 12,
  coRothMode: 'under_cap'
});
const r26 = globalThis.PilotEngine.runModel(dec2026Def, globalThis.PilotData.clonePayScales());
const row26 = r26.rows[0];
const row27 = r26.rows[1];
const row28 = r26.rows[2];
if (
  row26.year !== 2026 || row26.limits.c402g !== 24500 || row26.limits.c415 !== 72000 ||
  row26.limits.c401a17 !== 360000 || Math.abs(row26.limits.rothCap - 211400) > 0.01 ||
  Math.abs(row26.payRate - 125.52) > 0.01 ||
  row27.year !== 2027 || row27.limits.c402g !== 25500 || row27.limits.c415 !== 75000 ||
  row27.limits.c401a17 !== 375000 || Math.abs(row27.limits.rothCap - 218250) > 0.01 ||
  row28.year !== 2028 || row28.limits.c402g !== 26000 || row28.limits.c415 !== 77000 ||
  row28.limits.c401a17 !== 385000
) {
  console.error('  [FAIL] 2026 -> 2027 -> 2028 IRS/PayScale step-up mismatch!', {
    r26: { yr: row26.year, rate: row26.payRate, lim: row26.limits },
    r27: { yr: row27.year, rate: row27.payRate, lim: row27.limits },
    r28: { yr: row28.year, rate: row28.payRate, lim: row28.limits }
  });
  process.exitCode = 1;
} else {
  console.log(`  [PASS] 2026 -> 2027 -> 2028 IRS step-up: 2026 ($24.5k/$72k/$360k, Yr1=$${row26.payRate.toFixed(2)}) -> 2027 ($25.5k/$75k/$375k, Yr2 blend=$${row27.payRate.toFixed(2)}) -> 2028 ($26k/$77k/$385k)`);
}

// 5h. Age 50+ Single IRA in 2026 steps 50+ catch-up $8,000 -> $8,500 while preserving $7,500 Single IRA
const r26Single50 = globalThis.PilotEngine.runModel(Object.assign({}, dec2026Def, { birthYear: 1976, irsIRA: 7500, irs50IRA: 2200 }));
if (
  r26Single50.rows[0].limits.c50 !== 8000 || r26Single50.rows[1].limits.c50 !== 8500 ||
  r26Single50.rows[0].limits.ira !== 7500 || r26Single50.rows[1].limits.ira !== 7500 ||
  r26Single50.rows[0].limits.ira50 !== 2200 || r26Single50.rows[1].limits.ira50 !== 2200
) {
  console.error('  [FAIL] 2026->2027 Age 50+ catch-up / Single IRA preservation failed!');
  process.exitCode = 1;
} else {
  console.log('  [PASS] 2026 -> 2027 Age 50+ catch-up ($8,000 -> $8,500) & Single IRA ($7,500) / Dual 50+ IRA ($2,200) preserved');
}

// 5i. Full 2023 -> 2027 UPA23 multi-year test: IRS limits, SECURE 2.0 60-63 turning on in 2025, Single IRA, and 17% -> 18% PRAP DC in Jan 2026
const def23 = globalThis.PilotData.getLiveDefaults(new Date(2023, 0, 15)); // Jan 2023
def23.coRothMode = 'under_cap';
def23.birthYear = 1963; // Turns 60 in 2023, 61 in 2024, 62 in 2025, 63 in 2026, 64 in 2027!
def23.yearHired = 2010; // Yr 12 longevity (full pay)
def23.hireMonth = 1;
def23.seatMilestones = [{ year: 2023, seat: '737 FO' }]; // Under 401(a)(17) so Co 401k + MBCBP = exact yrBcRate * annualPay
def23.emp401kMode = '0'; // Isolate exact company contribution %
const r23 = globalThis.PilotEngine.runModel(def23, globalThis.PilotData.clonePayScales());
const yrMap23 = {};
for (let k = 0; k < 6; k++) yrMap23[r23.rows[k].year] = r23.rows[k];
const coPct = row => (row.contrib.coTrad + row.contrib.coRoth + row.contrib.mbcbp) / row.annualPay;
if (
  Math.abs(def23.bcRate - 0.17) > 1e-6 || !r23.meta.bcSteppedTo18 ||
  yrMap23[2023].limits.c402g !== 22500 || yrMap23[2024].limits.c402g !== 23000 ||
  yrMap23[2025].limits.c402g !== 23500 || yrMap23[2026].limits.c402g !== 24500 || yrMap23[2027].limits.c402g !== 25500 ||
  yrMap23[2023].limits.ira !== 13000 || yrMap23[2024].limits.ira !== 14000 || yrMap23[2025].limits.ira !== 14000 || yrMap23[2026].limits.ira !== 15000 ||
  yrMap23[2023].limits.c6063 !== 0 || yrMap23[2024].limits.c6063 !== 0 || yrMap23[2025].limits.c6063 !== 3750 || yrMap23[2026].limits.c6063 !== 3250 ||
  Math.abs(yrMap23[2023].limits.rothCap - 190750) > 1 || Math.abs(yrMap23[2025].limits.rothCap - 206700) > 1 || Math.abs(yrMap23[2027].limits.rothCap - 218250) > 1 ||
  Math.abs(coPct(yrMap23[2023]) - 0.17) > 1e-4 || Math.abs(coPct(yrMap23[2025]) - 0.17) > 1e-4 ||
  Math.abs(coPct(yrMap23[2026]) - 0.18) > 1e-4 || Math.abs(coPct(yrMap23[2027]) - 0.18) > 1e-4
) {
  console.error('  [FAIL] 2023 -> 2027 UPA23 multi-year IRS / 17%->18% DC check FAILED!', {
    dc23: coPct(yrMap23[2023]), dc25: coPct(yrMap23[2025]), dc26: coPct(yrMap23[2026]),
    c6063: [2023,2024,2025,2026].map(y => yrMap23[y].limits.c6063),
    c402g: [2023,2024,2025,2026,2027].map(y => yrMap23[y].limits.c402g)
  });
  process.exitCode = 1;
} else {
  console.log('  [PASS] 2023 -> 2027 UPA23 step-up: 402(g) $22.5k->$25.5k, IRA $13k->$15k, 60-63 ($0->$0->$3,750->$3,250), PRAP DC 17% (2023-25) -> 18% (Jan 2026+)');
}

// Verify Stress Engine linear parity for 2023 start as well
const st23Linear = globalThis.PilotEngine.runStressScenario(def23, globalThis.PilotData.clonePayScales(), { useHistorical: false, aviationShock: 'none', targetAge: 65 });
const m23A65 = r23.milestones.find(m => m.age === 65);
if (Math.abs(st23Linear.atTarget.nw - m23A65.nw) > 0.05) {
  console.error('  [FAIL] Stress Engine 2023 linear parity mismatch!', Math.abs(st23Linear.atTarget.nw - m23A65.nw));
  process.exitCode = 1;
} else {
  console.log(`  [PASS] Stress Engine 2023 linear parity matches runModel() to $${Math.abs(st23Linear.atTarget.nw - m23A65.nw).toFixed(4)}`);
}

// 5j. Spouse 401(k): max_catchup vs max vs fixed (402g cap default vs 415c cap when allowAbove402g=true), retirement proration, & stress parity
const spBase = Object.assign(globalThis.PilotData.cloneDefaults(), {
  currentYear: 2027,
  currentMonth: 1,
  spouse401kEnabled: true,
  spouseBirthYear: 1977, // Turns 50 in 2027, 60 in 2037!
  spouseBirthMonth: 5,
  spouseRetireYear: 2037,
  spouseRetireMonth: 6, // 6/12 proration in 2037, $0 in 2038+
  spouse401kType: 'Roth',
  spouseAllowAbove402g: false,
  spouse401kMode: 'max_catchup'
});
const spMaxCu = globalThis.PilotEngine.runModel(spBase, globalThis.PilotData.clonePayScales());
const spMaxOnly = globalThis.PilotEngine.runModel(Object.assign({}, spBase, { spouse401kMode: 'max' }), globalThis.PilotData.clonePayScales());
const spFixedEmpCapped = globalThis.PilotEngine.runModel(Object.assign({}, spBase, { spouseAllowAbove402g: false, spouse401kMode: 'fixed', spouseFixedAmount: 50000, spouseAnnualIncrease: 0.05 }), globalThis.PilotData.clonePayScales());
const spFixedAbove402g = globalThis.PilotEngine.runModel(Object.assign({}, spBase, { spouseAllowAbove402g: true, spouse401kMode: 'fixed', spouseFixedAmount: 50000, spouseAnnualIncrease: 0.03 }), globalThis.PilotData.clonePayScales());
const spFixedOver415c = globalThis.PilotEngine.runModel(Object.assign({}, spBase, { spouseAllowAbove402g: true, spouse401kMode: 'fixed', spouseFixedAmount: 150000, spouseAnnualIncrease: 0 }), globalThis.PilotData.clonePayScales());
const spRow27Cu = spMaxCu.rows[0];
const spRow37Cu = spMaxCu.rows.find(r => r.year === 2037);
const spRow38Cu = spMaxCu.rows.find(r => r.year === 2038);
const spRow27Max = spMaxOnly.rows[0];
const spRow27EmpCap = spFixedEmpCapped.rows[0];
const spRow27Fix = spFixedAbove402g.rows[0];
const spRow27Cap = spFixedOver415c.rows[0];
const spLinearStress = globalThis.PilotEngine.runStressScenario(spBase, globalThis.PilotData.clonePayScales(), { useHistorical: false, aviationShock: 'none', targetAge: 65 });
const spFurloughStress = globalThis.PilotEngine.runStressScenario(spBase, globalThis.PilotData.clonePayScales(), { useHistorical: false, aviationShock: 'furlough2', furloughYears: 2, shockCustomAge: 31, targetAge: 65 });
const spA65 = spMaxCu.milestones.find(m => m.age === 65);
// In 2037 (10 yrs @ 3% infl), Spouse turns 60 (Pilot is 41!): 402(g)=$34,000 + 50+=$11,000 + 60-63=$4,000 = $49,000 * 6/12 = $24,500
const expectedSp37 = (globalThis.PilotEngine.floorMath(25500 * Math.pow(1.03, 10), 500)
  + globalThis.PilotEngine.floorMath(8500 * Math.pow(1.03, 10), 500)
  + globalThis.PilotEngine.floorMath(3250 * Math.pow(1.03, 10), 500)) * 0.5;
if (
  Math.abs(spRow27Cu.contrib.spouse401k - (25500 + 8500)) > 0.01 ||
  Math.abs(spRow27Max.contrib.spouse401k - 25500) > 0.01 ||
  Math.abs(spRow27EmpCap.contrib.spouse401k - (25500 + 8500)) > 0.01 ||
  Math.abs(spRow27Fix.contrib.spouse401k - 50000) > 0.01 ||
  Math.abs(spRow27Cap.contrib.spouse401k - (75000 + 8500)) > 0.01 ||
  Math.abs(spRow37Cu.contrib.spouse401k - expectedSp37) > 0.01 ||
  spRow38Cu.contrib.spouse401k !== 0 ||
  Math.abs(spLinearStress.atTarget.nw - spA65.nw) > 0.05 ||
  Math.abs(spFurloughStress.rows[0].contribSpouse - (25500 + 8500)) > 0.01
) {
  console.error('  [FAIL] Spouse 401(k) test failed!', {
    cu27: spRow27Cu.contrib.spouse401k,
    max27: spRow27Max.contrib.spouse401k,
    empCap27: spRow27EmpCap.contrib.spouse401k,
    fix27: spRow27Fix.contrib.spouse401k,
    cap27: spRow27Cap.contrib.spouse401k,
    cu37: spRow37Cu.contrib.spouse401k,
    cu38: spRow38Cu.contrib.spouse401k,
    stressErr: Math.abs(spLinearStress.atTarget.nw - spA65.nw),
    furlSpouse: spFurloughStress.rows[0].contribSpouse
  });
  process.exitCode = 1;
} else {
  console.log(`  [PASS] Spouse 401(k): 402g+CU Cap=$${spRow27EmpCap.contrib.spouse401k.toLocaleString()}, MaxOnly=$${spRow27Max.contrib.spouse401k.toLocaleString()}, MatchFixed=$${spRow27Fix.contrib.spouse401k.toLocaleString()}, 415c+CU Cap=$${spRow27Cap.contrib.spouse401k.toLocaleString()}, RetProrate=${Math.round(spRow37Cu.contrib.spouse401k)}, StressErr=$${Math.abs(spLinearStress.atTarget.nw - spA65.nw).toFixed(4)}`);
}

// 5k. Bankruptcy / Pay Cut Stress Test (35% cut starting in 2042 = Age 46: 0% emp default vs 15% post-cut emp rate + COLA math)
const bkInputs = Object.assign(globalThis.PilotData.cloneDefaults(), {
  currentYear: 2027,
  currentMonth: 1,
  yearHired: 2027,
  hireMonth: 1,
  birthYear: 1996, // Age 31 in 2027 -> Age 46 in 2042 (15 yrs in, Yr 12 longevity)
  seatMilestones: [{ year: 2027, seat: '777/787 CA' }],
  cola: 0.02,
  profitSharing: 0.04
});
const bkBase = globalThis.PilotEngine.runModel(bkInputs, globalThis.PilotData.clonePayScales());
const bkZeroFreeze = globalThis.PilotEngine.runStressScenario(bkInputs, globalThis.PilotData.clonePayScales(), {
  useHistorical: false, aviationShock: 'bankruptcy', bankruptcyYear: 2042, bankruptcyCutPct: 0.35, bankruptcyFreezeYrs: 0, bankruptcyEmpPct: 0, targetAge: 65
});
const bkThreeFreeze = globalThis.PilotEngine.runStressScenario(bkInputs, globalThis.PilotData.clonePayScales(), {
  useHistorical: false, aviationShock: 'bankruptcy', bankruptcyYear: 2042, bankruptcyCutPct: 0.35, bankruptcyFreezeYrs: 3, bankruptcyEmpPct: 0, targetAge: 65
});
const bkPostCut15 = globalThis.PilotEngine.runStressScenario(bkInputs, globalThis.PilotData.clonePayScales(), {
  useHistorical: false, aviationShock: 'bankruptcy', bankruptcyYear: 2042, bankruptcyCutPct: 0.35, bankruptcyFreezeYrs: 0, bankruptcyEmpPct: 0.15, targetAge: 65
});
const b45 = bkBase.byAge[45].annualPay;
const b46 = bkBase.byAge[46].annualPay;
const z45 = bkZeroFreeze.byAge[45].annualPay;
const z46 = bkZeroFreeze.byAge[46].annualPay;
const z47 = bkZeroFreeze.byAge[47].annualPay;
const f46 = bkThreeFreeze.byAge[46].annualPay;
const f47 = bkThreeFreeze.byAge[47].annualPay;
const f48 = bkThreeFreeze.byAge[48].annualPay;
const f49 = bkThreeFreeze.byAge[49].annualPay;
// At bankruptcyEmpPct=0: total contributions in Age 46 = ONLY Company 18% DC on z46 + $1/hr RHA credit (0% emp 401k/IRA/brok)
const z46CoOnly = z46 * 0.18 + (bkInputs.hoursPerMonth || 75) * 12;
const z46Contrib0 = bkZeroFreeze.byAge[46].contribTotal;
// At bankruptcyEmpPct=0.15: total contributions in Age 46 = Company 18% DC + 15% personal savings budget
const z46Contrib15 = bkPostCut15.byAge[46].contribTotal;
// Verify 2045 IRS inflation projection (75k * 1.03^18 floored to $500 = $127,500) so $73k manual spouse input with Match enabled is never falsely capped in 2045!
const irs2045 = globalThis.PilotData.getIrsForYear(2045, 0.03);
const sp2045 = globalThis.PilotEngine.runModel(Object.assign(globalThis.PilotData.cloneDefaults(), {
  currentYear: 2045, currentMonth: 1, birthYear: 2000,
  irs415c: irs2045.irs415c, irs402g: irs2045.irs402g, irs401a17: irs2045.irs401a17,
  spouse401kEnabled: true, spouseBirthYear: 2000, spouseRetireYear: 2065, spouseRetireMonth: 12,
  spouseAllowAbove402g: true, spouse401kMode: 'fixed', spouseFixedAmount: 73000, spouseAnnualIncrease: 0
}), globalThis.PilotData.clonePayScales());
// 5l. Fixed Brokerage Mode (prorated Yr 1 + annual % increase + Stress linear parity + Goal Solver compatibility)
const brokFixInputs = Object.assign(globalThis.PilotData.cloneDefaults(), {
  currentYear: 2027, currentMonth: 7, // 6/12 proration in Year 1
  brokerageMode: 'fixed', brokerageFixedAmount: 12000, brokerageAnnualIncrease: 0.05
});
const brokFixModel = globalThis.PilotEngine.runModel(brokFixInputs, globalThis.PilotData.clonePayScales());
const brokFixStress = globalThis.PilotEngine.runStressScenario(brokFixInputs, globalThis.PilotData.clonePayScales(), { useHistorical: false, aviationShock: 'none', targetAge: 65 });
const brokFixA65 = brokFixModel.milestones.find(m => m.age === 65);
const brokFixGoal = globalThis.PilotEngine.solveRetirementGoal(brokFixInputs, globalThis.PilotData.clonePayScales(), 30000, 60);
const bkSuite0 = globalThis.PilotEngine.runStressSuite(bkInputs, globalThis.PilotData.clonePayScales(), {
  scenarioId: 'linear_only', targetAge: 65, aviationShock: 'bankruptcy',
  bankruptcyCutPct: 0.35, bankruptcyFreezeYrs: 3, bankruptcyYear: 2042, bankruptcyEmpPct: 0
});
const bkSuite15 = globalThis.PilotEngine.runStressSuite(bkInputs, globalThis.PilotData.clonePayScales(), {
  scenarioId: 'linear_only', targetAge: 65, aviationShock: 'bankruptcy',
  bankruptcyCutPct: 0.35, bankruptcyFreezeYrs: 3, bankruptcyYear: 2042, bankruptcyEmpPct: 0.15
});
if (
  Math.abs(z45 - b45) > 0.01 ||
  Math.abs(z46 - b46 * 0.65) > 0.01 ||
  Math.abs(z47 - z46 * 1.02) > 0.01 ||
  Math.abs(z46Contrib0 - z46CoOnly) > 0.05 ||
  Math.abs(z46Contrib15 - (z46CoOnly + z46 * 0.15)) > 0.05 ||
  bkSuite15.bankruptcyYear !== 2042 ||
  Math.abs(bkSuite15.bankruptcyEmpPct - 0.15) > 1e-6 ||
  !(bkSuite15.backtest.p50RealNW > bkSuite0.backtest.p50RealNW) ||
  Math.abs(f47 - f46) > 0.01 ||
  Math.abs(f48 - f46) > 0.01 ||
  Math.abs(f49 - (f46 * 1.04 * 1.02)) > 0.05 ||
  !(bkThreeFreeze.atTarget.realNW < bkZeroFreeze.atTarget.realNW && bkZeroFreeze.atTarget.realNW < bkPostCut15.atTarget.realNW && bkPostCut15.atTarget.realNW < bkBase.milestones.find(m => m.age === 65).realNW) ||
  irs2045.irs415c !== 127500 ||
  Math.abs(sp2045.rows[0].contrib.spouse401k - 73000) > 0.01 ||
  globalThis.PilotData.cloneDefaults().brokerageMode !== 'none' ||
  Math.abs(brokFixModel.rows[0].contrib.brokerage - 6000) > 0.01 ||
  Math.abs(brokFixModel.rows[1].contrib.brokerage - 12600) > 0.01 ||
  Math.abs(brokFixModel.rows[2].contrib.brokerage - 13230) > 0.01 ||
  Math.abs(brokFixStress.atTarget.nw - brokFixA65.nw) > 0.05 ||
  brokFixGoal.baseSol.stage !== '401k_ira_brok'
) {
  console.error('  [FAIL] Bankruptcy / 2045 IRS / Fixed Brokerage test failed!', {
    z46Contrib0, z46CoOnly, z46Contrib15, irs415c2045: irs2045.irs415c, sp45: sp2045.rows[0].contrib.spouse401k,
    brok0: brokFixModel.rows[0].contrib.brokerage, brok1: brokFixModel.rows[1].contrib.brokerage,
    brokStressErr: Math.abs(brokFixStress.atTarget.nw - brokFixA65.nw), brokGoalStage: brokFixGoal.baseSol.stage
  });
  process.exitCode = 1;
} else {
  console.log(`  [PASS] Bankruptcy -35% (2042): 0% Emp Contrib=$${Math.round(z46Contrib0).toLocaleString()} (Co DC only), 15% Emp=$${Math.round(z46Contrib15).toLocaleString()}; 2045 415(c)=$${irs2045.irs415c.toLocaleString()}`);
  console.log(`  [PASS] Fixed Brokerage ($12k +5%/yr, Jul start): Yr1=$${brokFixModel.rows[0].contrib.brokerage.toLocaleString()}, Yr2=$${brokFixModel.rows[1].contrib.brokerage.toLocaleString()}, Yr3=$${brokFixModel.rows[2].contrib.brokerage.toLocaleString()}, StressErr=$${Math.abs(brokFixStress.atTarget.nw - brokFixA65.nw).toFixed(4)}, GoalSolver=${brokFixGoal.baseSol.stage}`);
}

// 5m. Repeating 2-Yr Negotiation Pause / 4-Yr Active Contract COLA Cycle & 2.75% Default
const defCola = globalThis.PilotData.cloneDefaults();
const liveDefCola = globalThis.PilotData.getLiveDefaults(new Date(2026, 11, 6));
const cycInputs = Object.assign(globalThis.PilotData.cloneDefaults(), {
  currentYear: 2027,
  currentMonth: 1,
  yearHired: 2010, // Yr 12 longevity throughout so payRate isolates pure COLA steps
  hireMonth: 1,
  birthYear: 1996,
  seatMilestones: [{ year: 2027, seat: '777/787 CA' }]
});
const cycModel = globalThis.PilotEngine.runModel(cycInputs, globalThis.PilotData.clonePayScales());
const cycByYr = {};
for (const r of cycModel.rows) cycByYr[r.year] = r;
const expectedCycleSchedule = [
  [2027, 0, 'contract'],
  [2028, 0, 'pause'], [2029, 0, 'pause'],
  [2030, 1, 'active'], [2031, 2, 'active'], [2032, 3, 'active'], [2033, 4, 'active'],
  [2034, 4, 'pause'], [2035, 4, 'pause'],
  [2036, 5, 'active'], [2037, 6, 'active'], [2038, 7, 'active'], [2039, 8, 'active'],
  [2040, 8, 'pause'], [2041, 8, 'pause'],
  [2042, 9, 'active']
];
const badSched = expectedCycleSchedule.filter(([yr, yrs, ph]) =>
  !cycByYr[yr] || cycByYr[yr].colaYears !== yrs || cycByYr[yr].colaPhase !== ph
);
// Purchasing power erosion check when COLA === Inflation (3% === 3%)
const eqColaModel = globalThis.PilotEngine.runModel(
  Object.assign({}, cycInputs, { cola: 0.03, inflationRate: 0.03 }),
  globalThis.PilotData.clonePayScales()
);
const eq2027 = eqColaModel.rows.find(r => r.year === 2027);
const eq2055 = eqColaModel.rows.find(r => r.year === 2055);
// Stagnation overlapping a 2-year negotiation pause (2033-2036: active, pause, pause, active) must never drop pay
const stagOverlap = globalThis.PilotEngine.runStressScenario(
  cycInputs,
  globalThis.PilotData.clonePayScales(),
  { useHistorical: false, aviationShock: 'stagnate5', stagnateYears: 4, shockCustomAge: 37, targetAge: 65 } // Age 37 = 2033
);
const stByYr = {};
for (const r of stagOverlap.rows) stByYr[r.year] = r;
// LTD monthly cap follows the exact same 2-yr pause / 4-yr active cycle
const ltd33 = globalThis.PilotData.getLtdMonthlyCap(2033, 2027, 0.0275, 1);
const ltd34 = globalThis.PilotData.getLtdMonthlyCap(2034, 2027, 0.0275, 1);
const ltd35 = globalThis.PilotData.getLtdMonthlyCap(2035, 2027, 0.0275, 1);
const ltd36 = globalThis.PilotData.getLtdMonthlyCap(2036, 2027, 0.0275, 1);
if (
  Math.abs(defCola.cola - 0.0275) > 1e-9 ||
  Math.abs(liveDefCola.cola - 0.0275) > 1e-9 ||
  badSched.length > 0 ||
  Math.abs(cycByYr[2034].payRate - cycByYr[2033].payRate) > 1e-6 ||
  Math.abs(cycByYr[2035].payRate - cycByYr[2033].payRate) > 1e-6 ||
  Math.abs(cycByYr[2036].payRate - cycByYr[2035].payRate * 1.0275) > 1e-4 ||
  !(eq2055.annualPayReal < eq2027.annualPayReal * 0.85) ||
  Math.abs(stByYr[2033].annualPay - stByYr[2032].annualPay) > 0.01 ||
  Math.abs(stByYr[2034].annualPay - stByYr[2032].annualPay) > 0.01 ||
  Math.abs(stByYr[2035].annualPay - stByYr[2032].annualPay) > 0.01 ||
  Math.abs(stByYr[2036].annualPay - stByYr[2032].annualPay) > 0.01 ||
  Math.abs(stByYr[2037].annualPay - stByYr[2032].annualPay * 1.0275) > 0.05 ||
  Math.abs(ltd34 - ltd33) > 1e-6 ||
  Math.abs(ltd35 - ltd33) > 1e-6 ||
  Math.abs(ltd36 - ltd35 * 1.0275) > 1e-4
) {
  console.error('  [FAIL] Repeating 4-yr active / 2-yr pause COLA cycle check FAILED!', {
    defCola: defCola.cola, badSched,
    p33: cycByYr[2033].payRate, p34: cycByYr[2034].payRate, p36: cycByYr[2036].payRate,
    eqReal27: eq2027.annualPayReal, eqReal55: eq2055.annualPayReal,
    st32: stByYr[2032].annualPay, st34: stByYr[2034].annualPay, st37: stByYr[2037].annualPay,
    ltd33, ltd34, ltd36
  });
  process.exitCode = 1;
} else {
  console.log(`  [PASS] 2.75% Default & Repeating 4-on/2-off COLA Cycle: 2028-29 pause, 2030-33 active, 2034-35 pause ($${cycByYr[2034].payRate.toFixed(2)}), 2036 +2.75% ($${cycByYr[2036].payRate.toFixed(2)}); COLA=Infl (3%) erodes real pay ${((eq2055.annualPayReal / eq2027.annualPayReal - 1) * 100).toFixed(1)}% by 2055; Stagnation-over-pause & LTD cap verified`);
}

// 5n. Custom 767-400 % Mix Bias on 757/767 Flying & 757/764 Labeling
const mixBaseInputs = Object.assign(globalThis.PilotData.cloneDefaults(), {
  currentYear: 2027,
  currentMonth: 1,
  yearHired: 2010, // Yr 12 longevity throughout
  hireMonth: 1,
  birthYear: 1996,
  seatMilestones: [
    { year: 2027, seat: '757/767 FO' },
    { year: 2028, seat: '757/767 CA' },
    { year: 2030, seat: 'Narrowbody CA' }
  ]
});
const mix0 = globalThis.PilotEngine.runModel(Object.assign({}, mixBaseInputs, { pct764: 0 }), globalThis.PilotData.clonePayScales());
const mix25 = globalThis.PilotEngine.runModel(Object.assign({}, mixBaseInputs, { pct764: 0.25 }), globalThis.PilotData.clonePayScales());
const mix100 = globalThis.PilotEngine.runModel(Object.assign({}, mixBaseInputs, { pct764: 1.0 }), globalThis.PilotData.clonePayScales());
const mixStress35 = globalThis.PilotEngine.runStressScenario(
  Object.assign({}, mixBaseInputs, { pct764: 0.35 }),
  globalThis.PilotData.clonePayScales(),
  { useHistorical: false, aviationShock: 'none', targetAge: 65 }
);
const mixModel35 = globalThis.PilotEngine.runModel(Object.assign({}, mixBaseInputs, { pct764: 0.35 }), globalThis.PilotData.clonePayScales());
const mix35A65 = mixModel35.milestones.find(m => m.age === 65);
const expFo25 = 284.86 * 0.75 + 340.35 * 0.25;
const expCa25 = 417.07 * 0.75 + 498.25 * 0.25;
if (
  mix0.rows[0].seat !== '757/767 FO' ||
  Math.abs(mix0.rows[0].payRate - 284.86) > 0.01 ||
  mix0.rows[1].seat !== '757/767 CA' ||
  Math.abs(mix0.rows[1].payRate - 417.07) > 0.01 ||
  mix25.rows[0].seat !== '757/764 FO' ||
  Math.abs(mix25.rows[0].payRate - expFo25) > 0.01 ||
  mix25.rows[1].seat !== '757/764 CA' ||
  Math.abs(mix25.rows[1].payRate - expCa25) > 0.01 ||
  mix25.rows[3].seat !== 'Narrowbody CA' ||
  Math.abs(mix25.rows[3].payRate - mix0.rows[3].payRate) > 1e-6 ||
  mix100.rows[0].seat !== '757/764 FO' ||
  Math.abs(mix100.rows[0].payRate - 340.35) > 0.01 ||
  mix100.rows[1].seat !== '757/764 CA' ||
  Math.abs(mix100.rows[1].payRate - 498.25) > 0.01 ||
  mixStress35.rows[0].seat !== '757/764 FO' ||
  Math.abs(mixStress35.atTarget.nw - mix35A65.nw) > 0.05
) {
  console.error('  [FAIL] Custom 767-400 % mix bias / 757/764 labeling check FAILED!', {
    m0: [mix0.rows[0].seat, mix0.rows[0].payRate, mix0.rows[1].seat, mix0.rows[1].payRate],
    m25: [mix25.rows[0].seat, mix25.rows[0].payRate, mix25.rows[1].seat, mix25.rows[1].payRate],
    m100: [mix100.rows[0].seat, mix100.rows[0].payRate, mix100.rows[1].seat, mix100.rows[1].payRate],
    stressErr: Math.abs(mixStress35.atTarget.nw - mix35A65.nw)
  });
  process.exitCode = 1;
} else {
  console.log(`  [PASS] 767-400 Mix Bias: 0% -> 757/767 ($${mix0.rows[1].payRate.toFixed(2)}), 25% -> 757/764 ($${mix25.rows[1].payRate.toFixed(2)}), 100% -> 757/764 ($${mix100.rows[1].payRate.toFixed(2)}=WB); NB untouched; StressErr=$${Math.abs(mixStress35.atTarget.nw - mix35A65.nw).toFixed(4)}`);
}

// 5o. Military Leave (AGR / Orders) USERRA Lump-Sum PRAP & MBCBP Make-Up
{
  const milBase = Object.assign(globalThis.PilotData.cloneDefaults(), {
    currentYear: 2027,
    currentMonth: 1,
    yearHired: 2024,
    hireMonth: 2,
    birthYear: 1996,
    hoursPerMonth: 75,
    profitSharing: 0.04,
    emp401kMode: 'Max First',
    iraMode: 'Max',
    coRothMode: 'never',
    brokerageMode: 'fixed',
    brokerageFixedAmount: 12000,
    spouse401kEnabled: true,
    spouseBirthYear: 1996,
    spouse401kMode: 'fixed',
    spouseFixedAmount: 15000
  });
  const ps = globalThis.PilotData.clonePayScales();
  const mActive = globalThis.PilotEngine.runModel(Object.assign({}, milBase, { milLeaveEnabled: false }), ps);
  const mMil = globalThis.PilotEngine.runModel(Object.assign({}, milBase, {
    milLeaveEnabled: true,
    milLeaveStart: 2028,
    milLeaveEnd: 2030
  }), ps);
  const r28 = mMil.rows.find(r => r.year === 2028);
  const r29 = mMil.rows.find(r => r.year === 2029);
  const r30 = mMil.rows.find(r => r.year === 2030);
  const r31 = mMil.rows.find(r => r.year === 2031);
  const r31Base = mActive.rows.find(r => r.year === 2031);
  const expSumPrap = r28.milAccruedPrap + r29.milAccruedPrap + r30.milAccruedPrap;
  const expSumMbc = r28.milAccruedMbcbp + r29.milAccruedMbcbp + r30.milAccruedMbcbp;

  // Verify Stress Test linear parity with Military Leave active
  const mMilStress = globalThis.PilotEngine.runStressScenario(
    Object.assign({}, milBase, { milLeaveEnabled: true, milLeaveStart: 2028, milLeaveEnd: 2030 }),
    ps,
    { useHistorical: false, aviationShock: 'none', targetAge: 65 }
  );
  const milA65 = mMil.milestones.find(m => m.age === 65);
  const actA65 = mActive.milestones.find(m => m.age === 65);
  const stressErr = Math.abs(mMilStress.atTarget.nw - milA65.nw);

  // Verify Traditional employee election + age 50+ catch-up does NOT trigger bogus SECURE 2.0 rothCU from USERRA lump sum
  const tradMil = globalThis.PilotEngine.runModel(Object.assign({}, milBase, {
    birthYear: 1974, // Age 53 in 2027, Age 57 in 2031
    yearHired: 2010, // Senior Widebody CA with MBCBP spill
    empContribType: 'Traditional',
    catchup50: true,
    seatMilestones: [{ year: 2027, seat: 'Widebody CA' }],
    milLeaveEnabled: true,
    milLeaveStart: 2028,
    milLeaveEnd: 2030
  }), ps);
  const t31 = tradMil.rows.find(r => r.year === 2031);
  const t32 = tradMil.rows.find(r => r.year === 2032);
  // Check that Roth 401k in 2032 did NOT absorb the ~$200k+ Traditional USERRA lump sum!
  const rothJump = t32.bal.roth401k - t31.bal.roth401k * (1 + milBase.investmentReturn);

  // Verify Mid-Tour start (2025-2028, starting in 2027) includes 2025 (17% DC) + 2026 (18% DC) prior accrual
  const midMil = globalThis.PilotEngine.runModel(Object.assign({}, milBase, {
    milLeaveEnabled: true,
    milLeaveStart: 2025,
    milLeaveEnd: 2028
  }), ps);
  const mid27 = midMil.rows.find(r => r.year === 2027);
  const mid28 = midMil.rows.find(r => r.year === 2028);
  const mid29 = midMil.rows.find(r => r.year === 2029);

  if (
    !r28.milLeave || !r29.milLeave || !r30.milLeave || r31.milLeave ||
    r28.annualPay !== 0 || r29.annualPay !== 0 || r30.annualPay !== 0 ||
    r28.longevity !== 5 || r29.longevity !== 6 || r30.longevity !== 7 || r31.longevity !== 8 ||
    r28.contrib.emp401k !== 0 || r28.contrib.ira <= 0 || r28.contrib.coTrad !== 0 || r28.contrib.brokerage !== 12000 ||
    r28.contrib.spouse401k !== 15000 ||
    Math.abs(r31.milMakeupPrap - expSumPrap) > 0.01 ||
    Math.abs(r31.milMakeupMbcbp - expSumMbc) > 0.01 ||
    Math.abs((r31.contrib.coTrad - r31Base.contrib.coTrad) - expSumPrap) > 0.05 ||
    !(milA65.nw < actA65.nw) ||
    stressErr > 0.05 ||
    !(t31.milMakeupMbcbp > 0) ||
    rothJump > t31.contrib.emp401k + 1 ||
    midMil.meta.milLeaveYears !== 4 ||
    !(mid29.milMakeupPrap > mid27.milAccruedPrap + mid28.milAccruedPrap + 20000)
  ) {
    console.error('  [FAIL] Military Leave (AGR / USERRA) check FAILED!', {
      r28: { pay: r28.annualPay, lon: r28.longevity, accPrap: r28.milAccruedPrap, sp: r28.contrib.spouse401k },
      r31: { coTrad: r31.contrib.coTrad, baseCoTrad: r31Base.contrib.coTrad, mkPrap: r31.milMakeupPrap, expSumPrap },
      milA65: milA65.nw, actA65: actA65.nw, stressErr,
      tradSenior: { mkPrap: t31.milMakeupPrap, mkMbc: t31.milMakeupMbcbp, rothJump, emp401k: t31.contrib.emp401k },
      midTour: { yrs: midMil.meta.milLeaveYears, mk29: mid29.milMakeupPrap, inLoop: mid27.milAccruedPrap + mid28.milAccruedPrap }
    });
    process.exitCode = 1;
  } else {
    console.log(`  [PASS] Military Leave (USERRA 2028-30 -> 2031): LumpSum=$${Math.round(r31.milMakeupTotal).toLocaleString()} (0% lost earnings), Longevity intact (Yr 8), IRA ($${Math.round(r28.contrib.ira).toLocaleString()}) & Brokerage ($${Math.round(r28.contrib.brokerage).toLocaleString()}) & Spouse 401k intact, Senior MBCBP=$${Math.round(t31.milMakeupMbcbp).toLocaleString()}, Trad 414(u) rothJump=$${Math.round(rothJump).toLocaleString()}, Mid-Tour 4yr=$${Math.round(mid29.milMakeupTotal).toLocaleString()}, StressErr=$${stressErr.toFixed(4)}`);
  }
}

// 5p. Real Estate (Section 6): Primary Residence + Investment Property (Principal Paydown, Appreciation, Cash Flow, No-SWR Equity, Reinvest, Goal Solver & Stress Parity)
{
  const reBase = Object.assign(globalThis.PilotData.cloneDefaults(), {
    currentYear: 2027,
    currentMonth: 1,
    birthYear: 1996,
    birthMonth: 5,
    inflationRate: 0.03,
    withdrawalRate: 0.04
  });
  const ps = globalThis.PilotData.clonePayScales();
  const mNoRe = globalThis.PilotEngine.runModel(reBase, ps);
  const a65Base = mNoRe.milestones.find(m => m.age === 65);

  // 1) Primary Residence only: boosts Total NW, NEVER boosts Monthly Spend (no SWR on illiquid equity!)
  const mPrimary = globalThis.PilotEngine.runModel(Object.assign({}, reBase, {
    properties: [{
      name: 'Primary Home',
      type: 'primary',
      value: 600000,
      balance: 400000,
      rate: 0.06,
      yearsLeft: 20,
      appreciation: 0.03,
      monthlyCashFlow: 0
    }]
  }), ps);
  const a65Prim = mPrimary.milestones.find(m => m.age === 65);
  const primRow20 = mPrimary.rows[20]; // After 20 yrs -> mortgage paid off to $0

  // 2) Investment Property: NOI grows with inflation while fixed P&I drops to $0 at payoff -> cash flow jumps to full NOI!
  const invProp = {
    name: 'Rental #1',
    type: 'investment',
    value: 450000,
    balance: 320000,
    rate: 0.0625,
    yearsLeft: 25,
    appreciation: 0.03,
    monthlyCashFlow: 400
  };
  const expPI = globalThis.PilotEngine.computeMonthlyPI(320000, 0.0625, 25);
  const expBaseNOI = 400 + expPI;
  const mInv = globalThis.PilotEngine.runModel(Object.assign({}, reBase, {
    reReinvestCashFlow: false,
    properties: [invProp]
  }), ps);
  const a65Inv = mInv.milestones.find(m => m.age === 65);
  const invRow26 = mInv.rows[26]; // Paid off after 25 yrs

  // 3) Reinvest positive rental cash flow into Brokerage + Stress Test linear parity + Goal Solver
  const mReinv = globalThis.PilotEngine.runModel(Object.assign({}, reBase, {
    reReinvestCashFlow: true,
    properties: [invProp]
  }), ps);
  const a65Reinv = mReinv.milestones.find(m => m.age === 65);
  const stReinv = globalThis.PilotEngine.runStressScenario(
    Object.assign({}, reBase, { reReinvestCashFlow: true, properties: [invProp] }),
    ps,
    { useHistorical: false, aviationShock: 'none', targetAge: 65 }
  );
  const reStressErr = Math.abs(stReinv.atTarget.nw - a65Reinv.nw);
  const reStressMoErr = Math.abs(stReinv.atTarget.realMo - a65Reinv.realMo);
  const gsNoRe = globalThis.PilotEngine.solveRetirementGoal(reBase, ps, 15000, 60);
  const gsInv = globalThis.PilotEngine.solveRetirementGoal(
    Object.assign({}, reBase, { reReinvestCashFlow: false, properties: [invProp] }),
    ps, 15000, 60
  );

  if (
    !mPrimary.meta.hasRealEstate || mPrimary.meta.hasInvestmentProperty ||
    Math.abs(mPrimary.currently.reEquity - 200000) > 1 ||
    primRow20.re.debt !== 0 ||
    Math.abs(a65Prim.realMo - a65Base.realMo) > 0.01 ||
    !(a65Prim.realNW > a65Base.realNW + 590000) ||
    !mInv.meta.hasInvestmentProperty ||
    Math.abs(mInv.currently.reMo - 400) > 0.5 ||
    invRow26.re.debt !== 0 ||
    Math.abs(a65Inv.reRealMo - expBaseNOI) > 1.5 ||
    Math.abs((a65Inv.realMo - a65Base.realMo) - expBaseNOI) > 1.5 ||
    !(a65Reinv.portfolioRealNW > a65Inv.portfolioRealNW + 100000) ||
    reStressErr > 0.05 || reStressMoErr > 0.05 ||
    !(gsInv.requiredRealNW < gsNoRe.requiredRealNW - 100000)
  ) {
    console.error('  [FAIL] Real Estate (Section 6) check FAILED!', {
      primEq0: mPrimary.currently.reEquity, primDebt20: primRow20.re.debt,
      primMoDiff: a65Prim.realMo - a65Base.realMo,
      expPI, expBaseNOI, invA65ReMo: a65Inv.reRealMo, invMoDiff: a65Inv.realMo - a65Base.realMo,
      reinvPortDelta: a65Reinv.portfolioRealNW - a65Inv.portfolioRealNW,
      reStressErr, reStressMoErr,
      gsReqNoRe: gsNoRe.requiredRealNW, gsReqInv: gsInv.requiredRealNW
    });
    process.exitCode = 1;
  } else {
    console.log(`  [PASS] Real Estate (Section 6): Primary Eq=$${Math.round(a65Prim.reEquityReal).toLocaleString()} (0 SWR spend distortion); Rental P&I=$${expPI.toFixed(0)}/mo -> PaidOff NOI=$${Math.round(a65Inv.reRealMo).toLocaleString()}/mo; Reinvest +$${Math.round(a65Reinv.portfolioRealNW - a65Inv.portfolioRealNW).toLocaleString()} Port; GoalReq $${Math.round(gsNoRe.requiredRealNW).toLocaleString()}->$${Math.round(gsInv.requiredRealNW).toLocaleString()}; StressErr=$${reStressErr.toFixed(4)}`);
  }
}

// 5q. Pensions & Fixed Income (Section 6) + Option B Smart Bridge Goal Solver + Stress Parity
{
  const penBase = Object.assign(globalThis.PilotData.cloneDefaults(), {
    currentYear: 2027,
    currentMonth: 1,
    birthYear: 1996,
    birthMonth: 5,
    inflationRate: 0.03,
    withdrawalRate: 0.04,
    pensions: []
  });
  const ps = globalThis.PilotData.clonePayScales();
  const mNoPen = globalThis.PilotEngine.runModel(penBase, ps);
  const a60No = mNoPen.milestones.find(m => m.age === 60);
  const a65No = mNoPen.milestones.find(m => m.age === 65);

  // 1) Guard/Reserve Military Pension ($3,500/mo Today's $, Start Age 60, Inflation COLA)
  const guardInp = Object.assign({}, penBase, {
    pensions: [{ name: 'Guard Pension', monthlyAmount: 3500, startAge: 60, cola: true, reinvest: false }]
  });
  const mGuard = globalThis.PilotEngine.runModel(guardInp, ps);
  const m55Guard = globalThis.PilotEngine.getMetricsAtAge(mGuard, 55, 'base');
  const m59Guard = globalThis.PilotEngine.getMetricsAtAge(mGuard, 59, 'base');
  const m60Guard = mGuard.milestones.find(m => m.age === 60);
  const m65Guard = mGuard.milestones.find(m => m.age === 65);

  // 2) Option B Goal Solver Bridge at Age 55 (5-yr gap to Age 60, 4% SWR, $15,000/mo goal):
  // Exact identity: $3,450,000 permanent + $210,000 5-yr cash bridge = $3,660,000 (vs $4,500,000 without)
  const gsNoPen55 = globalThis.PilotEngine.solveRetirementGoal(penBase, ps, 15000, 55);
  const gsGuard55 = globalThis.PilotEngine.solveRetirementGoal(guardInp, ps, 15000, 55);

  // 3) Guardrail check: pension 30 yrs away (startAge 85 vs Goal Age 55, gap*swr = 1.2 >= 1 -> $0 credit, never negative!)
  const farInp = Object.assign({}, penBase, {
    pensions: [{ name: 'Far Pension', monthlyAmount: 3500, startAge: 85, cola: true, reinvest: false }]
  });
  const gsFar55 = globalThis.PilotEngine.solveRetirementGoal(farInp, ps, 15000, 55);

  // 4) Non-COLA fixed nominal pension ($3,000/mo fixed from Age 50 -> erodes in real terms by Age 65)
  const fixedInp = Object.assign({}, penBase, {
    pensions: [{ name: 'Fixed Pension', monthlyAmount: 3000, startAge: 50, cola: false, reinvest: false }]
  });
  const mFixed = globalThis.PilotEngine.runModel(fixedInp, ps);
  const a65Fixed = mFixed.milestones.find(m => m.age === 65);

  // 5) Active Duty pension reinvested to Brokerage (reinvest=true) + Stress linear parity + pure empPct
  const activeInp = Object.assign({}, penBase, {
    pensions: [{ name: 'Active Duty Mil', monthlyAmount: 4500, startAge: 31, cola: true, reinvest: true }]
  });
  const mActive = globalThis.PilotEngine.runModel(activeInp, ps);
  const a65Active = mActive.milestones.find(m => m.age === 65);
  const stActive = globalThis.PilotEngine.runStressScenario(
    activeInp, ps, { useHistorical: false, aviationShock: 'none', targetAge: 65 }
  );
  const penStressErr = Math.abs(stActive.atTarget.nw - a65Active.nw);
  const penStressMoErr = Math.abs(stActive.atTarget.realMo - a65Active.realMo);
  const empPctDrift = Math.abs(mActive.rows[5].contrib.empPct - mNoPen.rows[5].contrib.empPct);

  if (
    !mGuard.meta.hasPensions ||
    m55Guard.pensionRealMo !== 0 ||
    m59Guard.pensionRealMo !== 0 ||
    Math.abs(m60Guard.pensionRealMo - 3500) > 0.01 ||
    Math.abs((m60Guard.realMo - a60No.realMo) - 3500) > 0.01 ||
    Math.abs((m65Guard.realMo - a65No.realMo) - 3500) > 0.01 ||
    Math.abs(gsGuard55.requiredRealNW - 3660000) > 0.01 ||
    Math.abs(gsGuard55.targetPensionPermPort - 3450000) > 0.01 ||
    Math.abs(gsGuard55.targetPensionBridgeReserve - 210000) > 0.01 ||
    Math.abs(gsGuard55.targetPensionBridgeCreditMo - 2800) > 0.01 ||
    !(gsGuard55.baseSol.avgEmpPct < gsNoPen55.baseSol.avgEmpPct) ||
    Math.abs(gsFar55.targetPensionBridgeCreditMo) > 0.01 ||
    Math.abs(gsFar55.requiredRealNW - 4500000) > 0.01 ||
    Math.abs(a65Fixed.pensionMo - 3000) > 0.01 ||
    !(a65Fixed.pensionRealMo > 1000 && a65Fixed.pensionRealMo < 1200) ||
    !(a65Active.portfolioRealNW > a65No.portfolioRealNW + 1500000) ||
    empPctDrift > 1e-9 ||
    penStressErr > 0.05 || penStressMoErr > 0.05
  ) {
    console.error('  [FAIL] Pensions & Option B Goal Solver Bridge check FAILED!', {
      m55Pen: m55Guard.pensionRealMo, m59Pen: m59Guard.pensionRealMo,
      m60Pen: m60Guard.pensionRealMo, m65Diff: m65Guard.realMo - a65No.realMo,
      gsReq55: gsGuard55.requiredRealNW, permPort: gsGuard55.targetPensionPermPort,
      bridgeRes: gsGuard55.targetPensionBridgeReserve, bridgeCred: gsGuard55.targetPensionBridgeCreditMo,
      empNoPen: gsNoPen55.baseSol.avgEmpPct, empGuard: gsGuard55.baseSol.avgEmpPct,
      farReq55: gsFar55.requiredRealNW, farCred: gsFar55.targetPensionBridgeCreditMo,
      fixedNom65: a65Fixed.pensionMo, fixedReal65: a65Fixed.pensionRealMo,
      activePortDelta: a65Active.portfolioRealNW - a65No.portfolioRealNW,
      empPctDrift, penStressErr, penStressMoErr
    });
    process.exitCode = 1;
  } else {
    console.log(`  [PASS] Pensions & Option B Bridge: Age 59=$0 / Age 60=$3,500 (0 smear); Age 55 GoalReq=$${Math.round(gsGuard55.requiredRealNW).toLocaleString()} ($3.45M perm + $210k bridge); FarGuardrail=$0 credit; FixedReal65=$${Math.round(a65Fixed.pensionRealMo)}/mo; Reinv +$${Math.round(a65Active.portfolioRealNW - a65No.portfolioRealNW).toLocaleString()} Port (empPctDrift=0); StressErr=$${penStressErr.toFixed(4)}`);
  }
}

// 5r. HYSA / Cash Emergency Fund (Fixed 3.8% Default, Excluded from SWR / Cone / Market Crashes / Goal Solver)
{
  const hysaBase = Object.assign(globalThis.PilotData.cloneDefaults(), {
    currentYear: 2027,
    currentMonth: 1,
    birthYear: 1996,
    birthMonth: 5,
    balHYSA: 0,
    hysaReturn: 0.038,
    sensitivityBand: 0.02
  });
  const ps = globalThis.PilotData.clonePayScales();
  const mNoHysa = globalThis.PilotEngine.runModel(hysaBase, ps);
  const a65Base = mNoHysa.milestones.find(m => m.age === 65);

  const hysaInp = Object.assign({}, hysaBase, { balHYSA: 50000 });
  const mHysa = globalThis.PilotEngine.runModel(hysaInp, ps);
  const a65Hysa = mHysa.milestones.find(m => m.age === 65);
  const a65Low = mHysa.sensitivityLow.find(m => m.age === 65);
  const a65High = mHysa.sensitivityHigh.find(m => m.age === 65);
  const a65BaseLow = mNoHysa.sensitivityLow.find(m => m.age === 65);
  const a65BaseHigh = mNoHysa.sensitivityHigh.find(m => m.age === 65);

  // Exact fixed compounding at Age 65 (34 yrs + 4 mos = 34.3333... yrs)
  const expHysaAt65 = 50000 * Math.pow(1.038, 34) + (4 / 12) * (50000 * Math.pow(1.038, 35) - 50000 * Math.pow(1.038, 34));
  // Fixed across sensitivity cone: delta vs base is identical on Low, Base, and High
  const deltaBase = a65Hysa.nw - a65Base.nw;
  const deltaLow = a65Low.nw - a65BaseLow.nw;
  const deltaHigh = a65High.nw - a65BaseHigh.nw;

  // Tax bucket check: HYSA row present with realMo === 0
  const bHysa = mHysa.age65TaxBuckets.find(b => b.key === 'hysa');

  // Balance override (+25000 in 2035)
  const mHysaOv = globalThis.PilotEngine.runModel(Object.assign({}, hysaInp, {
    balanceOverrides: { '2035': { hysa: '+25000' } }
  }), ps);
  const a65HysaOv = mHysaOv.milestones.find(m => m.age === 65);

  // Annual HYSA contribution ($6,000/yr + 3%/yr, Jul start -> Yr1=$3,000, Yr2=$6,180, Yr3=$6,365.40; 0 cone/SWR leakage!)
  const hysaContribInp = Object.assign({}, hysaBase, {
    currentMonth: 7,
    balHYSA: 0,
    hysaFixedAmount: 6000,
    hysaAnnualIncrease: 0.03
  });
  const mHysaContrib = globalThis.PilotEngine.runModel(hysaContribInp, ps);
  const mNoHysaJul = globalThis.PilotEngine.runModel(Object.assign({}, hysaBase, { currentMonth: 7 }), ps);
  const a65Hc = mHysaContrib.milestones.find(m => m.age === 65);
  const a65HcBase = mNoHysaJul.milestones.find(m => m.age === 65);
  const a65HcLow = mHysaContrib.sensitivityLow.find(m => m.age === 65);
  const a65HcBaseLow = mNoHysaJul.sensitivityLow.find(m => m.age === 65);
  const stHc = globalThis.PilotEngine.runStressScenario(hysaContribInp, ps, { useHistorical: false, aviationShock: 'none', targetAge: 65 });
  const hcStressErr = Math.abs(stHc.atTarget.nw - a65Hc.nw);

  // Goal Solver completely unaffected by HYSA (balance OR annual contributions)
  const gsNoHysa = globalThis.PilotEngine.solveRetirementGoal(hysaBase, ps, 15000, 60);
  const gsHysa = globalThis.PilotEngine.solveRetirementGoal(Object.assign({}, hysaInp, { hysaFixedAmount: 6000, hysaAnnualIncrease: 0.03 }), ps, 15000, 60);

  // Stress Test linear parity + immune to 2008 GFC crash
  const stLinear = globalThis.PilotEngine.runStressScenario(hysaInp, ps, { useHistorical: false, aviationShock: 'none', targetAge: 65 });
  const stGfc = globalThis.PilotEngine.runStressScenario(hysaInp, ps, { useHistorical: true, startHistYear: 2008, windowYears: 5, timing: 'start', targetAge: 65 });
  const hysaStressErr = Math.abs(stLinear.atTarget.nw - a65Hysa.nw);
  const hysaGfcDrift = Math.abs(stGfc.rows[10].bal.hysa - mHysa.rows[10].bal.hysa);

  if (
    globalThis.PilotData.DEFAULT_INPUTS.hysaReturn !== 0.038 ||
    mNoHysa.meta.hasHYSA ||
    !mHysa.meta.hasHYSA ||
    !mHysaContrib.meta.hasHYSA ||
    Math.abs(mHysaContrib.rows[0].contrib.hysa - 3000) > 0.01 ||
    Math.abs(mHysaContrib.rows[1].contrib.hysa - 6180) > 0.01 ||
    Math.abs(mHysaContrib.rows[2].contrib.hysa - 6365.40) > 0.01 ||
    Math.abs(a65Hc.realMo - a65HcBase.realMo) > 0.001 ||
    Math.abs((a65Hc.nw - a65HcBase.nw) - (a65HcLow.nw - a65HcBaseLow.nw)) > 0.01 ||
    hcStressErr > 0.05 ||
    Math.abs(deltaBase - expHysaAt65) > 0.05 ||
    Math.abs(deltaLow - deltaBase) > 0.01 ||
    Math.abs(deltaHigh - deltaBase) > 0.01 ||
    Math.abs(a65Hysa.realMo - a65Base.realMo) > 0.001 ||
    !bHysa || bHysa.realMo !== 0 ||
    !(a65HysaOv.hysa > a65Hysa.hysa + 65000) ||
    Math.abs(gsHysa.requiredRealNW - gsNoHysa.requiredRealNW) > 0.01 ||
    Math.abs(gsHysa.baseSol.avgEmpPct - gsNoHysa.baseSol.avgEmpPct) > 1e-9 ||
    hysaStressErr > 0.05 ||
    hysaGfcDrift > 0.01
  ) {
    console.error('  [FAIL] HYSA / Cash Emergency Fund check FAILED!', {
      defaultRate: globalThis.PilotData.DEFAULT_INPUTS.hysaReturn,
      expHysaAt65, deltaBase, deltaLow, deltaHigh,
      moDiff: a65Hysa.realMo - a65Base.realMo,
      hcYr1: mHysaContrib.rows[0].contrib.hysa, hcYr2: mHysaContrib.rows[1].contrib.hysa,
      hcConeDrift: (a65Hc.nw - a65HcBase.nw) - (a65HcLow.nw - a65HcBaseLow.nw),
      hcStressErr,
      bHysa, ovDelta: a65HysaOv.hysa - a65Hysa.hysa,
      gsReqDiff: gsHysa.requiredRealNW - gsNoHysa.requiredRealNW,
      gsEmpDiff: gsHysa.baseSol.avgEmpPct - gsNoHysa.baseSol.avgEmpPct,
      hysaStressErr, hysaGfcDrift
    });
    process.exitCode = 1;
  } else {
    console.log(`  [PASS] HYSA / Cash (3.8% Fixed + Annual Contrib): $50k->$${Math.round(a65Hysa.hysa).toLocaleString()} @65; $6k+3%/yr (Jul)=$${Math.round(a65Hc.hysa).toLocaleString()} (0 SWR/cone/GoalSolver drift, 2008 GFC immune, StressErr=$${Math.max(hysaStressErr, hcStressErr).toFixed(4)})`);
  }
}

// 5s. AGR / Mil-Leave Timing (3-Way Career Path Comparison: Path A vs Path B vs Path C)
{
  const agrBaseInputs = Object.assign(globalThis.PilotData.cloneDefaults(), {
    currentYear: 2027,
    currentMonth: 1,
    yearHired: 2027,
    hireMonth: 2,
    birthYear: 1996,
    birthMonth: 5,
    brokerageMode: 'fixed',
    brokerageFixedAmount: 10000,
    withdrawalRate: 0.04
  });
  const ps = globalThis.PilotData.clonePayScales();

  const legSuite = globalThis.PilotEngine.runAgrTimingSuite(agrBaseInputs, ps, {
    currentTAFMS: 13.0,
    rank: 'O-4',
    payYOS: 16,
    totalPoints: 13 * 365 + 720,
    milSystem: 'legacy',
    reinvestPct: 0,
    highestSeat: 'Widebody CA',
    targetAge: 65
  });
  const brsSuite = globalThis.PilotEngine.runAgrTimingSuite(agrBaseInputs, ps, {
    currentTAFMS: 13.0,
    rank: 'O-4',
    payYOS: 16,
    totalPoints: 13 * 365 + 720,
    milSystem: 'brs',
    reinvestPct: 0,
    highestSeat: 'Widebody CA',
    targetAge: 65
  });
  const reinvSuite = globalThis.PilotEngine.runAgrTimingSuite(agrBaseInputs, ps, {
    currentTAFMS: 13.0,
    rank: 'O-4',
    payYOS: 16,
    totalPoints: 13 * 365 + 720,
    milSystem: 'legacy',
    reinvestPct: 100,
    highestSeat: 'Widebody CA',
    targetAge: 65
  });
  const wbFoSuite = globalThis.PilotEngine.runAgrTimingSuite(agrBaseInputs, ps, { currentTAFMS: 16.0, rank: 'O-5', payYOS: 18, totalPoints: 16 * 365, milSystem: 'legacy', reinvestPct: 0, highestSeat: 'Widebody FO', targetAge: 65 });
  const nbCaSuite = globalThis.PilotEngine.runAgrTimingSuite(agrBaseInputs, ps, { currentTAFMS: 16.0, rank: 'O-5', payYOS: 18, totalPoints: 16 * 365, milSystem: 'legacy', reinvestPct: 0, highestSeat: 'Narrowbody CA', targetAge: 65 });
  const fracSuite = globalThis.PilotEngine.runAgrTimingSuite(agrBaseInputs, ps, { currentTAFMS: 13.5, rank: 'O-4', payYOS: 16, totalPoints: Math.round(13.5 * 365), milSystem: 'brs', reinvestPct: 50, highestSeat: 'Widebody CA', targetAge: 65 });
  const res20Suite = globalThis.PilotEngine.runAgrTimingSuite(agrBaseInputs, ps, { currentTAFMS: 15.0, rank: 'O-4', retireRank: 'O-5', payYOS: 20, totalPoints: 6195, milSystem: 'legacy', reinvestPct: 0, highestSeat: 'Widebody CA', pathCMode: 'separate', reserveRetireAge: 57.5, targetAge: 65 });
  const res20Age55 = globalThis.PilotEngine.runAgrTimingSuite(agrBaseInputs, ps, { currentTAFMS: 15.0, rank: 'O-4', retireRank: 'O-5', payYOS: 20, totalPoints: 6195, milSystem: 'legacy', reinvestPct: 0, highestSeat: 'Widebody CA', pathCMode: 'separate', reserveRetireAge: 57.5, targetAge: 55 });
  const dsgSuite = globalThis.PilotEngine.runAgrTimingSuite(agrBaseInputs, ps, { currentTAFMS: 15.0, rank: 'O-4', retireRank: 'O-5', payYOS: 15, totalPoints: 5475, milSystem: 'legacy', reinvestPct: 0, highestSeat: 'Widebody CA', pathCMode: 'dsg', reserveRetireAge: 60, targetAge: 65 });
  const dsgManualPtsSuite = globalThis.PilotEngine.runAgrTimingSuite(agrBaseInputs, ps, { currentTAFMS: 15.0, rank: 'O-4', retireRank: 'O-5', payYOS: 15, totalPoints: 5475, pathCPoints: 6200, milSystem: 'legacy', reinvestPct: 0, highestSeat: 'Widebody CA', pathCMode: 'dsg', reserveRetireAge: 60, targetAge: 65 });
  const res20PendingSuite = globalThis.PilotEngine.runAgrTimingSuite(agrBaseInputs, ps, { currentTAFMS: 15.0, rank: 'O-4', retireRank: 'O-5', payYOS: 20, totalPoints: 5475, pathCPoints: '', milSystem: 'legacy', reinvestPct: 0, highestSeat: 'Widebody CA', pathCMode: 'separate', reserveRetireAge: 60, targetAge: 65 });

  let maxEmpParityErr = 0;
  for (let i = 0; i < 7; i++) {
    const rA = legSuite.pathA.model.rows[i];
    const rB = legSuite.pathB.model.rows[i];
    const rC = legSuite.pathC.model.rows[i];
    const empA = rA.contrib.ira + rA.contrib.emp401k + rA.contrib.brokerage;
    const empB = rB.contrib.ira + rB.contrib.emp401k + rB.contrib.brokerage;
    const empC = rC.contrib.ira + rC.contrib.emp401k + rC.contrib.brokerage;
    maxEmpParityErr = Math.max(maxEmpParityErr, Math.abs(empA - empC), Math.abs(empB - empC));
  }

  let maxIdentityErr = 0;
  for (const p of legSuite.paths) {
    maxIdentityErr = Math.max(
      maxIdentityErr,
      Math.abs(p.combinedWealthReal - (p.investableReal + p.penEquivReal)),
      Math.abs(p.combinedMoReal - (p.combinedWealthReal * legSuite.meta.swr / 12))
    );
  }

  if (
    Math.abs(legSuite.meta.agrYears - 7.0) > 1e-6 ||
    !legSuite.meta.exceedsUserra5Yr ||
    wbFoSuite.meta.exceedsUserra5Yr ||
    Math.abs(legSuite.meta.retirePayYOS - 23.0) > 1e-6 ||
    Math.abs(legSuite.meta.multiplierYOS - 22.0) > 1e-6 ||
    Math.abs(legSuite.meta.finalMultiplier - 0.55) > 1e-6 ||
    Math.abs(brsSuite.meta.finalMultiplier - 0.44) > 1e-6 ||
    Math.abs(legSuite.meta.employerDcGapRate - 0.18) > 1e-6 ||
    Math.abs(brsSuite.meta.employerDcGapRate - 0.13) > 1e-6 ||
    maxEmpParityErr > 0.01 ||
    maxIdentityErr > 0.05 ||
    !(legSuite.pathA.userraMakeupTotal > 100000) ||
    legSuite.pathB.userraMakeupTotal !== 0 ||
    legSuite.pathB.topUpgradeAge !== legSuite.pathA.topUpgradeAge + 7 ||
    !(legSuite.pathA.combinedWealthReal > legSuite.pathB.combinedWealthReal + 500000) ||
    Math.abs(legSuite.pathB.deltaVsBReal) > 1e-6 ||
    legSuite.pathC.agrPenAnnualReal !== 0 ||
    legSuite.pathC.penEquivReal !== 0 ||
    !(brsSuite.pathA.dodTspMatchTotal > 30000) ||
    legSuite.pathA.dodTspMatchTotal !== 0 ||
    !(reinvSuite.pathA.investableReal > legSuite.pathA.investableReal + 1000000) ||
    Math.abs(reinvSuite.pathC.investableReal - legSuite.pathC.investableReal) > 0.01 ||
    !(legSuite.pathC.investableReal > nbCaSuite.pathC.investableReal && nbCaSuite.pathC.investableReal > wbFoSuite.pathC.investableReal) ||
    !Number.isFinite(fracSuite.pathA.combinedWealthReal) ||
    !Number.isFinite(fracSuite.pathB.combinedWealthReal) ||
    !res20Suite.meta.pathCAlready20Yos ||
    !res20Suite.meta.pathCHasReservePension ||
    Math.abs(res20Suite.meta.pathCEquivYOS - (6195 / 360)) > 1e-6 ||
    !(res20Suite.pathC.agrPenAnnualReal > 50000) ||
    !(res20Suite.pathC.cashReal.pensionPreTarget > 350000) ||
    res20Age55.pathC.agrPenAnnualReal !== 0 ||
    !(res20Age55.pathC.deferredPenAnnualReal > 50000) ||
    !dsgSuite.meta.pathCHasReservePension ||
    dsgSuite.meta.pathCPoints !== 5475 ||
    !(dsgSuite.pathC.agrPenAnnualReal > 50000) ||
    dsgManualPtsSuite.meta.pathCPoints !== 6200 ||
    Math.abs(dsgManualPtsSuite.meta.multiplierYOS - 20.0) > 1e-6 ||
    !res20PendingSuite.meta.pathCPointsPending ||
    res20PendingSuite.meta.pathCHasReservePension ||
    res20PendingSuite.pathC.agrPenAnnualReal !== 0
  ) {
    console.error('  [FAIL] AGR / Mil-Leave Timing (3-Way) check FAILED!', {
      legMeta: legSuite.meta,
      brsMult: brsSuite.meta.finalMultiplier,
      maxEmpParityErr, maxIdentityErr,
      userraA: legSuite.pathA.userraMakeupTotal, userraB: legSuite.pathB.userraMakeupTotal,
      combA: legSuite.pathA.combinedWealthReal, combB: legSuite.pathB.combinedWealthReal, combC: legSuite.pathC.combinedWealthReal,
      brsMatch: brsSuite.pathA.dodTspMatchTotal,
      reinvDeltaA: reinvSuite.pathA.investableReal - legSuite.pathA.investableReal,
      wbCaC: legSuite.pathC.investableReal, nbCaC: nbCaSuite.pathC.investableReal, wbFoC: wbFoSuite.pathC.investableReal
    });
    process.exitCode = 1;
  } else {
    console.log(`  [PASS] AGR / Mil-Leave Timing (3-Way): 22.00 MultYOS (55% Leg / 44% BRS), EmpParityErr=$${maxEmpParityErr.toFixed(4)}, PathA=$${Math.round(legSuite.pathA.combinedWealthReal).toLocaleString()} (vs B +$${Math.round(legSuite.pathA.deltaVsBReal).toLocaleString()}, USERRA=$${Math.round(legSuite.pathA.userraMakeupTotal).toLocaleString()}), PathB=$${Math.round(legSuite.pathB.combinedWealthReal).toLocaleString()}, PathC=$${Math.round(legSuite.pathC.combinedWealthReal).toLocaleString()}, BRS Match=$${Math.round(brsSuite.pathA.dodTspMatchTotal).toLocaleString()}, Reinv100% +$${Math.round(reinvSuite.pathA.investableReal - legSuite.pathA.investableReal).toLocaleString()}`);
  }
}

console.log('\n=== 24. PRAP SPILL ROUTING (415(c) -> HRA/RHA & 401(a)(17) CBP/RHA SPLIT) ===');
{
  const ps = globalThis.PilotData.clonePayScales();
  // High-earning Widebody CA (Year 12 in 2027, 90 hrs/mo -> ~$525k pay > $375k 401(a)(17) cap)
  const baseHi = Object.assign(globalThis.PilotData.cloneDefaults(), {
    currentYear: 2027,
    currentMonth: 1,
    yearHired: 2015,
    hireMonth: 1,
    birthYear: 1985,
    birthMonth: 5,
    hoursPerMonth: 90,
    emp401kMode: 'Max First',
    balRHA: 25000,
    seatMilestones: [{ year: 2015, seat: 'Widebody CA' }]
  });
  const m50 = globalThis.PilotEngine.runModel(baseHi, ps); // Default 50/50 CBP/RHA
  const m100 = globalThis.PilotEngine.runModel(Object.assign({}, baseHi, { spillCbpPct: 1.0 }), ps);
  const m0 = globalThis.PilotEngine.runModel(Object.assign({}, baseHi, { spillCbpPct: 0.0 }), ps);

  const r50 = m50.rows[0];
  const r100 = m100.rows[0];
  const r0 = m0.rows[0];
  const expectedHourly90 = 90 * 12; // $1,080/yr at 90 hrs/mo ($1/paid flight hour)
  const expected415c = Math.max(0, 375000 * 0.18 - (75000 - 25500)); // $67,500 - $49,500 = $18,000
  const expected401a17 = Math.max(0, (r50.annualPay - 375000) * 0.18);
  const a65_50 = m50.milestones.find(x => x.age === 65);
  const rhaBucket50 = m50.age65TaxBuckets.find(b => b.key === 'rha');
  const expectedSwrMo = (a65_50.portfolioRealNW / 12) * m50.meta.swr;

  // Also verify 75 hrs/mo = $900/yr full year, $450 prorated for Jul start, and $0 during Military Leave
  const m75 = globalThis.PilotEngine.runModel(Object.assign(globalThis.PilotData.cloneDefaults(), { hoursPerMonth: 75, currentMonth: 1 }), ps);
  const m75Jul = globalThis.PilotEngine.runModel(Object.assign(globalThis.PilotData.cloneDefaults(), { hoursPerMonth: 75, currentMonth: 7 }), ps);
  const mMil = globalThis.PilotEngine.runModel(Object.assign(globalThis.PilotData.cloneDefaults(), { hoursPerMonth: 75, milLeaveEnabled: true, milLeaveStart: 2028, milLeaveEnd: 2029 }), ps);

  if (
    !m50.meta.hasRHA ||
    Math.abs(r50.contrib.rhaHourly - expectedHourly90) > 0.01 ||
    Math.abs(m75.rows[0].contrib.rhaHourly - 900) > 0.01 ||
    Math.abs(m75Jul.rows[0].contrib.rhaHourly - 450) > 0.01 ||
    Math.abs(mMil.rows.find(r => r.year === 2028).contrib.rha) > 1e-6 ||
    Math.abs(r50.contrib.spill415c - expected415c) > 0.02 ||
    Math.abs(r50.contrib.spill401a17 - expected401a17) > 0.02 ||
    Math.abs(r50.contrib.mbcbp - expected401a17 * 0.5) > 0.02 ||
    Math.abs(r50.contrib.rha - (expectedHourly90 + expected415c + expected401a17 * 0.5)) > 0.02 ||
    // Even at 100% CBP election, 415(c) spill + $1/hr MUST stay 100% in HRA/RHA!
    Math.abs(r100.contrib.mbcbp - expected401a17) > 0.02 ||
    Math.abs(r100.contrib.rha - (expectedHourly90 + expected415c)) > 0.02 ||
    // At 0% CBP election, 100% of all spill + $1/hr goes to HRA/RHA
    Math.abs(r0.contrib.mbcbp) > 1e-6 ||
    Math.abs(r0.contrib.rha - (expectedHourly90 + expected415c + expected401a17)) > 0.02 ||
    // RHA excluded from SWR monthly spend & Tax-Bucket realMo === 0
    Math.abs(a65_50.realMo - expectedSwrMo) > 0.01 ||
    !rhaBucket50 || rhaBucket50.realMo !== 0 ||
    !(a65_50.rhaReal > 100000) ||
    Math.abs((a65_50.portfolioRealNW + a65_50.rhaReal) - a65_50.realNW) > 0.02 ||
    // RHA shifts across sensitivity bands
    !(m50.byAge[65].bal.rhaLow < m50.byAge[65].bal.rha && m50.byAge[65].bal.rha < m50.byAge[65].bal.rhaHigh)
  ) {
    console.error('  [FAIL] PRAP Spill & HRA/RHA check FAILED!', {
      r50: r50.contrib, r100: r100.contrib, r0: r0.contrib,
      expectedHourly90, expected415c, expected401a17, a65_50, rhaBucket50
    });
    process.exitCode = 1;
  } else {
    console.log(`  [PASS] PRAP Spill & HRA/RHA: $1/hr=$900 (75h) / $450 (Jul) / $1,080 (90h) / $0 (Mil), 415(c)=$${Math.round(r50.contrib.spill415c).toLocaleString()} (100% RHA even @100% CBP), 401(a)(17)=$${Math.round(r50.contrib.spill401a17).toLocaleString()} (50/50 -> CBP $${Math.round(r50.contrib.mbcbp).toLocaleString()} / RHA +$${Math.round(r50.contrib.rha - r50.contrib.spill415c - expectedHourly90).toLocaleString()}), Age 65 RHA=$${Math.round(a65_50.rhaReal).toLocaleString()} (SWR=$0/mo, excluded)`);
  }
}

// 5u. Health Savings Account (HSA): 2023-2027 IRS limits, 2028+ $50-floored indexing, Age 55+ +$1,000 catch-up, Age 65 Medicare stop, Mil Leave pause, SWR & Tax-Free inclusion, Stress linear parity
{
  const ps = globalThis.PilotData.clonePayScales();
  const baseNoHsa = Object.assign(globalThis.PilotData.cloneDefaults(), {
    currentYear: 2023,
    currentMonth: 1,
    yearHired: 2023,
    hireMonth: 1,
    birthYear: 1973, // Age 50 in 2023 -> Age 55 in 2028 -> Age 65 in 2038
    birthMonth: 5,
    inflationRate: 0.03,
    investmentReturn: 0.10,
    withdrawalRate: 0.04,
    balHSA: 0,
    hsaScope: 'none'
  });
  const famInp = Object.assign({}, baseNoHsa, { balHSA: 10000, hsaScope: 'family', hsaMode: 'max' });
  const selfInp = Object.assign({}, baseNoHsa, { balHSA: 0, hsaScope: 'self', hsaMode: 'max' });
  const fixedInp = Object.assign({}, baseNoHsa, { balHSA: 0, hsaScope: 'self', hsaMode: 'fixed', hsaFixedAmount: 3000 });
  const milInp = Object.assign({}, famInp, { milLeaveEnabled: true, milLeaveStart: 2026, milLeaveEnd: 2027 });

  const mBase = globalThis.PilotEngine.runModel(baseNoHsa, ps);
  const mFam = globalThis.PilotEngine.runModel(famInp, ps);
  const mSelf = globalThis.PilotEngine.runModel(selfInp, ps);
  const mFixed = globalThis.PilotEngine.runModel(fixedInp, ps);
  const mMil = globalThis.PilotEngine.runModel(milInp, ps);

  // Verify published 2023-2027 limits (Rev. Proc. 2026-24 for 2027: $4,500 / $9,000)
  const fam23 = mFam.rows.find(r => r.year === 2023).contrib.hsa;
  const fam24 = mFam.rows.find(r => r.year === 2024).contrib.hsa;
  const fam25 = mFam.rows.find(r => r.year === 2025).contrib.hsa;
  const fam26 = mFam.rows.find(r => r.year === 2026).contrib.hsa;
  const fam27 = mFam.rows.find(r => r.year === 2027).contrib.hsa;
  const self27 = mSelf.rows.find(r => r.year === 2027).contrib.hsa;
  // 2028 (Age 55): floor(9000 * 1.03, 50) = 9250 + 1000 catch-up = 10250
  const fam28 = mFam.rows.find(r => r.year === 2028).contrib.hsa;
  const self28 = mSelf.rows.find(r => r.year === 2028).contrib.hsa; // floor(4500 * 1.03, 50) = 4600 + 1000 = 5600
  // Age 65 (2038): Medicare eligibility -> $0 HSA contribution
  const fam64 = mFam.rows.find(r => r.age === 64).contrib.hsa;
  const fam65 = mFam.rows.find(r => r.age === 65).contrib.hsa;
  // Fixed amount ($3,000/yr) capped properly and stops at Age 65
  const fix27 = mFixed.rows.find(r => r.year === 2027).contrib.hsa;
  const fix65 = mFixed.rows.find(r => r.age === 65).contrib.hsa;
  // Military Leave (Tricare) pauses HSA contributions
  const mil26 = mMil.rows.find(r => r.year === 2026).contrib.hsa;
  const mil28 = mMil.rows.find(r => r.year === 2028).contrib.hsa;

  // HSA IS included in portfolioNW, SWR Monthly Spend, sensitivity cones, and Tax-Bucket Tax-Free
  const a65Base = mBase.milestones.find(x => x.age === 65);
  const a65Fam = mFam.milestones.find(x => x.age === 65);
  const bHsa = mFam.age65TaxBuckets.find(b => b.key === 'hsa');
  const expMsSwrAdd = ((a65Fam.portfolioRealNW - a65Base.portfolioRealNW) / 12) * 0.04;
  const expBucketSwrAdd = bHsa ? (bHsa.real / 12) * 0.04 : 0;

  // Stress linear parity with HSA active
  const stHsa = globalThis.PilotEngine.runStressScenario(famInp, ps, { useHistorical: false, aviationShock: 'none', targetAge: 65 });
  const hsaStressErr = Math.abs(stHsa.atTarget.nw - a65Fam.nw);

  if (
    mBase.meta.hasHSA ||
    !mFam.meta.hasHSA ||
    Math.abs(fam23 - 7750) > 0.01 ||
    Math.abs(fam24 - 8300) > 0.01 ||
    Math.abs(fam25 - 8550) > 0.01 ||
    Math.abs(fam26 - 8750) > 0.01 ||
    Math.abs(fam27 - 9000) > 0.01 ||
    Math.abs(self27 - 4500) > 0.01 ||
    Math.abs(fam28 - 10250) > 0.01 ||
    Math.abs(self28 - 5600) > 0.01 ||
    !(fam64 > 10000) ||
    Math.abs(fam65) > 1e-6 ||
    Math.abs(fix27 - 3000) > 0.01 ||
    Math.abs(fix65) > 1e-6 ||
    Math.abs(mil26) > 1e-6 ||
    Math.abs(mil28 - 10250) > 0.01 ||
    !bHsa || bHsa.tax !== 'Tax-Free' ||
    Math.abs((a65Fam.realMo - a65Base.realMo) - expMsSwrAdd) > 0.01 ||
    Math.abs(bHsa.realMo - expBucketSwrAdd) > 0.01 ||
    !(a65Fam.portfolioNW > a65Base.portfolioNW + 250000) ||
    hsaStressErr > 0.05
  ) {
    console.error('  [FAIL] HSA check FAILED!', {
      fam23, fam24, fam25, fam26, fam27, self27, fam28, self28, fam64, fam65,
      fix27, fix65, mil26, mil28, bHsa,
      swrDiff: a65Fam.realMo - a65Base.realMo, expMsSwrAdd, expBucketSwrAdd, hsaStressErr
    });
    process.exitCode = 1;
  } else {
    console.log(`  [PASS] Health Savings Account (HSA): 2023-27 ($7,750->$9,000 / $4,500 self), 2028 Age 55+=$10,250, Age 65 Medicare=$0, MilLeave=$0, Age 65 HSA=$${Math.round(bHsa.real).toLocaleString()} (+$${Math.round(bHsa.realMo).toLocaleString()}/mo SWR, Tax-Free, StressErr=$${hsaStressErr.toFixed(4)})`);
  }
}

// 5v. Super Saver (Max + Voluntary After-Tax) & Vacation Forfeiture (UPA23 § 24-G-4)
{
  const ps = globalThis.PilotData.clonePayScales();
  const baseHi = Object.assign(globalThis.PilotData.cloneDefaults(), {
    currentYear: 2027,
    currentMonth: 1,
    yearHired: 2015,
    hireMonth: 1,
    birthYear: 1977, // Age 50 in 2027 -> $8,500 catch-up
    birthMonth: 5,
    hoursPerMonth: 85,
    empContribType: 'Traditional',
    coRothMode: 'never',
    seatMilestones: [{ year: 2015, seat: 'Widebody CA' }]
  });
  // Super Saver with $30,000 After-Tax (2027: 402g=$25,500, CU=$8,500, 415c=$75,000, maxAfterTax=$49,500)
  const ssInp = Object.assign({}, baseHi, { emp401kMode: 'Super Saver', afterTax401kAmount: 30000 });
  const ssMaxInp = Object.assign({}, baseHi, { emp401kMode: 'Super Saver', afterTax401kAmount: 999999 }); // capped at 415(c)-402(g)=$49,500
  const mSS = globalThis.PilotEngine.runModel(ssInp, ps);
  const mSSMax = globalThis.PilotEngine.runModel(ssMaxInp, ps);
  const rSS = mSS.rows[0];
  const rSSMax = mSSMax.rows[0];
  const rSSNext = mSS.rows[1];
  // With Traditional + Super Saver $30k: emp401k = $25,500 + $8,500 + $30,000 = $64,000;
  // Trad gets $25,500 (+ CoTrad $19,500 = $45,000); Roth gets $8,500 CU + $30,000 After-Tax = $38,500!
  // Crowds out Company PRAP DC: rem415c = $75,000 - ($25,500 + $30,000) = $19,500; spill415c = $67,500 - $19,500 = $48,000 (100% RHA!)
  const stSS = globalThis.PilotEngine.runStressScenario(ssInp, ps, { useHistorical: false, aviationShock: 'none', targetAge: 65 });
  const a65SS = mSS.milestones.find(x => x.age === 65);
  const ssStressErr = Math.abs(stSS.atTarget.nw - a65SS.nw);

  // Post-CBP Vacation Forfeiture (Schwab Election #2): split between CBP & PRAP, $0 to HRA/RHA, no extra 18% DC on top
  // Case A: High-earning WB CA whose PRAP is already full at 415(c) -> 100% of forfeited vacation lands in CBP ($0 HRA/RHA)
  const vacFullHi = Object.assign({}, baseHi, { emp401kMode: 'Max', vacForfeitEnabled: true, vacForfeitDays: 14, vacForfeitCbpPct: 0.50 });
  // Case B: Junior pilot with plenty of 415(c) room -> 50% goes to CBP, 50% goes to PRAP, $0 to HRA/RHA
  const vacSplitLow = Object.assign(globalThis.PilotData.cloneDefaults(), {
    currentYear: 2027, currentMonth: 1, yearHired: 2026, hireMonth: 1, birthYear: 1996,
    emp401kMode: '0', coRothMode: 'never', vacForfeitEnabled: true, vacForfeitDays: 10, vacForfeitCbpPct: 0.50
  });
  const mBaseHi = globalThis.PilotEngine.runModel(Object.assign({}, baseHi, { emp401kMode: 'Max' }), ps);
  const mVacHi = globalThis.PilotEngine.runModel(vacFullHi, ps);
  const mVacSplit = globalThis.PilotEngine.runModel(vacSplitLow, ps);
  const mNoVacLow = globalThis.PilotEngine.runModel(Object.assign({}, vacSplitLow, { vacForfeitEnabled: false }), ps);
  const expVacHi = mBaseHi.rows[0].payRate * 14 * 4.25;
  const expVacLow = mNoVacLow.rows[0].payRate * 10 * 4.25;
  const stVac = globalThis.PilotEngine.runStressScenario(vacSplitLow, ps, { useHistorical: false, aviationShock: 'none', targetAge: 65 });
  const vacStressErr = Math.abs(stVac.atTarget.nw - mVacSplit.milestones.find(x => x.age === 65).nw);

  if (
    globalThis.PilotData.DEFAULT_INPUTS.emp401kMode !== 'Max' ||
    globalThis.PilotData.EMP_401K_MODES[0].value !== 'Super Saver' ||
    Math.abs(rSS.contrib.emp401k - 64000) > 0.01 ||
    Math.abs(rSS.contrib.empAfterTax - 30000) > 0.01 ||
    Math.abs(rSS.contrib.coTrad - 19500) > 0.01 ||
    Math.abs(rSS.contrib.spill415c - 48000) > 0.01 ||
    Math.abs(rSSNext.bal.roth401k - 38500) > 0.01 ||
    Math.abs(rSSMax.contrib.emp401k - 83500) > 0.01 ||
    Math.abs(rSSMax.contrib.empAfterTax - 49500) > 0.01 ||
    Math.abs(rSSMax.contrib.coTrad) > 1e-6 ||
    ssStressErr > 0.05 ||
    // High-earner at 415(c) cap: 100% of forfeited vacation -> CBP, $0 -> HRA/RHA
    Math.abs((mVacHi.rows[0].contrib.mbcbp - mBaseHi.rows[0].contrib.mbcbp) - expVacHi) > 0.02 ||
    Math.abs(mVacHi.rows[0].contrib.rha - mBaseHi.rows[0].contrib.rha) > 0.01 ||
    Math.abs(mVacHi.rows[0].contrib.coTrad - mBaseHi.rows[0].contrib.coTrad) > 0.01 ||
    // Junior pilot with 415(c) room: exact 50% CBP / 50% PRAP split, $0 -> HRA/RHA, no extra 18% DC
    Math.abs((mVacSplit.rows[0].contrib.coTrad - mNoVacLow.rows[0].contrib.coTrad) - expVacLow * 0.5) > 0.02 ||
    Math.abs((mVacSplit.rows[0].contrib.mbcbp - mNoVacLow.rows[0].contrib.mbcbp) - expVacLow * 0.5) > 0.02 ||
    Math.abs(mVacSplit.rows[0].contrib.rha - mNoVacLow.rows[0].contrib.rha) > 0.01 ||
    vacStressErr > 0.05
  ) {
    console.error('  [FAIL] Super Saver & Vacation Forfeiture check FAILED!', {
      rSS: rSS.contrib, rSSMax: rSSMax.contrib, rothNext: rSSNext.bal.roth401k, ssStressErr,
      expVacHi, vacHiCbpDiff: mVacHi.rows[0].contrib.mbcbp - mBaseHi.rows[0].contrib.mbcbp,
      vacHiRhaDiff: mVacHi.rows[0].contrib.rha - mBaseHi.rows[0].contrib.rha,
      expVacLow, vacSplitPrapDiff: mVacSplit.rows[0].contrib.coTrad - mNoVacLow.rows[0].contrib.coTrad,
      vacSplitCbpDiff: mVacSplit.rows[0].contrib.mbcbp - mNoVacLow.rows[0].contrib.mbcbp,
      vacStressErr
    });
    process.exitCode = 1;
  } else {
    console.log(`  [PASS] Super Saver & Vacation Forfeiture: Default=Max, SuperSaver $30k->$64k emp (Roth+$38.5k, CoDC crowded to $19.5k, 415c spill=$48k RHA), MaxCap=$83.5k (CoDC=$0); VacForfeit (Election #2 CBP/PRAP, $0 RHA) 14d=$${Math.round(expVacHi).toLocaleString()} CBP / 10d 50-50=$${Math.round(expVacLow * 0.5).toLocaleString()} CBP + $${Math.round(expVacLow * 0.5).toLocaleString()} PRAP (StressErr=$${Math.max(ssStressErr, vacStressErr).toFixed(4)})`);
  }
}

// 5x. PI (custom fixed hrs/mo), Eval (custom fixed hrs/mo + $/mo override), and LCP (sidebar hrs + XX% of 25% 12-Yr WB CA override)
{
  const ps = globalThis.PilotData.clonePayScales();
  const nbCa27 = ps.find(r => r.year === 2027 && r.seat === 'Narrowbody CA').rates;
  const wbCa27 = ps.find(r => r.year === 2027 && r.seat === 'Widebody CA').rates;
  const nbYr12_27 = nbCa27[11];
  const wbYr12_27 = wbCa27[11];
  const piHrs = 95;
  const evalHrs = 90;
  const evalOvMo = 1200;
  const evalRate27 = +(wbYr12_27 + evalOvMo / evalHrs).toFixed(2);
  const lcpPct = 60;
  const lcpAdd27 = (lcpPct / 100) * (0.25 * wbYr12_27);
  const lcpRates27 = nbCa27.map(v => +(v + lcpAdd27).toFixed(2));

  ps.push(
    { year: 2027, seat: 'PI (NB)', rates: Array(12).fill(nbYr12_27), seatKind: 'pi', baseAircraft: 'Narrowbody', fixedHours: piHrs },
    { year: 2027, seat: 'Eval (WB)', rates: Array(12).fill(evalRate27), seatKind: 'evaluator', baseAircraft: 'Widebody', fixedHours: evalHrs, evalMonthlyOverride: evalOvMo },
    { year: 2027, seat: 'LCP (NB)', rates: lcpRates27, seatKind: 'lcp', baseAircraft: 'Narrowbody', lcpOverridePct: lcpPct }
  );

  const baseSpec = Object.assign(globalThis.PilotData.cloneDefaults(), {
    currentYear: 2027, currentMonth: 1, yearHired: 2024, hireMonth: 1, birthYear: 1992,
    hoursPerMonth: 72, profitSharing: 0, cola: 0, rhaHourlyRate: 1
  });

  // PI: Year 4 longevity still gets 12-Yr NB CA rate * custom 95 hrs/mo (ignoring 72 sidebar hrs)
  const piInp = Object.assign({}, baseSpec, { seatMilestones: [{ year: 2024, seat: 'PI (NB)' }] });
  const mPi = globalThis.PilotEngine.runModel(piInp, ps);
  const rPi = mPi.rows[0];
  const stPi = globalThis.PilotEngine.runStressScenario(piInp, ps, { useHistorical: false, aviationShock: 'none', targetAge: 65 });
  const piStressErr = Math.abs(stPi.atTarget.nw - mPi.milestones.find(x => x.age === 65).nw);

  // Eval: 90 hrs/mo * (12-Yr WB CA + $1,200/90)
  const evInp = Object.assign({}, baseSpec, { seatMilestones: [{ year: 2024, seat: 'Eval (WB)' }] });
  const mEv = globalThis.PilotEngine.runModel(evInp, ps);
  const rEv = mEv.rows[0];
  const stEv = globalThis.PilotEngine.runStressScenario(evInp, ps, { useHistorical: false, aviationShock: 'none', targetAge: 65 });
  const evStressErr = Math.abs(stEv.atTarget.nw - mEv.milestones.find(x => x.age === 65).nw);

  // LCP: Year 4 longevity (idx 3) uses sidebar 72 hrs/mo * (NB CA Yr4 + 60% * 25% * WB CA Yr12)
  const lcpInp = Object.assign({}, baseSpec, { seatMilestones: [{ year: 2024, seat: 'LCP (NB)' }] });
  const mLcp = globalThis.PilotEngine.runModel(lcpInp, ps);
  const rLcp = mLcp.rows[0];
  const stLcp = globalThis.PilotEngine.runStressScenario(lcpInp, ps, { useHistorical: false, aviationShock: 'none', targetAge: 65 });
  const lcpStressErr = Math.abs(stLcp.atTarget.nw - mLcp.milestones.find(x => x.age === 65).nw);

  if (
    rPi.hoursPerMonth !== piHrs ||
    Math.abs(rPi.payRate - nbYr12_27) > 0.01 ||
    Math.abs(rPi.monthlyPay - nbYr12_27 * piHrs) > 0.05 ||
    Math.abs(rPi.contrib.rhaHourly - piHrs * 12) > 0.01 ||
    piStressErr > 0.05 ||
    rEv.hoursPerMonth !== evalHrs ||
    Math.abs(rEv.payRate - evalRate27) > 0.01 ||
    Math.abs(rEv.monthlyPay - evalRate27 * evalHrs) > 0.05 ||
    evStressErr > 0.05 ||
    rLcp.hoursPerMonth !== 72 ||
    Math.abs(rLcp.payRate - lcpRates27[3]) > 0.01 ||
    Math.abs(rLcp.monthlyPay - lcpRates27[3] * 72) > 0.05 ||
    Math.abs(rLcp.contrib.rhaHourly - 72 * 12) > 0.01 ||
    lcpStressErr > 0.05
  ) {
    console.error('  [FAIL] PI / Eval / LCP seat test FAILED!', {
      pi: { hrs: rPi.hoursPerMonth, rate: rPi.payRate, mo: rPi.monthlyPay, rhaH: rPi.contrib.rhaHourly, piStressErr },
      ev: { hrs: rEv.hoursPerMonth, rate: rEv.payRate, mo: rEv.monthlyPay, evStressErr },
      lcp: { hrs: rLcp.hoursPerMonth, rate: rLcp.payRate, mo: rLcp.monthlyPay, rhaH: rLcp.contrib.rhaHourly, lcpStressErr }
    });
    process.exitCode = 1;
  } else {
    console.log(`  [PASS] PI / Eval / LCP Seats: PI (NB)=${piHrs}h @ $${rPi.payRate.toFixed(2)}/hr ($${Math.round(rPi.monthlyPay).toLocaleString()}/mo, RHA=$${piHrs * 12}), Eval (WB)=${evalHrs}h @ $${rEv.payRate.toFixed(2)}/hr, LCP (NB 60%)=72h @ $${rLcp.payRate.toFixed(2)}/hr (StressErr=$${Math.max(piStressErr, evStressErr, lcpStressErr).toFixed(4)})`);
  }
}

console.log(`\nMAX PENNY DISCREPANCY vs LIVE GOOGLE SHEET: $${maxErr.toFixed(4)}`);
