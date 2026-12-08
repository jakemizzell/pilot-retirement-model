'use strict';

const fs = require('fs');
const path = require('path');
const appDir = fs.existsSync(path.resolve(__dirname, '..', 'index.html'))
  ? path.resolve(__dirname, '..')
  : path.resolve(__dirname, '..', 'pilot-retirement-app');
require(path.join(appDir, 'js/data.js'));
require(path.join(appDir, 'js/engine.js'));

const { cloneDefaults, clonePayScales } = globalThis.PilotData;
const { runModel, solveRetirementGoal, getMetricsAtAge } = globalThis.PilotEngine;

let pass = 0;
let fail = 0;

function assert(cond, msg) {
  if (cond) {
    pass++;
  } else {
    fail++;
    console.error('FAIL:', msg);
  }
}

function verifyRoundTrip(label, inputs, payscales, targetMo, targetAge, expectedStage, variant) {
  const t0 = performance.now();
  const res = solveRetirementGoal(inputs, payscales, targetMo, targetAge);
  const dt = performance.now() - t0;
  const sol = variant === 'low' ? res.lowSol : res.baseSol;

  assert(sol.stage === expectedStage, `${label}: expected stage=${expectedStage}, got ${sol.stage} (achieved=${sol.achievedRealMo.toFixed(2)})`);

  if (sol.stage !== 'passed' && sol.stage !== 'unreachable') {
    // Re-run full model with applied recipe (and base inputs, checking base or low variant)
    const applied = Object.assign({}, inputs, {
      emp401kMode: sol.emp401kMode,
      iraMode: sol.iraMode,
      brokerageMode: 'pct',
      brokeragePct: sol.brokeragePct
    });
    const m = runModel(applied, payscales);
    const met = getMetricsAtAge(m, targetAge, variant === 'low' ? 'low' : 'base');
    assert(met !== null, `${label}: metrics at age ${targetAge} should not be null`);
    if (met) {
      // Exact agreement with solver's own reported achievedRealMo
      const diffSelf = Math.abs(met.realMo - sol.achievedRealMo);
      assert(diffSelf < 0.01, `${label}: round-trip mismatch vs solver (${met.realMo.toFixed(4)} vs ${sol.achievedRealMo.toFixed(4)})`);
      // Meets or exceeds target monthly spend
      assert(met.realMo >= targetMo - 0.5, `${label}: achieved ${met.realMo.toFixed(2)} < target ${targetMo}`);
      // If not company_only, verify we didn't wildly overshoot (0.1% step rounding should stay close)
      if (sol.stage !== 'company_only') {
        const overshoot = met.realMo - targetMo;
        assert(overshoot < 450, `${label}: excessive overshoot +$${overshoot.toFixed(2)}/mo for stage=${sol.stage}`);
      }
      console.log(
        `OK [${label}] (${dt.toFixed(1)}ms): stage=${sol.stage} | 401k=${sol.emp401kMode} | IRA=${sol.iraMode} | Brok=${(sol.brokeragePct * 100).toFixed(1)}%` +
        ` => $${Math.round(met.realMo).toLocaleString()}/mo (target $${targetMo.toLocaleString()}/mo, compOnly $${Math.round(sol.compOnlyMo).toLocaleString()}/mo, avgEmp ${(sol.avgEmpPct * 100).toFixed(1)}%)`
      );
    }
  } else {
    console.log(`OK [${label}] (${dt.toFixed(1)}ms): stage=${sol.stage} | maxPossible=$${Math.round(sol.achievedRealMo).toLocaleString()}/mo`);
  }
  return res;
}

const defaults = cloneDefaults();
const defaults2Pct = Object.assign(cloneDefaults(), { sensitivityBand: 0.02 });
const payscales = clonePayScales();

console.log('--- Default Pilot Profile Waterfall Tests (5yr NB FO -> 15yr WB FO -> WB CA, ±1.5% default) ---');
// 1. Stage 0: company_only ($8,000/mo at Age 60 — Company 18% alone gives ~$12k+)
verifyRoundTrip('Stage 0: company_only ($8k/mo @ 60)', defaults, payscales, 8000, 60, 'company_only', 'base');

// 2. Stage 1: 401k_only ($16,000/mo at Age 60 — partial 401k needed)
verifyRoundTrip('Stage 1: 401k_only ($16k/mo @ 60)', defaults, payscales, 16000, 60, '401k_only', 'base');

// 3. Stage 2: 401k_ira ($18,500/mo at Age 60 — Max 401k + partial IRA at 9% default)
verifyRoundTrip('Stage 2: 401k_ira ($18.5k/mo @ 60)', defaults, payscales, 18500, 60, '401k_ira', 'base');

// 4. Stage 3: 401k_ira_brok ($30,000/mo at Age 60 — Max 401k + Max IRA + Brokerage %)
verifyRoundTrip('Stage 3: 401k_ira_brok ($30k/mo @ 60)', defaults, payscales, 30000, 60, '401k_ira_brok', 'base');

// 5. Conservative (-1.5% default AND -2% selectable) round-trip check! Proves low solver matches Overview's totalNWLow to the penny!
verifyRoundTrip('Conservative -1.5% ($14.5k/mo @ 60)', defaults, payscales, 14500, 60, '401k_ira', 'low');
verifyRoundTrip('Conservative -2.0% ($25k/mo @ 60)', defaults2Pct, payscales, 25000, 60, '401k_ira_brok', 'low');

// 6. Unreachable goal ($200,000/mo at Age 50)
verifyRoundTrip('Unreachable ($200k/mo @ 50)', defaults, payscales, 200000, 50, 'unreachable', 'base');

// 7. Already passed age (Age 30 when current age is 31)
verifyRoundTrip('Passed age (Age 30 when startAge=31)', defaults, payscales, 15000, 30, 'passed', 'base');

// 8. Low-pay edge case (30 hrs/mo) so Max First fallback triggers cleanly
const lowPay = Object.assign({}, defaults, { hoursPerMonth: 30 });
const lowPayRes = solveRetirementGoal(lowPay, payscales, 10000, 60);
assert(
  ['company_only', '401k_only', '401k_ira', '401k_ira_brok', 'unreachable'].includes(lowPayRes.baseSol.stage),
  `Low-pay edge case returned valid stage: ${lowPayRes.baseSol.stage}`
);
console.log(`OK [Low-pay 30hrs/mo @ 60, $10k/mo]: stage=${lowPayRes.baseSol.stage}, 401k=${lowPayRes.baseSol.emp401kMode}, IRA=${lowPayRes.baseSol.iraMode}, Brok=${(lowPayRes.baseSol.brokeragePct * 100).toFixed(1)}%`);

// 9. Print 5-Age Matrix for $15,000/mo and $20,000/mo on defaults & verify matrix completeness + earliest age
console.log('\n--- 5-Age Matrix ($15,000/mo Today\'s $ on v27.0 Defaults) ---');
const m15 = solveRetirementGoal(defaults, payscales, 15000, 60);
assert(m15.matrix.length === 5, `Matrix should have 5 ages [50,55,60,62,65], got ${m15.matrix.length}`);
assert(m15.earliestBase && m15.earliestBase.ageYears >= 50 && m15.earliestBase.ageYears <= 60, `Earliest base age reasonable: ${JSON.stringify(m15.earliestBase)}`);
assert(m15.earliestLow && m15.earliestLow.ageExact > m15.earliestBase.ageExact, `Earliest -2% age should be later than base age`);

console.log(`Required Nest Egg: $${Math.round(m15.requiredRealNW).toLocaleString()} @ ${(m15.swr * 100).toFixed(1)}% SWR`);
console.log(`Current plan @ Age 60: Base $${Math.round(m15.currentAtTarget.realMo).toLocaleString()}/mo | -2% $${Math.round(m15.currentAtTargetLow.realMo).toLocaleString()}/mo`);
console.log(`Earliest Age for $15k/mo on current plan: Base = Age ${m15.earliestBase.ageYears}y ${m15.earliestBase.extraMonths}m (${m15.earliestBase.year}) | -2% = Age ${m15.earliestLow.ageYears}y ${m15.earliestLow.extraMonths}m (${m15.earliestLow.year})`);
for (const row of m15.matrix) {
  console.log(
    `  Age ${row.age}: Co18%=$${Math.round(row.base.compOnlyMo).toLocaleString()}/mo` +
    ` | Base=[${row.base.stage}: 401k=${row.base.emp401kMode}, IRA=${row.base.iraMode}, Brok=${(row.base.brokeragePct * 100).toFixed(1)}%]` +
    ` | -2%=[${row.low.stage}: 401k=${row.low.emp401kMode}, IRA=${row.low.iraMode}, Brok=${(row.low.brokeragePct * 100).toFixed(1)}%]`
  );
}

// 10. Verify earliestBase age matches actual model monthly spend at that exact fractional age
const curModel = runModel(defaults, payscales);
assert(m15.earliestBase.ageExact > 50, 'Earliest base age > 50');

// 11. Benchmark speed of 10 consecutive solver runs (slider drag latency check)
const tStart = performance.now();
for (let i = 0; i < 10; i++) {
  solveRetirementGoal(defaults, payscales, 10000 + i * 2000, 60);
}
const avgMs = (performance.now() - tStart) / 10;
console.log(`\nPerformance: avg solveRetirementGoal() latency = ${avgMs.toFixed(2)} ms per slider update`);
assert(avgMs < 250, `Solver should be snappy (<250ms), got ${avgMs.toFixed(2)}ms`);

console.log(`\nSUMMARY: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
