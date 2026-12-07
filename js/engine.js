/* ==========================================================================
   Airline Pilot Earnings & Retirement Model v27.2 — Core Calculation Engine
   100% client-side, penny-exact parity with v27.0 Google Sheet formulas:
     - Multi-year stacked Pay Scale (SUMIFS + MAXIFS equivalent)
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

  function resolveBrokerageMode(rawInputs, mergedInputs) {
    if (rawInputs && rawInputs.brokerageMode === undefined) {
      if (Number(rawInputs.brokeragePct) > 0) return 'pct';
      if (Number(rawInputs.brokerageFixedAmount) > 0) return 'fixed';
    }
    if (mergedInputs.brokerageMode === 'pct') return 'pct';
    if (mergedInputs.brokerageMode === 'fixed') return 'fixed';
    return 'none';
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
    if (sorted.length === 0) return 'Narrowbody FO';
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

  function isColaActiveYear(year, latestContractYear, colaCycle) {
    if (root.PilotData && typeof root.PilotData.isColaActiveYear === 'function') {
      return root.PilotData.isColaActiveYear(year, latestContractYear, colaCycle);
    }
    const d = Math.round(Number(year)) - (Number(latestContractYear) || 2027);
    if (d <= 2) return false;
    if (colaCycle === false) return true;
    return (((d - 1) % 6) + 1) > 2;
  }

  function getColaYears(year, latestContractYear, colaCycle) {
    if (root.PilotData && typeof root.PilotData.getColaYears === 'function') {
      return root.PilotData.getColaYears(year, latestContractYear, colaCycle);
    }
    const d = Math.round(Number(year)) - (Number(latestContractYear) || 2027);
    if (d <= 2) return 0;
    if (colaCycle === false) return d - 2;
    return Math.floor(d / 6) * 4 + Math.max(0, (d % 6) - 2);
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

  function buildPayScaleIndex(payscales) {
    let minYearAll = Infinity;
    let maxYearAll = -Infinity;
    const bySeat = Object.create(null);
    const fixedHoursBySeat = Object.create(null);
    let hasFixedHours = false;
    const getFh = (root.PilotData && typeof root.PilotData.getSeatFixedHours === 'function')
      ? root.PilotData.getSeatFixedHours
      : null;
    for (let i = 0; i < payscales.length; i++) {
      const row = payscales[i];
      if (!row || !row.seat || !row.rates) continue;
      const y = Number(row.year);
      if (!Number.isFinite(y)) continue;
      if (y < minYearAll) minYearAll = y;
      if (y > maxYearAll) maxYearAll = y;
      const fh = Number(row.fixedHours) || (getFh ? getFh(row.seat) : 0);
      if (Number.isFinite(fh) && fh > 0) {
        fixedHoursBySeat[row.seat] = fh;
        hasFixedHours = true;
      }
      let bucket = bySeat[row.seat];
      if (!bucket) {
        bucket = Object.create(null);
        bySeat[row.seat] = bucket;
      }
      if (!bucket[y]) {
        bucket[y] = row.rates.slice();
      } else {
        const acc = bucket[y];
        for (let k = 0; k < row.rates.length; k++) {
          acc[k] = (Number(acc[k]) || 0) + (Number(row.rates[k]) || 0);
        }
      }
    }
    const sortedBySeat = Object.create(null);
    for (const seat of Object.keys(bySeat)) {
      const yrMap = bySeat[seat];
      sortedBySeat[seat] = Object.keys(yrMap)
        .map(Number)
        .sort((a, b) => a - b)
        .map(y => ({ year: y, rates: yrMap[y] }));
    }
    return {
      minYearAll: Number.isFinite(minYearAll) ? minYearAll : 2027,
      maxYearAll: Number.isFinite(maxYearAll) ? maxYearAll : 2027,
      bySeat: sortedBySeat,
      fixedHoursBySeat,
      hasFixedHours
    };
  }

  function resolveSeatHours(seat, defaultHours, psIdx) {
    if (psIdx && !psIdx.hasFixedHours) return defaultHours;
    if (psIdx && psIdx.fixedHoursBySeat && psIdx.fixedHoursBySeat[seat] > 0) {
      return psIdx.fixedHoursBySeat[seat];
    }
    return defaultHours;
  }

  function lookupIndexedRate(psIdx, calYear, seat, longevityStep) {
    const stepIdx = Math.min(Math.max(1, Math.round(longevityStep)), 12) - 1;
    let list = psIdx.bySeat[seat];
    if (!list && root.PilotData && root.PilotData.LEGACY_SEAT_MAP) {
      const mapped = root.PilotData.LEGACY_SEAT_MAP[seat];
      if (mapped) list = psIdx.bySeat[mapped];
    }
    if (!list || !list.length) return 0;
    if (calYear < psIdx.minYearAll) {
      for (let i = 0; i < list.length; i++) {
        if (list[i].year === psIdx.minYearAll) return Number(list[i].rates[stepIdx]) || 0;
      }
      return 0;
    }
    let chosen = null;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].year <= calYear) {
        chosen = list[i];
        break;
      }
    }
    if (!chosen) {
      for (let i = 0; i < list.length; i++) {
        if (list[i].year === psIdx.minYearAll) { chosen = list[i]; break; }
      }
    }
    return chosen ? (Number(chosen.rates[stepIdx]) || 0) : 0;
  }

  function lookupEffectiveRate(psIdx, calYear, seat, longevityStep, pct764) {
    const base = lookupIndexedRate(psIdx, calYear, seat, longevityStep);
    const w = Math.min(1, Math.max(0, Number(pct764) || 0));
    if (w > 0 && (seat === '757/767 FO' || seat === '757/767 CA' || seat === '757/764 FO' || seat === '757/764 CA')) {
      const isCA = seat.endsWith(' CA');
      const wbRate = lookupIndexedRate(psIdx, calYear, isCA ? 'Widebody CA' : 'Widebody FO', longevityStep)
        || lookupIndexedRate(psIdx, calYear, isCA ? 'Wide Body CA' : 'Wide Body FO', longevityStep)
        || lookupIndexedRate(psIdx, calYear, isCA ? 'WB CA' : 'WB FO', longevityStep);
      if (wbRate > 0) return base * (1 - w) + wbRate * w;
    }
    return base;
  }

  function formatDisplaySeat(seat, pct764) {
    if (root.PilotData && typeof root.PilotData.formatSeatLabel === 'function') {
      return root.PilotData.formatSeatLabel(seat, pct764);
    }
    if ((Number(pct764) || 0) > 0) {
      if (seat === '757/767 FO') return '757/764 FO';
      if (seat === '757/767 CA') return '757/764 CA';
    }
    return seat;
  }

  function lookupPayScaleRate(payscales, calYear, seat, longevityStep, pct764) {
    if (!payscales || !payscales.length) return 0;
    return lookupEffectiveRate(buildPayScaleIndex(payscales), calYear, seat, longevityStep, pct764);
  }

  const ZERO_RE_SNAP = { value: 0, debt: 0, equity: 0, monthlyCashFlow: 0, monthlyPI: 0 };
  const ZERO_RE_STEP = { principalPaid: 0, annualCashFlow: 0 };
  const ZERO_RE_ROW = { value: 0, debt: 0, equity: 0, equityReal: 0, principalPaid: 0, cashFlowAnnual: 0, cashFlowAnnualReal: 0, cashFlowMo: 0, cashFlowMoReal: 0 };
  const ZERO_PENSION_ROW = { mo: 0, moReal: 0, annual: 0, annualReal: 0, reinvestAnnual: 0 };

  function normalizePensions(rawPensions, birthYear) {
    const list = Array.isArray(rawPensions) ? rawPensions : [];
    const by = Math.round(Number(birthYear) || 1996);
    return list
      .filter(p => p && typeof p === 'object')
      .map((p, idx) => {
        const rawAge = (p.startAge !== undefined && p.startAge !== null && p.startAge !== '' && Number.isFinite(Number(p.startAge)))
          ? Math.round(Number(p.startAge))
          : (Number.isFinite(Number(p.startYear)) ? Math.round(Number(p.startYear) - by) : 60);
        const startAge = Math.max(18, Math.min(100, rawAge));
        return {
          name: String(p.name || `Pension ${idx + 1}`).trim() || `Pension ${idx + 1}`,
          monthlyAmount: Math.max(0, Number(p.monthlyAmount) || 0),
          startAge,
          startYear: by + startAge,
          cola: p.cola !== false,
          reinvest: !!p.reinvest
        };
      });
  }

  function evalPensionsAtYear(pensions, year, discFactor, months) {
    if (!pensions || !pensions.length) return ZERO_PENSION_ROW;
    const disc = Math.max(1e-6, Number(discFactor) || 1);
    const mCount = Math.max(1, Math.min(12, Math.round(months || 12)));
    let mo = 0;
    let moReal = 0;
    let reinvestAnnual = 0;
    for (let k = 0; k < pensions.length; k++) {
      const p = pensions[k];
      if (p.monthlyAmount <= 0 || year < p.startYear) continue;
      const pMoNom = p.cola ? (p.monthlyAmount * disc) : p.monthlyAmount;
      const pMoReal = p.cola ? p.monthlyAmount : (p.monthlyAmount / disc);
      mo += pMoNom;
      moReal += pMoReal;
      if (p.reinvest) reinvestAnnual += pMoNom * mCount;
    }
    if (mo === 0 && moReal === 0) return ZERO_PENSION_ROW;
    return {
      mo,
      moReal,
      annual: mo * mCount,
      annualReal: moReal * mCount,
      reinvestAnnual
    };
  }

  function computePensionBridgeMetrics(pensions, retYear, retDiscFactor, infl, swr, targetMonthlyReal, reRealMo) {
    if (!pensions || !pensions.length) {
      return {
        activeMoReal: 0,
        deferredRawMoReal: 0,
        deferredAppliedMoReal: 0,
        bridgeCreditMoReal: 0,
        bridgeReserveReal: 0,
        earliestDeferredYear: null,
        hasDeferred: false
      };
    }
    const disc = Math.max(1e-6, Number(retDiscFactor) || 1);
    const inflRate = Math.max(-0.5, Number(infl) || 0);
    const rate = Math.max(0, Number(swr) || 0);
    let activeMoReal = 0;
    const deferred = [];

    for (let k = 0; k < pensions.length; k++) {
      const p = pensions[k];
      if (p.monthlyAmount <= 0) continue;
      if (retYear >= p.startYear) {
        activeMoReal += p.cola ? p.monthlyAmount : (p.monthlyAmount / disc);
      } else {
        const gapYears = Math.max(0, p.startYear - retYear);
        const startDisc = disc * Math.pow(1 + inflRate, gapYears);
        const pRealAtStart = p.cola ? p.monthlyAmount : (p.monthlyAmount / Math.max(1e-6, startDisc));
        deferred.push({ startYear: p.startYear, startAge: p.startAge, gapYears, pRealAtStart });
      }
    }

    if (!deferred.length || rate <= 0) {
      let minDefAge = null;
      let minDefYr = null;
      for (let k = 0; k < deferred.length; k++) {
        if (minDefYr === null || deferred[k].startYear < minDefYr) {
          minDefYr = deferred[k].startYear;
          minDefAge = deferred[k].startAge;
        }
      }
      return {
        activeMoReal,
        deferredRawMoReal: 0,
        deferredAppliedMoReal: 0,
        bridgeCreditMoReal: 0,
        bridgeReserveReal: 0,
        earliestDeferredYear: minDefYr,
        earliestDeferredAge: minDefAge,
        hasDeferred: deferred.length > 0
      };
    }

    deferred.sort((a, b) => a.startYear - b.startYear);
    let remGoal = Math.max(0, (Number(targetMonthlyReal) || 0) - (Number(reRealMo) || 0) - activeMoReal);
    let deferredRawMoReal = 0;
    let deferredAppliedMoReal = 0;
    let bridgeCreditMoReal = 0;
    let bridgeReserveReal = 0;
    let earliestDeferredYear = null;
    let earliestDeferredAge = null;

    for (let k = 0; k < deferred.length; k++) {
      const d = deferred[k];
      deferredRawMoReal += d.pRealAtStart;
      // Guardrail: if 0%-real cash bridge exceeds permanent SWR portfolio (gapYears * swr >= 1),
      // bridging gives 0 net portfolio savings; never penalize with negative credit.
      const netFactor = 1 - d.gapYears * rate;
      if (netFactor <= 0 || remGoal <= 0) continue;
      const applied = Math.min(d.pRealAtStart, remGoal);
      deferredAppliedMoReal += applied;
      bridgeCreditMoReal += applied * netFactor;
      bridgeReserveReal += applied * 12 * d.gapYears;
      if (earliestDeferredYear === null) {
        earliestDeferredYear = d.startYear;
        earliestDeferredAge = d.startAge;
      }
      remGoal = Math.max(0, remGoal - applied);
    }

    return {
      activeMoReal,
      deferredRawMoReal,
      deferredAppliedMoReal,
      bridgeCreditMoReal,
      bridgeReserveReal,
      earliestDeferredYear,
      earliestDeferredAge,
      hasDeferred: deferredAppliedMoReal > 0
    };
  }

  function computeMonthlyPI(balance, annualRate, yearsLeft) {
    const bal = Math.max(0, Number(balance) || 0);
    const n = Math.round(Math.max(0, Number(yearsLeft) || 0) * 12);
    if (bal <= 0 || n <= 0) return 0;
    const r = Math.max(0, Number(annualRate) || 0) / 12;
    if (r === 0) return bal / n;
    const pow = Math.pow(1 + r, n);
    return bal * (r * pow) / (pow - 1);
  }

  function initRealEstateState(rawProps) {
    const list = Array.isArray(rawProps) ? rawProps : [];
    return list
      .filter(p => p && typeof p === 'object')
      .map((p, idx) => {
        const type = p.type === 'primary' ? 'primary' : 'investment';
        const value = Math.max(0, Number(p.value) || 0);
        const balance = Math.max(0, Number(p.balance) || 0);
        const rate = Math.max(0, Math.min(0.30, Number(p.rate) || 0));
        const yearsLeft = Math.max(0, Math.min(50, Number(p.yearsLeft) || 0));
        const appreciation = Math.max(-0.20, Math.min(0.25, Number(p.appreciation) || 0));
        const initCashFlow = type === 'investment' ? (Number(p.monthlyCashFlow) || 0) : 0;
        const monthlyPI = (balance > 0 && yearsLeft > 0) ? computeMonthlyPI(balance, rate, yearsLeft) : 0;
        const baseNOI = type === 'investment' ? (initCashFlow + monthlyPI) : 0;
        return {
          name: String(p.name || `Property ${idx + 1}`).trim() || `Property ${idx + 1}`,
          type,
          value,
          balance: yearsLeft > 0 ? balance : 0,
          rate,
          yearsLeft,
          appreciation,
          monthlyPI,
          noi: baseNOI
        };
      });
  }

  function snapshotRealEstate(reList) {
    let value = 0;
    let debt = 0;
    let equity = 0;
    let monthlyCashFlow = 0;
    let monthlyPI = 0;
    for (let k = 0; k < reList.length; k++) {
      const p = reList[k];
      value += p.value;
      debt += p.balance;
      equity += (p.value - p.balance);
      const activePI = p.balance > 0.01 ? p.monthlyPI : 0;
      monthlyPI += activePI;
      if (p.type === 'investment') {
        monthlyCashFlow += (p.noi - activePI);
      }
    }
    return { value, debt, equity, monthlyCashFlow, monthlyPI };
  }

  function advanceRealEstateYear(reList, months, yearInfl) {
    const mCount = Math.max(1, Math.min(12, Math.round(months || 12)));
    const prorate = mCount / 12;
    let principalPaid = 0;
    let annualCashFlow = 0;
    const inflStep = Math.max(0.5, 1 + (Number(yearInfl) || 0));
    for (let k = 0; k < reList.length; k++) {
      const p = reList[k];
      const monthlyRate = p.rate / 12;
      for (let m = 0; m < mCount; m++) {
        let pmt = 0;
        if (p.balance > 0.01) {
          const interest = p.balance * monthlyRate;
          pmt = p.monthlyPI > interest ? Math.min(p.balance + interest, p.monthlyPI) : (p.balance + interest);
          const prin = Math.max(0, pmt - interest);
          p.balance = Math.max(0, p.balance - prin);
          if (p.balance < 0.01) p.balance = 0;
          principalPaid += prin;
        }
        if (p.type === 'investment') {
          annualCashFlow += (p.noi - pmt);
        }
      }
      p.value = Math.max(0, p.value * Math.pow(1 + p.appreciation, prorate));
      if (p.type === 'investment') {
        p.noi = p.noi * Math.pow(inflStep, prorate);
      }
    }
    return { principalPaid, annualCashFlow };
  }

  function resolveSpillSettings(inputs) {
    const rawPct = inputs && inputs.spillCbpPct;
    const spillCbpPct = (rawPct !== undefined && rawPct !== null && rawPct !== '' && Number.isFinite(Number(rawPct)))
      ? Math.min(1, Math.max(0, Number(rawPct)))
      : 0.50;
    const spill415cToRha = !inputs || inputs.spill415cToRha !== false;
    const rawHr = inputs && inputs.rhaHourlyRate;
    const rhaHourlyRate = (rawHr !== undefined && rawHr !== null && rawHr !== '' && Number.isFinite(Number(rawHr)))
      ? Math.max(0, Number(rawHr))
      : 1;
    return { spillCbpPct, spill415cToRha, rhaHourlyRate };
  }

  function computeSpillSplit(annualPay, eligPay, yrBcRate, coPrapTotal, spillCbpPct, spill415cToRha) {
    const totalCoDc = Math.max(0, annualPay * yrBcRate);
    const totalSpill = Math.max(0, totalCoDc - coPrapTotal);
    if (totalSpill <= 0) return { mbcbp: 0, rha: 0, spill415c: 0, spill401a17: 0 };
    const raw401a17 = Math.max(0, (annualPay - eligPay) * yrBcRate);
    const spill401a17 = Math.min(totalSpill, raw401a17);
    const spill415c = Math.max(0, totalSpill - spill401a17);
    const cbpShare = Math.min(1, Math.max(0, Number(spillCbpPct)));
    if (spill415cToRha) {
      return {
        mbcbp: spill401a17 * cbpShare,
        rha: spill415c + spill401a17 * (1 - cbpShare),
        spill415c,
        spill401a17
      };
    }
    return {
      mbcbp: totalSpill * cbpShare,
      rha: totalSpill * (1 - cbpShare),
      spill415c,
      spill401a17
    };
  }

  function computeSuperSaver401k(empMax, effCU, eff415cCap, annualPay, afterTaxAmt, prorate) {
    const baseNonCu = Math.max(0, empMax - effCU);
    const maxAfterTax = Math.max(0, Math.min(eff415cCap - baseNonCu, annualPay - empMax));
    const afterTax = Math.min(Math.max(0, Number(afterTaxAmt) || 0) * prorate, maxAfterTax);
    return { total: empMax + afterTax, afterTax };
  }

  function computeVacForfeit(enabled, days, cbpPct, payRate, prorate, rem415cAfterCo) {
    if (!enabled || days <= 0 || payRate <= 0 || prorate <= 0) {
      return { total: 0, toPrap: 0, toCbp: 0 };
    }
    const clampedDays = Math.min(21, Math.max(0, Number(days) || 0));
    const cbpShare = Math.min(1, Math.max(0, Number(cbpPct)));
    // Post-CBP UPA 23.3 § 24-G-4 (Schwab Election #2): 4:15 (4.25 hrs) per forfeited vacation day,
    // employer contribution (no extra 18% DC on top), split between CBP & PRAP (0% to HRA/RHA).
    // Any PRAP portion exceeding remaining § 415(c) room routes to CBP so PRAP stays within IRS limits.
    const total = payRate * clampedDays * 4.25 * prorate;
    const desiredPrap = total * (1 - cbpShare);
    const toPrap = Math.min(desiredPrap, Math.max(0, rem415cAfterCo));
    const toCbp = Math.max(0, total - toPrap);
    return { total, toPrap, toCbp };
  }

  function computeMilLeaveAccrual(deemedBasePay, yrBcRate, lim401a17, lim415c, spillCbpPct, spill415cToRha) {
    const base = Math.max(0, Number(deemedBasePay) || 0);
    const elig = Math.min(base, lim401a17);
    const prap = Math.min(elig * yrBcRate, Math.min(lim415c, elig));
    const sp = computeSpillSplit(
      base,
      elig,
      yrBcRate,
      prap,
      spillCbpPct === undefined ? 0.50 : spillCbpPct,
      spill415cToRha !== false
    );
    return { prap, mbcbp: sp.mbcbp, rha: sp.rha };
  }

  function computePriorMilLeaveAccrual(cfg) {
    let prap = 0;
    let mbcbp = 0;
    let rha = 0;
    let years = 0;
    if (!cfg.milActive || cfg.milStart >= cfg.startYear) return { prap, mbcbp, rha, years };
    const firstYr = Math.max(cfg.milStart, cfg.yearHired);
    const lastPriorYr = Math.min(cfg.milEnd, cfg.startYear - 1);
    for (let y = firstYr; y <= lastPriorYr; y++) {
      const lon = Math.max(1, y - cfg.yearHired + 1);
      const seatY = resolveSeatForYear(y, cfg.seatMilestones, cfg.seatOverrides);
      const prevR = lookupEffectiveRate(cfg.psIdx, y, seatY, lon - 1, cfg.pct764);
      const currR = lookupEffectiveRate(cfg.psIdx, y, seatY, lon, cfg.pct764);
      const blended = y === cfg.yearHired
        ? currR
        : (((cfg.hireMonth - 1) / 12) * prevR + ((13 - cfg.hireMonth) / 12) * currR);
      const cYrs = getColaYears(y, cfg.latestContractYear, cfg.colaCycle);
      const rateY = blended * Math.pow(1 + cfg.cola, cYrs);
      const yProrate = y === cfg.yearHired ? (13 - cfg.hireMonth) / 12 : 1;
      const yearHoursY = resolveSeatHours(seatY, cfg.hours, cfg.psIdx);
      const deemedBase = rateY * yearHoursY * 12 * yProrate;
      const pubY = cfg.irsByYear && cfg.irsByYear[y] ? cfg.irsByYear[y] : null;
      const yBc = (pubY && pubY.bcRate !== undefined && (Math.abs(cfg.bcRate - 0.18) < 1e-6 || Math.abs(cfg.bcRate - 0.17) < 1e-6))
        ? pubY.bcRate
        : cfg.getYearBcRate(y);
      const y401a17 = pubY ? pubY.irs401a17 : floorMath(cfg.lim401a17_0 / Math.pow(1 + cfg.infl, cfg.startYear - y), 5000);
      const y415c = pubY ? pubY.irs415c : floorMath(cfg.lim415c_0 / Math.pow(1 + cfg.infl, cfg.startYear - y), 500);
      const acc = computeMilLeaveAccrual(deemedBase, yBc, y401a17, y415c, cfg.spillCbpPct, cfg.spill415cToRha);
      prap += acc.prap;
      mbcbp += acc.mbcbp;
      rha += acc.rha;
      years++;
    }
    return { prap, mbcbp, rha, years };
  }

  function computeBrokerageContrib(cfg) {
    if (hasNumericOverride(cfg.contribOv, 'brokerage')) {
      return Math.max(0, Number(cfg.contribOv.brokerage));
    }
    if (cfg.mode === 'none') return 0;
    if (cfg.mode === 'fixed') {
      const dy = cfg.year - cfg.startYear;
      const rawAnnual = cfg.fixedAmount * Math.pow(1 + cfg.annualIncrease, dy);
      return Math.max(0, rawAnnual) * cfg.prorate;
    }
    return cfg.annualPay * cfg.pct;
  }

  function resolveHsaLimit(year, scope, irsByYear, infl, stressMultFrom2027) {
    if (scope !== 'self' && scope !== 'family') return 0;
    const key = scope === 'self' ? 'irsHsaSelf' : 'irsHsaFamily';
    const fallback27 = scope === 'self' ? 4500 : 9000;
    if (irsByYear) {
      if (year <= 2027 && irsByYear[year] && irsByYear[year][key] !== undefined) {
        return irsByYear[year][key];
      }
      if (year < 2023 && irsByYear[2023] && irsByYear[2023][key] !== undefined) {
        return irsByYear[2023][key];
      }
    }
    const base27 = (irsByYear && irsByYear[2027] && irsByYear[2027][key] !== undefined) ? irsByYear[2027][key] : fallback27;
    if (year <= 2027) return base27;
    const mult = stressMultFrom2027 !== undefined ? stressMultFrom2027 : Math.pow(1 + infl, year - 2027);
    return floorMath(base27 * mult, 50);
  }

  function computeHsaContrib(cfg) {
    if (hasNumericOverride(cfg.contribOv, 'hsa')) {
      return Math.max(0, Number(cfg.contribOv.hsa));
    }
    if ((cfg.scope !== 'self' && cfg.scope !== 'family') || cfg.age >= 65 || cfg.prorate <= 0) {
      return 0;
    }
    const cu55 = (cfg.catchup50 && cfg.age >= 55) ? 1000 : 0;
    const effCap = (cfg.limHsa + cu55) * cfg.prorate;
    if (cfg.mode === 'fixed') {
      return Math.min(Math.max(0, Number(cfg.fixedAmount) || 0) * cfg.prorate, effCap);
    }
    return effCap;
  }

  function computeHysaContrib(cfg) {
    if (hasNumericOverride(cfg.contribOv, 'hysa')) {
      return Math.max(0, Number(cfg.contribOv.hysa));
    }
    if (cfg.paused || cfg.fixedAmount <= 0) return 0;
    const dy = cfg.year - cfg.startYear;
    const rawAnnual = cfg.fixedAmount * Math.pow(1 + cfg.annualIncrease, dy);
    return Math.max(0, rawAnnual) * cfg.prorate;
  }

  function computeSpouse401k(cfg) {
    if (!cfg.enabled) return { contrib: 0, cap415c: 0, maxCap: 0, prorate: 0 };
    const spAge = cfg.year - cfg.birthYear;
    const spCU = (spAge >= 50 ? cfg.lim50 : 0) + ((spAge >= 60 && spAge <= 63) ? cfg.lim6063 : 0);
    const full402gCap = cfg.lim402g + spCU;
    const full415cCap = cfg.lim415c + spCU;
    const effectiveCap = cfg.allowAbove402g ? full415cCap : full402gCap;

    let spProrate = 0;
    if (cfg.year <= cfg.retireYear) {
      const mStart = cfg.i === 0 ? cfg.currentMonth : 1;
      const mEnd = cfg.year === cfg.retireYear ? cfg.retireMonth : 12;
      spProrate = Math.max(0, mEnd - mStart + 1) / 12;
    }

    if (hasNumericOverride(cfg.contribOv, 'spouse401k')) {
      const rawOv = Math.max(0, Number(cfg.contribOv.spouse401k));
      return { contrib: Math.min(rawOv, effectiveCap), cap415c: full415cCap, maxCap: effectiveCap, prorate: spProrate };
    }
    if (spProrate <= 0) return { contrib: 0, cap415c: full415cCap, maxCap: effectiveCap, prorate: 0 };

    if (cfg.mode === 'max_catchup') {
      return { contrib: full402gCap * spProrate, cap415c: full415cCap, maxCap: effectiveCap, prorate: spProrate };
    }
    if (cfg.mode === 'max') {
      return { contrib: cfg.lim402g * spProrate, cap415c: full415cCap, maxCap: effectiveCap, prorate: spProrate };
    }
    // 'fixed' (manual input): capped at 402(g)+CU unless allowAbove402g is true, in which case capped at 415(c)+CU
    const dy = cfg.year - cfg.startYear;
    const rawAnnual = cfg.fixedAmount * Math.pow(1 + cfg.annualIncrease, dy);
    return { contrib: Math.min(rawAnnual, effectiveCap) * spProrate, cap415c: full415cCap, maxCap: effectiveCap, prorate: spProrate };
  }

  function runModel(rawInputs, rawPayscales, prebuiltPsIdx, agrPathSpec) {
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
    const mbcbpRetLow = Math.max(-0.99, mbcbpRet - sensBand);
    const mbcbpRetHigh = Math.max(-0.99, mbcbpRet + sensBand);
    const rawRhaRet = inputs.rhaReturn !== undefined && inputs.rhaReturn !== null && inputs.rhaReturn !== ''
      ? Number(inputs.rhaReturn)
      : 0.07;
    const rhaRet = Number.isFinite(rawRhaRet) ? Math.max(-0.5, rawRhaRet) : 0.07;
    const rhaRetLow = Math.max(-0.99, rhaRet - sensBand);
    const rhaRetHigh = Math.max(-0.99, rhaRet + sensBand);
    const rawHysaRet = inputs.hysaReturn !== undefined && inputs.hysaReturn !== null && inputs.hysaReturn !== ''
      ? Number(inputs.hysaReturn)
      : 0.038;
    const hysaRet = Number.isFinite(rawHysaRet) ? Math.max(-0.5, rawHysaRet) : 0.038;
    const swr = Math.max(0, Number(inputs.withdrawalRate) || 0);

    const hours = Math.max(0, Number(inputs.hoursPerMonth) || 0);
    const cola = Number(inputs.cola) || 0;
    const colaCycle = inputs.colaCycle !== false;
    const pct764 = Math.min(1, Math.max(0, Number(inputs.pct764) || 0));
    const milEnabled = !!inputs.milLeaveEnabled;
    const milStart = Math.round(Number(inputs.milLeaveStart) || 0);
    const milEnd = Math.round(Number(inputs.milLeaveEnd) || 0);
    const milActive = milEnabled && Number.isFinite(milStart) && Number.isFinite(milEnd) && milEnd >= milStart && milEnd >= startYear;
    const milReturnYear = milActive ? milEnd + 1 : -1;
    const profitSharing = Math.max(0, Number(inputs.profitSharing) || 0);
    const empType = inputs.empContribType === 'Traditional' ? 'Traditional' : 'Roth';
    const emp401kMode = String(inputs.emp401kMode || 'Max');
    const afterTax401kAmount = Math.max(0, Number(inputs.afterTax401kAmount) || 0);
    const spillCfg = resolveSpillSettings(inputs);
    const spillCbpPct = spillCfg.spillCbpPct;
    const spill415cToRha = spillCfg.spill415cToRha;
    const rhaHourlyRate = spillCfg.rhaHourlyRate;
    const vacForfeitEnabled = !!inputs.vacForfeitEnabled;
    const vacForfeitDays = Math.min(21, Math.max(0, Number(inputs.vacForfeitDays) || 0));
    const rawVacCbp = inputs.vacForfeitCbpPct;
    const vacForfeitCbpPct = (rawVacCbp !== undefined && rawVacCbp !== null && rawVacCbp !== '' && Number.isFinite(Number(rawVacCbp)))
      ? Math.min(1, Math.max(0, Number(rawVacCbp)))
      : 0.50;
    const iraMode = String(inputs.iraMode || 'Max');
    const hsaScope = (inputs.hsaScope === 'family' || inputs.hsaScope === 'self') ? inputs.hsaScope : 'none';
    const hsaMode = inputs.hsaMode === 'fixed' ? 'fixed' : 'max';
    const hsaFixedAmount = Math.max(0, Number(inputs.hsaFixedAmount) || 0);
    const catchup50 = !!inputs.catchup50;
    const coRothCfg = resolveCoRothSettings(rawInputs, inputs);
    const coRothMode = coRothCfg.mode;
    const rothCapBase = coRothCfg.cap;
    const brokMode = resolveBrokerageMode(rawInputs, inputs);
    const brokPct = Math.max(0, Number(inputs.brokeragePct) || 0);
    const brokFixedAmount = Math.max(0, Number(inputs.brokerageFixedAmount) || 0);
    const brokAnnualIncrease = Math.max(-0.5, Number(inputs.brokerageAnnualIncrease) || 0);
    const hysaFixedAmount = Math.max(0, Number(inputs.hysaFixedAmount) || 0);
    const hysaAnnualIncrease = Math.max(-0.5, Number(inputs.hysaAnnualIncrease) || 0);
    const spEnabled = !!inputs.spouse401kEnabled;
    const spBirthYear = Math.round(Number(inputs.spouseBirthYear) || birthYear);
    const spBirthMonth = Math.min(12, Math.max(1, Math.round(Number(inputs.spouseBirthMonth) || birthMonth)));
    const spRetireYear = Math.round(Number(inputs.spouseRetireYear) || (spBirthYear + 65));
    const spRetireMonth = Math.min(12, Math.max(1, Math.round(Number(inputs.spouseRetireMonth) || spBirthMonth)));
    const spType = inputs.spouse401kType === 'Roth' ? 'Roth' : 'Traditional';
    const spAllowAbove402g = !!inputs.spouseAllowAbove402g;
    const spMode = (inputs.spouse401kMode === 'max' || inputs.spouse401kMode === 'fixed') ? inputs.spouse401kMode : 'max_catchup';
    const spFixedAmount = Math.max(0, Number(inputs.spouseFixedAmount) || 0);
    const spAnnualIncrease = Math.max(-0.5, Number(inputs.spouseAnnualIncrease) || 0);
    const balanceOverrides = inputs.balanceOverrides || {};
    const contribOverrides = inputs.contribOverrides || {};

    const lim401a17_0 = Math.max(0, Number(inputs.irs401a17) || 0);
    const lim415c_0 = Math.max(0, Number(inputs.irs415c) || 0);
    const lim402g_0 = Math.max(0, Number(inputs.irs402g) || 0);
    const limIRA_0 = Math.max(0, Number(inputs.irsIRA) || 0);
    const lim50_0 = Math.max(0, Number(inputs.irs50Catchup) || 0);
    const lim6063_0 = Math.max(0, Number(inputs.irs6063Add) || 0);
    const limIRA50_0 = Math.max(0, Number(inputs.irs50IRA) || 0);

    const irsByYear = root.PilotData && root.PilotData.IRS_LIMITS_BY_YEAR ? root.PilotData.IRS_LIMITS_BY_YEAR : null;
    const pubStart = irsByYear && irsByYear[startYear] ? irsByYear[startYear] : null;
    const pub2027 = irsByYear && irsByYear[2027] ? irsByYear[2027] : null;
    const usePublishedSteps = !!(startYear >= 2023 && startYear < 2027 && pubStart && pub2027);
    const stepBcTo18 = startYear <= 2025 && Math.abs(bcRate - 0.17) < 1e-6;
    const getYearBcRate = yr => (stepBcTo18 && yr >= 2026) ? 0.18 : bcRate;

    // Helper: if starting in 2023-2026 with official IRS limits, step through every published year through 2027, then index 2028+ from 2027
    function resolveIrsLimit(key, baseVal, year, stepSize) {
      if (year === startYear) return baseVal;
      if (usePublishedSteps) {
        if (key === 'irsIRA') {
          const isMarried = baseVal === pubStart.irsIRA;
          const isSingle = baseVal === pubStart.irsIRA / 2;
          if (isMarried || isSingle) {
            const mult = isSingle ? 0.5 : 1;
            if (year <= 2027 && irsByYear[year]) return irsByYear[year].irsIRA * mult;
            return floorMath((pub2027.irsIRA * mult) * Math.pow(1 + infl, year - 2027), stepSize);
          }
        } else if (key === 'irs50IRA') {
          const isOne = baseVal === pubStart.irs50IRA;
          const isTwo = baseVal === pubStart.irs50IRA * 2;
          if (isOne || isTwo) {
            const mult = isTwo ? 2 : 1;
            if (year <= 2027 && irsByYear[year]) return irsByYear[year].irs50IRA * mult;
            return floorMath((pub2027.irs50IRA * mult) * Math.pow(1 + infl, year - 2027), stepSize);
          }
        } else if (baseVal === pubStart[key]) {
          if (year <= 2027 && irsByYear[year]) return irsByYear[year][key];
          return floorMath(pub2027[key] * Math.pow(1 + infl, year - 2027), stepSize);
        }
      }
      return floorMath(baseVal * Math.pow(1 + infl, year - startYear), stepSize);
    }

    // If starting in 2023-2026 with a published tax bracket cap, step through exact published brackets through 2027
    let rothBracketKey = null;
    if (usePublishedSteps && coRothMode === 'under_cap' && pubStart.brackets && pub2027.brackets) {
      for (const bk of Object.keys(pubStart.brackets)) {
        if (Math.abs(rothCapBase - pubStart.brackets[bk]) < 1) {
          rothBracketKey = bk;
          break;
        }
      }
    }

    const psIdx = prebuiltPsIdx || buildPayScaleIndex(payscales);
    const latestContractYear = psIdx.maxYearAll;

    // Starting balances
    let ira = Math.max(0, Number(inputs.balIRA) || 0);
    let hsa = Math.max(0, Number(inputs.balHSA) || 0);
    let roth401k = Math.max(0, Number(inputs.balRoth401k) || 0);
    let trad401k = Math.max(0, Number(inputs.balTrad401k) || 0);
    let brokerage = Math.max(0, Number(inputs.balBrokerage) || 0);
    let mbcbp = Math.max(0, Number(inputs.balMBCBP) || 0);
    let rha = Math.max(0, Number(inputs.balRHA) || 0);
    let hysa = Math.max(0, Number(inputs.balHYSA) || 0);
    const hasHysaOverride = Object.keys(balanceOverrides).some(yr =>
      balanceOverrides[yr] && balanceOverrides[yr].hysa !== undefined && balanceOverrides[yr].hysa !== ''
    );
    const hasHysaContribOverride = Object.keys(contribOverrides).some(yr =>
      contribOverrides[yr] && contribOverrides[yr].hysa !== undefined && contribOverrides[yr].hysa !== ''
    );
    const hasHYSA = hysa > 0 || hysaFixedAmount > 0 || hasHysaOverride || hasHysaContribOverride;
    const hasHsaOverride = Object.keys(balanceOverrides).some(yr =>
      balanceOverrides[yr] && balanceOverrides[yr].hsa !== undefined && balanceOverrides[yr].hsa !== ''
    );
    const hasHsaContribOverride = Object.keys(contribOverrides).some(yr =>
      contribOverrides[yr] && contribOverrides[yr].hsa !== undefined && contribOverrides[yr].hsa !== ''
    );
    const hasRhaOverride = Object.keys(balanceOverrides).some(yr =>
      balanceOverrides[yr] && balanceOverrides[yr].rha !== undefined && balanceOverrides[yr].rha !== ''
    );
    const hasRhaContribOverride = Object.keys(contribOverrides).some(yr =>
      contribOverrides[yr] && contribOverrides[yr].rha !== undefined && contribOverrides[yr].rha !== ''
    );

    let investedLow = ira + hsa + roth401k + trad401k + brokerage;
    let investedHigh = ira + hsa + roth401k + trad401k + brokerage;
    let mbcbpLow = mbcbp;
    let mbcbpHigh = mbcbp;
    let rhaLow = rha;
    let rhaHigh = rha;
    let cumSaved = 0;
    let cumEarnings = 0;

    const priorMil = computePriorMilLeaveAccrual({
      milActive,
      milStart,
      milEnd,
      startYear,
      yearHired,
      hireMonth,
      seatMilestones: inputs.seatMilestones,
      seatOverrides: inputs.seatOverrides,
      psIdx,
      pct764,
      latestContractYear,
      colaCycle,
      cola,
      hours,
      irsByYear,
      bcRate,
      getYearBcRate,
      lim401a17_0,
      lim415c_0,
      infl,
      spillCbpPct,
      spill415cToRha
    });
    let pendingMilPrap = priorMil.prap;
    let pendingMilMbcbp = priorMil.mbcbp;
    let pendingMilRha = priorMil.rha;
    let totalMilMakeupPrap = 0;
    let totalMilMakeupMbcbp = 0;
    let totalMilMakeupRha = 0;
    let milLeaveYearsCount = priorMil.years;

    const reState = initRealEstateState(inputs.properties);
    const hasRealEstate = reState.length > 0;
    const hasInvestmentProperty = reState.some(p => p.type === 'investment');
    const reReinvestCashFlow = hasInvestmentProperty && !!inputs.reReinvestCashFlow;

    const pensionList = normalizePensions(inputs.pensions, birthYear);
    const hasPensions = pensionList.some(p => p.monthlyAmount > 0);
    const pensionTotalTodayMo = pensionList.reduce((acc, p) => acc + p.monthlyAmount, 0);

    const YEARS = 50; // Rows 2..51 on Sheets
    const rows = [];
    const byAge = {};
    const agrSpec = agrPathSpec || null;
    let agrElap = 0;
    let agrCumMilPay = 0;
    let agrCumMilPayReal = 0;
    let agrCumPensionCash = 0;
    let agrCumPensionCashReal = 0;
    let agrCumDodMatch = 0;
    let agrCumAirlineDcMissed = 0;
    let agrReturnDeposited = false;

    for (let i = 0; i < YEARS; i++) {
      const age = startAge + i;
      const year = startYear + i;
      const longevity = Math.max(1, year - yearHired + 1);
      const seat = resolveSeatForYear(year, inputs.seatMilestones, inputs.seatOverrides);
      const prorate = i === 0 ? (13 - currentMonth) / 12 : 1;
      const agrElap0 = agrElap;
      const agrElap1 = agrElap + prorate;
      const agrTimeRaw = agrSpec ? Math.max(0, Math.min(agrElap1, agrSpec.agrYears) - agrElap0) : 0;
      const agrTime = agrTimeRaw < 1e-9 ? 0 : (Math.abs(agrTimeRaw - prorate) < 1e-9 ? prorate : agrTimeRaw);
      const agrFrac = (agrSpec && prorate > 0) ? Math.min(1, agrTime / prorate) : 0;
      const airFracRaw = agrSpec ? Math.max(0, 1 - agrFrac) : 1;
      const airFrac = airFracRaw < 1e-9 ? 0 : airFracRaw;
      const postAgrTimeRaw = agrSpec ? Math.max(0, prorate - agrTime) : 0;
      const postAgrTime = postAgrTimeRaw < 1e-9 ? 0 : postAgrTimeRaw;
      const isMilLeaveYr = agrSpec ? false : (milActive && year >= milStart && year <= milEnd && year >= yearHired);

      // 1. Income (Pay Scale lookup + 767-400 % blend + Hire Month blending + COLA + Profit Sharing)
      const prevRate = lookupEffectiveRate(psIdx, year, seat, longevity - 1, pct764);
      const currRate = lookupEffectiveRate(psIdx, year, seat, longevity, pct764);
      const fullYearBlendedBase = ((hireMonth - 1) / 12) * prevRate + ((13 - hireMonth) / 12) * currRate;
      let blendedBase;
      if (i === 0) {
        const prevFrac = Math.max(0, hireMonth - currentMonth) / (13 - currentMonth);
        blendedBase = prevFrac * prevRate + (1 - prevFrac) * currRate;
      } else {
        blendedBase = fullYearBlendedBase;
      }
      const colaYears = getColaYears(year, latestContractYear, colaCycle);
      const colaPhase = year <= latestContractYear
        ? 'contract'
        : (isColaActiveYear(year, latestContractYear, colaCycle) ? 'active' : 'pause');
      const payRate = blendedBase * Math.pow(1 + cola, colaYears);
      const yearHours = resolveSeatHours(seat, hours, psIdx);
      const activeMonthlyPay = payRate * yearHours;
      const monthlyPay = isMilLeaveYr ? 0 : (agrSpec ? (activeMonthlyPay * airFrac) : activeMonthlyPay);
      const annualPay = isMilLeaveYr
        ? 0
        : (i === 0 ? activeMonthlyPay * (13 - currentMonth) : activeMonthlyPay * 12) * (1 + profitSharing) * airFrac;
      const annualPayReal = i === 0 ? annualPay : annualPay / Math.pow(1 + infl, year - startYear);
      const monthlyPayReal = i === 0 ? annualPayReal / (13 - currentMonth) : annualPayReal / 12;
      cumEarnings += annualPay;

      // 2. IRS Limits (uses exact published 2026 & 2027 limits when applicable, then indexes by Inflation floored to IRS increments)
      const dy = year - startYear;
      const limIRA = resolveIrsLimit('irsIRA', limIRA_0, year, 500);
      const lim415c = resolveIrsLimit('irs415c', lim415c_0, year, 500);
      const lim402g = resolveIrsLimit('irs402g', lim402g_0, year, 500);
      const lim401a17 = resolveIrsLimit('irs401a17', lim401a17_0, year, 5000);
      const lim50 = age >= 50 ? resolveIrsLimit('irs50Catchup', lim50_0, year, 500) : 0;
      const lim6063 = (age >= 60 && age <= 63) ? resolveIrsLimit('irs6063Add', lim6063_0, year, 500) : 0;
      const limIRA50 = age >= 50 ? resolveIrsLimit('irs50IRA', limIRA50_0, year, 100) : 0;
      const limHSA = resolveHsaLimit(year, hsaScope, irsByYear, infl);

      // 3. Start-of-year Balances snapshot (apply any manual Year-by-Year balance overrides first)
      const balOv = balanceOverrides[String(year)];
      if (balOv) {
        const oldInvested = ira + hsa + roth401k + trad401k + brokerage;
        const oldMbc = mbcbp;
        const oldRha = rha;
        trad401k = applyBalanceOverride(trad401k, balOv.trad401k);
        roth401k = applyBalanceOverride(roth401k, balOv.roth401k);
        ira = applyBalanceOverride(ira, balOv.ira);
        hsa = applyBalanceOverride(hsa, balOv.hsa);
        brokerage = applyBalanceOverride(brokerage, balOv.brokerage);
        mbcbp = applyBalanceOverride(mbcbp, balOv.mbcbp);
        rha = applyBalanceOverride(rha, balOv.rha);
        hysa = applyBalanceOverride(hysa, balOv.hysa);
        const newInvested = ira + hsa + roth401k + trad401k + brokerage;
        const investedDelta = newInvested - oldInvested;
        if (investedDelta !== 0) {
          investedLow = Math.max(0, investedLow + investedDelta);
          investedHigh = Math.max(0, investedHigh + investedDelta);
        }
        const mbcDelta = mbcbp - oldMbc;
        if (mbcDelta !== 0) {
          mbcbpLow = Math.max(0, mbcbpLow + mbcDelta);
          mbcbpHigh = Math.max(0, mbcbpHigh + mbcDelta);
        }
        const rhaDelta = rha - oldRha;
        if (rhaDelta !== 0) {
          rhaLow = Math.max(0, rhaLow + rhaDelta);
          rhaHigh = Math.max(0, rhaHigh + rhaDelta);
        }
      }

      const reSnap = hasRealEstate ? snapshotRealEstate(reState) : ZERO_RE_SNAP;
      const reStep = hasRealEstate ? advanceRealEstateYear(reState, i === 0 ? (13 - currentMonth) : 12, infl) : ZERO_RE_STEP;

      const portfolioNW = ira + hsa + roth401k + trad401k + brokerage + mbcbp;
      const portfolioNWLow = investedLow + mbcbpLow;
      const portfolioNWHigh = investedHigh + mbcbpHigh;
      const totalNW = portfolioNW + rha + hysa + reSnap.equity;
      const totalNWLow = portfolioNWLow + rhaLow + hysa + reSnap.equity;
      const totalNWHigh = portfolioNWHigh + rhaHigh + hysa + reSnap.equity;

      const discPow = i === 0 ? 0 : (year - startYear) - (currentMonth - 1) / 12;
      const discFactor = Math.pow(1 + infl, discPow);
      const penSnap = hasPensions ? evalPensionsAtYear(pensionList, year, discFactor, i === 0 ? (13 - currentMonth) : 12) : ZERO_PENSION_ROW;
      const realNW = i === 0 ? totalNW : totalNW / discFactor;
      const realNWLow = i === 0 ? totalNWLow : totalNWLow / discFactor;
      const realNWHigh = i === 0 ? totalNWHigh : totalNWHigh / discFactor;
      const portfolioRealNW = i === 0 ? portfolioNW : portfolioNW / discFactor;
      const portfolioRealNWLow = i === 0 ? portfolioNWLow : portfolioNWLow / discFactor;
      const portfolioRealNWHigh = i === 0 ? portfolioNWHigh : portfolioNWHigh / discFactor;
      const rhaReal = i === 0 ? rha : rha / discFactor;
      const hysaReal = i === 0 ? hysa : hysa / discFactor;
      const reEquityReal = i === 0 ? reSnap.equity : reSnap.equity / discFactor;
      const reCashFlowMo = reSnap.monthlyCashFlow;
      const reCashFlowMoReal = i === 0 ? reCashFlowMo : reCashFlowMo / discFactor;
      const reCashFlowAnnualReal = i === 0 ? reStep.annualCashFlow : reStep.annualCashFlow / Math.pow(1 + infl, year - startYear);

      // 4. Contributions during year i (affecting start of year i+1)
      const contribOv = contribOverrides[String(year)];
      const eff402g = lim402g * prorate;
      const eff415c = lim415c * prorate;
      const eff401a17 = lim401a17 * prorate;
      const effCU = catchup50 ? (lim50 + lim6063) * prorate : 0;
      const effIRAMax = (limIRA + (catchup50 ? limIRA50 : 0)) * prorate;
      const yrBcRate = getYearBcRate(year);

      let indexedRothCap;
      if (coRothMode === 'always') {
        indexedRothCap = 999999999;
      } else if (coRothMode === 'never') {
        indexedRothCap = 0;
      } else if (rothBracketKey) {
        indexedRothCap = (year <= 2027 && irsByYear[year] && irsByYear[year].brackets)
          ? irsByYear[year].brackets[rothBracketKey]
          : pub2027.brackets[rothBracketKey] * Math.pow(1 + infl, year - 2027);
      } else {
        indexedRothCap = rothCapBase * Math.pow(1 + infl, dy);
      }

      let cIRA = 0;
      let cHSA = 0;
      let cEmp401k = 0;
      let cEmpAfterTax = 0;
      let cCoTrad = 0;
      let cCoRoth = 0;
      let cMBCBP = 0;
      let cRHA = 0;
      let cRhaHourly = 0;
      let cSpill415c = 0;
      let cSpill401a17 = 0;
      let cVacToPrap = 0;
      let cVacToCbp = 0;
      let cBrokerage = 0;
      let cDodMatch = 0;
      let cAgrPenReinvest = 0;
      let milPayYr = 0;
      let milPayYrReal = 0;
      let agrPenYrNom = 0;
      let agrPenYrReal = 0;
      let milAccruedPrap = 0;
      let milAccruedMbcbp = 0;
      let milAccruedRha = 0;
      let milMakeupPrap = 0;
      let milMakeupMbcbp = 0;
      let milMakeupRha = 0;
      let milMakeupTrad = 0;
      let milMakeupRoth = 0;

      if (agrSpec) {
        // AGR / Mil-Leave 3-Way Comparison Mode (Path A = Hire First + USERRA; Path B = Finish 20 AGR First)
        const lookupDfas = (root.PilotData && root.PilotData.lookupDfasMonthlyPay)
          ? root.PilotData.lookupDfasMonthlyPay
          : (() => 10000);
        let cTspEmp = 0;
        let cAgrIra = 0;
        let cAgrBrok = 0;

        if (agrTime > 0) {
          const rowPayYos = agrSpec.payYOS + agrElap0;
          const midAgrT = agrElap0 + agrTime * 0.5;
          const rowRank = (agrSpec.retireRank && agrSpec.promoT !== undefined && midAgrT >= agrSpec.promoT - 1e-9)
            ? agrSpec.retireRank
            : agrSpec.rank;
          const milMoBase = lookupDfas(rowRank, rowPayYos, year, infl);
          milPayYr = milMoBase * 12 * agrTime;
          milPayYrReal = i === 0 ? milPayYr : milPayYr / Math.pow(1 + infl, year - startYear);
          agrCumMilPay += milPayYr;
          agrCumMilPayReal += milPayYrReal;

          // Step 4: Exact equal-dollar employee savings parity pulled from scheduled Path C (full-time airline) year
          const sched = (agrSpec.schedEmpByYear && agrSpec.schedEmpByYear[year]) || { emp401k: 0, ira: 0, brokerage: 0, coDcTotal: 0 };
          const targetEmp401k = sched.emp401k * agrFrac;
          cAgrIra = sched.ira * agrFrac;
          const targetBrok = sched.brokerage * agrFrac;
          const tspCap = (lim402g + (catchup50 ? (lim50 + lim6063) : 0)) * agrTime;
          cTspEmp = Math.min(targetEmp401k, tspCap, milPayYr);
          const excessToBrok = Math.max(0, targetEmp401k - cTspEmp);
          cAgrBrok = targetBrok + excessToBrok;

          if (agrSpec.milSystem === 'brs' && milPayYr > 0) {
            const deferRate = cTspEmp / milPayYr;
            const matchRate = deferRate >= 0.05
              ? 0.05
              : (deferRate >= 0.03 ? 0.04 + 0.5 * (deferRate - 0.03) : 0.01 + deferRate);
            cDodMatch = milPayYr * matchRate;
          }
          agrCumDodMatch += cDodMatch;
          agrCumAirlineDcMissed += sched.coDcTotal * agrFrac;

          // Path A reuses the exact existing USERRA DC make-up accrual (0% lost earnings, tested against leave-year IRS caps)
          if (agrSpec.mode === 'pathA') {
            const deemedBasePay = payRate * yearHours * 12 * agrTime;
            const acc = computeMilLeaveAccrual(deemedBasePay, yrBcRate, lim401a17 * agrTime, lim415c * agrTime, spillCbpPct, spill415cToRha);
            milAccruedPrap = acc.prap;
            milAccruedMbcbp = acc.mbcbp;
            milAccruedRha = acc.rha;
            pendingMilPrap += acc.prap;
            pendingMilMbcbp += acc.mbcbp;
            pendingMilRha += acc.rha;
            milLeaveYearsCount += agrTime;
          }
        }

        // Post-AGR immediate pension (Paths A & B at 20.0 TAFMS) or Guard/Reserve Gray-Area pension (Path C at RRA 50..60)
        let penDrawTime = 0;
        if (agrSpec.agrPensionMoReal > 0) {
          if (agrSpec.agrPensionStartAge !== undefined && agrSpec.agrPensionStartAge !== null) {
            const ageStart = i === 0 ? (startAge + (currentMonth - 1) / 12) : age;
            const ageEnd = age + 1;
            const overlap = Math.max(0, ageEnd - Math.max(ageStart, agrSpec.agrPensionStartAge));
            penDrawTime = overlap < 1e-9 ? 0 : Math.min(prorate, overlap);
          } else {
            penDrawTime = postAgrTime;
          }
        }
        if (penDrawTime > 0 && agrSpec.agrPensionMoReal > 0) {
          const agrPenMoNom = agrSpec.agrPensionMoReal * discFactor;
          agrPenYrNom = agrPenMoNom * 12 * penDrawTime;
          agrPenYrReal = agrSpec.agrPensionMoReal * 12 * penDrawTime;
          agrCumPensionCash += agrPenYrNom;
          agrCumPensionCashReal += agrPenYrReal;
          if (agrSpec.reinvestPct > 0 && age <= agrSpec.targetAge) {
            cAgrPenReinvest = agrPenYrNom * (agrSpec.reinvestPct / 100);
          }
        }

        let cAirIRA = 0;
        let cAirHSA = 0;
        let cAirEmp401k = 0;
        let cAirCoTrad = 0;
        let cAirCoRoth = 0;
        let cAirMBCBP = 0;
        let cAirRHA = 0;
        let cAirBrok = 0;
        if (airFrac > 0) {
          const airProrate = prorate * airFrac;
          const airEffIRAMax = Math.max(0, effIRAMax - cAgrIra);
          if (iraMode === 'Max') cAirIRA = airEffIRAMax;
          else cAirIRA = Math.min(annualPay * (Number(iraMode) || 0), airEffIRAMax);
          cAirHSA = computeHsaContrib({ scope: hsaScope, mode: hsaMode, fixedAmount: hsaFixedAmount, limHsa: limHSA, catchup50, age, prorate: airProrate, contribOv: null });

          const remEmpCap = Math.max(0, eff402g + effCU - cTspEmp);
          const empMax = Math.min(remEmpCap, annualPay);
          const eligPay = Math.min(annualPay, lim401a17 * airProrate);
          const eff415cCap = Math.min(lim415c * airProrate, eligPay);
          const airEffCU = catchup50 ? (lim50 + lim6063) * airProrate : 0;
          if (emp401kMode === 'Super Saver') {
            const ssAir = computeSuperSaver401k(empMax, airEffCU, eff415cCap, annualPay, afterTax401kAmount, airProrate);
            cAirEmp401k = ssAir.total;
            cEmpAfterTax = ssAir.afterTax;
          } else if (emp401kMode === 'Max First') {
            cAirEmp401k = empMax;
          } else if (emp401kMode === 'Max') {
            const target = Math.max(Math.min(airEffCU, annualPay), eff415cCap + airEffCU - eligPay * yrBcRate);
            cAirEmp401k = Math.min(target, empMax);
          } else {
            cAirEmp401k = Math.min(annualPay * (Number(emp401kMode) || 0), empMax);
          }

          const empNonCU = Math.max(0, cAirEmp401k - airEffCU);
          const rem415c = Math.max(0, eff415cCap - empNonCU);
          const co401kTotal = Math.min(eligPay * yrBcRate, rem415c);

          const incomeForBracket = i === 0 ? (monthlyPay * 12 * (1 + profitSharing)) : annualPay;
          const airCoToRoth = coRothMode === 'always' || (coRothMode === 'under_cap' && incomeForBracket < indexedRothCap);
          if (airCoToRoth) {
            cAirCoRoth = co401kTotal;
          } else {
            cAirCoTrad = co401kTotal;
          }
          const airSpill = computeSpillSplit(annualPay, eligPay, yrBcRate, cAirCoTrad + cAirCoRoth, spillCbpPct, spill415cToRha);
          cRhaHourly = yearHours * 12 * airProrate * rhaHourlyRate;
          cAirMBCBP = airSpill.mbcbp;
          cAirRHA = airSpill.rha + cRhaHourly;
          cSpill415c = airSpill.spill415c;
          cSpill401a17 = airSpill.spill401a17;

          const airVac = computeVacForfeit(vacForfeitEnabled, vacForfeitDays, vacForfeitCbpPct, payRate, airProrate, rem415c - (cAirCoTrad + cAirCoRoth));
          cVacToPrap = airVac.toPrap;
          cVacToCbp = airVac.toCbp;
          if (airVac.toPrap > 0) {
            if (airCoToRoth) cAirCoRoth += airVac.toPrap;
            else cAirCoTrad += airVac.toPrap;
          }
          if (airVac.toCbp > 0) cAirMBCBP += airVac.toCbp;

          // Path A USERRA Return-Year Lump-Sum Deposit (IRC § 414(u): tested against leave-year caps)
          if (agrSpec.mode === 'pathA' && !agrReturnDeposited && (pendingMilPrap > 0 || pendingMilMbcbp > 0 || pendingMilRha > 0)) {
            milMakeupPrap = pendingMilPrap;
            milMakeupMbcbp = pendingMilMbcbp;
            milMakeupRha = pendingMilRha;
            pendingMilPrap = 0;
            pendingMilMbcbp = 0;
            pendingMilRha = 0;
            agrReturnDeposited = true;
            totalMilMakeupPrap += milMakeupPrap;
            totalMilMakeupMbcbp += milMakeupMbcbp;
            totalMilMakeupRha += milMakeupRha;
            if (coRothMode === 'always' || (coRothMode === 'under_cap' && (incomeForBracket + milMakeupPrap) < indexedRothCap)) {
              milMakeupRoth = milMakeupPrap;
            } else {
              milMakeupTrad = milMakeupPrap;
            }
            cAirCoTrad += milMakeupTrad;
            cAirCoRoth += milMakeupRoth;
            cAirMBCBP += milMakeupMbcbp;
            cAirRHA += milMakeupRha;
          }

          cAirBrok = computeBrokerageContrib({
            mode: brokMode,
            pct: brokPct,
            fixedAmount: brokFixedAmount,
            annualIncrease: brokAnnualIncrease,
            annualPay,
            year,
            startYear,
            prorate: airProrate,
            contribOv: null
          });
        }

        cIRA = cAgrIra + cAirIRA;
        cHSA = cAirHSA;
        cEmp401k = cTspEmp + cAirEmp401k;
        cCoTrad = cDodMatch + cAirCoTrad;
        cCoRoth = cAirCoRoth;
        cMBCBP = cAirMBCBP;
        cRHA = cAirRHA;
        cBrokerage = cAgrBrok + cAirBrok + cAgrPenReinvest;
      } else if (isMilLeaveYr) {
        // USERRA Military Leave (AGR / Orders): Airline pay & Employee 401(k) PRAP deferrals pause while on orders
        // (IRA, Brokerage & Spouse 401(k) continue); Company PRAP / MBCBP / RHA make-up accrues against deemed base pay
        // & that leave year's IRS caps (0% lost earnings) and deposits as a lump sum upon return in milReturnYear.
        const milProrate = (i === 0 && milStart === startYear) ? prorate : 1;
        const deemedRate = (i === 0 && milStart < startYear)
          ? (fullYearBlendedBase * Math.pow(1 + cola, colaYears))
          : payRate;
        const deemedBasePay = deemedRate * yearHours * 12 * milProrate;
        const acc = computeMilLeaveAccrual(deemedBasePay, yrBcRate, lim401a17 * milProrate, lim415c * milProrate, spillCbpPct, spill415cToRha);
        milAccruedPrap = acc.prap;
        milAccruedMbcbp = acc.mbcbp;
        milAccruedRha = acc.rha;
        pendingMilPrap += acc.prap;
        pendingMilMbcbp += acc.mbcbp;
        pendingMilRha += acc.rha;
        milLeaveYearsCount++;

        const periodDeemedPay = activeMonthlyPay * (i === 0 ? (13 - currentMonth) : 12);
        if (hasNumericOverride(contribOv, 'ira')) {
          cIRA = Math.max(0, Number(contribOv.ira));
        } else if (iraMode === 'Max') {
          cIRA = effIRAMax;
        } else {
          cIRA = Math.min(periodDeemedPay * (Number(iraMode) || 0), effIRAMax);
        }
        cBrokerage = computeBrokerageContrib({
          mode: brokMode,
          pct: brokPct,
          fixedAmount: brokFixedAmount,
          annualIncrease: brokAnnualIncrease,
          annualPay: periodDeemedPay,
          year,
          startYear,
          prorate,
          contribOv
        });

        if (hasNumericOverride(contribOv, 'emp401k')) cEmp401k = Math.max(0, Number(contribOv.emp401k));
        if (hasNumericOverride(contribOv, 'coTrad')) cCoTrad = Math.max(0, Number(contribOv.coTrad));
        if (hasNumericOverride(contribOv, 'coRoth')) cCoRoth = Math.max(0, Number(contribOv.coRoth));
        if (hasNumericOverride(contribOv, 'mbcbp')) cMBCBP = Math.max(0, Number(contribOv.mbcbp));
        if (hasNumericOverride(contribOv, 'rha')) cRHA = Math.max(0, Number(contribOv.rha));
        if (hasNumericOverride(contribOv, 'hsa')) cHSA = Math.max(0, Number(contribOv.hsa));
      } else {
        // IRA Contribution
        if (hasNumericOverride(contribOv, 'ira')) {
          cIRA = Math.max(0, Number(contribOv.ira));
        } else if (iraMode === 'Max') {
          cIRA = effIRAMax;
        } else {
          cIRA = Math.min(annualPay * (Number(iraMode) || 0), effIRAMax);
        }
        // HSA Contribution (HDHP only; stops at Age 65 for Medicare)
        cHSA = computeHsaContrib({ scope: hsaScope, mode: hsaMode, fixedAmount: hsaFixedAmount, limHsa: limHSA, catchup50, age, prorate, contribOv });

        // Employee 401k Contribution (capped at 100% of modeled airline pay unless manually overridden)
        const empMax = Math.min(eff402g + effCU, annualPay);
        const eligPay = Math.min(annualPay, eff401a17);
        const eff415cCap = Math.min(eff415c, eligPay);
        if (hasNumericOverride(contribOv, 'emp401k')) {
          cEmp401k = Math.max(0, Number(contribOv.emp401k));
        } else if (emp401kMode === 'Super Saver') {
          const ssRes = computeSuperSaver401k(empMax, effCU, eff415cCap, annualPay, afterTax401kAmount, prorate);
          cEmp401k = ssRes.total;
          cEmpAfterTax = ssRes.afterTax;
        } else if (emp401kMode === 'Max First') {
          cEmp401k = empMax;
        } else if (emp401kMode === 'Max') {
          const target = Math.max(Math.min(effCU, annualPay), eff415cCap + effCU - eligPay * yrBcRate);
          cEmp401k = Math.min(target, empMax);
        } else {
          cEmp401k = Math.min(annualPay * (Number(emp401kMode) || 0), empMax);
        }

        // Company 401k Contribution (Traditional vs. In-Plan Roth Converted)
        // Catch-up sits ABOVE base 415(c); base additions capped at min(415(c), 100% of pay)
        const empNonCU = Math.max(0, cEmp401k - effCU);
        const rem415c = Math.max(0, eff415cCap - empNonCU);
        const co401kTotal = Math.min(eligPay * yrBcRate, rem415c);

        const incomeForBracket = i === 0 ? (monthlyPay * 12 * (1 + profitSharing)) : annualPay;
        const coToRoth = coRothMode === 'always' || (coRothMode === 'under_cap' && incomeForBracket < indexedRothCap);
        if (coToRoth) {
          cCoRoth = co401kTotal;
        } else {
          cCoTrad = co401kTotal;
        }

        if (hasNumericOverride(contribOv, 'coTrad')) cCoTrad = Math.max(0, Number(contribOv.coTrad));
        if (hasNumericOverride(contribOv, 'coRoth')) cCoRoth = Math.max(0, Number(contribOv.coRoth));

        // Company DC Spillover (415(c) -> HRA/RHA; 401(a)(17) -> elected CBP vs. HRA/RHA split) + $1/paid flight hour HRA/RHA credit
        const spillSplit = computeSpillSplit(annualPay, eligPay, yrBcRate, cCoTrad + cCoRoth, spillCbpPct, spill415cToRha);
        cRhaHourly = yearHours * 12 * prorate * rhaHourlyRate;
        cSpill415c = spillSplit.spill415c;
        cSpill401a17 = spillSplit.spill401a17;
        cMBCBP = hasNumericOverride(contribOv, 'mbcbp')
          ? Math.max(0, Number(contribOv.mbcbp))
          : spillSplit.mbcbp;
        cRHA = hasNumericOverride(contribOv, 'rha')
          ? Math.max(0, Number(contribOv.rha))
          : (spillSplit.rha + cRhaHourly);

        // Post-CBP UPA 23.3 § 24-G-4 Vacation Forfeiture (Schwab Election #2: split between CBP & PRAP, $0 to HRA/RHA)
        const vacRes = computeVacForfeit(vacForfeitEnabled, vacForfeitDays, vacForfeitCbpPct, payRate, prorate, rem415c - (cCoTrad + cCoRoth));
        cVacToPrap = vacRes.toPrap;
        cVacToCbp = vacRes.toCbp;
        if (vacRes.toPrap > 0) {
          if (coToRoth) {
            if (!hasNumericOverride(contribOv, 'coRoth')) cCoRoth += vacRes.toPrap;
          } else {
            if (!hasNumericOverride(contribOv, 'coTrad')) cCoTrad += vacRes.toPrap;
          }
        }
        if (vacRes.toCbp > 0 && !hasNumericOverride(contribOv, 'mbcbp')) {
          cMBCBP += vacRes.toCbp;
        }

        // USERRA Return-Year Lump-Sum Make-Up (IRC § 414(u): tested against prior leave-year caps, exempt from current-year 415(c))
        if (milActive && year >= milReturnYear && (pendingMilPrap > 0 || pendingMilMbcbp > 0 || pendingMilRha > 0)) {
          milMakeupPrap = pendingMilPrap;
          milMakeupMbcbp = pendingMilMbcbp;
          milMakeupRha = pendingMilRha;
          pendingMilPrap = 0;
          pendingMilMbcbp = 0;
          pendingMilRha = 0;
          totalMilMakeupPrap += milMakeupPrap;
          totalMilMakeupMbcbp += milMakeupMbcbp;
          totalMilMakeupRha += milMakeupRha;

          if (coRothMode === 'always' || (coRothMode === 'under_cap' && (incomeForBracket + milMakeupPrap) < indexedRothCap)) {
            milMakeupRoth = milMakeupPrap;
          } else {
            milMakeupTrad = milMakeupPrap;
          }
          if (!hasNumericOverride(contribOv, 'coTrad')) cCoTrad += milMakeupTrad;
          if (!hasNumericOverride(contribOv, 'coRoth')) cCoRoth += milMakeupRoth;
          if (!hasNumericOverride(contribOv, 'mbcbp')) cMBCBP += milMakeupMbcbp;
          if (!hasNumericOverride(contribOv, 'rha')) cRHA += milMakeupRha;
        }

        cBrokerage = computeBrokerageContrib({
          mode: brokMode,
          pct: brokPct,
          fixedAmount: brokFixedAmount,
          annualIncrease: brokAnnualIncrease,
          annualPay,
          year,
          startYear,
          prorate,
          contribOv
        });
      }
      const spLim50Yr = resolveIrsLimit('irs50Catchup', lim50_0, year, 500);
      const spLim6063Yr = resolveIrsLimit('irs6063Add', lim6063_0, year, 500);
      const spRes = computeSpouse401k({
        enabled: spEnabled,
        i,
        year,
        startYear,
        currentMonth,
        birthYear: spBirthYear,
        retireYear: spRetireYear,
        retireMonth: spRetireMonth,
        allowAbove402g: spAllowAbove402g,
        mode: spMode,
        fixedAmount: spFixedAmount,
        annualIncrease: spAnnualIncrease,
        lim402g,
        lim415c,
        lim50: spLim50Yr,
        lim6063: spLim6063Yr,
        contribOv
      });
      const cReBrokerage = (reReinvestCashFlow && reStep.annualCashFlow > 0 && !hasNumericOverride(contribOv, 'brokerage'))
        ? reStep.annualCashFlow
        : 0;
      const cPensionBrokerage = (penSnap.reinvestAnnual > 0 && !hasNumericOverride(contribOv, 'brokerage'))
        ? penSnap.reinvestAnnual
        : 0;
      cBrokerage += cReBrokerage + cPensionBrokerage;
      const cSpouse401k = spRes.contrib;
      const cHYSA = computeHysaContrib({
        fixedAmount: hysaFixedAmount,
        annualIncrease: hysaAnnualIncrease,
        year,
        startYear,
        prorate,
        contribOv
      });
      const cTotalSaved = cIRA + cHSA + cEmp401k + cCoTrad + cCoRoth + cMBCBP + cRHA + cBrokerage + cSpouse401k + cHYSA;
      const empSavingsRate = annualPay === 0 ? 0 : (cIRA + cHSA + cEmp401k + Math.max(0, cBrokerage - cReBrokerage - cPensionBrokerage - cAgrPenReinvest)) / annualPay;

      const rowObj = {
        idx: i,
        age,
        year,
        discFactor,
        longevity,
        seat: formatDisplaySeat(seat, pct764),
        seatKey: seat,
        hoursPerMonth: yearHours,
        payRate,
        colaYears,
        colaPhase,
        monthlyPay,
        annualPay,
        annualPayReal,
        monthlyPayReal,
        cumEarnings,
        milLeave: isMilLeaveYr || (!!agrSpec && agrFrac > 0),
        milAccruedPrap,
        milAccruedMbcbp,
        milAccruedRha,
        milMakeupPrap,
        milMakeupMbcbp,
        milMakeupRha,
        milMakeupTotal: milMakeupPrap + milMakeupMbcbp + milMakeupRha,
        agr: agrSpec ? {
          agrFrac,
          milPayYr,
          milPayYrReal,
          agrPenYrNom,
          agrPenYrReal,
          dodMatch: cDodMatch,
          agrPenReinvest: cAgrPenReinvest,
          agrPenActive: (agrSpec.agrPensionStartAge !== undefined && agrSpec.agrPensionStartAge !== null)
            ? (age >= agrSpec.agrPensionStartAge - 1e-6)
            : (agrElap0 >= agrSpec.agrYears - 1e-6),
          agrPenMoNom: ((agrSpec.agrPensionStartAge !== undefined && agrSpec.agrPensionStartAge !== null)
            ? (age >= agrSpec.agrPensionStartAge - 1e-6)
            : (agrElap0 >= agrSpec.agrYears - 1e-6)) ? (agrSpec.agrPensionMoReal * discFactor) : 0,
          agrPenMoReal: ((agrSpec.agrPensionStartAge !== undefined && agrSpec.agrPensionStartAge !== null)
            ? (age >= agrSpec.agrPensionStartAge - 1e-6)
            : (agrElap0 >= agrSpec.agrYears - 1e-6)) ? agrSpec.agrPensionMoReal : 0,
          cumMilPay: agrCumMilPay,
          cumMilPayReal: agrCumMilPayReal,
          cumAgrPensionCash: agrCumPensionCash,
          cumAgrPensionCashReal: agrCumPensionCashReal
        } : null,
        re: hasRealEstate ? {
          value: reSnap.value,
          debt: reSnap.debt,
          equity: reSnap.equity,
          equityReal: reEquityReal,
          principalPaid: reStep.principalPaid,
          cashFlowAnnual: reStep.annualCashFlow,
          cashFlowAnnualReal: reCashFlowAnnualReal,
          cashFlowMo: reCashFlowMo,
          cashFlowMoReal: reCashFlowMoReal
        } : ZERO_RE_ROW,
        pension: penSnap,
        limits: {
          ira: limIRA,
          hsa: limHSA,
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
          hsa: cHSA,
          emp401k: cEmp401k,
          empAfterTax: cEmpAfterTax,
          coTrad: cCoTrad,
          coRoth: cCoRoth,
          mbcbp: cMBCBP,
          rha: cRHA,
          rhaHourly: cRhaHourly,
          spill415c: cSpill415c,
          spill401a17: cSpill401a17,
          vacToPrap: cVacToPrap,
          vacToCbp: cVacToCbp,
          brokerage: cBrokerage,
          reBrokerage: cReBrokerage,
          pensionBrokerage: cPensionBrokerage,
          spouse401k: cSpouse401k,
          hysa: cHYSA,
          spouseMaxCap: spRes.maxCap,
          total: cTotalSaved,
          empPct: empSavingsRate
        },
        bal: {
          totalNW,
          realNW,
          portfolioNW,
          portfolioRealNW,
          portfolioNWLow,
          portfolioRealNWLow,
          portfolioNWHigh,
          portfolioRealNWHigh,
          rha,
          rhaReal,
          rhaLow,
          rhaHigh,
          hysa,
          hysaReal,
          realEstate: reSnap.equity,
          realEstateReal: reEquityReal,
          ira,
          hsa,
          roth401k,
          trad401k,
          brokerage,
          mbcbp,
          cumSaved,
          investedLow,
          mbcbpLow,
          totalNWLow,
          realNWLow,
          investedHigh,
          mbcbpHigh,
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
      const gMbcLow = Math.pow(1 + mbcbpRetLow, prorate);
      const gMbcHigh = Math.pow(1 + mbcbpRetHigh, prorate);
      const gRha = Math.pow(1 + rhaRet, prorate);
      const gRhaLow = Math.pow(1 + rhaRetLow, prorate);
      const gRhaHigh = Math.pow(1 + rhaRetHigh, prorate);
      const gHysa = Math.pow(1 + hysaRet, prorate);

      ira = ira * gInv + cIRA;
      hsa = hsa * gInv + cHSA;
      const spToRoth = spType === 'Roth' ? cSpouse401k : 0;
      const spToTrad = spType === 'Roth' ? 0 : cSpouse401k;
      if (empType === 'Roth') {
        roth401k = roth401k * gInv + cEmp401k + cCoRoth + spToRoth;
        trad401k = trad401k * gInv + cCoTrad + spToTrad;
      } else {
        // SECURE 2.0 Roth catch-up routing for high-earner Traditional elections
        // (Exclude IRC § 414(u) USERRA make-up lump sums & DoD BRS TSP match from current-year 415(c) overflow test)
        const regCoTrad = Math.max(0, cCoTrad - (hasNumericOverride(contribOv, 'coTrad') ? 0 : (milMakeupTrad + cDodMatch)));
        const regCoRoth = Math.max(0, cCoRoth - (hasNumericOverride(contribOv, 'coRoth') ? 0 : milMakeupRoth));
        const rothCU = Math.max(0, cEmp401k - eff402g, cEmp401k + regCoTrad + regCoRoth - eff415c);
        roth401k = roth401k * gInv + cCoRoth + rothCU + spToRoth;
        trad401k = trad401k * gInv + cCoTrad + cEmp401k - rothCU + spToTrad;
      }
      brokerage = brokerage * gInv + cBrokerage;
      mbcbp = mbcbp * gMbc + cMBCBP;
      mbcbpLow = mbcbpLow * gMbcLow + cMBCBP;
      mbcbpHigh = mbcbpHigh * gMbcHigh + cMBCBP;
      rha = rha * gRha + cRHA;
      rhaLow = rhaLow * gRhaLow + cRHA;
      rhaHigh = rhaHigh * gRhaHigh + cRHA;
      hysa = hysa * gHysa + cHYSA;

      const nonMbcContrib = cTotalSaved - cMBCBP - cRHA - cHYSA;
      investedLow = investedLow * gLow + nonMbcContrib;
      investedHigh = investedHigh * gHigh + nonMbcContrib;
      cumSaved += cTotalSaved;
      agrElap = agrElap1;
    }

    const hasRHA = (Number(inputs.balRHA) || 0) > 0
      || hasRhaOverride
      || hasRhaContribOverride
      || rows.some(r => (r.bal.rha || 0) > 0.005 || (r.contrib.rha || 0) > 0.005);
    const hasHSA = (Number(inputs.balHSA) || 0) > 0
      || hsaScope !== 'none'
      || hasHsaOverride
      || hasHsaContribOverride
      || rows.some(r => (r.bal.hsa || 0) > 0.005 || (r.contrib.hsa || 0) > 0.005);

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

    function buildMilestone(targetAge, nwGetter, realGetter, portGetter, portRealGetter) {
      const nw = interpolateField(targetAge, nwGetter);
      const realNW = interpolateField(targetAge, realGetter);
      if (nw === null || realNW === null) {
        return { age: targetAge, passed: true, nw: null, awd: null, mo: null, realMo: null, realNW: null, portfolioNW: null, portfolioRealNW: null, rha: null, rhaReal: null, hysa: null, hysaReal: null, reEquity: null, reEquityReal: null, reMo: null, reRealMo: null, pensionMo: null, pensionRealMo: null };
      }
      const portfolioNW = portGetter ? interpolateField(targetAge, portGetter) : nw;
      const portfolioRealNW = portRealGetter ? interpolateField(targetAge, portRealGetter) : realNW;
      const rhaVal = hasRHA ? interpolateField(targetAge, r => r.bal.rha) : 0;
      const rhaRealVal = hasRHA ? interpolateField(targetAge, r => r.bal.rhaReal) : 0;
      const hysaVal = hasHYSA ? interpolateField(targetAge, r => r.bal.hysa) : 0;
      const hysaRealVal = hasHYSA ? interpolateField(targetAge, r => r.bal.hysaReal) : 0;
      const reEquity = hasRealEstate ? interpolateField(targetAge, r => r.bal.realEstate) : 0;
      const reEquityReal = hasRealEstate ? interpolateField(targetAge, r => r.bal.realEstateReal) : 0;
      const reMo = hasInvestmentProperty ? interpolateField(targetAge, r => r.re.cashFlowMo) : 0;
      const reRealMo = hasInvestmentProperty ? interpolateField(targetAge, r => r.re.cashFlowMoReal) : 0;
      let pensionMo = 0;
      let pensionRealMo = 0;
      if (hasPensions) {
        const r0 = byAge[targetAge];
        const r1 = byAge[targetAge + 1];
        const frac = targetAge === startAge
          ? (birthMonth - currentMonth) / (13 - currentMonth)
          : (birthMonth - 1) / 12;
        const msDisc = (r0 && r1 && r0.discFactor > 0)
          ? r0.discFactor * Math.pow(r1.discFactor / r0.discFactor, frac)
          : Math.pow(1 + infl, Math.max(0, (birthYear + targetAge - startYear) + (birthMonth - currentMonth) / 12));
        const pEval = evalPensionsAtYear(pensionList, birthYear + targetAge, msDisc, 12);
        pensionMo = pEval.mo;
        pensionRealMo = pEval.moReal;
      }
      const mo = (portfolioNW * swr) / 12 + reMo + pensionMo;
      const realMo = (portfolioRealNW / 12) * swr + reRealMo + pensionRealMo;
      const awd = mo * 12;
      return { age: targetAge, passed: false, nw, awd, mo, realMo, realNW, portfolioNW, portfolioRealNW, rha: rhaVal, rhaReal: rhaRealVal, hysa: hysaVal, hysaReal: hysaRealVal, reEquity, reEquityReal, reMo, reRealMo, pensionMo, pensionRealMo };
    }

    const currentTotal = rows[0].bal.totalNW;
    const currentPort = rows[0].bal.portfolioNW;
    const currentRha = rows[0].bal.rha;
    const currentHysa = rows[0].bal.hysa;
    const currentReEq = rows[0].bal.realEstate;
    const currentReMo = hasInvestmentProperty ? rows[0].re.cashFlowMo : 0;
    const currentPenMo = hasPensions ? rows[0].pension.mo : 0;
    const currently = {
      label: 'Currently',
      nw: currentTotal,
      portfolioNW: currentPort,
      rha: currentRha,
      rhaReal: currentRha,
      hysa: currentHysa,
      hysaReal: currentHysa,
      reEquity: currentReEq,
      reMo: currentReMo,
      reRealMo: currentReMo,
      pensionMo: currentPenMo,
      pensionRealMo: currentPenMo,
      awd: currentPort * swr + (currentReMo + currentPenMo) * 12,
      mo: (currentPort * swr) / 12 + currentReMo + currentPenMo,
      realMo: (currentPort / 12) * swr + currentReMo + currentPenMo,
      realNW: currentTotal
    };

    const milestoneAges = root.PilotData ? root.PilotData.MILESTONE_AGES : [25, 30, 35, 40, 45, 50, 55, 60, 65, 67];
    const milestones = milestoneAges.map(a =>
      buildMilestone(a, r => r.bal.totalNW, r => r.bal.realNW, r => r.bal.portfolioNW, r => r.bal.portfolioRealNW)
    );

    const sensitivityAges = [57, 60, 63, 65, 67];
    const sensitivityLow = sensitivityAges.map(a =>
      buildMilestone(a, r => r.bal.totalNWLow, r => r.bal.realNWLow, r => r.bal.portfolioNWLow, r => r.bal.portfolioRealNWLow)
    );
    const sensitivityHigh = sensitivityAges.map(a =>
      buildMilestone(a, r => r.bal.totalNWHigh, r => r.bal.realNWHigh, r => r.bal.portfolioNWHigh, r => r.bal.portfolioRealNWHigh)
    );

    // Exact account Tax-Bucket Breakdown at KPI focus ages (60 / 65 / 67)
    const bucketDefs = [
      { key: 'trad401k',  name: 'Traditional 401(k)', tax: 'Ordinary Income',    color: '#F59E0B', getter: r => r.bal.trad401k },
      { key: 'roth401k',  name: 'Roth 401(k)',        tax: 'Tax-Free',           color: '#10B981', getter: r => r.bal.roth401k },
      { key: 'ira',       name: 'IRA',                tax: 'Tax-Free (if Roth)', color: '#3B82F6', getter: r => r.bal.ira },
      { key: 'brokerage', name: 'Brokerage',          tax: 'Capital Gains',      color: '#8B5CF6', getter: r => r.bal.brokerage },
      { key: 'mbcbp',     name: 'MBCBP',              tax: 'Ordinary Income',    color: '#64748B', getter: r => r.bal.mbcbp }
    ];
    if (hasRHA) {
      bucketDefs.push({
        key: 'rha',
        name: 'HRA / RHA',
        tax: 'Medical Only (No SWR)',
        color: '#EC4899',
        getter: r => r.bal.rha,
        isRHA: true
      });
    }
    if (hasHSA) {
      bucketDefs.push({
        key: 'hsa',
        name: 'HSA',
        tax: 'Tax-Free',
        color: '#14B8A6',
        getter: r => r.bal.hsa
      });
    }
    if (hasHYSA) {
      bucketDefs.push({
        key: 'hysa',
        name: 'HYSA / Cash',
        tax: 'Cash (No SWR)',
        color: '#06B6D4',
        getter: r => r.bal.hysa,
        isHYSA: true
      });
    }
    if (hasRealEstate) {
      bucketDefs.push({
        key: 'realEstate',
        name: 'Real Estate Equity',
        tax: hasInvestmentProperty ? 'Equity (Cash Flow Only)' : 'Illiquid Equity (No SWR)',
        color: '#0D9488',
        getter: r => r.bal.realEstate,
        isRealEstate: true
      });
    }

    function buildTaxBucketsAtAge(age) {
      const ms = milestones.find(m => m.age === age);
      return bucketDefs.map(def => {
        if (!ms || ms.passed || !ms.nw) {
          return Object.assign({}, def, { bal: null, pct: null, real: null, realMo: null });
        }
        const bal = interpolateField(age, def.getter);
        const pct = ms.nw > 0 ? bal / ms.nw : 0;
        const real = ms.nw > 0 ? bal * (ms.realNW / ms.nw) : 0;
        const realMo = (def.isHYSA || def.isRHA) ? 0 : (def.isRealEstate ? (ms.reRealMo || 0) : (real / 12) * swr);
        return Object.assign({}, def, { bal, pct, real, realMo });
      });
    }

    const taxBucketsByAge = {
      60: buildTaxBucketsAtAge(60),
      65: buildTaxBucketsAtAge(65),
      67: buildTaxBucketsAtAge(67)
    };
    const age65TaxBuckets = taxBucketsByAge[65];

    // Lifetime career earnings through each KPI Focus age (60 / 65 / 67)
    function computeEarningsToAge(targetAge) {
      let nom = 0;
      let real = 0;
      for (const r of rows) {
        if (r.age < targetAge) {
          nom += r.annualPay;
          real += r.annualPayReal;
        } else if (r.age === targetAge) {
          const frac = r.age === startAge
            ? Math.max(0, birthMonth - currentMonth) / (13 - currentMonth)
            : (birthMonth - 1) / 12;
          nom += r.annualPay * frac;
          real += r.annualPayReal * frac;
          break;
        }
      }
      return { nom, real };
    }
    const lifetimeEarningsByAge = {
      60: computeEarningsToAge(60),
      65: computeEarningsToAge(65),
      67: computeEarningsToAge(67)
    };
    const lifetimeEarnings65 = lifetimeEarningsByAge[65].nom;
    const lifetimeEarnings65Real = lifetimeEarningsByAge[65].real;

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
        bcSteppedTo18: stepBcTo18,
        sensBand,
        coRothMode,
        realReturnBase: invRet - infl,
        realReturnLow: (invRet - sensBand) - infl,
        realReturnHigh: (invRet + sensBand) - infl,
        nomReturnBase: invRet,
        nomReturnLow: invRetLow,
        nomReturnHigh: invRetHigh,
        mbcbpReturnBase: mbcbpRet,
        mbcbpReturnLow: mbcbpRetLow,
        mbcbpReturnHigh: mbcbpRetHigh,
        rhaReturnBase: rhaRet,
        rhaReturnLow: rhaRetLow,
        rhaReturnHigh: rhaRetHigh,
        hasRHA,
        hasHSA,
        hsaScope,
        spillCbpPct,
        spill415cToRha,
        hysaReturn: hysaRet,
        hasHYSA,
        infl,
        cola,
        colaCycle,
        pct764,
        milLeaveEnabled: milEnabled,
        milLeaveActive: milActive,
        milLeaveStart: milStart,
        milLeaveEnd: milEnd,
        milReturnYear,
        milLeaveYears: milLeaveYearsCount,
        milMakeupPrap: totalMilMakeupPrap,
        milMakeupMbcbp: totalMilMakeupMbcbp,
        milMakeupRha: totalMilMakeupRha,
        milMakeupTotal: totalMilMakeupPrap + totalMilMakeupMbcbp + totalMilMakeupRha,
        milPendingUnreturned: pendingMilPrap + pendingMilMbcbp + pendingMilRha,
        agrSummary: agrSpec ? {
          mode: agrSpec.mode,
          cumMilPay: agrCumMilPay,
          cumMilPayReal: agrCumMilPayReal,
          cumAgrPensionCash: agrCumPensionCash,
          cumAgrPensionCashReal: agrCumPensionCashReal,
          cumDodMatch: agrCumDodMatch,
          cumAirlineDcMissed: agrCumAirlineDcMissed
        } : null,
        hasRealEstate,
        hasInvestmentProperty,
        rePropertyCount: reState.length,
        reReinvestCashFlow,
        hasPensions,
        pensionCount: pensionList.length,
        pensionTotalTodayMo,
        pensions: pensionList,
        swr,
        spouse401kEnabled: spEnabled,
        spouse401kType: spType,
        spouseAllowAbove402g: spAllowAbove402g,
        spouse401kMode: spMode,
        spouseBirthYear: spBirthYear,
        spouseBirthMonth: spBirthMonth,
        spouseRetireYear: spRetireYear,
        spouseRetireMonth: spRetireMonth,
        spouseYr1MaxCap: rows.length ? rows[0].contrib.spouseMaxCap : 0,
        lifetimeEarnings65,
        lifetimeEarnings65Real,
        lifetimeEarningsByAge
      },
      currently,
      milestones,
      sensitivityLow,
      sensitivityHigh,
      age65TaxBuckets,
      taxBucketsByAge,
      rows,
      byAge
    };
  }

  /* ---- Goal Solver Helpers ---- */

  function getMetricsAtAge(model, targetAge, variant, opts) {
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
    const portKey = variant === 'low' ? 'portfolioNWLow' : (variant === 'high' ? 'portfolioNWHigh' : 'portfolioNW');
    const portRealKey = variant === 'low' ? 'portfolioRealNWLow' : (variant === 'high' ? 'portfolioRealNWHigh' : 'portfolioRealNW');

    const nw = r0.bal[nwKey] + frac * (r1.bal[nwKey] - r0.bal[nwKey]);
    const realNW = r0.bal[realKey] + frac * (r1.bal[realKey] - r0.bal[realKey]);
    const portfolioNW = (r0.bal[portKey] !== undefined ? r0.bal[portKey] : r0.bal[nwKey])
      + frac * ((r1.bal[portKey] !== undefined ? r1.bal[portKey] : r1.bal[nwKey]) - (r0.bal[portKey] !== undefined ? r0.bal[portKey] : r0.bal[nwKey]));
    const portfolioRealNW = (r0.bal[portRealKey] !== undefined ? r0.bal[portRealKey] : r0.bal[realKey])
      + frac * ((r1.bal[portRealKey] !== undefined ? r1.bal[portRealKey] : r1.bal[realKey]) - (r0.bal[portRealKey] !== undefined ? r0.bal[portRealKey] : r0.bal[realKey]));
    const rha = (r0.bal.rha || 0) + frac * ((r1.bal.rha || 0) - (r0.bal.rha || 0));
    const rhaReal = (r0.bal.rhaReal || 0) + frac * ((r1.bal.rhaReal || 0) - (r0.bal.rhaReal || 0));
    const hysa = (r0.bal.hysa || 0) + frac * ((r1.bal.hysa || 0) - (r0.bal.hysa || 0));
    const hysaReal = (r0.bal.hysaReal || 0) + frac * ((r1.bal.hysaReal || 0) - (r0.bal.hysaReal || 0));
    const reEquity = (r0.bal.realEstate || 0) + frac * ((r1.bal.realEstate || 0) - (r0.bal.realEstate || 0));
    const reEquityReal = (r0.bal.realEstateReal || 0) + frac * ((r1.bal.realEstateReal || 0) - (r0.bal.realEstateReal || 0));
    const reMo = (r0.re ? r0.re.cashFlowMo : 0) + frac * ((r1.re ? r1.re.cashFlowMo : 0) - (r0.re ? r0.re.cashFlowMo : 0));
    const reRealMo = (r0.re ? r0.re.cashFlowMoReal : 0) + frac * ((r1.re ? r1.re.cashFlowMoReal : 0) - (r0.re ? r0.re.cashFlowMoReal : 0));

    let pensionMo = 0;
    let pensionRealMo = 0;
    let pensionBridgeCreditMo = 0;
    let pensionBridgeReserveReal = 0;
    let pensionDeferredAppliedMo = 0;
    let pensionEarliestDeferredYear = null;
    let pensionEarliestDeferredAge = null;
    if (m.hasPensions && m.pensions && m.pensions.length) {
      const msYear = m.birthYear + targetAge;
      const msDisc = (r0.discFactor > 0 && r1.discFactor > 0)
        ? r0.discFactor * Math.pow(r1.discFactor / r0.discFactor, frac)
        : Math.pow(1 + m.infl, Math.max(0, (msYear - m.startYear) + (m.birthMonth - m.currentMonth) / 12));
      const pEval = evalPensionsAtYear(m.pensions, msYear, msDisc, 12);
      pensionMo = pEval.mo;
      pensionRealMo = pEval.moReal;
      if (opts && opts.usePensionBridge) {
        const br = computePensionBridgeMetrics(m.pensions, msYear, msDisc, m.infl, m.swr, opts.targetMonthlyReal, reRealMo);
        pensionBridgeCreditMo = br.bridgeCreditMoReal;
        pensionBridgeReserveReal = br.bridgeReserveReal;
        pensionDeferredAppliedMo = br.deferredAppliedMoReal;
        pensionEarliestDeferredYear = br.earliestDeferredYear;
        pensionEarliestDeferredAge = br.earliestDeferredAge;
      }
    }

    const mo = (portfolioNW * m.swr) / 12 + reMo + pensionMo;
    const realMo = (portfolioRealNW / 12) * m.swr + reRealMo + pensionRealMo;
    const effectiveRealMo = realMo + pensionBridgeCreditMo;
    return {
      nw, realNW, portfolioNW, portfolioRealNW,
      rha, rhaReal, hysa, hysaReal, reEquity, reEquityReal,
      reMo, reRealMo,
      pensionMo, pensionRealMo,
      pensionBridgeCreditMo, pensionBridgeReserveReal, pensionDeferredAppliedMo, pensionEarliestDeferredYear, pensionEarliestDeferredAge,
      realMo, effectiveRealMo, awd: mo * 12, mo
    };
  }

  function findEarliestGoalAge(model, targetMonthlyReal, variant) {
    const swr = model.meta.swr;
    if (swr <= 0 || targetMonthlyReal <= 0) return null;
    const portRealKey = variant === 'low' ? 'portfolioRealNWLow' : (variant === 'high' ? 'portfolioRealNWHigh' : 'portfolioRealNW');
    const realKey = variant === 'low' ? 'realNWLow' : (variant === 'high' ? 'realNWHigh' : 'realNW');
    const rows = model.rows;
    if (!rows.length) return null;
    const hasPensions = !!(model.meta.hasPensions && model.meta.pensions && model.meta.pensions.length);

    const moAt = r => {
      const pr = r.bal[portRealKey] !== undefined ? r.bal[portRealKey] : r.bal[realKey];
      const reMo = r.re ? r.re.cashFlowMoReal : 0;
      if (!hasPensions) return (pr / 12) * swr + reMo;
      const br = computePensionBridgeMetrics(model.meta.pensions, r.year, r.discFactor || 1, model.meta.infl, swr, targetMonthlyReal, reMo);
      return (pr / 12) * swr + reMo + br.activeMoReal + br.bridgeCreditMoReal;
    };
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

  function summarizeSolution(model, targetAge, stage, emp401kMode, iraMode, brokeragePct, compOnlyMo, targetMonthlyReal) {
    const metrics = getMetricsAtAge(model, targetAge, 'base', { usePensionBridge: true, targetMonthlyReal });
    // Compute average employee savings rate (% of pay) across working years up to targetAge
    let sumEmp = 0;
    let sumPay = 0;
    for (const r of model.rows) {
      if (r.age < targetAge) {
        sumEmp += r.contrib.ira + r.contrib.emp401k + Math.max(0, r.contrib.brokerage - (r.contrib.reBrokerage || 0) - (r.contrib.pensionBrokerage || 0));
        sumPay += r.annualPay;
      }
    }
    const avgEmpPct = sumPay > 0 ? sumEmp / sumPay : 0;
    const yr1 = model.rows[0];
    const yr1Months = yr1 ? (13 - model.meta.currentMonth) : 12;
    const yr1PersonalMo = yr1 ? (yr1.contrib.ira + yr1.contrib.emp401k + Math.max(0, yr1.contrib.brokerage - (yr1.contrib.reBrokerage || 0) - (yr1.contrib.pensionBrokerage || 0))) / yr1Months : 0;

    return {
      stage,               // 'company_only' | '401k_only' | '401k_ira' | '401k_ira_brok' | 'unreachable' | 'passed'
      emp401kMode,         // '0' | 'Max First' | numeric string
      iraMode,             // '0' | 'Max' | numeric string
      brokeragePct,        // number (0..1)
      achievedRealMo: metrics ? metrics.effectiveRealMo : 0,
      achievedActiveRealMo: metrics ? metrics.realMo : 0,
      achievedRealNW: metrics ? metrics.realNW : 0,
      achievedNW: metrics ? metrics.nw : 0,
      compOnlyMo,
      avgEmpPct,
      yr1PersonalMo
    };
  }

  function solveSingleScenario(baseInputs, payscales, targetMonthlyReal, targetAge, returnDelta, psIdx) {
    const baseRhaRet = (baseInputs.rhaReturn !== undefined && baseInputs.rhaReturn !== null && baseInputs.rhaReturn !== '')
      ? Number(baseInputs.rhaReturn)
      : 0.07;
    const inpBase = Object.assign({}, baseInputs, {
      investmentReturn: Math.max(-0.99, (Number(baseInputs.investmentReturn) || 0) + returnDelta),
      mbcbpReturn: Math.max(-0.99, (Number(baseInputs.mbcbpReturn) || 0) + returnDelta),
      rhaReturn: Math.max(-0.99, (Number.isFinite(baseRhaRet) ? baseRhaRet : 0.07) + returnDelta)
    });

    const evalCfg = (emp401kMode, iraMode, brokeragePct) => {
      const cfg = Object.assign({}, inpBase, { emp401kMode, iraMode, brokerageMode: 'pct', brokeragePct });
      const m = runModel(cfg, payscales, psIdx);
      const met = getMetricsAtAge(m, targetAge, 'base', { usePensionBridge: true, targetMonthlyReal });
      return { m, met, mo: met ? met.effectiveRealMo : null };
    };

    // Check if targetAge already passed or out of 50-year horizon
    const s0 = evalCfg('0', '0', 0);
    if (s0.mo === null) {
      return { stage: 'passed', emp401kMode: '0', iraMode: '0', brokeragePct: 0, achievedRealMo: 0, compOnlyMo: 0, avgEmpPct: 0, yr1PersonalMo: 0 };
    }
    const compOnlyMo = s0.mo;

    // Stage 0: Company 18% B/C + Current Balances alone already meet goal!
    if (s0.mo >= targetMonthlyReal - 0.5) {
      return summarizeSolution(s0.m, targetAge, 'company_only', '0', '0', 0, compOnlyMo, targetMonthlyReal);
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
        return summarizeSolution(s1Max.m, targetAge, '401k_only', 'Max First', '0', 0, compOnlyMo, targetMonthlyReal);
      }
      return summarizeSolution(testRes.m, targetAge, '401k_only', String(pctRounded), '0', 0, compOnlyMo, targetMonthlyReal);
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
        return summarizeSolution(s2Max.m, targetAge, '401k_ira', 'Max First', 'Max', 0, compOnlyMo, targetMonthlyReal);
      }
      return summarizeSolution(testRes.m, targetAge, '401k_ira', 'Max First', String(pctRounded), 0, compOnlyMo, targetMonthlyReal);
    }

    // Stage 3: Max Employee 401(k) + Max IRA + Taxable Brokerage % (0% -> 100%)
    const s3Max = evalCfg('Max First', 'Max', 1.0);
    if (s3Max.mo < targetMonthlyReal - 0.5) {
      return summarizeSolution(s3Max.m, targetAge, 'unreachable', 'Max First', 'Max', 1.0, compOnlyMo, targetMonthlyReal);
    }

    let lo = 0, hi = 1.0;
    for (let k = 0; k < 28; k++) {
      const mid = (lo + hi) / 2;
      if (evalCfg('Max First', 'Max', mid).mo >= targetMonthlyReal) hi = mid;
      else lo = mid;
    }
    const brokRounded = Math.ceil(hi * 1000) / 1000;
    const finalRes = evalCfg('Max First', 'Max', brokRounded);
    return summarizeSolution(finalRes.m, targetAge, '401k_ira_brok', 'Max First', 'Max', brokRounded, compOnlyMo, targetMonthlyReal);
  }

  function solveRetirementGoal(rawInputs, rawPayscales, targetMonthlyReal, targetAge) {
    const inputs = Object.assign({}, root.PilotData ? root.PilotData.DEFAULT_INPUTS : {}, rawInputs);
    const payscales = (rawPayscales && rawPayscales.length)
      ? rawPayscales
      : (root.PilotData ? root.PilotData.DEFAULT_PAYSCALES : []);

    const psIdx = buildPayScaleIndex(payscales);
    const currentModel = runModel(inputs, payscales, psIdx);
    const swr = currentModel.meta.swr;
    const currentAtTarget = getMetricsAtAge(currentModel, targetAge, 'base', { usePensionBridge: true, targetMonthlyReal });
    const currentAtTargetLow = getMetricsAtAge(currentModel, targetAge, 'low', { usePensionBridge: true, targetMonthlyReal });
    const targetReRealMo = currentAtTarget ? (currentAtTarget.reRealMo || 0) : 0;
    const targetPensionActiveMo = currentAtTarget ? (currentAtTarget.pensionRealMo || 0) : 0;
    const targetPensionBridgeCreditMo = currentAtTarget ? (currentAtTarget.pensionBridgeCreditMo || 0) : 0;
    const targetPensionBridgeReserve = currentAtTarget ? (currentAtTarget.pensionBridgeReserveReal || 0) : 0;
    const targetPensionDeferredAppliedMo = currentAtTarget ? (currentAtTarget.pensionDeferredAppliedMo || 0) : 0;
    const targetPensionEarliestDeferredYear = currentAtTarget ? currentAtTarget.pensionEarliestDeferredYear : null;
    const targetPensionEarliestDeferredAge = currentAtTarget ? currentAtTarget.pensionEarliestDeferredAge : null;
    const totalIncomeCreditMo = targetReRealMo + targetPensionActiveMo + targetPensionBridgeCreditMo;
    const requiredRealNW = swr > 0 ? Math.max(0, (targetMonthlyReal - totalIncomeCreditMo) * 12) / swr : 0;
    const targetPensionPermPort = Math.max(0, requiredRealNW - targetPensionBridgeReserve);

    const earliestBase = findEarliestGoalAge(currentModel, targetMonthlyReal, 'base');
    const earliestLow = findEarliestGoalAge(currentModel, targetMonthlyReal, 'low');

    const band = currentModel.meta.sensBand;
    const baseSol = solveSingleScenario(inputs, payscales, targetMonthlyReal, targetAge, 0, psIdx);
    const lowSol = solveSingleScenario(inputs, payscales, targetMonthlyReal, targetAge, -band, psIdx);

    // Quick matrix across key retirement ages
    const matrixAges = [50, 55, 60, 62, 65].filter(a => a > currentModel.meta.startAge && a <= currentModel.meta.startAge + 48);
    const matrix = matrixAges.map(a => ({
      age: a,
      base: solveSingleScenario(inputs, payscales, targetMonthlyReal, a, 0, psIdx),
      low: solveSingleScenario(inputs, payscales, targetMonthlyReal, a, -band, psIdx)
    }));

    return {
      targetMonthlyReal,
      targetAge,
      swr,
      requiredRealNW,
      targetReRealMo,
      targetPensionActiveMo,
      targetPensionBridgeCreditMo,
      targetPensionBridgeReserve,
      targetPensionDeferredAppliedMo,
      targetPensionEarliestDeferredYear,
      targetPensionEarliestDeferredAge,
      targetPensionPermPort,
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

  /* ---- Historical Market & Aviation Career Stress Test Engine ---- */

  function getHistoricalMap() {
    const arr = (root.PilotData && root.PilotData.HISTORICAL_MARKETS) || [];
    const map = {};
    for (let i = 0; i < arr.length; i++) {
      map[arr[i][0]] = { year: arr[i][0], sp500: arr[i][1], bond: arr[i][2], cpi: arr[i][3] };
    }
    return { arr, map };
  }

  function runStressScenario(rawInputs, rawPayscales, stressOpts, prebuiltPsIdx) {
    const inputs = Object.assign({}, root.PilotData ? root.PilotData.DEFAULT_INPUTS : {}, rawInputs);
    const payscales = (rawPayscales && rawPayscales.length)
      ? rawPayscales
      : (root.PilotData ? root.PilotData.DEFAULT_PAYSCALES : []);
    const opts = stressOpts || {};

    const { map: histMap } = getHistoricalMap();
    const startYear = Math.round(Number(inputs.currentYear) || 2027);
    const currentMonth = Math.min(12, Math.max(1, Math.round(Number(inputs.currentMonth) || 1)));
    const yearHired = Math.round(Number(inputs.yearHired) || startYear);
    const hireMonth = Math.min(12, Math.max(1, Math.round(Number(inputs.hireMonth) || 1)));
    const birthYear = Math.round(Number(inputs.birthYear) || 1996);
    const birthMonth = Math.min(12, Math.max(1, Math.round(Number(inputs.birthMonth) || 1)));
    const startAge = startYear - birthYear;

    const bcRate = Math.max(0, Number(inputs.bcRate) || 0);
    const baseInfl = Math.max(-0.5, Number(inputs.inflationRate) || 0);
    const baseInvRet = Number(inputs.investmentReturn) || 0;
    const baseMbcRet = Number(inputs.mbcbpReturn) || 0;
    const rawStressRhaRet = inputs.rhaReturn !== undefined && inputs.rhaReturn !== null && inputs.rhaReturn !== ''
      ? Number(inputs.rhaReturn)
      : 0.07;
    const baseRhaRet = Number.isFinite(rawStressRhaRet) ? Math.max(-0.5, rawStressRhaRet) : 0.07;
    const rawStressHysaRet = inputs.hysaReturn !== undefined && inputs.hysaReturn !== null && inputs.hysaReturn !== ''
      ? Number(inputs.hysaReturn)
      : 0.038;
    const baseHysaRet = Number.isFinite(rawStressHysaRet) ? Math.max(-0.5, rawStressHysaRet) : 0.038;
    const swr = Math.max(0, Number(inputs.withdrawalRate) || 0);

    const hours = Math.max(0, Number(inputs.hoursPerMonth) || 0);
    const cola = Number(inputs.cola) || 0;
    const colaCycle = inputs.colaCycle !== false;
    const pct764 = Math.min(1, Math.max(0, Number(inputs.pct764) || 0));
    const milEnabled = !!inputs.milLeaveEnabled;
    const milStart = Math.round(Number(inputs.milLeaveStart) || 0);
    const milEnd = Math.round(Number(inputs.milLeaveEnd) || 0);
    const milActive = milEnabled && Number.isFinite(milStart) && Number.isFinite(milEnd) && milEnd >= milStart && milEnd >= startYear;
    const milReturnYear = milActive ? milEnd + 1 : -1;
    const profitSharing = Math.max(0, Number(inputs.profitSharing) || 0);
    const empType = inputs.empContribType === 'Traditional' ? 'Traditional' : 'Roth';
    const emp401kMode = String(inputs.emp401kMode || 'Max');
    const afterTax401kAmount = Math.max(0, Number(inputs.afterTax401kAmount) || 0);
    const spillCfg = resolveSpillSettings(inputs);
    const spillCbpPct = spillCfg.spillCbpPct;
    const spill415cToRha = spillCfg.spill415cToRha;
    const rhaHourlyRate = spillCfg.rhaHourlyRate;
    const vacForfeitEnabled = !!inputs.vacForfeitEnabled;
    const vacForfeitDays = Math.min(21, Math.max(0, Number(inputs.vacForfeitDays) || 0));
    const rawVacCbp = inputs.vacForfeitCbpPct;
    const vacForfeitCbpPct = (rawVacCbp !== undefined && rawVacCbp !== null && rawVacCbp !== '' && Number.isFinite(Number(rawVacCbp)))
      ? Math.min(1, Math.max(0, Number(rawVacCbp)))
      : 0.50;
    const iraMode = String(inputs.iraMode || 'Max');
    const hsaScope = (inputs.hsaScope === 'family' || inputs.hsaScope === 'self') ? inputs.hsaScope : 'none';
    const hsaMode = inputs.hsaMode === 'fixed' ? 'fixed' : 'max';
    const hsaFixedAmount = Math.max(0, Number(inputs.hsaFixedAmount) || 0);
    const catchup50 = !!inputs.catchup50;
    const coRothCfg = resolveCoRothSettings(rawInputs, inputs);
    const coRothMode = coRothCfg.mode;
    const rothCapBase = coRothCfg.cap;
    const brokMode = resolveBrokerageMode(rawInputs, inputs);
    const brokPct = Math.max(0, Number(inputs.brokeragePct) || 0);
    const brokFixedAmount = Math.max(0, Number(inputs.brokerageFixedAmount) || 0);
    const brokAnnualIncrease = Math.max(-0.5, Number(inputs.brokerageAnnualIncrease) || 0);
    const hysaFixedAmount = Math.max(0, Number(inputs.hysaFixedAmount) || 0);
    const hysaAnnualIncrease = Math.max(-0.5, Number(inputs.hysaAnnualIncrease) || 0);
    const spEnabled = !!inputs.spouse401kEnabled;
    const spBirthYear = Math.round(Number(inputs.spouseBirthYear) || birthYear);
    const spBirthMonth = Math.min(12, Math.max(1, Math.round(Number(inputs.spouseBirthMonth) || birthMonth)));
    const spRetireYear = Math.round(Number(inputs.spouseRetireYear) || (spBirthYear + 65));
    const spRetireMonth = Math.min(12, Math.max(1, Math.round(Number(inputs.spouseRetireMonth) || spBirthMonth)));
    const spType = inputs.spouse401kType === 'Roth' ? 'Roth' : 'Traditional';
    const spAllowAbove402g = !!inputs.spouseAllowAbove402g;
    const spMode = (inputs.spouse401kMode === 'max' || inputs.spouse401kMode === 'fixed') ? inputs.spouse401kMode : 'max_catchup';
    const spFixedAmount = Math.max(0, Number(inputs.spouseFixedAmount) || 0);
    const spAnnualIncrease = Math.max(-0.5, Number(inputs.spouseAnnualIncrease) || 0);
    const balanceOverrides = inputs.balanceOverrides || {};
    const contribOverrides = inputs.contribOverrides || {};

    const lim401a17_0 = Math.max(0, Number(inputs.irs401a17) || 0);
    const lim415c_0 = Math.max(0, Number(inputs.irs415c) || 0);
    const lim402g_0 = Math.max(0, Number(inputs.irs402g) || 0);
    const limIRA_0 = Math.max(0, Number(inputs.irsIRA) || 0);
    const lim50_0 = Math.max(0, Number(inputs.irs50Catchup) || 0);
    const lim6063_0 = Math.max(0, Number(inputs.irs6063Add) || 0);
    const limIRA50_0 = Math.max(0, Number(inputs.irs50IRA) || 0);

    const irsByYear = root.PilotData && root.PilotData.IRS_LIMITS_BY_YEAR ? root.PilotData.IRS_LIMITS_BY_YEAR : null;
    const pubStart = irsByYear && irsByYear[startYear] ? irsByYear[startYear] : null;
    const pub2027 = irsByYear && irsByYear[2027] ? irsByYear[2027] : null;
    const usePublishedSteps = !!(startYear >= 2023 && startYear < 2027 && pubStart && pub2027);
    const stepBcTo18 = startYear <= 2025 && Math.abs(bcRate - 0.17) < 1e-6;
    const getYearBcRate = yr => (stepBcTo18 && yr >= 2026) ? 0.18 : bcRate;

    let rothBracketKey = null;
    if (usePublishedSteps && coRothMode === 'under_cap' && pubStart.brackets && pub2027.brackets) {
      for (const bk of Object.keys(pubStart.brackets)) {
        if (Math.abs(rothCapBase - pubStart.brackets[bk]) < 1) {
          rothBracketKey = bk;
          break;
        }
      }
    }

    const psIdx = prebuiltPsIdx || buildPayScaleIndex(payscales);
    const latestContractYear = psIdx.maxYearAll;
    const targetAge = Math.max(startAge + 1, Math.min(67, Math.round(Number(opts.targetAge) || 65)));
    const equityWeight = Number.isFinite(Number(opts.equityWeight)) ? Math.min(1, Math.max(0, Number(opts.equityWeight))) : 1.0;
    const bondWeight = 1 - equityWeight;
    const aviationShockRaw = opts.aviationShock || 'none';
    const aviationShock = aviationShockRaw === 'medical60' ? 'medical' : aviationShockRaw;
    const timing = opts.timing || 'pre_retire';
    const useHistorical = opts.useHistorical !== false;
    const histStartYear = Math.round(Number(opts.startHistYear) || 2008);
    const windowYears = Math.max(0, Math.round(Number(opts.windowYears !== undefined ? opts.windowYears : 5)));

    // Custom Aviation Shock timeline parameters (sensible defaults: 2-yr furlough, 5-yr stagnation, Age 60 permanent Loss of Medical)
    const furloughYears = Number.isFinite(Number(opts.furloughYears)) && Number(opts.furloughYears) > 0
      ? Math.min(30, Math.max(1, Math.round(Number(opts.furloughYears))))
      : 2;
    const stagnateYears = Number.isFinite(Number(opts.stagnateYears)) && Number(opts.stagnateYears) > 0
      ? Math.min(30, Math.max(1, Math.round(Number(opts.stagnateYears))))
      : 5;
    const bankruptcyCutPct = Number.isFinite(Number(opts.bankruptcyCutPct)) && Number(opts.bankruptcyCutPct) > 0
      ? Math.min(0.80, Math.max(0.01, Number(opts.bankruptcyCutPct)))
      : 0.35;
    const bankruptcyFreezeYrs = (opts.bankruptcyFreezeYrs !== undefined && opts.bankruptcyFreezeYrs !== null && opts.bankruptcyFreezeYrs !== '' && Number.isFinite(Number(opts.bankruptcyFreezeYrs)))
      ? Math.min(20, Math.max(0, Math.round(Number(opts.bankruptcyFreezeYrs))))
      : 3;
    const bankruptcyYear = (opts.bankruptcyYear !== undefined && opts.bankruptcyYear !== null && opts.bankruptcyYear !== '' && Number.isFinite(Number(opts.bankruptcyYear)))
      ? Math.max(startYear, Math.min(startYear + 49, Math.round(Number(opts.bankruptcyYear))))
      : (startYear + 5);
    const bankruptcyEmpPct = (opts.bankruptcyEmpPct !== undefined && opts.bankruptcyEmpPct !== null && opts.bankruptcyEmpPct !== '' && Number.isFinite(Number(opts.bankruptcyEmpPct)))
      ? Math.min(1, Math.max(0, Number(opts.bankruptcyEmpPct)))
      : 0;
    const rawCustomAge = (opts.shockCustomAge !== undefined && opts.shockCustomAge !== null && opts.shockCustomAge !== '')
      ? Math.round(Number(opts.shockCustomAge))
      : null;
    const hasCustomShockAge = rawCustomAge !== null && Number.isFinite(rawCustomAge);
    const medStartAge = Number.isFinite(Number(opts.medStartAge))
      ? Math.max(startAge, Math.min(64, Math.round(Number(opts.medStartAge))))
      : Math.max(startAge, 60);
    const rawMedEnd = (opts.medEndAge !== undefined && opts.medEndAge !== null && opts.medEndAge !== '')
      ? Math.round(Number(opts.medEndAge))
      : null;
    const hasMedReturn = rawMedEnd !== null && Number.isFinite(rawMedEnd) && rawMedEnd > medStartAge && rawMedEnd < 65;
    const medEndAge = hasMedReturn ? rawMedEnd : 65;

    // Compute which model row index (i) begins the historical window
    const yearsToTarget = Math.max(1, targetAge - startAge);
    let shockStartIdx = 0;
    if (opts.shockStartIdx !== undefined && Number.isFinite(Number(opts.shockStartIdx))) {
      shockStartIdx = Math.max(0, Math.round(Number(opts.shockStartIdx)));
    } else if (timing === 'start') {
      shockStartIdx = 0;
    } else if (timing === 'mid') {
      shockStartIdx = Math.max(0, Math.floor((yearsToTarget - Math.min(windowYears, yearsToTarget)) / 2));
    } else {
      // 'pre_retire': align the full historical crisis window to finish right at target retirement age
      const preSpan = Math.min(windowYears, yearsToTarget);
      shockStartIdx = Math.max(0, yearsToTarget - preSpan);
    }

    // Aviation shock start index (Bankruptcy uses explicit calendar year; others use custom age or crisis timing)
    const avStartIdx = aviationShock === 'bankruptcy'
      ? Math.max(0, bankruptcyYear - startYear)
      : (hasCustomShockAge ? Math.max(0, rawCustomAge - startAge) : shockStartIdx);

    // Apply optional aviation career delay to seat milestones after aviation shock year
    const avShockCalYear = startYear + avStartIdx;
    const careerDelayYears = aviationShock === 'furlough2'
      ? furloughYears
      : (aviationShock === 'stagnate5'
        ? stagnateYears
        : (aviationShock === 'bankruptcy' ? bankruptcyFreezeYrs : 0));
    const effectiveMilestones = (inputs.seatMilestones || []).map(m => {
      if (!m) return m;
      const my = Number(m.year);
      if (careerDelayYears > 0 && my > avShockCalYear) {
        return { year: my + careerDelayYears, seat: m.seat };
      }
      return m;
    });
    let ltdOnsetRate = null;
    let ltdOnsetSeat = null;
    let ltdOnsetCap = null;
    let ltdOnsetBcRate = null;

    let ira = Math.max(0, Number(inputs.balIRA) || 0);
    let hsa = Math.max(0, Number(inputs.balHSA) || 0);
    let roth401k = Math.max(0, Number(inputs.balRoth401k) || 0);
    let trad401k = Math.max(0, Number(inputs.balTrad401k) || 0);
    let brokerage = Math.max(0, Number(inputs.balBrokerage) || 0);
    let mbcbp = Math.max(0, Number(inputs.balMBCBP) || 0);
    let rha = Math.max(0, Number(inputs.balRHA) || 0);
    let hysa = Math.max(0, Number(inputs.balHYSA) || 0);

    // Cumulative inflation factors (matches linear model identically when annual infl === baseInfl)
    let cumRealDisc = 1.0;        // cumulative real NW discount factor from currentMonth of Year 0
    let cumIrsFromStart = 1.0;    // cumulative full-year inflation factor from startYear
    let cumIrsFrom2027 = 1.0;     // cumulative full-year inflation factor from 2027
    let cumPayRealDisc = 1.0;
    let cumSaved = 0;
    let cumEarnings = 0;
    let pausedColaYears = 0;
    let worstYearRet = Infinity;
    let worstYearHist = null;
    let peakRealNW = ira + hsa + roth401k + trad401k + brokerage + mbcbp + rha + hysa;
    let maxRealDrawdown = 0;
    let histYearsApplied = 0;

    const priorMil = computePriorMilLeaveAccrual({
      milActive,
      milStart,
      milEnd,
      startYear,
      yearHired,
      hireMonth,
      seatMilestones: effectiveMilestones,
      seatOverrides: inputs.seatOverrides,
      psIdx,
      pct764,
      latestContractYear,
      colaCycle,
      cola,
      hours,
      irsByYear,
      bcRate,
      getYearBcRate,
      lim401a17_0,
      lim415c_0,
      infl: baseInfl,
      spillCbpPct,
      spill415cToRha
    });
    let pendingMilPrap = priorMil.prap;
    let pendingMilMbcbp = priorMil.mbcbp;
    let pendingMilRha = priorMil.rha;

    const reState = initRealEstateState(inputs.properties);
    const hasRealEstate = reState.length > 0;
    const hasInvestmentProperty = reState.some(p => p.type === 'investment');
    const reReinvestCashFlow = hasInvestmentProperty && !!inputs.reReinvestCashFlow;

    const pensionList = normalizePensions(inputs.pensions, birthYear);
    const hasPensions = pensionList.some(p => p.monthlyAmount > 0);
    const pensionTotalTodayMo = pensionList.reduce((acc, p) => acc + p.monthlyAmount, 0);
    if (hasRealEstate) {
      peakRealNW += snapshotRealEstate(reState).equity;
    }

    const YEARS = 50;
    const rows = [];
    const byAge = {};

    function resolveStressIrs(key, baseVal, year, stepSize) {
      if (year === startYear) return baseVal;
      if (usePublishedSteps) {
        if (key === 'irsIRA') {
          const isMarried = baseVal === pubStart.irsIRA;
          const isSingle = baseVal === pubStart.irsIRA / 2;
          if (isMarried || isSingle) {
            const mult = isSingle ? 0.5 : 1;
            if (year <= 2027 && irsByYear[year]) return irsByYear[year].irsIRA * mult;
            return floorMath((pub2027.irsIRA * mult) * cumIrsFrom2027, stepSize);
          }
        } else if (key === 'irs50IRA') {
          const isOne = baseVal === pubStart.irs50IRA;
          const isTwo = baseVal === pubStart.irs50IRA * 2;
          if (isOne || isTwo) {
            const mult = isTwo ? 2 : 1;
            if (year <= 2027 && irsByYear[year]) return irsByYear[year].irs50IRA * mult;
            return floorMath((pub2027.irs50IRA * mult) * cumIrsFrom2027, stepSize);
          }
        } else if (baseVal === pubStart[key]) {
          if (year <= 2027 && irsByYear[year]) return irsByYear[year][key];
          return floorMath(pub2027[key] * cumIrsFrom2027, stepSize);
        }
      }
      return floorMath(baseVal * cumIrsFromStart, stepSize);
    }

    for (let i = 0; i < YEARS; i++) {
      const age = startAge + i;
      const year = startYear + i;
      const prorate = i === 0 ? (13 - currentMonth) / 12 : 1;

      // Determine whether year i uses real historical returns & CPI or sidebar base assumptions
      const inHistWindow = useHistorical && i >= shockStartIdx && i < shockStartIdx + windowYears;
      const hYear = inHistWindow ? (histStartYear + (i - shockStartIdx)) : null;
      const hRow = (hYear !== null && histMap[hYear]) ? histMap[hYear] : null;

      let yearInvRet = baseInvRet;
      let yearMbcRet = baseMbcRet;
      let yearRhaRet = baseRhaRet;
      let yearInfl = baseInfl;
      let histUsedYear = null;
      if (hRow) {
        yearInvRet = equityWeight * hRow.sp500 + bondWeight * hRow.bond;
        // Conservative cash-balance trust approximation (~35% equity / 65% Treasury) during historical years
        yearMbcRet = 0.35 * hRow.sp500 + 0.65 * hRow.bond;
        // RHA VEBA Target Date -5yr approximation (~55% equity / 45% Treasury) during historical years
        yearRhaRet = 0.55 * hRow.sp500 + 0.45 * hRow.bond;
        yearInfl = hRow.cpi;
        histUsedYear = hRow.year;
        histYearsApplied++;
      }

      // Aviation shock flags for year i
      const isFurloughYr = aviationShock === 'furlough2' && i >= avStartIdx && i < avStartIdx + furloughYears;
      const isStagnateYr = aviationShock === 'stagnate5' && i >= avStartIdx && i < avStartIdx + stagnateYears;
      const isBankruptcyCutYr = aviationShock === 'bankruptcy' && i >= avStartIdx;
      const isBankruptcyFreezeYr = aviationShock === 'bankruptcy' && i >= avStartIdx && i < avStartIdx + bankruptcyFreezeYrs;
      const isBankruptcyWindowYr = aviationShock === 'bankruptcy' && i >= avStartIdx && i < avStartIdx + Math.max(1, bankruptcyFreezeYrs);
      const isMedicalLtdYr = aviationShock === 'medical' && age >= medStartAge && age < medEndAge;
      const isMedicalRetiredYr = aviationShock === 'medical' && !hasMedReturn && age >= 65;
      const zeroIncomeYr = isFurloughYr || isMedicalRetiredYr;
      const isMilLeaveYr = milActive && year >= milStart && year <= milEnd && year >= yearHired
        && !isFurloughYr && !isMedicalLtdYr && !isMedicalRetiredYr;
      if ((isStagnateYr || isBankruptcyFreezeYr) && isColaActiveYear(year, latestContractYear, colaCycle)) {
        pausedColaYears++;
      }

      const furloughLost = (aviationShock === 'furlough2' && i >= avStartIdx)
        ? Math.min(furloughYears, i - avStartIdx + 1)
        : 0;
      const effLongevity = Math.max(1, (year - yearHired + 1) - furloughLost);
      const activeSeat = resolveSeatForYear(year, effectiveMilestones, inputs.seatOverrides);

      // 1. Income (active flying vs. Military Leave vs. Bankruptcy pay cut vs. UPA23 § 24-H LTD)
      const prevRate = lookupEffectiveRate(psIdx, year, activeSeat, effLongevity - 1, pct764);
      const currRate = lookupEffectiveRate(psIdx, year, activeSeat, effLongevity, pct764);
      const fullYearBlendedBase = ((hireMonth - 1) / 12) * prevRate + ((13 - hireMonth) / 12) * currRate;
      let blendedBase;
      if (i === 0) {
        const prevFrac = Math.max(0, hireMonth - currentMonth) / (13 - currentMonth);
        blendedBase = prevFrac * prevRate + (1 - prevFrac) * currRate;
      } else {
        blendedBase = fullYearBlendedBase;
      }
      const colaYears = Math.max(0, getColaYears(year, latestContractYear, colaCycle) - pausedColaYears);
      const cutMult = isBankruptcyCutYr ? (1 - bankruptcyCutPct) : 1;
      const activePayRate = blendedBase * Math.pow(1 + cola, colaYears) * cutMult;

      let seat = formatDisplaySeat(activeSeat, pct764);
      const yearHours = resolveSeatHours(activeSeat, hours, psIdx);
      let payRate = zeroIncomeYr ? 0 : activePayRate;
      let monthlyPay = (zeroIncomeYr || isMilLeaveYr) ? 0 : payRate * yearHours;
      const yrProfitSharing = isBankruptcyFreezeYr ? 0 : profitSharing;
      let annualPay = (zeroIncomeYr || isMilLeaveYr) ? 0 : (i === 0 ? monthlyPay * (13 - currentMonth) : monthlyPay * 12) * (1 + yrProfitSharing);
      if (isMedicalLtdYr) {
        // UPA 23.3 § 24-H-3 & § 24-H-3-a: Blended hourly rate, monthly LTD cap, and 2× Section 22-A-1-a DC rate
        // are all locked as determined on the Pilot's date of disability.
        if (ltdOnsetRate === null) {
          ltdOnsetRate = activePayRate;
          ltdOnsetSeat = formatDisplaySeat(activeSeat, pct764);
          ltdOnsetBcRate = getYearBcRate(year);
          let post2027Ratio = 1;
          if (year > 2027) {
            const r27 = lookupEffectiveRate(psIdx, 2027, activeSeat, effLongevity, pct764);
            const rCur = lookupEffectiveRate(psIdx, year, activeSeat, effLongevity, pct764);
            if (r27 > 0 && rCur > 0) post2027Ratio = rCur / r27;
          }
          ltdOnsetCap = (root.PilotData && root.PilotData.getLtdMonthlyCap)
            ? root.PilotData.getLtdMonthlyCap(year, latestContractYear, cola, post2027Ratio, colaCycle)
            : (15975.14 * post2027Ratio * Math.pow(1 + cola, getColaYears(year, latestContractYear, colaCycle)));
        }
        seat = ltdOnsetSeat || activeSeat;
        payRate = ltdOnsetRate;
        // 42.75 hours (50% of 1,026 annual hours / 12) × onset blended rate, capped at onset-date monthly LTD max
        monthlyPay = Math.min(ltdOnsetRate * 42.75, ltdOnsetCap);
        annualPay = i === 0 ? monthlyPay * (13 - currentMonth) : monthlyPay * 12;
      } else if (ltdOnsetRate !== null && !isMedicalRetiredYr) {
        // Returned to active flying: clear disability lock
        ltdOnsetRate = null;
        ltdOnsetSeat = null;
        ltdOnsetCap = null;
        ltdOnsetBcRate = null;
      }
      const annualPayReal = i === 0 ? annualPay : annualPay / cumPayRealDisc;
      cumEarnings += annualPay;

      // 2. IRS Limits (using realized cumulative inflation factor)
      const limIRA = resolveStressIrs('irsIRA', limIRA_0, year, 500);
      const lim415c = resolveStressIrs('irs415c', lim415c_0, year, 500);
      const lim402g = resolveStressIrs('irs402g', lim402g_0, year, 500);
      const lim401a17 = resolveStressIrs('irs401a17', lim401a17_0, year, 5000);
      const lim50 = age >= 50 ? resolveStressIrs('irs50Catchup', lim50_0, year, 500) : 0;
      const lim6063 = (age >= 60 && age <= 63) ? resolveStressIrs('irs6063Add', lim6063_0, year, 500) : 0;
      const limIRA50 = age >= 50 ? resolveStressIrs('irs50IRA', limIRA50_0, year, 100) : 0;
      const limHSA = resolveHsaLimit(year, hsaScope, irsByYear, baseInfl, year > 2027 ? cumIrsFrom2027 : undefined);

      // 3. Start-of-year balances (with any manual overrides)
      const balOv = balanceOverrides[String(year)];
      if (balOv) {
        trad401k = applyBalanceOverride(trad401k, balOv.trad401k);
        roth401k = applyBalanceOverride(roth401k, balOv.roth401k);
        ira = applyBalanceOverride(ira, balOv.ira);
        hsa = applyBalanceOverride(hsa, balOv.hsa);
        brokerage = applyBalanceOverride(brokerage, balOv.brokerage);
        mbcbp = applyBalanceOverride(mbcbp, balOv.mbcbp);
        rha = applyBalanceOverride(rha, balOv.rha);
        hysa = applyBalanceOverride(hysa, balOv.hysa);
      }

      const reSnap = hasRealEstate ? snapshotRealEstate(reState) : ZERO_RE_SNAP;
      const reStep = hasRealEstate ? advanceRealEstateYear(reState, i === 0 ? (13 - currentMonth) : 12, yearInfl) : ZERO_RE_STEP;
      const rowDiscFactor = i === 0 ? 1 : cumRealDisc;
      const penSnap = hasPensions ? evalPensionsAtYear(pensionList, year, rowDiscFactor, i === 0 ? (13 - currentMonth) : 12) : ZERO_PENSION_ROW;

      const portfolioNW = ira + hsa + roth401k + trad401k + brokerage + mbcbp;
      const totalNW = portfolioNW + rha + hysa + reSnap.equity;
      const realNW = i === 0 ? totalNW : totalNW / cumRealDisc;
      const portfolioRealNW = i === 0 ? portfolioNW : portfolioNW / cumRealDisc;
      const reCashFlowMo = reSnap.monthlyCashFlow;
      const reCashFlowMoReal = i === 0 ? reCashFlowMo : reCashFlowMo / cumRealDisc;

      if (age <= targetAge) {
        if (realNW > peakRealNW) peakRealNW = realNW;
        if (peakRealNW > 0) {
          const dd = (realNW - peakRealNW) / peakRealNW;
          if (dd < maxRealDrawdown) maxRealDrawdown = dd;
        }
        if (yearInvRet < worstYearRet) {
          worstYearRet = yearInvRet;
          worstYearHist = histUsedYear;
        }
      }

      // 4. Contributions
      const contribOv = contribOverrides[String(year)];
      const eff402g = lim402g * prorate;
      const eff415c = lim415c * prorate;
      const eff401a17 = lim401a17 * prorate;
      const effCU = catchup50 ? (lim50 + lim6063) * prorate : 0;
      const effIRAMax = (limIRA + (catchup50 ? limIRA50 : 0)) * prorate;

      let cIRA = 0;
      let cHSA = 0;
      let cEmp401k = 0;
      let cCoTrad = 0;
      let cCoRoth = 0;
      let cMBCBP = 0;
      let cRHA = 0;
      let cBrokerage = 0;
      let milMakeupTrad = 0;
      let milMakeupRoth = 0;

      if (isMedicalLtdYr) {
        // UPA 23.3 § 24-H-3-a: Company contributes 2× Section 22-A-1-a PRAP DC rate (as determined on the Pilot's
        // date of disability: 34% in 2023-25, 36% in 2026+) of the annual LTD benefit into MBCBP; no active
        // employee 401(k)/IRA/brokerage payroll deferrals while on LTD.
        const onsetDc = ltdOnsetBcRate !== null ? ltdOnsetBcRate : getYearBcRate(year);
        cMBCBP = hasNumericOverride(contribOv, 'mbcbp')
          ? Math.max(0, Number(contribOv.mbcbp))
          : annualPay * (onsetDc * 2);
        if (hasNumericOverride(contribOv, 'hsa')) cHSA = Math.max(0, Number(contribOv.hsa));
        if (hasNumericOverride(contribOv, 'rha')) cRHA = Math.max(0, Number(contribOv.rha));
      } else if (isMilLeaveYr) {
        const yrBcRate = getYearBcRate(year);
        const milProrate = (i === 0 && milStart === startYear) ? prorate : 1;
        const deemedRate = (i === 0 && milStart < startYear)
          ? (fullYearBlendedBase * Math.pow(1 + cola, colaYears) * cutMult)
          : activePayRate;
        const deemedBasePay = deemedRate * yearHours * 12 * milProrate;
        const acc = computeMilLeaveAccrual(deemedBasePay, yrBcRate, lim401a17 * milProrate, lim415c * milProrate, spillCbpPct, spill415cToRha);
        pendingMilPrap += acc.prap;
        pendingMilMbcbp += acc.mbcbp;
        pendingMilRha += acc.rha;

        const periodDeemedPay = activePayRate * yearHours * (i === 0 ? (13 - currentMonth) : 12);
        if (hasNumericOverride(contribOv, 'ira')) {
          cIRA = Math.max(0, Number(contribOv.ira));
        } else if (iraMode === 'Max') {
          cIRA = effIRAMax;
        } else {
          cIRA = Math.min(periodDeemedPay * (Number(iraMode) || 0), effIRAMax);
        }
        cBrokerage = computeBrokerageContrib({
          mode: brokMode,
          pct: brokPct,
          fixedAmount: brokFixedAmount,
          annualIncrease: brokAnnualIncrease,
          annualPay: periodDeemedPay,
          year,
          startYear,
          prorate,
          contribOv
        });

        if (hasNumericOverride(contribOv, 'emp401k')) cEmp401k = Math.max(0, Number(contribOv.emp401k));
        if (hasNumericOverride(contribOv, 'hsa')) cHSA = Math.max(0, Number(contribOv.hsa));
        if (hasNumericOverride(contribOv, 'coTrad')) cCoTrad = Math.max(0, Number(contribOv.coTrad));
        if (hasNumericOverride(contribOv, 'coRoth')) cCoRoth = Math.max(0, Number(contribOv.coRoth));
        if (hasNumericOverride(contribOv, 'mbcbp')) cMBCBP = Math.max(0, Number(contribOv.mbcbp));
        if (hasNumericOverride(contribOv, 'rha')) cRHA = Math.max(0, Number(contribOv.rha));
      } else if (!zeroIncomeYr) {
        const yrBcRate = getYearBcRate(year);
        const empMax = Math.min(eff402g + effCU, annualPay);
        const eligPay = Math.min(annualPay, eff401a17);
        const eff415cCap = Math.min(eff415c, eligPay);

        if (isBankruptcyCutYr) {
          // During Bankruptcy Pay Cut years, personal employee savings drop to bankruptcyEmpPct (default 0%):
          // fills Employee 401(k) -> IRA -> HSA -> Brokerage if > 0%; Company DC still continues on reduced pay.
          const postCutBudget = annualPay * bankruptcyEmpPct;
          const autoEmp401k = Math.min(postCutBudget, empMax);
          const remAfter401k = Math.max(0, postCutBudget - autoEmp401k);
          const autoIRA = Math.min(remAfter401k, effIRAMax);
          const remAfterIRA = Math.max(0, remAfter401k - autoIRA);
          const maxHSA = computeHsaContrib({
            scope: hsaScope,
            mode: hsaMode,
            fixedAmount: hsaFixedAmount,
            limHsa: limHSA,
            catchup50,
            age,
            prorate,
            contribOv: null
          });
          const autoHSA = Math.min(remAfterIRA, maxHSA);
          const autoBrok = Math.max(0, remAfterIRA - autoHSA);

          cEmp401k = hasNumericOverride(contribOv, 'emp401k') ? Math.max(0, Number(contribOv.emp401k)) : autoEmp401k;
          cIRA = hasNumericOverride(contribOv, 'ira') ? Math.max(0, Number(contribOv.ira)) : autoIRA;
          cHSA = hasNumericOverride(contribOv, 'hsa') ? Math.max(0, Number(contribOv.hsa)) : autoHSA;
          cBrokerage = hasNumericOverride(contribOv, 'brokerage') ? Math.max(0, Number(contribOv.brokerage)) : autoBrok;
        } else {
          if (hasNumericOverride(contribOv, 'ira')) cIRA = Math.max(0, Number(contribOv.ira));
          else if (iraMode === 'Max') cIRA = effIRAMax;
          else cIRA = Math.min(annualPay * (Number(iraMode) || 0), effIRAMax);

          cHSA = computeHsaContrib({
            scope: hsaScope,
            mode: hsaMode,
            fixedAmount: hsaFixedAmount,
            limHsa: limHSA,
            catchup50,
            age,
            prorate,
            contribOv
          });

          if (hasNumericOverride(contribOv, 'emp401k')) cEmp401k = Math.max(0, Number(contribOv.emp401k));
          else if (emp401kMode === 'Super Saver') {
            cEmp401k = computeSuperSaver401k(empMax, effCU, eff415cCap, annualPay, afterTax401kAmount, prorate).total;
          } else if (emp401kMode === 'Max First') cEmp401k = empMax;
          else if (emp401kMode === 'Max') {
            const target = Math.max(Math.min(effCU, annualPay), eff415cCap + effCU - eligPay * yrBcRate);
            cEmp401k = Math.min(target, empMax);
          } else {
            cEmp401k = Math.min(annualPay * (Number(emp401kMode) || 0), empMax);
          }

          cBrokerage = computeBrokerageContrib({
            mode: brokMode,
            pct: brokPct,
            fixedAmount: brokFixedAmount,
            annualIncrease: brokAnnualIncrease,
            annualPay,
            year,
            startYear,
            prorate,
            contribOv
          });
        }

        const empNonCU = Math.max(0, cEmp401k - effCU);
        const rem415c = Math.max(0, eff415cCap - empNonCU);
        const co401kTotal = Math.min(eligPay * yrBcRate, rem415c);

        let indexedRothCap;
        if (coRothMode === 'always') {
          indexedRothCap = 999999999;
        } else if (coRothMode === 'never') {
          indexedRothCap = 0;
        } else if (rothBracketKey) {
          indexedRothCap = (year <= 2027 && irsByYear[year] && irsByYear[year].brackets)
            ? irsByYear[year].brackets[rothBracketKey]
            : pub2027.brackets[rothBracketKey] * cumIrsFrom2027;
        } else {
          indexedRothCap = rothCapBase * cumIrsFromStart;
        }
        const incomeForBracket = i === 0 ? (monthlyPay * 12 * (1 + yrProfitSharing)) : annualPay;
        const stressCoToRoth = coRothMode === 'always' || (coRothMode === 'under_cap' && incomeForBracket < indexedRothCap);
        if (stressCoToRoth) {
          cCoRoth = co401kTotal;
        } else {
          cCoTrad = co401kTotal;
        }
        if (hasNumericOverride(contribOv, 'coTrad')) cCoTrad = Math.max(0, Number(contribOv.coTrad));
        if (hasNumericOverride(contribOv, 'coRoth')) cCoRoth = Math.max(0, Number(contribOv.coRoth));

        const stressSpill = computeSpillSplit(annualPay, eligPay, yrBcRate, cCoTrad + cCoRoth, spillCbpPct, spill415cToRha);
        const stressRhaHourly = yearHours * 12 * prorate * rhaHourlyRate;
        cMBCBP = hasNumericOverride(contribOv, 'mbcbp')
          ? Math.max(0, Number(contribOv.mbcbp))
          : stressSpill.mbcbp;
        cRHA = hasNumericOverride(contribOv, 'rha')
          ? Math.max(0, Number(contribOv.rha))
          : (stressSpill.rha + stressRhaHourly);

        const stressVac = computeVacForfeit(vacForfeitEnabled, vacForfeitDays, vacForfeitCbpPct, payRate, prorate, rem415c - (cCoTrad + cCoRoth));
        if (stressVac.toPrap > 0) {
          if (stressCoToRoth) {
            if (!hasNumericOverride(contribOv, 'coRoth')) cCoRoth += stressVac.toPrap;
          } else {
            if (!hasNumericOverride(contribOv, 'coTrad')) cCoTrad += stressVac.toPrap;
          }
        }
        if (stressVac.toCbp > 0 && !hasNumericOverride(contribOv, 'mbcbp')) {
          cMBCBP += stressVac.toCbp;
        }

        if (milActive && year >= milReturnYear && (pendingMilPrap > 0 || pendingMilMbcbp > 0 || pendingMilRha > 0)) {
          const mkPrap = pendingMilPrap;
          const mkMbc = pendingMilMbcbp;
          const mkRha = pendingMilRha;
          pendingMilPrap = 0;
          pendingMilMbcbp = 0;
          pendingMilRha = 0;
          if (coRothMode === 'always' || (coRothMode === 'under_cap' && (incomeForBracket + mkPrap) < indexedRothCap)) {
            milMakeupRoth = mkPrap;
          } else {
            milMakeupTrad = mkPrap;
          }
          if (!hasNumericOverride(contribOv, 'coTrad')) cCoTrad += milMakeupTrad;
          if (!hasNumericOverride(contribOv, 'coRoth')) cCoRoth += milMakeupRoth;
          if (!hasNumericOverride(contribOv, 'mbcbp')) cMBCBP += mkMbc;
          if (!hasNumericOverride(contribOv, 'rha')) cRHA += mkRha;
        }
      }

      const spLim50Yr = resolveStressIrs('irs50Catchup', lim50_0, year, 500);
      const spLim6063Yr = resolveStressIrs('irs6063Add', lim6063_0, year, 500);
      const spRes = computeSpouse401k({
        enabled: spEnabled,
        i,
        year,
        startYear,
        currentMonth,
        birthYear: spBirthYear,
        retireYear: spRetireYear,
        retireMonth: spRetireMonth,
        allowAbove402g: spAllowAbove402g,
        mode: spMode,
        fixedAmount: spFixedAmount,
        annualIncrease: spAnnualIncrease,
        lim402g,
        lim415c,
        lim50: spLim50Yr,
        lim6063: spLim6063Yr,
        contribOv
      });
      const cReBrokerage = (reReinvestCashFlow && reStep.annualCashFlow > 0 && !hasNumericOverride(contribOv, 'brokerage'))
        ? reStep.annualCashFlow
        : 0;
      const cPensionBrokerage = (penSnap.reinvestAnnual > 0 && !hasNumericOverride(contribOv, 'brokerage'))
        ? penSnap.reinvestAnnual
        : 0;
      cBrokerage += cReBrokerage + cPensionBrokerage;
      const cSpouse401k = spRes.contrib;
      const cHYSA = computeHysaContrib({
        fixedAmount: hysaFixedAmount,
        annualIncrease: hysaAnnualIncrease,
        year,
        startYear,
        prorate,
        paused: zeroIncomeYr || isMedicalLtdYr || isBankruptcyCutYr,
        contribOv
      });
      const cTotalSaved = cIRA + cHSA + cEmp401k + cCoTrad + cCoRoth + cMBCBP + cRHA + cBrokerage + cSpouse401k + cHYSA;

      const rowObj = {
        idx: i,
        age,
        year,
        discFactor: rowDiscFactor,
        seat,
        annualPay,
        annualPayReal,
        histYear: histUsedYear,
        inShock: !!hRow || isFurloughYr || isStagnateYr || isBankruptcyWindowYr || isMedicalLtdYr || isMedicalRetiredYr,
        shockFlags: {
          furlough: isFurloughYr,
          stagnate: isStagnateYr,
          bankruptcy: isBankruptcyCutYr,
          bankruptcyFreeze: isBankruptcyFreezeYr,
          bankruptcyCutPct: isBankruptcyCutYr ? bankruptcyCutPct : 0,
          medicalLtd: isMedicalLtdYr,
          medicalRetired: isMedicalRetiredYr,
          medicalOut: isMedicalLtdYr || isMedicalRetiredYr
        },
        mktRet: yearInvRet,
        mbcRet: yearMbcRet,
        rhaRet: yearRhaRet,
        cpi: yearInfl,
        contribTotal: cTotalSaved,
        contribHsa: cHSA,
        contribMbc: cMBCBP,
        contribRha: cRHA,
        contribSpouse: cSpouse401k,
        contribHysa: cHYSA,
        re: {
          value: reSnap.value,
          debt: reSnap.debt,
          equity: reSnap.equity,
          cashFlowMo: reCashFlowMo,
          cashFlowMoReal: reCashFlowMoReal
        },
        pension: penSnap,
        bal: {
          totalNW,
          realNW,
          portfolioNW,
          portfolioRealNW,
          rha,
          hysa,
          realEstate: reSnap.equity,
          ira,
          hsa,
          roth401k,
          trad401k,
          brokerage,
          mbcbp,
          cumSaved
        }
      };
      rows.push(rowObj);
      byAge[age] = rowObj;

      // 5. Advance balances & cumulative inflation factors
      const gInv = Math.pow(Math.max(0.01, 1 + yearInvRet), prorate);
      const gMbc = Math.pow(Math.max(0.01, 1 + yearMbcRet), prorate);
      const gRha = Math.pow(Math.max(0.01, 1 + yearRhaRet), prorate);
      const gHysa = Math.pow(Math.max(0.01, 1 + baseHysaRet), prorate);

      ira = Math.max(0, ira * gInv + cIRA);
      hsa = Math.max(0, hsa * gInv + cHSA);
      const spToRoth = spType === 'Roth' ? cSpouse401k : 0;
      const spToTrad = spType === 'Roth' ? 0 : cSpouse401k;
      if (empType === 'Roth') {
        roth401k = Math.max(0, roth401k * gInv + cEmp401k + cCoRoth + spToRoth);
        trad401k = Math.max(0, trad401k * gInv + cCoTrad + spToTrad);
      } else {
        const regCoTrad = Math.max(0, cCoTrad - (hasNumericOverride(contribOv, 'coTrad') ? 0 : milMakeupTrad));
        const regCoRoth = Math.max(0, cCoRoth - (hasNumericOverride(contribOv, 'coRoth') ? 0 : milMakeupRoth));
        const rothCU = Math.max(0, cEmp401k - eff402g, cEmp401k + regCoTrad + regCoRoth - eff415c);
        roth401k = Math.max(0, roth401k * gInv + cCoRoth + rothCU + spToRoth);
        trad401k = Math.max(0, trad401k * gInv + cCoTrad + cEmp401k - rothCU + spToTrad);
      }
      brokerage = Math.max(0, brokerage * gInv + cBrokerage);
      mbcbp = Math.max(0, mbcbp * gMbc + cMBCBP);
      rha = Math.max(0, rha * gRha + cRHA);
      hysa = Math.max(0, hysa * gHysa + cHYSA);
      cumSaved += cTotalSaved;

      const inflStep = Math.max(0.5, 1 + yearInfl);
      cumRealDisc *= Math.pow(inflStep, prorate);
      cumPayRealDisc *= inflStep;
      cumIrsFromStart *= inflStep;
      if (year >= 2027) cumIrsFrom2027 *= inflStep;
    }

    function interpAt(a) {
      if (a < startAge || (a === startAge && currentMonth >= birthMonth)) return null;
      const r0 = byAge[a];
      const r1 = byAge[a + 1];
      if (!r0 || !r1) return null;
      const frac = a === startAge
        ? (birthMonth - currentMonth) / (13 - currentMonth)
        : (birthMonth - 1) / 12;
      const nw = r0.bal.totalNW + frac * (r1.bal.totalNW - r0.bal.totalNW);
      const realNW = r0.bal.realNW + frac * (r1.bal.realNW - r0.bal.realNW);
      const portNW = r0.bal.portfolioNW + frac * (r1.bal.portfolioNW - r0.bal.portfolioNW);
      const portRealNW = r0.bal.portfolioRealNW + frac * (r1.bal.portfolioRealNW - r0.bal.portfolioRealNW);
      const reMo = r0.re.cashFlowMo + frac * (r1.re.cashFlowMo - r0.re.cashFlowMo);
      const reRealMo = r0.re.cashFlowMoReal + frac * (r1.re.cashFlowMoReal - r0.re.cashFlowMoReal);
      let pensionMo = 0;
      let pensionRealMo = 0;
      if (hasPensions) {
        const msDisc = (r0.discFactor > 0 && r1.discFactor > 0)
          ? r0.discFactor * Math.pow(r1.discFactor / r0.discFactor, frac)
          : Math.pow(1 + baseInfl, Math.max(0, (birthYear + a - startYear) + (birthMonth - currentMonth) / 12));
        const pEval = evalPensionsAtYear(pensionList, birthYear + a, msDisc, 12);
        pensionMo = pEval.mo;
        pensionRealMo = pEval.moReal;
      }
      return {
        nw, realNW, portfolioNW: portNW, portfolioRealNW: portRealNW,
        reMo, reRealMo, pensionMo, pensionRealMo,
        realMo: (portRealNW / 12) * swr + reRealMo + pensionRealMo,
        mo: (portNW * swr) / 12 + reMo + pensionMo
      };
    }

    const atTarget = interpAt(targetAge);
    const at60 = interpAt(60);
    const at65 = interpAt(65);
    let shockStartRow = rows[Math.min(rows.length - 1, shockStartIdx)];
    let shockEndRow = rows[Math.min(rows.length - 1, Math.max(shockStartIdx, shockStartIdx + Math.max(1, histYearsApplied) - 1))];
    if (!useHistorical) {
      const shockRows = rows.filter(r => r.inShock && r.age <= targetAge);
      if (shockRows.length) {
        shockStartRow = shockRows[0];
        shockEndRow = shockRows[shockRows.length - 1];
      }
    }

    return {
      rows,
      byAge,
      targetAge,
      atTarget,
      at60,
      at65,
      shockStartIdx,
      shockStartAge: shockStartRow ? shockStartRow.age : startAge,
      shockEndAge: shockEndRow ? shockEndRow.age : startAge,
      histYearsApplied,
      worstYearRet: Number.isFinite(worstYearRet) ? worstYearRet : baseInvRet,
      worstYearHist,
      maxRealDrawdown,
      meta: {
        startYear,
        startAge,
        birthMonth,
        swr,
        equityWeight,
        aviationShock,
        furloughYears,
        stagnateYears,
        bankruptcyCutPct,
        bankruptcyFreezeYrs,
        bankruptcyYear,
        bankruptcyEmpPct,
        shockCustomAge: hasCustomShockAge ? rawCustomAge : null,
        medStartAge,
        medEndAge: hasMedReturn ? medEndAge : null,
        timing,
        useHistorical,
        histStartYear,
        windowYears
      }
    };
  }

  function percentile(sortedNums, p) {
    if (!sortedNums.length) return 0;
    const idx = (sortedNums.length - 1) * p;
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    if (lo === hi) return sortedNums[lo];
    return sortedNums[lo] + (sortedNums[hi] - sortedNums[lo]) * (idx - lo);
  }

  function runHistoricalBacktest(rawInputs, rawPayscales, opts, prebuiltPsIdx) {
    const o = opts || {};
    const psRaw = (rawPayscales && rawPayscales.length) ? rawPayscales : (root.PilotData ? root.PilotData.DEFAULT_PAYSCALES : []);
    const psIdx = prebuiltPsIdx || buildPayScaleIndex(psRaw);
    const baseModel = runModel(rawInputs, psRaw, psIdx);
    const m = baseModel.meta;
    const targetAge = Math.max(m.startAge + 1, Math.min(67, Math.round(Number(o.targetAge) || 65)));
    const equityWeight = Number.isFinite(Number(o.equityWeight)) ? Number(o.equityWeight) : 1.0;
    const aviationShock = o.aviationShock || 'none';
    const yearsNeeded = Math.max(1, targetAge - m.startAge + 1);

    const { arr: histArr } = getHistoricalMap();
    const minHistYear = histArr.length ? histArr[0][0] : 1928;
    const maxHistYear = histArr.length ? histArr[histArr.length - 1][0] : 2025;
    const lastFullStart = Math.max(minHistYear, maxHistYear - yearsNeeded + 1);

    const cohorts = [];
    const maxPlotAge = Math.min(67, Math.max(targetAge, m.startAge + 1));
    const perAgeReal = {};
    for (let a = m.startAge; a <= maxPlotAge; a++) perAgeReal[a] = [];

    for (let hy = minHistYear; hy <= lastFullStart; hy++) {
      const sim = runStressScenario(rawInputs, psRaw, {
        useHistorical: true,
        startHistYear: hy,
        windowYears: maxHistYear - hy + 1,
        shockStartIdx: 0,
        targetAge,
        equityWeight,
        aviationShock,
        furloughYears: o.furloughYears,
        stagnateYears: o.stagnateYears,
        bankruptcyCutPct: o.bankruptcyCutPct,
        bankruptcyFreezeYrs: o.bankruptcyFreezeYrs,
        bankruptcyYear: o.bankruptcyYear,
        bankruptcyEmpPct: o.bankruptcyEmpPct,
        shockCustomAge: o.shockCustomAge,
        medStartAge: o.medStartAge,
        medEndAge: o.medEndAge
      }, psIdx);
      if (sim.atTarget) {
        cohorts.push({
          startHistYear: hy,
          endHistYear: Math.min(maxHistYear, hy + yearsNeeded - 1),
          realNW: sim.atTarget.realNW,
          realMo: sim.atTarget.realMo,
          nw: sim.atTarget.nw,
          maxRealDrawdown: sim.maxRealDrawdown
        });
        for (let a = m.startAge; a <= maxPlotAge; a++) {
          if (sim.byAge[a]) perAgeReal[a].push(sim.byAge[a].bal.realNW);
        }
      }
    }

    cohorts.sort((a, b) => a.realNW - b.realNW);
    const realNWs = cohorts.map(c => c.realNW);
    const realMos = cohorts.map(c => c.realMo);
    const baseAtTarget = getMetricsAtAge(baseModel, targetAge, 'base');

    const envelope = [];
    for (let a = m.startAge; a <= maxPlotAge; a++) {
      const vals = (perAgeReal[a] || []).slice().sort((x, y) => x - y);
      if (vals.length) {
        envelope.push({
          age: a,
          p10: percentile(vals, 0.10),
          p50: percentile(vals, 0.50),
          p90: percentile(vals, 0.90),
          min: vals[0],
          max: vals[vals.length - 1]
        });
      }
    }

    const baseMeetCount = baseAtTarget
      ? cohorts.filter(c => c.realNW >= baseAtTarget.realNW).length
      : 0;

    return {
      targetAge,
      equityWeight,
      aviationShock,
      cohortCount: cohorts.length,
      minHistYear,
      lastFullStart,
      baseAtTarget,
      worst: cohorts[0] || null,
      best: cohorts.length ? cohorts[cohorts.length - 1] : null,
      p10RealNW: percentile(realNWs, 0.10),
      p50RealNW: percentile(realNWs, 0.50),
      p90RealNW: percentile(realNWs, 0.90),
      p10RealMo: percentile(realMos, 0.10),
      p50RealMo: percentile(realMos, 0.50),
      p90RealMo: percentile(realMos, 0.90),
      pctBeatBase: cohorts.length ? baseMeetCount / cohorts.length : 0,
      envelope,
      cohorts
    };
  }

  function runStressSuite(rawInputs, rawPayscales, opts) {
    const o = opts || {};
    const psRaw = (rawPayscales && rawPayscales.length) ? rawPayscales : (root.PilotData ? root.PilotData.DEFAULT_PAYSCALES : []);
    const psIdx = buildPayScaleIndex(psRaw);
    const baseModel = runModel(rawInputs, psRaw, psIdx);
    const targetAge = Math.max(baseModel.meta.startAge + 1, Math.min(67, Math.round(Number(o.targetAge) || 65)));
    const equityWeight = Number.isFinite(Number(o.equityWeight)) ? Number(o.equityWeight) : 1.0;
    const timing = o.timing || 'pre_retire';
    const aviationShockRaw = o.aviationShock || 'none';
    const aviationShock = aviationShockRaw === 'medical60' ? 'medical' : aviationShockRaw;
    const furloughYears = Number.isFinite(Number(o.furloughYears)) && Number(o.furloughYears) > 0
      ? Math.min(30, Math.max(1, Math.round(Number(o.furloughYears))))
      : 2;
    const stagnateYears = Number.isFinite(Number(o.stagnateYears)) && Number(o.stagnateYears) > 0
      ? Math.min(30, Math.max(1, Math.round(Number(o.stagnateYears))))
      : 5;
    const bankruptcyCutPct = Number.isFinite(Number(o.bankruptcyCutPct)) && Number(o.bankruptcyCutPct) > 0
      ? Math.min(0.80, Math.max(0.01, Number(o.bankruptcyCutPct)))
      : 0.35;
    const bankruptcyFreezeYrs = (o.bankruptcyFreezeYrs !== undefined && o.bankruptcyFreezeYrs !== null && o.bankruptcyFreezeYrs !== '' && Number.isFinite(Number(o.bankruptcyFreezeYrs)))
      ? Math.min(20, Math.max(0, Math.round(Number(o.bankruptcyFreezeYrs))))
      : 3;
    const bankruptcyYear = (o.bankruptcyYear !== undefined && o.bankruptcyYear !== null && o.bankruptcyYear !== '' && Number.isFinite(Number(o.bankruptcyYear)))
      ? Math.max(baseModel.meta.startYear, Math.min(baseModel.meta.startYear + 49, Math.round(Number(o.bankruptcyYear))))
      : (baseModel.meta.startYear + 5);
    const bankruptcyEmpPct = (o.bankruptcyEmpPct !== undefined && o.bankruptcyEmpPct !== null && o.bankruptcyEmpPct !== '' && Number.isFinite(Number(o.bankruptcyEmpPct)))
      ? Math.min(1, Math.max(0, Number(o.bankruptcyEmpPct)))
      : 0;
    const shockCustomAge = (o.shockCustomAge !== undefined && o.shockCustomAge !== null && o.shockCustomAge !== '')
      ? Math.round(Number(o.shockCustomAge))
      : null;
    const medStartAge = Number.isFinite(Number(o.medStartAge))
      ? Math.max(baseModel.meta.startAge, Math.min(64, Math.round(Number(o.medStartAge))))
      : Math.max(baseModel.meta.startAge, 60);
    const rawMedEnd = (o.medEndAge !== undefined && o.medEndAge !== null && o.medEndAge !== '')
      ? Math.round(Number(o.medEndAge))
      : null;
    const medEndAge = (rawMedEnd !== null && Number.isFinite(rawMedEnd) && rawMedEnd > medStartAge && rawMedEnd < 65)
      ? rawMedEnd
      : null;
    const customStartYear = Math.max(1928, Math.min(2023, Math.round(Number(o.customStartYear) || 1985)));
    const scenarios = (root.PilotData && root.PilotData.STRESS_SCENARIOS) || [];
    const activeId = o.scenarioId || (scenarios[0] ? scenarios[0].id : 'linear_only');

    const baseAtTarget = getMetricsAtAge(baseModel, targetAge, 'base');
    const baseAt60 = getMetricsAtAge(baseModel, 60, 'base');
    const baseAt65 = getMetricsAtAge(baseModel, 65, 'base');

    const comparisons = scenarios.map(sc => {
      const isCustom = sc.id === 'custom_cohort';
      const isLinear = sc.useHistorical === false;
      const careerSpan = aviationShock === 'furlough2'
        ? furloughYears
        : (aviationShock === 'stagnate5'
          ? stagnateYears
          : (aviationShock === 'bankruptcy' ? Math.max(1, bankruptcyFreezeYrs) : 5));
      const sim = runStressScenario(rawInputs, psRaw, {
        useHistorical: !isLinear,
        startHistYear: isCustom ? customStartYear : sc.startHistYear,
        windowYears: isLinear ? careerSpan : (isCustom ? (2025 - customStartYear + 1) : sc.windowYears),
        timing: isCustom ? 'start' : timing,
        targetAge,
        equityWeight,
        aviationShock,
        furloughYears,
        stagnateYears,
        bankruptcyCutPct,
        bankruptcyFreezeYrs,
        bankruptcyYear,
        bankruptcyEmpPct,
        shockCustomAge,
        medStartAge,
        medEndAge
      }, psIdx);
      const diffPct = (baseAtTarget && baseAtTarget.realNW > 0 && sim.atTarget)
        ? (sim.atTarget.realNW - baseAtTarget.realNW) / baseAtTarget.realNW
        : 0;
      return {
        scenario: sc,
        label: isCustom ? `Cohort Starting ${customStartYear}` : sc.label,
        sim,
        diffPct
      };
    });

    const selectedEntry = comparisons.find(c => c.scenario.id === activeId) || comparisons[0];
    const backtest = runHistoricalBacktest(rawInputs, psRaw, {
      targetAge,
      equityWeight,
      aviationShock,
      furloughYears,
      stagnateYears,
      bankruptcyCutPct,
      bankruptcyFreezeYrs,
      bankruptcyYear,
      bankruptcyEmpPct,
      shockCustomAge,
      medStartAge,
      medEndAge
    }, psIdx);

    return {
      baseModel,
      baseAtTarget,
      baseAt60,
      baseAt65,
      targetAge,
      equityWeight,
      timing,
      aviationShock,
      furloughYears,
      stagnateYears,
      bankruptcyCutPct,
      bankruptcyFreezeYrs,
      bankruptcyYear,
      bankruptcyEmpPct,
      shockCustomAge,
      medStartAge,
      medEndAge,
      customStartYear,
      activeId,
      selected: selectedEntry,
      comparisons,
      backtest
    };
  }

  /* ---- AGR / Mil-Leave Timing 3-Way Comparison Engine ---- */
  function buildAgrSeatMilestones(rawMilestones, startYear, highestSeat, shiftYears) {
    const SEAT_RANK = {
      'Narrowbody FO': 1, '757/767 FO': 2, 'Widebody FO': 3,
      'Narrowbody CA': 4, '757/767 CA': 5, 'Widebody CA': 6
    };
    const normSeat = (root.PilotData && root.PilotData.normalizeSeatName)
      ? root.PilotData.normalizeSeatName
      : (s => s);
    const targetRank = SEAT_RANK[highestSeat] || 6;
    const baseList = (Array.isArray(rawMilestones) && rawMilestones.length)
      ? rawMilestones.filter(m => m && m.seat).map(m => ({ year: Math.round(Number(m.year) || startYear), seat: normSeat(m.seat) }))
      : [
          { year: startYear, seat: 'Narrowbody FO' },
          { year: startYear + 6, seat: 'Widebody FO' },
          { year: startYear + 12, seat: 'Narrowbody CA' },
          { year: startYear + 25, seat: 'Widebody CA' }
        ];
    baseList.sort((a, b) => a.year - b.year);

    // Cap any seat above highestSeat down to highestSeat
    const mapped = baseList.map(m => {
      const r = SEAT_RANK[m.seat] || 1;
      return { year: m.year, seat: r > targetRank ? highestSeat : m.seat };
    });

    // Ensure the career actually reaches highestSeat if sidebar topped out lower
    const maxFoundRank = mapped.reduce((mx, m) => Math.max(mx, SEAT_RANK[m.seat] || 1), 0);
    if (maxFoundRank < targetRank) {
      if (highestSeat === 'Widebody CA') {
        const lastCaIdx = mapped.findIndex(m => (SEAT_RANK[m.seat] || 1) >= 4);
        if (lastCaIdx >= 0) mapped[lastCaIdx].seat = 'Widebody CA';
        else mapped.push({ year: startYear + 25, seat: 'Widebody CA' });
      } else if (highestSeat === 'Narrowbody CA') {
        mapped.push({ year: startYear + 10, seat: 'Narrowbody CA' });
      } else if (highestSeat === 'Widebody FO') {
        mapped.push({ year: startYear + 5, seat: 'Widebody FO' });
      }
    }

    // Deduplicate consecutive identical seats
    const dedup = [];
    for (const m of mapped) {
      if (!dedup.length || dedup[dedup.length - 1].seat !== m.seat) {
        dedup.push({ year: m.year, seat: m.seat });
      }
    }

    // Shift future milestones for Path B (delayed airline hire by +X years)
    const shift = Math.max(0, Number(shiftYears) || 0);
    const finalList = shift > 0
      ? dedup.map((m, idx) => ({
          year: (idx === 0 || m.year <= startYear)
            ? (startYear + Math.floor(shift))
            : Math.round(m.year + shift),
          seat: m.seat
        }))
      : dedup;

    const topMs = finalList.find(m => m.seat === highestSeat) || finalList[finalList.length - 1];
    return {
      milestones: finalList,
      topUpgradeYear: topMs ? topMs.year : null
    };
  }

  function runAgrTimingSuite(rawInputs, rawPayscales, agrOpts) {
    const inputs = Object.assign({}, root.PilotData ? root.PilotData.DEFAULT_INPUTS : {}, rawInputs);
    const payscales = (rawPayscales && rawPayscales.length)
      ? rawPayscales
      : (root.PilotData ? root.PilotData.DEFAULT_PAYSCALES : []);
    const psIdx = buildPayScaleIndex(payscales);
    const defaults = (root.PilotData && root.PilotData.AGR_TIMING_DEFAULTS) || {};
    const o = Object.assign({}, defaults, agrOpts || {});

    const startYear = Math.round(Number(inputs.currentYear) || 2027);
    const currentMonth = Math.min(12, Math.max(1, Math.round(Number(inputs.currentMonth) || 1)));
    const birthYear = Math.round(Number(inputs.birthYear) || 1996);
    const birthMonth = Math.min(12, Math.max(1, Math.round(Number(inputs.birthMonth) || 5)));
    const startAge = startYear - birthYear;
    const infl = Math.max(-0.5, Number(inputs.inflationRate) || 0);
    const swr = Math.max(0.005, Number(inputs.withdrawalRate) || 0.04);
    const targetAge = Math.max(startAge + 1, Math.min(67, Math.round(Number(o.targetAge) || 65)));

    // Step 2: Three Guard military clocks (TAFMS, Pay YOS [PEBD], 10 U.S.C. § 1405 Multiplier YOS)
    const currentTAFMS = Math.min(20, Math.max(0, Number.isFinite(Number(o.currentTAFMS)) ? Number(o.currentTAFMS) : 13.0));
    const agrYears = Math.max(0, +(20.0 - currentTAFMS).toFixed(4));
    const rankOrder = { 'O-3': 3, 'O-4': 4, 'O-5': 5, 'O-6': 6 };
    const rank = (o.rank === 'O-3' || o.rank === 'O-5') ? o.rank : 'O-4';
    const rawRetRank = (o.retireRank === 'O-3' || o.retireRank === 'O-4' || o.retireRank === 'O-5' || o.retireRank === 'O-6')
      ? o.retireRank
      : rank;
    const retireRank = (rankOrder[rawRetRank] || 4) >= (rankOrder[rank] || 4) ? rawRetRank : rank;
    const promoted = retireRank !== rank;
    const promoT = promoted ? (agrYears >= 3 ? (agrYears - 3) : (agrYears * 0.4)) : agrYears + 1;
    const currentPayYOS = Math.min(40, Math.max(0, Number.isFinite(Number(o.payYOS)) ? Number(o.payYOS) : 15));
    const retirePayYOS = +(currentPayYOS + agrYears).toFixed(2);
    const activePoints = currentTAFMS * 365;
    const rawPts = Number(o.totalPoints);
    const currentTotalPoints = Number.isFinite(rawPts) && rawPts >= 0 ? rawPts : Math.round(activePoints);
    const inactivePoints = Math.max(0, currentTotalPoints - activePoints);
    const multiplierYOS = 20.0 + (inactivePoints / 360);
    const milSystem = o.milSystem === 'brs' ? 'brs' : 'legacy';
    const multRate = milSystem === 'brs' ? 0.020 : 0.025;
    const finalMultiplier = multRate * multiplierYOS;
    const dodMatchRate = milSystem === 'brs' ? 0.05 : 0;
    const reinvestPct = Math.min(100, Math.max(0, Number.isFinite(Number(o.reinvestPct)) ? Number(o.reinvestPct) : 0));
    const highestSeat = (o.highestSeat === 'Widebody FO' || o.highestSeat === 'Narrowbody CA') ? o.highestSeat : 'Widebody CA';
    const pathCMode = o.pathCMode === 'dsg' ? 'dsg' : 'separate';
    const rawRra = Number(o.reserveRetireAge);
    const reserveRetireAge = Number.isFinite(rawRra) ? Math.min(60, Math.max(50, Math.round(rawRra * 4) / 4)) : 60;
    const pathCAlready20Yos = currentPayYOS >= 20;
    const pathCReserveEligible = pathCAlready20Yos || pathCMode === 'dsg';
    const dsgYearsNeeded = pathCAlready20Yos ? 0 : Math.max(0, 20 - currentPayYOS);
    const pathCPointsPending = pathCAlready20Yos && o.pathCPoints === '';
    const rawPathCPts = (o.pathCPoints !== undefined && o.pathCPoints !== null && o.pathCPoints !== '') ? Number(o.pathCPoints) : NaN;
    const pathCPoints = (pathCReserveEligible && !pathCPointsPending)
      ? (Number.isFinite(rawPathCPts) && rawPathCPts >= 0 ? rawPathCPts : currentTotalPoints)
      : 0;
    const pathCHasReservePension = pathCReserveEligible && !pathCPointsPending && pathCPoints > 0;
    const dsgPointsAdded = pathCHasReservePension ? Math.max(0, Math.round(pathCPoints - currentTotalPoints)) : 0;
    const pathCEquivYOS = pathCPoints / 360;
    const pathCMultiplier = multRate * pathCEquivYOS;

    // High-3 Average Monthly Basic Pay (36-month average ending at 20.0 TAFMS retirement; accounts for promotion to retireRank)
    const lookupDfas = (root.PilotData && root.PilotData.lookupDfasMonthlyPay)
      ? root.PilotData.lookupDfasMonthlyPay
      : (() => 10000);
    let sum36 = 0;
    for (let m = 0; m < 36; m++) {
      const t = agrYears - (m + 0.5) / 12;
      const yosM = Math.max(0, currentPayYOS + t);
      const yrM = startYear + (currentMonth - 1) / 12 + t;
      const rankM = (promoted && t >= promoT - 1e-9) ? retireRank : rank;
      sum36 += lookupDfas(rankM, yosM, yrM, infl);
    }
    const high3MonthlyAtRetireNom = sum36 / 36;
    const agrPensionMoAtRetireNom = high3MonthlyAtRetireNom * finalMultiplier;
    const agrPensionMoReal = agrPensionMoAtRetireNom / Math.pow(1 + infl, agrYears);
    const agrPensionAnnualReal = agrPensionMoReal * 12;

    // Path C Guard/Reserve Gray-Area Pension (10 U.S.C. § 12733 / § 12731(f)):
    // Retired Reserve High-3 uses pay scale in effect at draw age (longevity accrues in Gray Area through draw age)
    const pathCPayYosAtDraw = currentPayYOS + Math.max(0, reserveRetireAge - startAge);
    const pathCHigh3MoReal = pathCHasReservePension ? lookupDfas(retireRank, pathCPayYosAtDraw, startYear, infl) : 0;
    const pathCPensionMoReal = pathCHigh3MoReal * pathCMultiplier;
    const pathCPensionAnnualReal = pathCPensionMoReal * 12;

    // Seat milestones: read Section 5 Seat Progression (preserving company-tenure offsets relative to Day-1 hire at startYear),
    // then cap/promote to highestSeat for Paths A/C and shift +X years for Path B.
    const rawHireYear = Math.round(Number(inputs.yearHired) || startYear);
    const hireAlignDelta = startYear - rawHireYear;
    const defBuilder = root.PilotData && root.PilotData.buildDefaultSeatMilestones;
    const isUsingDefaultSchedule = defBuilder && Array.isArray(inputs.seatMilestones) && (() => {
      const defMs = defBuilder(rawHireYear, startYear);
      if (defMs.length !== inputs.seatMilestones.length) return false;
      return defMs.every((m, idx) => Math.round(Number(inputs.seatMilestones[idx].year)) === m.year && inputs.seatMilestones[idx].seat === m.seat);
    })();
    let alignedMilestones = null;
    if (isUsingDefaultSchedule) {
      alignedMilestones = defBuilder(startYear, startYear);
    } else if (Array.isArray(inputs.seatMilestones) && inputs.seatMilestones.length) {
      alignedMilestones = inputs.seatMilestones.map(m => ({
        year: Math.max(startYear, Math.round((Number(m.year) || startYear) + hireAlignDelta)),
        seat: m.seat
      }));
      alignedMilestones.sort((a, b) => a.year - b.year);
      if (alignedMilestones[0].year > startYear) {
        alignedMilestones.unshift({ year: startYear, seat: 'Narrowbody FO' });
      }
    }
    const acSeats = buildAgrSeatMilestones(alignedMilestones, startYear, highestSeat, 0);
    const bSeats = buildAgrSeatMilestones(alignedMilestones, startYear, highestSeat, agrYears);
    const baseHireYearAC = startYear;

    // Path C: Separate Now OR Drop to DSG/Retired Reserve -> Full-Time Airline Immediately
    const pathCInputs = Object.assign({}, inputs, {
      yearHired: baseHireYearAC,
      hireMonth: currentMonth,
      milLeaveEnabled: false,
      seatMilestones: acSeats.milestones,
      seatOverrides: {}
    });
    const modelC = runModel(pathCInputs, payscales, psIdx, pathCHasReservePension ? {
      mode: 'pathC',
      agrYears: 0,
      rank,
      retireRank,
      promoT: 99,
      payYOS: currentPayYOS,
      milSystem,
      agrPensionMoReal: pathCPensionMoReal,
      agrPensionStartAge: reserveRetireAge,
      reinvestPct,
      schedEmpByYear: null,
      targetAge
    } : null);

    // Step 4: Extract scheduled annual United employee personal savings by calendar year for Paths A & B parity
    const schedEmpByYear = {};
    for (const r of modelC.rows) {
      schedEmpByYear[r.year] = {
        emp401k: r.contrib.emp401k,
        ira: r.contrib.ira,
        brokerage: Math.max(0, r.contrib.brokerage - (r.contrib.reBrokerage || 0) - (r.contrib.pensionBrokerage || 0) - (r.agr ? r.agr.agrPenReinvest : 0)),
        coDcTotal: r.contrib.coTrad + r.contrib.coRoth + r.contrib.mbcbp + (r.contrib.rha || 0)
      };
    }

    // Path A: Airline Hire First (hireOffset=0) -> USERRA Mil Leave X yrs -> Finish 20 AGR -> Return w/ Banked Seniority
    const pathAInputs = Object.assign({}, inputs, {
      yearHired: baseHireYearAC,
      hireMonth: currentMonth,
      milLeaveEnabled: false,
      seatMilestones: acSeats.milestones,
      seatOverrides: {}
    });
    const modelA = runModel(pathAInputs, payscales, psIdx, {
      mode: 'pathA',
      agrYears,
      rank,
      retireRank,
      promoT,
      payYOS: currentPayYOS,
      milSystem,
      agrPensionMoReal,
      reinvestPct,
      schedEmpByYear,
      targetAge
    });

    // Path B: Finish 20 AGR First -> Airline Hire Later (hireOffset=X, Year 1 longevity & shifted upgrades)
    const totalMonthsShift = (currentMonth - 1) + Math.round(agrYears * 12);
    const pathBHireYear = startYear + Math.floor(totalMonthsShift / 12);
    const pathBHireMonth = (totalMonthsShift % 12) + 1;
    const pathBInputs = Object.assign({}, inputs, {
      yearHired: pathBHireYear,
      hireMonth: pathBHireMonth,
      milLeaveEnabled: false,
      seatMilestones: bSeats.milestones,
      seatOverrides: {}
    });
    const modelB = runModel(pathBInputs, payscales, psIdx, {
      mode: 'pathB',
      agrYears,
      rank,
      retireRank,
      promoT,
      payYOS: currentPayYOS,
      milSystem,
      agrPensionMoReal,
      reinvestPct,
      schedEmpByYear,
      targetAge
    });

    // Helper: compute exact target-age metrics & Combined Wealth series for each path
    function summarizePath(id, label, shortLabel, color, model, penAnnualReal, penStartAge, isReservePath, topUpgradeYear) {
      const m = model.meta;
      const atTarget = getMetricsAtAge(model, targetAge, 'base');
      const r0 = model.byAge[targetAge];
      const r1 = model.byAge[targetAge + 1];
      const frac = (r0 && r1)
        ? (targetAge === startAge ? (birthMonth - currentMonth) / (13 - currentMonth) : (birthMonth - 1) / 12)
        : 0;
      const targetDisc = (r0 && r1 && r0.discFactor > 0)
        ? r0.discFactor * Math.pow(r1.discFactor / r0.discFactor, frac)
        : Math.pow(1 + infl, Math.max(0, (birthYear + targetAge - startYear) + (birthMonth - currentMonth) / 12));

      // Cumulative career cash earnings through Target Age (Airline + Active Military + Pre-Target Military Pension)
      let airNom = 0, airReal = 0, milNom = 0, milReal = 0, penCashNom = 0, penCashReal = 0;
      for (const r of model.rows) {
        let w = 0;
        if (r.age < targetAge) w = 1;
        else if (r.age === targetAge) w = frac;
        else break;
        airNom += r.annualPay * w;
        airReal += r.annualPayReal * w;
        if (r.agr) {
          milNom += r.agr.milPayYr * w;
          milReal += r.agr.milPayYrReal * w;
          penCashNom += r.agr.agrPenYrNom * w;
          penCashReal += r.agr.agrPenYrReal * w;
        }
      }

      const hasPension = penAnnualReal > 0;
      const investableNom = atTarget ? atTarget.portfolioNW : 0;
      const investableReal = atTarget ? atTarget.portfolioRealNW : 0;
      const pensionActiveAtTarget = hasPension && (isReservePath
        ? (penStartAge <= targetAge + 1e-6)
        : (penStartAge <= targetAge + (birthMonth - currentMonth) / 12 + 1e-6));
      const agrPenAnnualRealAtTarget = pensionActiveAtTarget ? penAnnualReal : 0;
      const agrPenAnnualNomAtTarget = pensionActiveAtTarget ? (penAnnualReal * targetDisc) : 0;
      const deferredPenAnnualReal = (hasPension && !pensionActiveAtTarget) ? penAnnualReal : 0;
      const deferredPenAnnualNom = (hasPension && !pensionActiveAtTarget) ? (penAnnualReal * targetDisc) : 0;
      const penEquivReal = swr > 0 ? (agrPenAnnualRealAtTarget / swr) : 0;
      const penEquivNom = swr > 0 ? (agrPenAnnualNomAtTarget / swr) : 0;
      const combinedWealthReal = investableReal + penEquivReal;
      const combinedWealthNom = investableNom + penEquivNom;

      // Active monthly spend at Target Age (Investable SWR + Active Military Pension + any sidebar Rental/Other Pensions)
      const baseMoReal = atTarget ? atTarget.realMo : 0;
      const baseMoNom = atTarget ? atTarget.mo : 0;
      const combinedMoReal = baseMoReal + agrPenAnnualRealAtTarget / 12;
      const combinedMoNom = baseMoNom + agrPenAnnualNomAtTarget / 12;

      // Per-age Combined Wealth trajectory through Target Age (final point aligned to exact Target Age Birth Month)
      const series = model.rows
        .filter(r => r.age <= targetAge)
        .map(r => {
          if (r.age === targetAge && atTarget) {
            return {
              age: targetAge,
              year: r.year,
              seat: r.seat,
              investableReal,
              investableNom,
              penEquivReal,
              penEquivNom,
              combinedReal: combinedWealthReal,
              combinedNom: combinedWealthNom,
              onAgr: !!(r.agr && r.agr.agrFrac > 0),
              vested: !!pensionActiveAtTarget
            };
          }
          const vested = hasPension && r.agr && r.agr.agrPenActive;
          const pAnnReal = vested ? penAnnualReal : 0;
          const pAnnNom = vested ? (penAnnualReal * (r.discFactor || 1)) : 0;
          const pEqReal = swr > 0 ? (pAnnReal / swr) : 0;
          const pEqNom = swr > 0 ? (pAnnNom / swr) : 0;
          return {
            age: r.age,
            year: r.year,
            seat: r.seat,
            investableReal: r.bal.portfolioRealNW,
            investableNom: r.bal.portfolioNW,
            penEquivReal: pEqReal,
            penEquivNom: pEqNom,
            combinedReal: r.bal.portfolioRealNW + pEqReal,
            combinedNom: r.bal.portfolioNW + pEqNom,
            onAgr: !!(r.agr && r.agr.agrFrac > 0),
            vested: !!vested
          };
        });

      return {
        id,
        label,
        shortLabel,
        color,
        hasAgrPension: hasPension,
        isReservePension: !!(hasPension && isReservePath),
        pensionActiveAtTarget,
        pensionStartAge: hasPension ? penStartAge : null,
        topUpgradeYear,
        topUpgradeAge: topUpgradeYear ? (topUpgradeYear - birthYear) : null,
        userraMakeupTotal: m.milMakeupTotal || 0,
        dodTspMatchTotal: m.agrSummary ? m.agrSummary.cumDodMatch : 0,
        airlineDcMissedTotal: m.agrSummary ? m.agrSummary.cumAirlineDcMissed : 0,
        cashReal: {
          airline: airReal,
          military: milReal,
          pensionPreTarget: penCashReal,
          total: airReal + milReal + penCashReal
        },
        cashNom: {
          airline: airNom,
          military: milNom,
          pensionPreTarget: penCashNom,
          total: airNom + milNom + penCashNom
        },
        investableReal,
        investableNom,
        agrPenAnnualReal: agrPenAnnualRealAtTarget,
        agrPenAnnualNom: agrPenAnnualNomAtTarget,
        deferredPenAnnualReal,
        deferredPenAnnualNom,
        penEquivReal,
        penEquivNom,
        combinedWealthReal,
        combinedWealthNom,
        combinedMoReal,
        combinedMoNom,
        series,
        model
      };
    }

    const rraLbl = reserveRetireAge % 1 === 0 ? String(reserveRetireAge) : reserveRetireAge.toFixed(2).replace(/0$/, '');
    const pathCShort = pathCPointsPending
      ? 'Path C: Retired Res. (Enter pts)'
      : (pathCHasReservePension
        ? (pathCAlready20Yos ? `Path C: Retired Res. (Age ${rraLbl})` : `Path C: DSG → Res. (Age ${rraLbl})`)
        : 'Path C: Separate Now');
    const pathA = summarizePath('pathA', 'Path A — Airline Hire First → USERRA Mil Leave → 20 AGR → Return', 'Path A: Hire First + USERRA', '#10B981', modelA, agrPensionAnnualReal, startAge + agrYears, false, acSeats.topUpgradeYear);
    const pathB = summarizePath('pathB', 'Path B — Finish 20 AGR First → Airline Hire Later', 'Path B: Finish 20 AGR First', '#F59E0B', modelB, agrPensionAnnualReal, startAge + agrYears, false, bSeats.topUpgradeYear);
    const pathC = summarizePath('pathC', 'Path C — Leave AGR Now → Full-Time Airline Immediately', pathCShort, '#3B82F6', modelC, pathCPensionAnnualReal, reserveRetireAge, true, acSeats.topUpgradeYear);

    // Dollar deltas vs. Path B ("Finish 20 AGR First")
    for (const p of [pathA, pathB, pathC]) {
      p.deltaVsBReal = p.combinedWealthReal - pathB.combinedWealthReal;
      p.deltaVsBNom = p.combinedWealthNom - pathB.combinedWealthNom;
    }

    const agrRetireAgeExact = startAge + (currentMonth - 1) / 12 + agrYears;
    const agrRetireAge = Math.round(startAge + agrYears);
    const agrRetireYear = Math.round(startYear + agrYears);

    return {
      meta: {
        startYear,
        currentMonth,
        startAge,
        birthYear,
        birthMonth,
        targetAge,
        infl,
        swr,
        bcRate: modelC.meta.bcSteppedTo18 ? 0.18 : modelC.meta.bcRate,
        currentTAFMS,
        agrYears,
        exceedsUserra5Yr: agrYears > 5.0 + 1e-6,
        rank,
        retireRank,
        promoted,
        promoT,
        currentPayYOS,
        retirePayYOS,
        currentTotalPoints,
        activePoints,
        inactivePoints,
        multiplierYOS,
        milSystem,
        multRate,
        finalMultiplier,
        dodMatchRate,
        employerDcGapRate: Math.max(0, (modelC.meta.bcSteppedTo18 ? 0.18 : modelC.meta.bcRate) - dodMatchRate),
        reinvestPct,
        highestSeat,
        high3MonthlyAtRetireNom,
        agrPensionMoAtRetireNom,
        agrPensionMoReal,
        agrPensionAnnualReal,
        pathCMode,
        pathCAlready20Yos,
        pathCReserveEligible,
        pathCPointsPending,
        pathCHasReservePension,
        reserveRetireAge,
        dsgYearsNeeded,
        dsgPointsAdded,
        pathCPoints,
        pathCEquivYOS,
        pathCMultiplier,
        pathCPensionMoReal,
        pathCPensionAnnualReal,
        agrRetireAge,
        agrRetireAgeExact,
        agrRetireYear,
        acUpgradeAge: acSeats.topUpgradeYear ? (acSeats.topUpgradeYear - birthYear) : null,
        bUpgradeAge: bSeats.topUpgradeYear ? (bSeats.topUpgradeYear - birthYear) : null,
        acSeatPath: acSeats.milestones.map(m => `${m.year}: ${m.seat}`).join(' → '),
        bSeatPath: bSeats.milestones.map(m => `${m.year}: ${m.seat}`).join(' → ')
      },
      paths: [pathA, pathB, pathC],
      pathA,
      pathB,
      pathC
    };
  }

  root.PilotEngine = {
    runModel,
    computeMonthlyPI,
    computePensionBridgeMetrics,
    lookupPayScaleRate,
    resolveSeatForYear,
    getLatestContractYear,
    isColaActiveYear,
    getColaYears,
    floorMath,
    getMetricsAtAge,
    findEarliestGoalAge,
    solveRetirementGoal,
    runStressScenario,
    runHistoricalBacktest,
    runStressSuite,
    runAgrTimingSuite
  };
})(typeof window !== 'undefined' ? window : globalThis);
