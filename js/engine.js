/* ==========================================================================
   Airlines Retirement & Earnings Model v27.0 — Core Calculation Engine
   100% client-side, penny-exact parity with v27.0 Google Sheet formulas:
     - Multi-year stacked PayScale (SUMIFS + MAXIFS equivalent)
     - Hire Month longevity blending & remaining-month Year 1 blending
     - Current Month mid-year proration ((13 - CurrentMonth)/12)
     - IRS 401(a)(17), 415(c), 402(g), 50+ & 60-63 catch-ups (stacking above 415(c))
     - SECURE 2.0 Roth catch-up routing when Traditional is chosen
     - Inflation-indexed MFJ Roth conversion cap
     - Non-circular "Max" vs "Max First" vs custom % modes
     - MBCBP 100% company spill tracking (excluding optional RHA / PRAP Cash)
     - Exact Birth Month milestone interpolation & +/-2% real return sensitivity
     - Exact Age 65 5-account Tax-Bucket Breakdown
   ========================================================================== */
(function (root) {
  'use strict';

  function floorMath(value, significance) {
    if (!significance || significance <= 0) return value;
    return Math.floor((value + 1e-9) / significance) * significance;
  }

  function getBracketCap(label, brackets) {
    const list = brackets || (root.PilotData ? root.PilotData.MFJ_TAX_BRACKETS : []);
    const found = list.find(b => b.label === label);
    return found ? found.cap : 0;
  }

  function resolveCoRothSettings(rawInputs, mergedInputs) {
    // Support legacy maxRothBracket inputs/backups seamlessly when coRothMode isn't explicitly set
    if (rawInputs && rawInputs.maxRothBracket && rawInputs.coRothMode === undefined && rawInputs.coRothCap === undefined) {
      const legacyCap = getBracketCap(rawInputs.maxRothBracket);
      if (legacyCap <= 0) return { mode: 'never', cap: 0 };
      if (legacyCap >= 5e8) return { mode: 'always', cap: 999999999 };
      return { mode: 'under_cap', cap: legacyCap };
    }
    const mode = mergedInputs.coRothMode || 'under_cap';
    if (mode === 'never') return { mode: 'never', cap: 0 };
    if (mode === 'always') return { mode: 'always', cap: 999999999 };
    const cap = Number(mergedInputs.coRothCap);
    return { mode: 'under_cap', cap: Number.isFinite(cap) ? Math.max(0, cap) : 218250 };
  }

  function applyBalanceOverride(curr, ovVal) {
    if (ovVal === undefined || ovVal === null || ovVal === '') return curr;
    if (typeof ovVal === 'string' && /^[+-]/.test(ovVal.trim())) {
      const delta = Number(ovVal.trim());
      return Number.isFinite(delta) ? Math.max(0, curr + delta) : curr;
    }
    const num = Number(ovVal);
    return Number.isFinite(num) ? Math.max(0, num) : curr;
  }

  function hasNumericOverride(ovObj, key) {
    return !!(ovObj && ovObj[key] !== undefined && ovValIsFinite(ovObj[key]));
  }

  function ovValIsFinite(val) {
    if (val === undefined || val === null || val === '') return false;
    return Number.isFinite(Number(val));
  }

  function resolveSeatForYear(year, seatMilestones, seatOverrides) {
    if (seatOverrides && seatOverrides[String(year)]) {
      return seatOverrides[String(year)];
    }
    const sorted = (seatMilestones || [])
      .filter(m => m && m.seat && Number.isFinite(Number(m.year)))
      .slice()
      .sort((a, b) => Number(a.year) - Number(b.year));
    if (sorted.length === 0) return 'NB FO';
    let seat = sorted[0].seat;
    for (let i = 0; i < sorted.length; i++) {
      if (Number(sorted[i].year) <= year) {
        seat = sorted[i].seat;
      } else {
        break;
      }
    }
    return seat;
  }

  function getLatestContractYear(payscales) {
    let maxY = 2027;
    if (payscales && payscales.length) {
      maxY = -Infinity;
      for (const row of payscales) {
        const y = Number(row.year);
        if (Number.isFinite(y) && y > maxY) maxY = y;
      }
      if (!Number.isFinite(maxY)) maxY = 2027;
    }
    return maxY;
  }

  function lookupPayScaleRate(payscales, calYear, seat, longevityStep) {
    const stepIdx = Math.min(Math.max(1, Math.round(longevityStep)), 12) - 1;
    let minYearAll = Infinity;
    for (const row of payscales) {
      const y = Number(row.year);
      if (Number.isFinite(y) && y < minYearAll) minYearAll = y;
    }
    if (!Number.isFinite(minYearAll)) return 0;

    let effYear;
    if (calYear < minYearAll) {
      effYear = minYearAll;
    } else {
      let best = -Infinity;
      for (const row of payscales) {
        const y = Number(row.year);
        if (row.seat === seat && y <= calYear && y > best) {
          best = y;
        }
      }
      effYear = Number.isFinite(best) ? best : minYearAll;
    }

    let sum = 0;
    for (const row of payscales) {
      if (Number(row.year) === effYear && row.seat === seat) {
        sum += Number(row.rates[stepIdx]) || 0;
      }
    }
    return sum;
  }

  function runModel(rawInputs, rawPayscales) {
    const inputs = Object.assign({}, root.PilotData ? root.PilotData.DEFAULT_INPUTS : {}, rawInputs);
    const payscales = (rawPayscales && rawPayscales.length)
      ? rawPayscales
      : (root.PilotData ? root.PilotData.DEFAULT_PAYSCALES : []);

    const startYear = Math.round(Number(inputs.currentYear) || 2027);
    const currentMonth = Math.min(12, Math.max(1, Math.round(Number(inputs.currentMonth) || 1)));
    const yearHired = Math.round(Number(inputs.yearHired) || startYear);
    const hireMonth = Math.min(12, Math.max(1, Math.round(Number(inputs.hireMonth) || 1)));
    const birthYear = Math.round(Number(inputs.birthYear) || 1996);
    const birthMonth = Math.min(12, Math.max(1, Math.round(Number(inputs.birthMonth) || 1)));
    const startAge = startYear - birthYear;

    const bcRate = Math.max(0, Number(inputs.bcRate) || 0);
    const infl = Math.max(-0.5, Number(inputs.inflationRate) || 0);
    const invRet = Number(inputs.investmentReturn) || 0;
    const rawBand = Number(inputs.sensitivityBand);
    const sensBand = (Number.isFinite(rawBand) && rawBand > 0) ? Math.min(0.10, Math.max(0.0025, rawBand)) : 0.015;
    const invRetLow = Math.max(-0.99, invRet - sensBand);
    const invRetHigh = Math.max(-0.99, invRet + sensBand);
    const mbcbpRet = Number(inputs.mbcbpReturn) || 0;
    const swr = Math.max(0, Number(inputs.withdrawalRate) || 0);

    const hours = Math.max(0, Number(inputs.hoursPerMonth) || 0);
    const cola = Number(inputs.cola) || 0;
    const profitSharing = Math.max(0, Number(inputs.profitSharing) || 0);
    const empType = inputs.empContribType === 'Traditional' ? 'Traditional' : 'Roth';
    const emp401kMode = String(inputs.emp401kMode || 'Max First');
    const iraMode = String(inputs.iraMode || 'Max');
    const catchup50 = !!inputs.catchup50;
    const coRothCfg = resolveCoRothSettings(rawInputs, inputs);
    const coRothMode = coRothCfg.mode;
    const rothCapBase = coRothCfg.cap;
    const brokPct = Math.max(0, Number(inputs.brokeragePct) || 0);
    const balanceOverrides = inputs.balanceOverrides || {};
    const contribOverrides = inputs.contribOverrides || {};

    const lim401a17_0 = Math.max(0, Number(inputs.irs401a17) || 0);
    const lim415c_0 = Math.max(0, Number(inputs.irs415c) || 0);
    const lim402g_0 = Math.max(0, Number(inputs.irs402g) || 0);
    const limIRA_0 = Math.max(0, Number(inputs.irsIRA) || 0);
    const lim50_0 = Math.max(0, Number(inputs.irs50Catchup) || 0);
    const lim6063_0 = Math.max(0, Number(inputs.irs6063Add) || 0);
    const limIRA50_0 = Math.max(0, Number(inputs.irs50IRA) || 0);

    const latestContractYear = getLatestContractYear(payscales);

    // Starting balances
    let ira = Math.max(0, Number(inputs.balIRA) || 0);
    let roth401k = Math.max(0, Number(inputs.balRoth401k) || 0);
    let trad401k = Math.max(0, Number(inputs.balTrad401k) || 0);
    let brokerage = Math.max(0, Number(inputs.balBrokerage) || 0);
    let mbcbp = Math.max(0, Number(inputs.balMBCBP) || 0);

    let investedLow = ira + roth401k + trad401k + brokerage;
    let investedHigh = ira + roth401k + trad401k + brokerage;
    let cumSaved = 0;
    let cumEarnings = 0;

    const YEARS = 50; // Rows 2..51 on Sheets
    const rows = [];
    const byAge = {};

    for (let i = 0; i < YEARS; i++) {
      const age = startAge + i;
      const year = startYear + i;
      const longevity = year - yearHired + 1;
      const seat = resolveSeatForYear(year, inputs.seatMilestones, inputs.seatOverrides);
      const prorate = i === 0 ? (13 - currentMonth) / 12 : 1;

      // 1. Income (PayScale lookup + Hire Month blending + COLA + Profit Sharing)
      const prevRate = lookupPayScaleRate(payscales, year, seat, longevity - 1);
      const currRate = lookupPayScaleRate(payscales, year, seat, longevity);
      let blendedBase;
      if (i === 0) {
        const prevFrac = Math.max(0, hireMonth - currentMonth) / (13 - currentMonth);
        blendedBase = prevFrac * prevRate + (1 - prevFrac) * currRate;
      } else {
        blendedBase = ((hireMonth - 1) / 12) * prevRate + ((13 - hireMonth) / 12) * currRate;
      }
      const colaYears = Math.max(0, year - latestContractYear - 2);
      const payRate = blendedBase * Math.pow(1 + cola, colaYears);
      const monthlyPay = payRate * hours;
      const annualPay = (i === 0 ? monthlyPay * (13 - currentMonth) : monthlyPay * 12) * (1 + profitSharing);
      const annualPayReal = i === 0 ? annualPay : annualPay / Math.pow(1 + infl, year - startYear);
      const monthlyPayReal = i === 0 ? annualPayReal / (13 - currentMonth) : annualPayReal / 12;
      cumEarnings += annualPay;

      // 2. IRS Limits (indexed by Inflation, floored to IRS statutory increments)
      const dy = year - startYear;
      const limIRA = i === 0 ? limIRA_0 : floorMath(limIRA_0 * Math.pow(1 + infl, dy), 500);
      const lim415c = i === 0 ? lim415c_0 : floorMath(lim415c_0 * Math.pow(1 + infl, dy), 500);
      const lim402g = i === 0 ? lim402g_0 : floorMath(lim402g_0 * Math.pow(1 + infl, dy), 500);
      const lim401a17 = i === 0 ? lim401a17_0 : floorMath(lim401a17_0 * Math.pow(1 + infl, dy), 5000);
      const lim50 = age >= 50 ? floorMath(lim50_0 * Math.pow(1 + infl, dy), 500) : 0;
      const lim6063 = (age >= 60 && age <= 63) ? floorMath(lim6063_0 * Math.pow(1 + infl, dy), 500) : 0;
      const limIRA50 = age >= 50 ? floorMath(limIRA50_0 * Math.pow(1 + infl, dy), 100) : 0;

      // 3. Start-of-year Balances snapshot (apply any manual Year-by-Year balance overrides first)
      const balOv = balanceOverrides[String(year)];
      if (balOv) {
        const oldInvested = ira + roth401k + trad401k + brokerage;
        trad401k = applyBalanceOverride(trad401k, balOv.trad401k);
        roth401k = applyBalanceOverride(roth401k, balOv.roth401k);
        ira = applyBalanceOverride(ira, balOv.ira);
        brokerage = applyBalanceOverride(brokerage, balOv.brokerage);
        mbcbp = applyBalanceOverride(mbcbp, balOv.mbcbp);
        const newInvested = ira + roth401k + trad401k + brokerage;
        const investedDelta = newInvested - oldInvested;
        if (investedDelta !== 0) {
          investedLow = Math.max(0, investedLow + investedDelta);
          investedHigh = Math.max(0, investedHigh + investedDelta);
        }
      }

      const totalNW = ira + roth401k + trad401k + brokerage + mbcbp;
      const totalNWLow = investedLow + mbcbp;
      const totalNWHigh = investedHigh + mbcbp;

      const discPow = i === 0 ? 0 : (year - startYear) - (currentMonth - 1) / 12;
      const discFactor = Math.pow(1 + infl, discPow);
      const realNW = i === 0 ? totalNW : totalNW / discFactor;
      const realNWLow = i === 0 ? totalNWLow : totalNWLow / discFactor;
      const realNWHigh = i === 0 ? totalNWHigh : totalNWHigh / discFactor;

      // 4. Contributions during year i (affecting start of year i+1)
      const contribOv = contribOverrides[String(year)];
      const eff402g = lim402g * prorate;
      const eff415c = lim415c * prorate;
      const eff401a17 = lim401a17 * prorate;
      const effCU = catchup50 ? (lim50 + lim6063) * prorate : 0;
      const effIRAMax = (limIRA + (catchup50 ? limIRA50 : 0)) * prorate;

      // IRA Contribution
      let cIRA;
      if (hasNumericOverride(contribOv, 'ira')) {
        cIRA = Math.max(0, Number(contribOv.ira));
      } else if (iraMode === 'Max') {
        cIRA = effIRAMax;
      } else {
        cIRA = Math.min(annualPay * (Number(iraMode) || 0), effIRAMax);
      }

      // Employee 401k Contribution (capped at 100% of modeled airline pay unless manually overridden)
      const empMax = Math.min(eff402g + effCU, annualPay);
      const eligPay = Math.min(annualPay, eff401a17);
      const eff415cCap = Math.min(eff415c, eligPay);
      let cEmp401k;
      if (hasNumericOverride(contribOv, 'emp401k')) {
        cEmp401k = Math.max(0, Number(contribOv.emp401k));
      } else if (emp401kMode === 'Max First') {
        cEmp401k = empMax;
      } else if (emp401kMode === 'Max') {
        const target = Math.max(Math.min(effCU, annualPay), eff415cCap + effCU - eligPay * bcRate);
        cEmp401k = Math.min(target, empMax);
      } else {
        cEmp401k = Math.min(annualPay * (Number(emp401kMode) || 0), empMax);
      }

      // Company 401k Contribution (Traditional vs. In-Plan Roth Converted)
      // Catch-up sits ABOVE base 415(c); base additions capped at min(415(c), 100% of pay)
      const empNonCU = Math.max(0, cEmp401k - effCU);
      const rem415c = Math.max(0, eff415cCap - empNonCU);
      const co401kTotal = Math.min(eligPay * bcRate, rem415c);

      const indexedRothCap = coRothMode === 'always'
        ? 999999999
        : (coRothMode === 'never' ? 0 : rothCapBase * Math.pow(1 + infl, dy));
      const incomeForBracket = i === 0 ? (monthlyPay * 12 * (1 + profitSharing)) : annualPay;
      let cCoTrad = 0;
      let cCoRoth = 0;
      if (coRothMode === 'always' || (coRothMode === 'under_cap' && incomeForBracket < indexedRothCap)) {
        cCoRoth = co401kTotal;
      } else {
        cCoTrad = co401kTotal;
      }

      if (hasNumericOverride(contribOv, 'coTrad')) cCoTrad = Math.max(0, Number(contribOv.coTrad));
      if (hasNumericOverride(contribOv, 'coRoth')) cCoRoth = Math.max(0, Number(contribOv.coRoth));

      // MBCBP Spillover (100% of blocked company contribution unless overridden)
      let cMBCBP = hasNumericOverride(contribOv, 'mbcbp')
        ? Math.max(0, Number(contribOv.mbcbp))
        : Math.max(0, annualPay * bcRate - (cCoTrad + cCoRoth));
      let cBrokerage = hasNumericOverride(contribOv, 'brokerage')
        ? Math.max(0, Number(contribOv.brokerage))
        : annualPay * brokPct;
      const cTotalSaved = cIRA + cEmp401k + cCoTrad + cCoRoth + cMBCBP + cBrokerage;
      const empSavingsRate = annualPay === 0 ? 0 : (cIRA + cEmp401k + cBrokerage) / annualPay;

      const rowObj = {
        idx: i,
        age,
        year,
        longevity,
        seat,
        payRate,
        monthlyPay,
        annualPay,
        annualPayReal,
        monthlyPayReal,
        cumEarnings,
        limits: {
          ira: limIRA,
          c415: lim415c,
          c402g: lim402g,
          c50: lim50,
          c6063: lim6063,
          ira50: limIRA50,
          c401a17: lim401a17,
          rothCap: indexedRothCap
        },
        contrib: {
          ira: cIRA,
          emp401k: cEmp401k,
          coTrad: cCoTrad,
          coRoth: cCoRoth,
          mbcbp: cMBCBP,
          brokerage: cBrokerage,
          total: cTotalSaved,
          empPct: empSavingsRate
        },
        bal: {
          totalNW,
          realNW,
          ira,
          roth401k,
          trad401k,
          brokerage,
          mbcbp,
          cumSaved,
          investedLow,
          totalNWLow,
          realNWLow,
          investedHigh,
          totalNWHigh,
          realNWHigh
        }
      };
      rows.push(rowObj);
      byAge[age] = rowObj;

      // 5. Advance balances to start of year i+1
      const gInv = Math.pow(1 + invRet, prorate);
      const gLow = Math.pow(1 + invRetLow, prorate);
      const gHigh = Math.pow(1 + invRetHigh, prorate);
      const gMbc = Math.pow(1 + mbcbpRet, prorate);

      ira = ira * gInv + cIRA;
      if (empType === 'Roth') {
        roth401k = roth401k * gInv + cEmp401k + cCoRoth;
        trad401k = trad401k * gInv + cCoTrad;
      } else {
        // SECURE 2.0 Roth catch-up routing for high-earner Traditional elections
        const rothCU = Math.max(0, cEmp401k - eff402g, cEmp401k + cCoTrad + cCoRoth - eff415c);
        roth401k = roth401k * gInv + cCoRoth + rothCU;
        trad401k = trad401k * gInv + cCoTrad + cEmp401k - rothCU;
      }
      brokerage = brokerage * gInv + cBrokerage;
      mbcbp = mbcbp * gMbc + cMBCBP;

      const nonMbcContrib = cTotalSaved - cMBCBP;
      investedLow = investedLow * gLow + nonMbcContrib;
      investedHigh = investedHigh * gHigh + nonMbcContrib;
      cumSaved += cTotalSaved;
    }

    // Helper: exact Birth Month milestone interpolation matching Overview formulas
    function interpolateField(targetAge, getter) {
      if (targetAge < startAge || (targetAge === startAge && currentMonth >= birthMonth)) {
        return null; // Already passed -> displays "-"
      }
      const r0 = byAge[targetAge];
      const r1 = byAge[targetAge + 1];
      if (!r0 || !r1) return null;
      const frac = targetAge === startAge
        ? (birthMonth - currentMonth) / (13 - currentMonth)
        : (birthMonth - 1) / 12;
      return getter(r0) + frac * (getter(r1) - getter(r0));
    }

    function buildMilestone(targetAge, nwGetter, realGetter) {
      const nw = interpolateField(targetAge, nwGetter);
      const realNW = interpolateField(targetAge, realGetter);
      if (nw === null || realNW === null) {
        return { age: targetAge, passed: true, nw: null, awd: null, mo: null, realMo: null, realNW: null };
      }
      const awd = nw * swr;
      const mo = awd / 12;
      const realMo = (realNW / 12) * swr;
      return { age: targetAge, passed: false, nw, awd, mo, realMo, realNW };
    }

    const currentTotal = rows[0].bal.totalNW;
    const currently = {
      label: 'Currently',
      nw: currentTotal,
      awd: currentTotal * swr,
      mo: (currentTotal * swr) / 12,
      realMo: (currentTotal / 12) * swr,
      realNW: currentTotal
    };

    const milestoneAges = root.PilotData ? root.PilotData.MILESTONE_AGES : [25, 30, 35, 40, 45, 50, 55, 60, 65, 67];
    const milestones = milestoneAges.map(a =>
      buildMilestone(a, r => r.bal.totalNW, r => r.bal.realNW)
    );

    const sensitivityAges = [57, 60, 63, 65];
    const sensitivityLow = sensitivityAges.map(a =>
      buildMilestone(a, r => r.bal.totalNWLow, r => r.bal.realNWLow)
    );
    const sensitivityHigh = sensitivityAges.map(a =>
      buildMilestone(a, r => r.bal.totalNWHigh, r => r.bal.realNWHigh)
    );

    // Exact Age 65 5-account Tax-Bucket Breakdown
    const age65Ms = milestones.find(m => m.age === 65);
    const bucketDefs = [
      { key: 'trad401k',  name: 'Traditional 401(k)', tax: 'Ordinary Income',    color: '#F59E0B', getter: r => r.bal.trad401k },
      { key: 'roth401k',  name: 'Roth 401(k)',        tax: 'Tax-Free',           color: '#10B981', getter: r => r.bal.roth401k },
      { key: 'ira',       name: 'IRA',                tax: 'Tax-Free (if Roth)', color: '#3B82F6', getter: r => r.bal.ira },
      { key: 'brokerage', name: 'Brokerage',          tax: 'Capital Gains',      color: '#8B5CF6', getter: r => r.bal.brokerage },
      { key: 'mbcbp',     name: 'MBCBP',              tax: 'Ordinary Income',    color: '#64748B', getter: r => r.bal.mbcbp }
    ];

    const age65TaxBuckets = bucketDefs.map(def => {
      if (!age65Ms || age65Ms.passed || !age65Ms.nw) {
        return Object.assign({}, def, { bal: null, pct: null, real: null, realMo: null });
      }
      const bal = interpolateField(65, def.getter);
      const pct = age65Ms.nw > 0 ? bal / age65Ms.nw : 0;
      const real = age65Ms.nw > 0 ? bal * (age65Ms.realNW / age65Ms.nw) : 0;
      const realMo = (real / 12) * swr;
      return Object.assign({}, def, { bal, pct, real, realMo });
    });

    // Lifetime career earnings through Age 65 (inclusive of prior working years up to 65)
    let lifetimeEarnings65 = 0;
    let lifetimeEarnings65Real = 0;
    for (const r of rows) {
      if (r.age < 65) {
        lifetimeEarnings65 += r.annualPay;
        lifetimeEarnings65Real += r.annualPayReal;
      } else if (r.age === 65) {
        const frac = (birthMonth - 1) / 12;
        lifetimeEarnings65 += r.annualPay * frac;
        lifetimeEarnings65Real += r.annualPayReal * frac;
        break;
      }
    }

    return {
      meta: {
        startYear,
        currentMonth,
        startAge,
        birthYear,
        birthMonth,
        hireMonth,
        latestContractYear,
        bcRate,
        sensBand,
        coRothMode,
        realReturnBase: invRet - infl,
        realReturnLow: (invRet - sensBand) - infl,
        realReturnHigh: (invRet + sensBand) - infl,
        nomReturnBase: invRet,
        nomReturnLow: invRet - sensBand,
        nomReturnHigh: invRet + sensBand,
        infl,
        cola,
        swr,
        lifetimeEarnings65,
        lifetimeEarnings65Real
      },
      currently,
      milestones,
      sensitivityLow,
      sensitivityHigh,
      age65TaxBuckets,
      rows,
      byAge
    };
  }

  /* ---- Goal Solver Helpers ---- */

  function getMetricsAtAge(model, targetAge, variant) {
    const m = model.meta;
    if (targetAge < m.startAge || (targetAge === m.startAge && m.currentMonth >= m.birthMonth)) {
      return null;
    }
    const r0 = model.byAge[targetAge];
    const r1 = model.byAge[targetAge + 1];
    if (!r0 || !r1) return null;
    const frac = targetAge === m.startAge
      ? (m.birthMonth - m.currentMonth) / (13 - m.currentMonth)
      : (m.birthMonth - 1) / 12;

    const nwKey = variant === 'low' ? 'totalNWLow' : (variant === 'high' ? 'totalNWHigh' : 'totalNW');
    const realKey = variant === 'low' ? 'realNWLow' : (variant === 'high' ? 'realNWHigh' : 'realNW');

    const nw = r0.bal[nwKey] + frac * (r1.bal[nwKey] - r0.bal[nwKey]);
    const realNW = r0.bal[realKey] + frac * (r1.bal[realKey] - r0.bal[realKey]);
    const realMo = (realNW / 12) * m.swr;
    return { nw, realNW, realMo, awd: nw * m.swr, mo: (nw * m.swr) / 12 };
  }

  function findEarliestGoalAge(model, targetMonthlyReal, variant) {
    const swr = model.meta.swr;
    if (swr <= 0 || targetMonthlyReal <= 0) return null;
    const realKey = variant === 'low' ? 'realNWLow' : (variant === 'high' ? 'realNWHigh' : 'realNW');
    const rows = model.rows;
    if (!rows.length) return null;

    const moAt = r => (r.bal[realKey] / 12) * swr;
    if (moAt(rows[0]) >= targetMonthlyReal) {
      return { alreadyMet: true, ageExact: model.meta.startAge, ageYears: model.meta.startAge, extraMonths: 0, year: rows[0].year };
    }
    for (let i = 1; i < rows.length; i++) {
      const m0 = moAt(rows[i - 1]);
      const m1 = moAt(rows[i]);
      if (m1 >= targetMonthlyReal) {
        const span = m1 - m0;
        const frac = span > 0 ? Math.min(1, Math.max(0, (targetMonthlyReal - m0) / span)) : 0;
        // Row[i-1] is Jan 1 of rows[i-1].year (when age relative to birthMonth is rows[i-1].age - (birthMonth-1)/12)
        const bmOffset = (model.meta.birthMonth - 1) / 12;
        const startFrac = i === 1 ? (model.meta.currentMonth - 1) / 12 : 0;
        const calYearExact = rows[i - 1].year + startFrac + frac * (1 - startFrac);
        const ageExact = calYearExact - model.meta.birthYear - bmOffset;
        const ageYears = Math.floor(ageExact);
        const extraMonths = Math.round((ageExact - ageYears) * 12);
        return {
          alreadyMet: false,
          ageExact,
          ageYears: extraMonths === 12 ? ageYears + 1 : ageYears,
          extraMonths: extraMonths === 12 ? 0 : extraMonths,
          year: Math.floor(calYearExact)
        };
      }
    }
    return null;
  }

  function summarizeSolution(model, targetAge, stage, emp401kMode, iraMode, brokeragePct, compOnlyMo) {
    const metrics = getMetricsAtAge(model, targetAge, 'base');
    // Compute average employee savings rate (% of pay) across working years up to targetAge
    let sumEmp = 0;
    let sumPay = 0;
    for (const r of model.rows) {
      if (r.age < targetAge) {
        sumEmp += r.contrib.ira + r.contrib.emp401k + r.contrib.brokerage;
        sumPay += r.annualPay;
      }
    }
    const avgEmpPct = sumPay > 0 ? sumEmp / sumPay : 0;
    const yr1 = model.rows[0];
    const yr1Months = yr1 ? (13 - model.meta.currentMonth) : 12;
    const yr1PersonalMo = yr1 ? (yr1.contrib.ira + yr1.contrib.emp401k + yr1.contrib.brokerage) / yr1Months : 0;

    return {
      stage,               // 'company_only' | '401k_only' | '401k_ira' | '401k_ira_brok' | 'unreachable' | 'passed'
      emp401kMode,         // '0' | 'Max First' | numeric string
      iraMode,             // '0' | 'Max' | numeric string
      brokeragePct,        // number (0..1)
      achievedRealMo: metrics ? metrics.realMo : 0,
      achievedRealNW: metrics ? metrics.realNW : 0,
      achievedNW: metrics ? metrics.nw : 0,
      compOnlyMo,
      avgEmpPct,
      yr1PersonalMo
    };
  }

  function solveSingleScenario(baseInputs, payscales, targetMonthlyReal, targetAge, returnDelta) {
    const inpBase = Object.assign({}, baseInputs, {
      investmentReturn: Math.max(-0.99, (Number(baseInputs.investmentReturn) || 0) + returnDelta)
    });

    const evalCfg = (emp401kMode, iraMode, brokeragePct) => {
      const cfg = Object.assign({}, inpBase, { emp401kMode, iraMode, brokeragePct });
      const m = runModel(cfg, payscales);
      const met = getMetricsAtAge(m, targetAge, 'base');
      return { m, met, mo: met ? met.realMo : null };
    };

    // Check if targetAge already passed or out of 50-year horizon
    const s0 = evalCfg('0', '0', 0);
    if (s0.mo === null) {
      return { stage: 'passed', emp401kMode: '0', iraMode: '0', brokeragePct: 0, achievedRealMo: 0, compOnlyMo: 0, avgEmpPct: 0, yr1PersonalMo: 0 };
    }
    const compOnlyMo = s0.mo;

    // Stage 0: Company 18% B/C + Current Balances alone already meet goal!
    if (s0.mo >= targetMonthlyReal - 0.5) {
      return summarizeSolution(s0.m, targetAge, 'company_only', '0', '0', 0, compOnlyMo);
    }

    // Stage 1: Employee 401(k) only (0% -> Max First)
    const s1Max = evalCfg('Max First', '0', 0);
    if (s1Max.mo >= targetMonthlyReal - 0.5) {
      let lo = 0, hi = 1.0;
      for (let k = 0; k < 28; k++) {
        const mid = (lo + hi) / 2;
        if (evalCfg(String(mid), '0', 0).mo >= targetMonthlyReal) hi = mid;
        else lo = mid;
      }
      // Round up cleanly to 0.1% so user sees a tidy number (e.g. 6.4%)
      const pctRounded = Math.ceil(hi * 1000) / 1000;
      // Fall back to Max First if rounded pct still falls short (low-pay edge case) or is within $5/mo of Max First
      const testRes = evalCfg(String(pctRounded), '0', 0);
      if (testRes.mo < targetMonthlyReal - 0.5 || (s1Max.mo - testRes.mo < 5 && pctRounded >= 0.25)) {
        return summarizeSolution(s1Max.m, targetAge, '401k_only', 'Max First', '0', 0, compOnlyMo);
      }
      return summarizeSolution(testRes.m, targetAge, '401k_only', String(pctRounded), '0', 0, compOnlyMo);
    }

    // Stage 2: Max Employee 401(k) + IRA (0% -> Max)
    const s2Max = evalCfg('Max First', 'Max', 0);
    if (s2Max.mo >= targetMonthlyReal - 0.5) {
      let lo = 0, hi = 1.0;
      for (let k = 0; k < 28; k++) {
        const mid = (lo + hi) / 2;
        if (evalCfg('Max First', String(mid), 0).mo >= targetMonthlyReal) hi = mid;
        else lo = mid;
      }
      const pctRounded = Math.ceil(hi * 1000) / 1000;
      const testRes = evalCfg('Max First', String(pctRounded), 0);
      if (testRes.mo < targetMonthlyReal - 0.5 || (s2Max.mo - testRes.mo < 5 && pctRounded >= 0.10)) {
        return summarizeSolution(s2Max.m, targetAge, '401k_ira', 'Max First', 'Max', 0, compOnlyMo);
      }
      return summarizeSolution(testRes.m, targetAge, '401k_ira', 'Max First', String(pctRounded), 0, compOnlyMo);
    }

    // Stage 3: Max Employee 401(k) + Max IRA + Taxable Brokerage % (0% -> 100%)
    const s3Max = evalCfg('Max First', 'Max', 1.0);
    if (s3Max.mo < targetMonthlyReal - 0.5) {
      return summarizeSolution(s3Max.m, targetAge, 'unreachable', 'Max First', 'Max', 1.0, compOnlyMo);
    }

    let lo = 0, hi = 1.0;
    for (let k = 0; k < 28; k++) {
      const mid = (lo + hi) / 2;
      if (evalCfg('Max First', 'Max', mid).mo >= targetMonthlyReal) hi = mid;
      else lo = mid;
    }
    const brokRounded = Math.ceil(hi * 1000) / 1000;
    const finalRes = evalCfg('Max First', 'Max', brokRounded);
    return summarizeSolution(finalRes.m, targetAge, '401k_ira_brok', 'Max First', 'Max', brokRounded, compOnlyMo);
  }

  function solveRetirementGoal(rawInputs, rawPayscales, targetMonthlyReal, targetAge) {
    const inputs = Object.assign({}, root.PilotData ? root.PilotData.DEFAULT_INPUTS : {}, rawInputs);
    const payscales = (rawPayscales && rawPayscales.length)
      ? rawPayscales
      : (root.PilotData ? root.PilotData.DEFAULT_PAYSCALES : []);

    const currentModel = runModel(inputs, payscales);
    const swr = currentModel.meta.swr;
    const requiredRealNW = swr > 0 ? (targetMonthlyReal * 12) / swr : 0;
    const currentAtTarget = getMetricsAtAge(currentModel, targetAge, 'base');
    const currentAtTargetLow = getMetricsAtAge(currentModel, targetAge, 'low');

    const earliestBase = findEarliestGoalAge(currentModel, targetMonthlyReal, 'base');
    const earliestLow = findEarliestGoalAge(currentModel, targetMonthlyReal, 'low');

    const band = currentModel.meta.sensBand;
    const baseSol = solveSingleScenario(inputs, payscales, targetMonthlyReal, targetAge, 0);
    const lowSol = solveSingleScenario(inputs, payscales, targetMonthlyReal, targetAge, -band);

    // Quick matrix across key retirement ages
    const matrixAges = [50, 55, 60, 62, 65].filter(a => a > currentModel.meta.startAge && a <= currentModel.meta.startAge + 48);
    const matrix = matrixAges.map(a => ({
      age: a,
      base: solveSingleScenario(inputs, payscales, targetMonthlyReal, a, 0),
      low: solveSingleScenario(inputs, payscales, targetMonthlyReal, a, -band)
    }));

    return {
      targetMonthlyReal,
      targetAge,
      swr,
      requiredRealNW,
      currentAtTarget,
      currentAtTargetLow,
      earliestBase,
      earliestLow,
      baseSol,
      lowSol,
      matrix,
      meta: currentModel.meta
    };
  }

  root.PilotEngine = {
    runModel,
    lookupPayScaleRate,
    resolveSeatForYear,
    getLatestContractYear,
    floorMath,
    getMetricsAtAge,
    findEarliestGoalAge,
    solveRetirementGoal
  };
})(typeof window !== 'undefined' ? window : globalThis);
