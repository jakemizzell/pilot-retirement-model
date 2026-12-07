/* ==========================================================================
   Airline Pilot Earnings & Retirement Model v27.2 — Interactive UI Controller
   ========================================================================== */
(function () {
  'use strict';

  const APP_VERSION = '27.2';
  const STORAGE_KEY = 'pilot_retirement_model_v27_state';
  const THEME_KEY = 'pilot_retirement_model_theme';
  const CARD_STATE_KEY = 'pilot_retirement_model_card_states';
  const SIDEBAR_COLLAPSED_KEY = 'pilot_retirement_model_sidebar_collapsed';

  let state = {
    inputs: window.PilotData.getLiveDefaults(),
    payscales: window.PilotData.clonePayScales(),
    heroAge: 65,
    goalMonthly: 15000,
    goalAge: 60,
    chartMode: 'real',     // 'real' | 'nominal'
    showBands: true,
    activeTab: 'overview',
    activeLedger: 'balances',
    psYearFilter: 'all',   // 'all' | '2026' | '2027' | ...
    psRoleFilter: 'all',   // 'all' | 'FO' | 'CA'
    stressScenario: 'linear_only',
    stressTiming: 'pre_retire',
    stressAlloc: 1.0,
    stressAvShock: 'medical',
    stressFurloughYrs: 2,
    stressStagnateYrs: 5,
    stressBankruptcyYear: window.PilotData.getLiveDefaults().currentYear + 5,
    stressBankruptcyCut: 35,
    stressBankruptcyFreeze: 3,
    stressBankruptcyEmpPct: 0,
    stressShockStartAge: '',
    stressMedStartAge: 60,
    stressMedEndAge: '',
    stressTargetAge: 65,
    stressHistYear: 1985,
    stressShowBand: true,
    stressMode: 'historical', // 'historical' | 'agr'
    agrTAFMS: 15.0,
    agrRank: 'O-4',
    agrRetireRank: 'O-5',
    agrPayYOS: 15,
    agrPoints: 5475,
    agrPointsManual: false,
    agrMilSystem: 'legacy',
    agrReinvestPct: 0,
    agrHighestSeat: 'Widebody CA',
    agrPathCMode: 'separate',
    agrPathCPoints: null,
    agrPathCPointsManual: false,
    agrReserveAge: 60,
    agrDisplayMode: 'real'
  };

  let lastModel = null;
  let lastGoalResult = null;
  let lastStressSuite = null;
  let lastAgrSuite = null;
  let lastValidCurrentYear = state.inputs.currentYear;
  let lastValidYearHired = state.inputs.yearHired;

  /* ---- Formatting Helpers ---- */
  const $ = id => document.getElementById(id);

  function fmtDollar(n) {
    if (n === null || n === undefined || !Number.isFinite(n)) return '—';
    return '$' + Math.round(n).toLocaleString('en-US');
  }

  function fmtCompact(n) {
    if (n === null || n === undefined || !Number.isFinite(n)) return '—';
    const abs = Math.abs(n);
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
    if (abs >= 1e3) return '$' + Math.round(n / 1e3).toLocaleString('en-US') + 'k';
    return '$' + Math.round(n).toLocaleString('en-US');
  }

  function fmtPctLabel(v) {
    const pct = (Number(v) || 0) * 100;
    if (Math.abs(Math.round(pct) - pct) < 0.005) return `${Math.round(pct)}%`;
    if (Math.abs(Math.round(pct * 10) - pct * 10) < 0.05) return `${pct.toFixed(1)}%`;
    return `${pct.toFixed(2)}%`;
  }

  function fmtPct1(v) {
    if (v === null || v === undefined || !Number.isFinite(v)) return '—';
    return (v * 100).toFixed(1) + '%';
  }

  /* ---- Persistence ---- */
  function isLegacyUntouchedDateSnapshot(parsed) {
    if (!parsed || parsed.userModified || !parsed.inputs) return false;
    const i = parsed.inputs;
    return (
      Number(i.currentYear) === 2027 &&
      Number(i.currentMonth) === 1 &&
      Number(i.yearHired) === 2027 &&
      Number(i.hireMonth) === 2 &&
      Number(i.balIRA || 0) === 0 &&
      Number(i.balRoth401k || 0) === 0 &&
      Number(i.balTrad401k || 0) === 0 &&
      Number(i.balBrokerage || 0) === 0 &&
      Number(i.balMBCBP || 0) === 0 &&
      Number(i.balHYSA || 0) === 0
    );
  }

  const OLD_SPLIT_AIRCRAFT = new Set([
    '737', 'A320/A321', '757/767-300', '767-400', '777/787',
    'CRJ900', 'E190/195', 'A220', 'A330/A350', 'A380'
  ]);
  const OLD_SPLIT_EXACT_MATCH_AIRCRAFT = new Set(['737', '757/767-300', '767-400', '777/787']);
  const LEGACY_SHORT_BODY_MAP = {
    'NB FO': 'Narrowbody FO',
    'NB CA': 'Narrowbody CA',
    'WB FO': 'Widebody FO',
    'WB CA': 'Widebody CA',
    'Narrow Body FO': 'Narrowbody FO',
    'Narrow Body CA': 'Narrowbody CA',
    'Wide Body FO': 'Widebody FO',
    'Wide Body CA': 'Widebody CA'
  };

  function shouldExpandShortBodySeats(payscales, parsedMeta) {
    if (parsedMeta && Number(parsedMeta.seatNamingVersion) >= 3) return false;
    if (!Array.isArray(payscales) || !payscales.length) return false;
    const seats = new Set(payscales.map(r => r && r.seat));
    const hasLegacyBody = Object.keys(LEGACY_SHORT_BODY_MAP).some(k => seats.has(k));
    if (!hasLegacyBody) return false;
    const hasCurrent = seats.has('Narrowbody FO') || seats.has('Narrowbody CA') || seats.has('Widebody FO') || seats.has('Widebody CA');
    return !hasCurrent;
  }

  function isUnmodifiedLegacySplitPayScales(payscales) {
    if (!Array.isArray(payscales) || !payscales.length) return false;
    const normSeat = window.PilotData.normalizeSeatName || (s => s);
    let sawSplit = false;
    for (const r of payscales) {
      if (!r || !r.seat || !Array.isArray(r.rates)) return false;
      const y = Number(r.year);
      if (!Number.isFinite(y) || y > 2027) return false;
      const air = parseSeatRole(r.seat).aircraft;
      if (!OLD_SPLIT_AIRCRAFT.has(air)) return false;
      sawSplit = true;
    }
    if (!sawSplit) return false;
    // Verify user didn't hand-edit any core United rates before upgrading to clean 6-seat defaults
    const defMap = new Map((window.PilotData.DEFAULT_PAYSCALES || []).map(r => [`${r.year}|${r.seat}`, r.rates]));
    for (const r of payscales) {
      const air = parseSeatRole(r.seat).aircraft;
      if (!OLD_SPLIT_EXACT_MATCH_AIRCRAFT.has(air)) continue;
      const defRates = defMap.get(`${Number(r.year)}|${normSeat(r.seat)}`);
      if (!defRates || defRates.length !== r.rates.length) return false;
      for (let i = 0; i < defRates.length; i++) {
        if (Math.abs((Number(r.rates[i]) || 0) - defRates[i]) > 0.05) return false;
      }
    }
    return true;
  }

  function sortPayScales(payscales) {
    const defOrder = new Map((window.PilotData.AIRCRAFT_FAMILIES || []).map((a, idx) => [a, idx]));
    const firstSeenAir = new Map();
    for (const r of payscales) {
      if (!r || !r.seat) continue;
      const air = parseSeatRole(r.seat).aircraft;
      if (!firstSeenAir.has(air)) firstSeenAir.set(air, firstSeenAir.size);
    }
    const roleRank = seat => {
      const role = parseSeatRole(seat).role;
      return role === 'FO' ? 0 : (role === 'CA' ? 1 : 2);
    };
    const airRank = seat => {
      const air = parseSeatRole(seat).aircraft;
      if (defOrder.has(air)) return defOrder.get(air);
      return 1000 + (firstSeenAir.has(air) ? firstSeenAir.get(air) : 999);
    };
    return payscales.slice().sort((a, b) => {
      const dy = Number(a.year) - Number(b.year);
      if (dy !== 0) return dy;
      const dr = roleRank(a.seat) - roleRank(b.seat);
      if (dr !== 0) return dr;
      return airRank(a.seat) - airRank(b.seat);
    });
  }

  function migrateLegacyInputs(parsedInputs, liveDef, rawPayscales, parsedMeta) {
    const merged = Object.assign({}, liveDef, parsedInputs);
    const normSeat = window.PilotData.normalizeSeatName || (s => s);
    const willUpgradeSplit = isUnmodifiedLegacySplitPayScales(rawPayscales);
    const willExpandShortBody = shouldExpandShortBodySeats(rawPayscales, parsedMeta);
    const storedSeats = new Set(Array.isArray(rawPayscales) ? rawPayscales.map(r => r && r.seat) : []);
    const safeNormSeat = s => {
      if (willExpandShortBody && LEGACY_SHORT_BODY_MAP[s]) return LEGACY_SHORT_BODY_MAP[s];
      return (!willUpgradeSplit && storedSeats.has(s)) ? s : normSeat(s);
    };
    if (parsedInputs && parsedInputs.maxRothBracket && parsedInputs.coRothMode === undefined && parsedInputs.coRothCap === undefined) {
      const found = (window.PilotData.MFJ_TAX_BRACKETS || []).find(b => b.label === parsedInputs.maxRothBracket);
      const cap = found ? found.cap : 218250;
      if (cap <= 0) { merged.coRothMode = 'never'; merged.coRothCap = 0; }
      else if (cap >= 5e8) { merged.coRothMode = 'always'; merged.coRothCap = 999999999; }
      else { merged.coRothMode = 'under_cap'; merged.coRothCap = cap; }
    }
    if (parsedInputs && parsedInputs.brokerageMode === undefined) {
      if (Number(parsedInputs.brokeragePct) > 0) merged.brokerageMode = 'pct';
      else if (Number(parsedInputs.brokerageFixedAmount) > 0) merged.brokerageMode = 'fixed';
      else merged.brokerageMode = 'none';
    }
    if (Array.isArray(merged.seatMilestones)) {
      merged.seatMilestones = merged.seatMilestones.map(m =>
        m ? Object.assign({}, m, { seat: safeNormSeat(m.seat) }) : m
      );
    }
    if (!merged.seatOverrides || typeof merged.seatOverrides !== 'object') {
      merged.seatOverrides = {};
    } else {
      const nextOv = {};
      for (const yr of Object.keys(merged.seatOverrides)) {
        nextOv[yr] = safeNormSeat(merged.seatOverrides[yr]);
      }
      merged.seatOverrides = nextOv;
    }
    if (!merged.balanceOverrides || typeof merged.balanceOverrides !== 'object') merged.balanceOverrides = {};
    if (!merged.contribOverrides || typeof merged.contribOverrides !== 'object') merged.contribOverrides = {};
    if (!Array.isArray(merged.properties)) merged.properties = [];
    if (!Array.isArray(merged.pensions)) {
      merged.pensions = [];
    } else {
      const by = Math.round(Number(merged.birthYear) || 1996);
      merged.pensions = merged.pensions.filter(p => p && typeof p === 'object').map(p => {
        if (p.startAge === undefined && Number.isFinite(Number(p.startYear))) {
          return Object.assign({}, p, { startAge: Math.max(18, Math.min(100, Math.round(Number(p.startYear) - by))) });
        }
        return p;
      });
    }
    // Snap any legacy Profit Sharing % (e.g. 3% or 9%) to nearest 2% step (0%..10%)
    const psValid = (window.PilotData.PROFIT_SHARING_OPTIONS || []).map(o => o.value);
    if (psValid.length && !psValid.some(v => Math.abs(v - Number(merged.profitSharing)) < 1e-6)) {
      const snapped = Math.min(0.10, Math.max(0, Math.round((Number(merged.profitSharing) || 0) / 0.02) * 0.02));
      merged.profitSharing = Number(snapped.toFixed(2));
    }
    // One-time upgrade for pre-v27.1 saved states carrying untouched 2.0% default COLA -> 2.75%
    const savedVer = parsedMeta && (parsedMeta.appVersion || parsedMeta.version);
    if (!savedVer || String(savedVer) === '27.0') {
      if (Math.abs(Number(merged.cola) - 0.02) < 1e-6) {
        merged.cola = 0.0275;
      }
    }
    // Upgrade legacy Dec 2026 saved states that carried old 2027 IRS defaults before 2026 rules were added
    const irsMap = window.PilotData.IRS_LIMITS_BY_YEAR;
    if (
      irsMap && irsMap[2026] && irsMap[2027] &&
      Number(merged.currentYear) === 2026 &&
      Number(merged.irs401a17) === irsMap[2027].irs401a17 &&
      Number(merged.irs415c) === irsMap[2027].irs415c &&
      Number(merged.irs402g) === irsMap[2027].irs402g &&
      Number(merged.irs50Catchup) === irsMap[2027].irs50Catchup
    ) {
      merged.irs401a17 = irsMap[2026].irs401a17;
      merged.irs415c = irsMap[2026].irs415c;
      merged.irs402g = irsMap[2026].irs402g;
      merged.irs50Catchup = irsMap[2026].irs50Catchup;
      for (const bk of Object.keys(irsMap[2027].brackets)) {
        if (Number(merged.coRothCap) === irsMap[2027].brackets[bk]) {
          merged.coRothCap = irsMap[2026].brackets[bk];
          break;
        }
      }
    }
    return merged;
  }

  function upgradeStoredPayScales(payscales, parsedMeta) {
    if (!Array.isArray(payscales) || !payscales.length) return window.PilotData.clonePayScales();
    // Legacy 6-row generic table -> full 2023-2027 6-seat Narrowbody / 757/767 / Widebody table
    if (payscales.length === 6) {
      const seats = new Set(payscales.map(r => r && r.seat));
      if ((seats.has('NB FO') && seats.has('WB FO') && seats.has('WB CA'))
        || (seats.has('Narrow Body FO') && seats.has('Wide Body FO') && seats.has('Wide Body CA'))
        || (seats.has('Narrowbody FO') && seats.has('Widebody FO') && seats.has('Widebody CA'))) {
        return window.PilotData.clonePayScales();
      }
    }
    // Unmodified legacy fleet-split tables (2023-2027) -> clean 6-seat Narrowbody / 757/767 / Widebody defaults
    if (isUnmodifiedLegacySplitPayScales(payscales)) {
      return window.PilotData.clonePayScales();
    }
    // One-time upgrade of legacy NB/WB or Narrow Body/Wide Body -> Narrowbody / Widebody (preserves custom rates, extra years & added aircraft)
    if (shouldExpandShortBodySeats(payscales, parsedMeta)) {
      payscales = payscales.map(r => (r && LEGACY_SHORT_BODY_MAP[r.seat])
        ? Object.assign({}, r, { seat: LEGACY_SHORT_BODY_MAP[r.seat] })
        : r
      );
    }

    // Earlier 2026-2027-only table -> prepend default 2023-2025 UPA23 rows while keeping 2026+ intact
    const existingYrs = new Set(payscales.map(r => Number(r && r.year)));
    const knownSeats = new Set(window.PilotData.SEAT_LIST || []);
    const allKnown = payscales.every(r => r && knownSeats.has(r.seat));
    if (allKnown && existingYrs.has(2026) && existingYrs.has(2027) && !existingYrs.has(2023) && !existingYrs.has(2024) && !existingYrs.has(2025)) {
      const olderRows = window.PilotData.clonePayScales().filter(r => r.year >= 2023 && r.year <= 2025);
      payscales = olderRows.concat(payscales);
    }
    return sortPayScales(payscales);
  }

  function getStressSnapshot() {
    return {
      stressScenario: state.stressScenario,
      stressTiming: state.stressTiming,
      stressAlloc: state.stressAlloc,
      stressAvShock: state.stressAvShock,
      stressFurloughYrs: state.stressFurloughYrs,
      stressStagnateYrs: state.stressStagnateYrs,
      stressBankruptcyYear: state.stressBankruptcyYear,
      stressBankruptcyCut: state.stressBankruptcyCut,
      stressBankruptcyFreeze: state.stressBankruptcyFreeze,
      stressBankruptcyEmpPct: state.stressBankruptcyEmpPct,
      stressShockStartAge: state.stressShockStartAge,
      stressMedStartAge: state.stressMedStartAge,
      stressMedEndAge: state.stressMedEndAge,
      stressTargetAge: state.stressTargetAge,
      stressHistYear: state.stressHistYear,
      stressShowBand: state.stressShowBand,
      stressMode: state.stressMode,
      agrTAFMS: state.agrTAFMS,
      agrRank: state.agrRank,
      agrRetireRank: state.agrRetireRank,
      agrPayYOS: state.agrPayYOS,
      agrPoints: state.agrPoints,
      agrPointsManual: state.agrPointsManual,
      agrMilSystem: state.agrMilSystem,
      agrReinvestPct: state.agrReinvestPct,
      agrHighestSeat: state.agrHighestSeat,
      agrPathCMode: state.agrPathCMode,
      agrPathCPoints: state.agrPathCPoints,
      agrPathCPointsManual: state.agrPathCPointsManual,
      agrReserveAge: state.agrReserveAge,
      agrDisplayMode: state.agrDisplayMode
    };
  }

  function applyStressSnapshot(st) {
    if (!st || typeof st !== 'object') return;
    if (st.stressScenario) state.stressScenario = st.stressScenario;
    if (st.stressTiming) state.stressTiming = st.stressTiming;
    if (Number.isFinite(Number(st.stressAlloc))) state.stressAlloc = Number(st.stressAlloc);
    if (st.stressAvShock) state.stressAvShock = st.stressAvShock === 'medical60' ? 'medical' : st.stressAvShock;
    if (Number.isFinite(Number(st.stressFurloughYrs)) && Number(st.stressFurloughYrs) >= 1) state.stressFurloughYrs = Number(st.stressFurloughYrs);
    if (Number.isFinite(Number(st.stressStagnateYrs)) && Number(st.stressStagnateYrs) >= 1) state.stressStagnateYrs = Number(st.stressStagnateYrs);
    if (Number.isFinite(Number(st.stressBankruptcyYear)) && Number(st.stressBankruptcyYear) >= 2023) state.stressBankruptcyYear = Math.min(2090, Math.round(Number(st.stressBankruptcyYear)));
    if (Number.isFinite(Number(st.stressBankruptcyCut)) && Number(st.stressBankruptcyCut) >= 1) state.stressBankruptcyCut = Math.min(80, Number(st.stressBankruptcyCut));
    if (st.stressBankruptcyFreeze !== undefined && Number.isFinite(Number(st.stressBankruptcyFreeze)) && Number(st.stressBankruptcyFreeze) >= 0) state.stressBankruptcyFreeze = Math.min(20, Number(st.stressBankruptcyFreeze));
    if (st.stressBankruptcyEmpPct !== undefined && Number.isFinite(Number(st.stressBankruptcyEmpPct)) && Number(st.stressBankruptcyEmpPct) >= 0) state.stressBankruptcyEmpPct = Math.min(100, Number(st.stressBankruptcyEmpPct));
    if (st.stressShockStartAge !== undefined) state.stressShockStartAge = st.stressShockStartAge;
    if (Number.isFinite(Number(st.stressMedStartAge))) state.stressMedStartAge = Number(st.stressMedStartAge);
    if (st.stressMedEndAge !== undefined) state.stressMedEndAge = st.stressMedEndAge;
    if (Number.isFinite(Number(st.stressTargetAge))) state.stressTargetAge = Number(st.stressTargetAge);
    if (Number.isFinite(Number(st.stressHistYear))) state.stressHistYear = Number(st.stressHistYear);
    if (typeof st.stressShowBand === 'boolean') state.stressShowBand = st.stressShowBand;
    if (st.stressMode === 'agr' || st.stressMode === 'historical') state.stressMode = st.stressMode;
    if (st.agrTAFMS !== undefined && Number.isFinite(Number(st.agrTAFMS))) state.agrTAFMS = Math.min(20, Math.max(0, Number(st.agrTAFMS)));
    if (st.agrRank === 'O-3' || st.agrRank === 'O-4' || st.agrRank === 'O-5') state.agrRank = st.agrRank;
    if (st.agrRetireRank === 'O-3' || st.agrRetireRank === 'O-4' || st.agrRetireRank === 'O-5' || st.agrRetireRank === 'O-6') state.agrRetireRank = st.agrRetireRank;
    if (st.agrPayYOS !== undefined && Number.isFinite(Number(st.agrPayYOS))) state.agrPayYOS = Math.min(40, Math.max(0, Number(st.agrPayYOS)));
    if (st.agrPoints !== undefined && Number.isFinite(Number(st.agrPoints))) state.agrPoints = Math.max(0, Math.round(Number(st.agrPoints)));
    if (typeof st.agrPointsManual === 'boolean') state.agrPointsManual = st.agrPointsManual;
    if (st.agrMilSystem === 'brs' || st.agrMilSystem === 'legacy') state.agrMilSystem = st.agrMilSystem;
    if (st.agrReinvestPct !== undefined && Number.isFinite(Number(st.agrReinvestPct))) state.agrReinvestPct = Math.min(100, Math.max(0, Number(st.agrReinvestPct)));
    if (st.agrHighestSeat === 'Widebody FO' || st.agrHighestSeat === 'Narrowbody CA' || st.agrHighestSeat === 'Widebody CA') state.agrHighestSeat = st.agrHighestSeat;
    if (st.agrPathCMode === 'separate' || st.agrPathCMode === 'dsg') state.agrPathCMode = st.agrPathCMode;
    if (st.agrPathCPoints !== undefined && st.agrPathCPoints !== null && Number.isFinite(Number(st.agrPathCPoints))) state.agrPathCPoints = Math.max(0, Math.round(Number(st.agrPathCPoints)));
    if (typeof st.agrPathCPointsManual === 'boolean') state.agrPathCPointsManual = st.agrPathCPointsManual;
    if (st.agrReserveAge !== undefined && Number.isFinite(Number(st.agrReserveAge))) state.agrReserveAge = Math.min(60, Math.max(50, Math.round(Number(st.agrReserveAge) * 4) / 4));
    if (st.agrDisplayMode === 'real' || st.agrDisplayMode === 'nominal') state.agrDisplayMode = st.agrDisplayMode;
  }

  function resetStressDefaults() {
    state.stressScenario = 'linear_only';
    state.stressTiming = 'pre_retire';
    state.stressAlloc = 1.0;
    state.stressAvShock = 'medical';
    state.stressFurloughYrs = 2;
    state.stressStagnateYrs = 5;
    state.stressBankruptcyYear = (Number(state.inputs.currentYear) || new Date().getFullYear()) + 5;
    state.stressBankruptcyCut = 35;
    state.stressBankruptcyFreeze = 3;
    state.stressBankruptcyEmpPct = 0;
    state.stressShockStartAge = '';
    state.stressMedStartAge = 60;
    state.stressMedEndAge = '';
    state.stressTargetAge = 65;
    state.stressHistYear = 1985;
    state.stressShowBand = true;
    state.stressMode = 'historical';
    state.agrTAFMS = 15.0;
    state.agrRank = 'O-4';
    state.agrRetireRank = 'O-5';
    state.agrPayYOS = 15;
    state.agrPoints = 5475;
    state.agrPointsManual = false;
    state.agrMilSystem = 'legacy';
    state.agrReinvestPct = 0;
    state.agrHighestSeat = 'Widebody CA';
    state.agrPathCMode = 'separate';
    state.agrPathCPoints = null;
    state.agrPathCPointsManual = false;
    state.agrReserveAge = 60;
    state.agrDisplayMode = 'real';
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const liveDef = window.PilotData.getLiveDefaults();
        if (parsed && parsed.inputs) {
          if (isLegacyUntouchedDateSnapshot(parsed)) {
            state.inputs = migrateLegacyInputs(Object.assign({}, parsed.inputs, {
              currentYear: liveDef.currentYear,
              currentMonth: liveDef.currentMonth,
              yearHired: liveDef.yearHired,
              hireMonth: liveDef.hireMonth,
              seatMilestones: liveDef.seatMilestones,
              irs401a17: liveDef.irs401a17,
              irs415c: liveDef.irs415c,
              irs402g: liveDef.irs402g,
              irsIRA: liveDef.irsIRA,
              irs50Catchup: liveDef.irs50Catchup,
              irs6063Add: liveDef.irs6063Add,
              irs50IRA: liveDef.irs50IRA,
              coRothCap: liveDef.coRothCap
            }), liveDef, parsed.payscales, parsed);
          } else {
            state.inputs = migrateLegacyInputs(parsed.inputs, liveDef, parsed.payscales, parsed);
          }
        }
        if (parsed && Array.isArray(parsed.payscales) && parsed.payscales.length) {
          state.payscales = upgradeStoredPayScales(parsed.payscales, parsed);
        }
        if (parsed.heroAge) state.heroAge = parsed.heroAge;
        if (parsed.goalMonthly) state.goalMonthly = parsed.goalMonthly;
        if (parsed.goalAge) state.goalAge = parsed.goalAge;
        if (parsed.chartMode) state.chartMode = parsed.chartMode;
        if (typeof parsed.showBands === 'boolean') state.showBands = parsed.showBands;
        if (parsed.stress) applyStressSnapshot(parsed.stress);
        if (parsed.appVersion !== APP_VERSION || Number(parsed.seatNamingVersion) < 3) {
          saveState();
        }
      }
    } catch (e) {
      // ignore storage errors
    }

    const curYrStr = String(state.inputs.currentYear);
    lastValidCurrentYear = Math.round(Number(state.inputs.currentYear) || 2027);
    lastValidYearHired = Math.round(Number(state.inputs.yearHired) || lastValidCurrentYear);
    if (!Number.isFinite(Number(state.stressBankruptcyYear)) || state.stressBankruptcyYear < lastValidCurrentYear) {
      state.stressBankruptcyYear = lastValidCurrentYear + 5;
    }
    state.psYearFilter = state.payscales.some(r => String(r.year) === curYrStr) ? curYrStr : 'all';

    const savedTheme = localStorage.getItem(THEME_KEY);
    if (savedTheme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    }
    updateThemeIcon();
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        userModified: true,
        appVersion: APP_VERSION,
        seatNamingVersion: 3,
        inputs: state.inputs,
        payscales: state.payscales,
        heroAge: state.heroAge,
        goalMonthly: state.goalMonthly,
        goalAge: state.goalAge,
        chartMode: state.chartMode,
        showBands: state.showBands,
        stress: getStressSnapshot()
      }));
    } catch (e) {
      // ignore quota/private-mode errors
    }
  }

  function updateThemeIcon() {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const btn = $('btn-theme');
    if (btn) btn.textContent = isDark ? '☀️' : '🌙';
  }

  /* ---- Populate Static Dropdowns ---- */
  function populateDropdowns() {
    const {
      MONTH_NAMES, PROFIT_SHARING_OPTIONS, EMP_401K_MODES, IRA_MODES, CO_ROTH_MODES,
      STRESS_TIMINGS, STRESS_ALLOCATIONS, AVIATION_SHOCKS, SPOUSE_401K_MODES
    } = window.PilotData;

    const FULL_MONTHS = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];
    ['in-currentMonth', 'in-hireMonth', 'in-birthMonth', 'in-spouseBirthMonth', 'in-spouseRetireMonth'].forEach(id => {
      const sel = $(id);
      if (sel) sel.innerHTML = FULL_MONTHS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');
    });

    $('in-profitSharing').innerHTML = PROFIT_SHARING_OPTIONS
      .map(o => `<option value="${o.value}">${o.label}</option>`).join('');

    $('in-emp401kMode').innerHTML = EMP_401K_MODES
      .map(o => `<option value="${o.value}">${o.label}</option>`).join('');

    $('in-iraMode').innerHTML = IRA_MODES
      .filter(o => o.value !== '0')
      .map(o => `<option value="${o.value}">${o.label}</option>`).join('');

    $('in-coRothMode').innerHTML = CO_ROTH_MODES
      .map(o => `<option value="${o.value}">${o.label}</option>`).join('');

    $('in-spouse401kMode').innerHTML = (SPOUSE_401K_MODES || [])
      .map(o => `<option value="${o.value}">${o.label}</option>`).join('');

    $('in-stressTiming').innerHTML = STRESS_TIMINGS
      .map(o => `<option value="${o.value}">${o.label}</option>`).join('');

    $('in-stressAlloc').innerHTML = STRESS_ALLOCATIONS
      .map(o => `<option value="${o.value}">${o.label}</option>`).join('');

    syncStressAvShockOptions();
  }

  /* ---- Sync Inputs <-> DOM ---- */
  const PCT_FIELDS = [
    ['in-bcRate', 'bcRate'],
    ['in-inflationRate', 'inflationRate', 'sl-inflationRate'],
    ['in-investmentReturn', 'investmentReturn', 'sl-investmentReturn'],
    ['in-mbcbpReturn', 'mbcbpReturn', 'sl-mbcbpReturn'],
    ['in-rhaReturn', 'rhaReturn', 'sl-rhaReturn'],
    ['in-hysaReturn', 'hysaReturn', 'sl-hysaReturn'],
    ['in-withdrawalRate', 'withdrawalRate', 'sl-withdrawalRate'],
    ['in-cola', 'cola'],
    ['in-spillCbpPct', 'spillCbpPct', 'sl-spillCbpPct'],
    ['in-vacForfeitCbpPct', 'vacForfeitCbpPct', 'sl-vacForfeitCbpPct'],
    ['in-pct764', 'pct764', 'sl-pct764'],
    ['in-brokeragePct', 'brokeragePct'],
    ['in-brokerageAnnualIncrease', 'brokerageAnnualIncrease'],
    ['in-hysaAnnualIncrease', 'hysaAnnualIncrease'],
    ['in-spouseAnnualIncrease', 'spouseAnnualIncrease']
  ];

  const NUM_FIELDS = [
    ['in-currentYear', 'currentYear'],
    ['in-yearHired', 'yearHired'],
    ['in-birthYear', 'birthYear'],
    ['in-balIRA', 'balIRA'],
    ['in-balHSA', 'balHSA'],
    ['in-balRoth401k', 'balRoth401k'],
    ['in-balTrad401k', 'balTrad401k'],
    ['in-balBrokerage', 'balBrokerage'],
    ['in-balMBCBP', 'balMBCBP'],
    ['in-balRHA', 'balRHA'],
    ['in-balHYSA', 'balHYSA'],
    ['in-hoursPerMonth', 'hoursPerMonth', 'sl-hoursPerMonth'],
    ['in-afterTax401kAmount', 'afterTax401kAmount'],
    ['in-vacForfeitDays', 'vacForfeitDays'],
    ['in-coRothCap', 'coRothCap'],
    ['in-hsaFixedAmount', 'hsaFixedAmount'],
    ['in-brokerageFixedAmount', 'brokerageFixedAmount'],
    ['in-hysaFixedAmount', 'hysaFixedAmount'],
    ['in-spouseBirthYear', 'spouseBirthYear'],
    ['in-spouseRetireYear', 'spouseRetireYear'],
    ['in-spouseFixedAmount', 'spouseFixedAmount'],
    ['in-milLeaveStart', 'milLeaveStart'],
    ['in-milLeaveEnd', 'milLeaveEnd']
  ];

  const CURRENCY_INPUT_IDS = new Set([
    'in-balIRA', 'in-balHSA', 'in-balRoth401k', 'in-balTrad401k', 'in-balBrokerage', 'in-balMBCBP', 'in-balRHA', 'in-balHYSA',
    'in-afterTax401kAmount', 'in-coRothCap', 'in-hsaFixedAmount', 'in-brokerageFixedAmount', 'in-hysaFixedAmount', 'in-spouseFixedAmount',
    'in-goalMonthly'
  ]);

  const EMPTY_ZERO_CURRENCY_IDS = new Set([
    'in-balIRA', 'in-balHSA', 'in-balRoth401k', 'in-balTrad401k', 'in-balBrokerage', 'in-balMBCBP', 'in-balRHA', 'in-balHYSA',
    'in-afterTax401kAmount', 'in-coRothCap', 'in-hsaFixedAmount', 'in-brokerageFixedAmount', 'in-hysaFixedAmount', 'in-spouseFixedAmount'
  ]);

  function fmtCommaNum(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '0';
    return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }

  function parseCommaNum(raw) {
    const cleaned = String(raw == null ? '' : raw).replace(/[$,\s]/g, '');
    if (cleaned === '') return NaN;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : NaN;
  }

  function setCurrencyInputValue(el, val) {
    if (!el) return;
    el.value = fmtCommaNum(val);
  }

  function formatCurrencyInputLive(el) {
    const raw = el.value;
    const sel = typeof el.selectionStart === 'number' ? el.selectionStart : raw.length;
    let charsBefore = 0;
    let seenDotBefore = false;
    for (let i = 0; i < sel; i++) {
      const ch = raw[i];
      if (ch >= '0' && ch <= '9') charsBefore++;
      else if (ch === '.' && !seenDotBefore) { seenDotBefore = true; charsBefore++; }
    }
    const stripped = raw.replace(/[^0-9.]/g, '');
    if (stripped === '') {
      el.value = '';
      return NaN;
    }
    const parts = stripped.split('.');
    const intOrig = parts[0];
    const intRaw = intOrig.replace(/^0+(?=\d)/, '').slice(0, 12);
    const decRaw = parts.length > 1 ? parts.slice(1).join('').slice(0, 2) : null;
    const intFormatted = intRaw === ''
      ? (decRaw !== null ? '0' : '')
      : intRaw.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const formatted = decRaw !== null ? `${intFormatted}.${decRaw}` : intFormatted;
    if (formatted !== raw) {
      const leadTrimmed = Math.max(0, intOrig.length - intRaw.length);
      const targetChars = Math.max(0, charsBefore - leadTrimmed);
      el.value = formatted;
      let pos = 0;
      let seen = 0;
      while (pos < formatted.length && seen < targetChars) {
        const ch = formatted[pos];
        if ((ch >= '0' && ch <= '9') || ch === '.') seen++;
        pos++;
      }
      try { el.setSelectionRange(pos, pos); } catch (_) { /* ignore */ }
    }
    return parseCommaNum(formatted);
  }

  function wireCurrencyInput(el, opts) {
    if (!el) return;
    el.addEventListener('focus', () => {
      if (parseCommaNum(el.value) === 0) {
        setTimeout(() => {
          if (document.activeElement === el && parseCommaNum(el.value) === 0) {
            try { el.select(); } catch (_) { /* ignore */ }
          }
        }, 0);
      }
    });
    el.addEventListener('keydown', e => {
      const s = el.selectionStart;
      const end = el.selectionEnd;
      if (e.key === 'Backspace' && s === end && s > 1 && el.value[s - 1] === ',') {
        try { el.setSelectionRange(s - 2, s - 1); } catch (_) { /* ignore */ }
      } else if (e.key === 'Delete' && s === end && el.value[s] === ',') {
        try { el.setSelectionRange(s + 1, s + 2); } catch (_) { /* ignore */ }
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const step = Number(el.dataset.step) || 1000;
        const minV = el.dataset.min !== undefined ? Number(el.dataset.min) : 0;
        const maxV = el.dataset.max !== undefined ? Number(el.dataset.max) : Infinity;
        const cur = parseCommaNum(el.value);
        const base = Number.isFinite(cur) ? cur : (Number(opts.getValue()) || 0);
        const next = Math.min(maxV, Math.max(minV, base + (e.key === 'ArrowUp' ? step : -step)));
        el.value = fmtCommaNum(next);
        opts.onChange(next);
      }
    });
    el.addEventListener('input', () => {
      const v = formatCurrencyInputLive(el);
      opts.onChange(v);
    });
    el.addEventListener('blur', () => {
      if (el.value.trim() === '' && opts.emptyIsZero) {
        opts.onChange(0);
      }
      el.value = fmtCommaNum(opts.getValue());
    });
  }

  function setSelectWithCustom(selectEl, value) {
    const strVal = String(value);
    Array.from(selectEl.querySelectorAll('option[data-custom="1"]')).forEach(o => o.remove());
    const hasNative = Array.from(selectEl.options).some(o => o.value === strVal);
    if (!hasNative) {
      const num = Number(strVal);
      const opt = document.createElement('option');
      opt.value = strVal;
      opt.dataset.custom = '1';
      opt.textContent = Number.isFinite(num) ? `${(num * 100).toFixed(1)}% (Goal Solver)` : strVal;
      selectEl.appendChild(opt);
    }
    selectEl.value = strVal;
  }

  function escapeHtmlAttr(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function parseSeatRole(seat) {
    const s = String(seat || '').trim();
    const m = s.match(/^(.*)\s+(FO|CA)$/);
    if (m) return { aircraft: m[1], role: m[2] };
    return { aircraft: s, role: '' };
  }

  function getActiveSeatList() {
    const seen = new Set();
    const list = [];
    for (const r of (state.payscales || [])) {
      if (r && r.seat && !seen.has(r.seat)) {
        seen.add(r.seat);
        list.push(r.seat);
      }
    }
    return list.length ? list : (window.PilotData.SEAT_LIST || []);
  }

  function fmtSeatLbl(seat) {
    return window.PilotData.formatSeatLabel
      ? window.PilotData.formatSeatLabel(seat, state.inputs.pct764)
      : seat;
  }

  function fmtAirLbl(air) {
    return window.PilotData.formatAircraftLabel
      ? window.PilotData.formatAircraftLabel(air, state.inputs.pct764)
      : air;
  }

  function has757Selected() {
    const families = getActiveAircraftFamilies();
    if (!families.includes('757/767')) return false;
    if ((Number(state.inputs.pct764) || 0) > 0) return true;
    const msHas = (state.inputs.seatMilestones || []).some(m => m && (m.seat === '757/767 FO' || m.seat === '757/767 CA'));
    if (msHas) return true;
    return Object.values(state.inputs.seatOverrides || {}).some(s => s === '757/767 FO' || s === '757/767 CA');
  }

  function findWideBodyRow(year, isCA) {
    const primary = isCA ? 'Widebody CA' : 'Widebody FO';
    const spaced = isCA ? 'Wide Body CA' : 'Wide Body FO';
    const legacy = isCA ? 'WB CA' : 'WB FO';
    return state.payscales.find(r => Number(r.year) === Number(year) && r.seat === primary)
      || state.payscales.find(r => Number(r.year) === Number(year) && r.seat === spaced)
      || state.payscales.find(r => Number(r.year) === Number(year) && r.seat === legacy);
  }

  function getBlendedRowRates(row) {
    if (!row || !Array.isArray(row.rates)) return [];
    const w = Math.min(1, Math.max(0, Number(state.inputs.pct764) || 0));
    if (w > 0 && (row.seat === '757/767 FO' || row.seat === '757/767 CA')) {
      const wbRow = findWideBodyRow(row.year, row.seat.endsWith(' CA'));
      if (wbRow && Array.isArray(wbRow.rates) && wbRow.rates.length === row.rates.length) {
        return row.rates.map((v, idx) => +(v * (1 - w) + (Number(wbRow.rates[idx]) || 0) * w).toFixed(2));
      }
    }
    return row.rates.slice();
  }

  function isSpecialSeat(seat) {
    return window.PilotData && typeof window.PilotData.isSpecialSeat === 'function'
      ? window.PilotData.isSpecialSeat(seat)
      : /^(?:PI|Evaluator|LCP)\s*\(/i.test(String(seat || '').trim());
  }

  function parseSpecialSeat(seat) {
    return window.PilotData && typeof window.PilotData.parseSpecialSeat === 'function'
      ? window.PilotData.parseSpecialSeat(seat)
      : null;
  }

  function buildSeatOptionsHtml(selectedSeat) {
    const seats = getActiveSeatList();
    const norm = (selectedSeat && seats.includes(selectedSeat))
      ? selectedSeat
      : (window.PilotData.normalizeSeatName ? window.PilotData.normalizeSeatName(selectedSeat) : selectedSeat);
    const foSeats = seats.filter(s => s.endsWith(' FO'));
    const caSeats = seats.filter(s => s.endsWith(' CA'));
    const otherSeats = seats.filter(s => !s.endsWith(' FO') && !s.endsWith(' CA'));
    const hasSpecial = otherSeats.some(s => isSpecialSeat(s));
    const optHtml = s => `<option value="${escapeHtmlAttr(s)}" ${s === norm ? 'selected' : ''}>${escapeHtmlAttr(fmtSeatLbl(s))}</option>`;
    let html = '';
    if (norm && !seats.includes(norm)) {
      html += `<option value="${escapeHtmlAttr(norm)}" selected>${escapeHtmlAttr(fmtSeatLbl(norm))}</option>`;
    }
    if (foSeats.length) html += `<optgroup label="First Officer">${foSeats.map(optHtml).join('')}</optgroup>`;
    if (caSeats.length) html += `<optgroup label="Captain">${caSeats.map(optHtml).join('')}</optgroup>`;
    if (otherSeats.length) {
      html += `<optgroup label="${hasSpecial ? 'Training / Check (PI · Eval · LCP)' : 'Other'}">${otherSeats.map(optHtml).join('')}</optgroup>`;
    }
    return html;
  }

  function getActiveAircraftFamilies() {
    const seen = new Set();
    const list = [];
    for (const r of (state.payscales || [])) {
      if (!r || !r.seat || isSpecialSeat(r.seat)) continue;
      const air = parseSeatRole(r.seat).aircraft;
      if (air && !seen.has(air)) {
        seen.add(air);
        list.push(air);
      }
    }
    return list.length ? list : (window.PilotData.AIRCRAFT_FAMILIES || ['Narrowbody', '757/767', 'Widebody']);
  }

  function suggestNextSeat(currentSeat) {
    const seats = getActiveSeatList();
    const s = (currentSeat && seats.includes(currentSeat))
      ? currentSeat
      : (window.PilotData.normalizeSeatName ? window.PilotData.normalizeSeatName(currentSeat) : (currentSeat || seats[0] || 'Narrowbody FO'));
    const wbFams = ['Widebody', 'Wide Body', 'WB', '767-400', '777/787'];
    const isFO = s.endsWith(' FO');
    const isWB = wbFams.some(f => s.startsWith(f + ' '));
    let cand;
    if (isFO && !isWB) cand = 'Widebody FO';
    else if (isFO && isWB) cand = 'Narrowbody CA';
    else if (!isFO && !isWB) cand = 'Widebody CA';
    else cand = s === 'Widebody CA' ? '757/767 CA' : 'Widebody CA';
    if (seats.includes(cand)) return cand;
    const caSeats = seats.filter(x => x.endsWith(' CA'));
    if (isFO && caSeats.length) return caSeats[0];
    const idx = seats.indexOf(s);
    if (idx >= 0 && idx + 1 < seats.length) return seats[idx + 1];
    return seats[0] || cand;
  }

  function addAircraftToPayScales(rawName, copyFromAir) {
    const cleaned = String(rawName || '').trim().replace(/\s+(?:FO|CA)$/i, '').trim();
    if (!cleaned) {
      alert('Enter an aircraft name (e.g. 767-400, A220).');
      return false;
    }
    const lowerNew = cleaned.toLowerCase();
    const exists = getActiveAircraftFamilies().some(a => a.toLowerCase() === lowerNew);
    if (exists) {
      alert(`Aircraft "${cleaned}" already exists in the Pay Scale. Pick a unique name.`);
      return false;
    }
    const years = [...new Set((state.payscales || []).map(r => Number(r.year)).filter(Number.isFinite))].sort((a, b) => a - b);
    const yrList = years.length ? years : [2023, 2024, 2025, 2026, 2027];
    const zeroRates = Array(12).fill(0);

    const findCopyRates = (yr, role) => {
      if (!copyFromAir || copyFromAir === '__blank__') return zeroRates.slice();
      const targetSeat = `${copyFromAir} ${role}`;
      const match = state.payscales.find(r => Number(r.year) === yr && r.seat === targetSeat);
      if (match && Array.isArray(match.rates)) return getBlendedRowRates(match);
      const anyRole = state.payscales.find(r => Number(r.year) === yr && r.seat.endsWith(` ${role}`));
      return anyRole && Array.isArray(anyRole.rates) ? getBlendedRowRates(anyRole) : zeroRates.slice();
    };

    for (const yr of yrList) {
      state.payscales.push({ year: yr, seat: `${cleaned} FO`, rates: findCopyRates(yr, 'FO') });
      state.payscales.push({ year: yr, seat: `${cleaned} CA`, rates: findCopyRates(yr, 'CA') });
    }
    state.payscales = sortPayScales(state.payscales);
    renderSeatMilestones();
    recalculate();
    return true;
  }

  function getHighestCaYr12ForYear(yr) {
    let maxRate = 0;
    for (const r of (state.payscales || [])) {
      if (!r || Number(r.year) !== Number(yr) || !r.seat || !r.seat.endsWith(' CA') || isSpecialSeat(r.seat)) continue;
      const rates = getBlendedRowRates(r);
      const yr12 = Number(rates[rates.length - 1]) || 0;
      if (yr12 > maxRate) maxRate = yr12;
    }
    return maxRate;
  }

  function shortAirCode(air) {
    if (window.PilotData && typeof window.PilotData.shortAircraftCode === 'function') {
      return window.PilotData.shortAircraftCode(air);
    }
    if (air === 'Narrowbody') return 'NB';
    if (air === 'Widebody') return 'WB';
    return air;
  }

  function addSpecialSeatToPayScales(opts) {
    const kind = (opts && opts.kind === 'evaluator') ? 'evaluator' : ((opts && opts.kind === 'lcp') ? 'lcp' : 'pi');
    const families = getActiveAircraftFamilies();
    const baseAircraft = (opts && opts.baseAircraft && families.includes(opts.baseAircraft))
      ? opts.baseAircraft
      : (families[0] || 'Narrowbody');
    const prefix = kind === 'pi' ? 'PI' : (kind === 'evaluator' ? 'Eval' : 'LCP');
    const shortAir = shortAirCode(baseAircraft);
    const seatName = `${prefix} (${shortAir})`;
    const defaultPiHrs = (window.PilotData && window.PilotData.PI_FIXED_HOURS) || 90;
    const rawHrs = Number(opts && opts.fixedHours);
    const fixedHours = (kind === 'pi' || kind === 'evaluator')
      ? Math.max(1, Math.min(200, Number.isFinite(rawHrs) && rawHrs > 0 ? rawHrs : defaultPiHrs))
      : null;
    const evalMonthlyOverride = kind === 'evaluator'
      ? Math.max(0, Number(opts && opts.evalMonthlyOverride !== undefined ? opts.evalMonthlyOverride : 1200) || 0)
      : 0;
    const lcpOverridePct = kind === 'lcp'
      ? Math.min(100, Math.max(0, Number(opts && opts.lcpOverridePct !== undefined ? opts.lcpOverridePct : 50) || 0))
      : 0;
    const lcpRateMult = (window.PilotData && window.PilotData.LCP_OVERRIDE_RATE) || 0.25;

    const years = [...new Set((state.payscales || []).map(r => Number(r.year)).filter(Number.isFinite))].sort((a, b) => a - b);
    const yrList = years.length ? years : [2023, 2024, 2025, 2026, 2027];

    // Remove existing rows for this exact specialty seat so updating LCP % or Evaluator $/mo is seamless
    state.payscales = (state.payscales || []).filter(r => !(r && r.seat === seatName));

    for (const yr of yrList) {
      const caRow = state.payscales.find(r => Number(r.year) === yr && r.seat === `${baseAircraft} CA`)
        || state.payscales.find(r => Number(r.year) === yr && r.seat.endsWith(' CA') && !isSpecialSeat(r.seat));
      const baseRates = (caRow && Array.isArray(caRow.rates)) ? getBlendedRowRates(caRow) : Array(12).fill(0);
      let rates;
      if (kind === 'pi' || kind === 'evaluator') {
        const yr12 = Number(baseRates[baseRates.length - 1]) || 0;
        const evalHrAdd = kind === 'evaluator' ? (evalMonthlyOverride / fixedHours) : 0;
        const flatRate = +(yr12 + evalHrAdd).toFixed(2);
        rates = Array(12).fill(flatRate);
      } else {
        const maxCaYr12 = getHighestCaYr12ForYear(yr) || (Number(baseRates[baseRates.length - 1]) || 0);
        const lcpHrAdd = (lcpOverridePct / 100) * (lcpRateMult * maxCaYr12);
        rates = baseRates.map(v => +((Number(v) || 0) + lcpHrAdd).toFixed(2));
      }
      const rowObj = {
        year: yr,
        seat: seatName,
        rates,
        seatKind: kind,
        baseAircraft
      };
      if (fixedHours) rowObj.fixedHours = fixedHours;
      if (kind === 'evaluator') rowObj.evalMonthlyOverride = evalMonthlyOverride;
      if (kind === 'lcp') rowObj.lcpOverridePct = lcpOverridePct;
      state.payscales.push(rowObj);
    }

    state.payscales = sortPayScales(state.payscales);

    if (opts && opts.addMilestone) {
      const ms = Array.isArray(state.inputs.seatMilestones) ? state.inputs.seatMilestones : (state.inputs.seatMilestones = []);
      const effYr = Math.round(Number(opts.effectiveYear));
      if (Number.isFinite(effYr) && effYr >= 1980 && effYr <= 2080) {
        const dup = ms.find(m => m && Math.round(Number(m.year)) === effYr && m.seat === seatName);
        if (!dup) {
          ms.push({ year: effYr, seat: seatName });
          ms.sort((a, b) => Number(a.year) - Number(b.year));
        }
      }
    }

    renderSeatMilestones();
    recalculate();
    return seatName;
  }

  function deleteAircraftFromPayScales(aircraftName) {
    const isSpec = isSpecialSeat(aircraftName);
    const families = getActiveAircraftFamilies();
    if (!isSpec && families.length <= 1) return false;
    const removedSeats = isSpec
      ? new Set([aircraftName])
      : new Set([`${aircraftName} FO`, `${aircraftName} CA`, aircraftName]);
    const inUse = (state.inputs.seatMilestones || []).some(m => m && removedSeats.has(m.seat))
      || Object.values(state.inputs.seatOverrides || {}).some(s => removedSeats.has(s));
    const promptMsg = isSpec
      ? `Remove "${aircraftName}" from all contract years? Any Seat Progression rows using it will switch back to a standard Captain seat.`
      : `Remove "${aircraftName}" (FO & CA) from all contract years? Any Seat Progression rows using it will switch to another active aircraft.`;
    if (inUse && !confirm(promptMsg)) {
      return false;
    }
    if (isSpec) {
      state.payscales = state.payscales.filter(r => r && r.seat !== aircraftName);
    } else {
      state.payscales = state.payscales.filter(r => r && parseSeatRole(r.seat).aircraft !== aircraftName);
    }
    const remainingSeats = getActiveSeatList();
    const fallbackFor = oldSeat => {
      const sp = parseSpecialSeat(oldSeat);
      if (sp) {
        const baseCa = `${sp.baseAircraft} CA`;
        if (remainingSeats.includes(baseCa)) return baseCa;
        const anyCa = remainingSeats.find(s => s.endsWith(' CA'));
        return anyCa || remainingSeats[0] || 'Narrowbody CA';
      }
      const role = parseSeatRole(oldSeat).role;
      const sameRole = remainingSeats.find(s => role && s.endsWith(` ${role}`));
      return sameRole || remainingSeats[0] || 'Narrowbody FO';
    };
    if (Array.isArray(state.inputs.seatMilestones)) {
      for (const m of state.inputs.seatMilestones) {
        if (m && removedSeats.has(m.seat)) m.seat = fallbackFor(m.seat);
      }
    }
    if (state.inputs.seatOverrides && typeof state.inputs.seatOverrides === 'object') {
      for (const yr of Object.keys(state.inputs.seatOverrides)) {
        if (removedSeats.has(state.inputs.seatOverrides[yr])) {
          state.inputs.seatOverrides[yr] = fallbackFor(state.inputs.seatOverrides[yr]);
        }
      }
    }
    renderSeatMilestones();
    recalculate();
    return true;
  }

  function renameAircraftInPayScales(origSeat, rawNewName) {
    const trimmed = String(rawNewName || '').trim();
    if (!trimmed) return false;
    const parsed = parseSeatRole(origSeat);
    const oldAir = parsed.aircraft;
    const role = parsed.role;
    const renameMap = {};

    if (role) {
      const cleaned = trimmed.replace(/\s+(?:FO|CA)$/i, '').trim();
      if (!cleaned || cleaned === oldAir) return false;
      if (oldAir === '757/767' && (Number(state.inputs.pct764) || 0) > 0 && cleaned === '757/764') return false;
      const lowerNew = cleaned.toLowerCase();
      const lowerOld = oldAir.toLowerCase();
      const conflict = state.payscales.some(r => {
        if (!r || !r.seat) return false;
        const p = parseSeatRole(r.seat);
        return p.role && p.aircraft.toLowerCase() === lowerNew && p.aircraft.toLowerCase() !== lowerOld;
      });
      if (conflict) {
        alert(`Aircraft "${cleaned}" already exists in the Pay Scale. Pick a unique name.`);
        return false;
      }
      if (oldAir === '757/767') state.inputs.pct764 = 0;
      renameMap[`${oldAir} FO`] = `${cleaned} FO`;
      renameMap[`${oldAir} CA`] = `${cleaned} CA`;
      renameMap[origSeat] = `${cleaned} ${role}`;
    } else {
      if (trimmed === origSeat) return false;
      const lowerNew = trimmed.toLowerCase();
      const conflict = state.payscales.some(r => r && r.seat && r.seat !== origSeat && r.seat.toLowerCase() === lowerNew);
      if (conflict) {
        alert(`Aircraft "${trimmed}" already exists in the Pay Scale. Pick a unique name.`);
        return false;
      }
      renameMap[origSeat] = trimmed;
    }

    for (const r of state.payscales) {
      if (r && renameMap[r.seat]) r.seat = renameMap[r.seat];
    }
    if (Array.isArray(state.inputs.seatMilestones)) {
      for (const m of state.inputs.seatMilestones) {
        if (m && renameMap[m.seat]) m.seat = renameMap[m.seat];
      }
    }
    if (state.inputs.seatOverrides && typeof state.inputs.seatOverrides === 'object') {
      for (const yr of Object.keys(state.inputs.seatOverrides)) {
        const sv = state.inputs.seatOverrides[yr];
        if (renameMap[sv]) state.inputs.seatOverrides[yr] = renameMap[sv];
      }
    }
    renderSeatMilestones();
    recalculate();
    return true;
  }

  let lastActiveIraMode = 'Max';

  function getSingleIraAmt(yr, irs) {
    if (!irs) return 7500;
    const rawHalf = irs.irsIRA / 2;
    return yr <= 2027 ? Math.round(rawHalf) : (Math.floor(rawHalf / 500) * 500 || Math.round(rawHalf));
  }

  function deriveIraScope(inp) {
    if (String(inp.iraMode) === '0') return 'none';
    const yr = Math.round(Number(inp.currentYear) || 2027);
    const irs = window.PilotData.getIrsForYear ? window.PilotData.getIrsForYear(yr, inp.inflationRate) : null;
    const mAmt = irs ? irs.irsIRA : 15000;
    return Number(inp.irsIRA) <= mAmt * 0.6 ? 'single' : 'married';
  }

  function syncYearDependentUI(year) {
    const yr = Math.round(Number(year) || 2027);
    const irs = window.PilotData.getIrsForYear ? window.PilotData.getIrsForYear(yr, state.inputs.inflationRate) : null;
    if (irs) {
      const mAmt = irs.irsIRA;
      const sAmt = getSingleIraAmt(yr, irs);
      const optM = $('opt-ira-married');
      const optS = $('opt-ira-single');
      if (optM) optM.textContent = `Yes — Me + Spouse ($${mAmt.toLocaleString('en-US')})`;
      if (optS) optS.textContent = `Yes — Just Me ($${sAmt.toLocaleString('en-US')})`;
      const optHsaF = $('opt-hsa-family');
      const optHsaS = $('opt-hsa-self');
      if (optHsaF && irs.irsHsaFamily) optHsaF.textContent = `Yes — Family ($${irs.irsHsaFamily.toLocaleString('en-US')})`;
      if (optHsaS && irs.irsHsaSelf) optHsaS.textContent = `Yes — Self-Only ($${irs.irsHsaSelf.toLocaleString('en-US')})`;
    }
    const presets = window.PilotData.getRothPresetsForYear ? window.PilotData.getRothPresetsForYear(yr) : [];
    const byKey = {};
    for (const p of presets) byKey[p.key] = p;
    document.querySelectorAll('[data-roth-key]').forEach(btn => {
      const p = byKey[btn.dataset.rothKey];
      if (p) {
        btn.dataset.rothCap = String(p.cap);
        btn.title = p.title;
      }
      btn.classList.toggle('active', Number(btn.dataset.rothCap) === Number(state.inputs.coRothCap));
    });
    const cbpPct = Math.round(Math.min(1, Math.max(0, Number(state.inputs.spillCbpPct !== undefined ? state.inputs.spillCbpPct : 0.50))) * 100);
    document.querySelectorAll('[data-spill-cbp]').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.spillCbp) === cbpPct);
    });
    const vacCbpPct = Math.round(Math.min(1, Math.max(0, Number(state.inputs.vacForfeitCbpPct !== undefined ? state.inputs.vacForfeitCbpPct : 0.50))) * 100);
    document.querySelectorAll('[data-vac-cbp]').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.vacCbp) === vacCbpPct);
    });
  }

  function syncDomFromState() {
    const inp = state.inputs;
    for (const [id, key, slId] of PCT_FIELDS) {
      const pctVal = +(inp[key] * 100).toFixed(2);
      $(id).value = pctVal;
      if (slId && $(slId)) $(slId).value = pctVal;
    }
    for (const [id, key, slId] of NUM_FIELDS) {
      $(id).value = CURRENCY_INPUT_IDS.has(id) ? fmtCommaNum(inp[key]) : inp[key];
      if (slId && $(slId)) $(slId).value = inp[key];
    }
    $('in-currentMonth').value = String(inp.currentMonth);
    $('in-hireMonth').value = String(inp.hireMonth);
    $('in-birthMonth').value = String(inp.birthMonth);
    $('in-profitSharing').value = String(inp.profitSharing);
    $('in-empContribType').value = inp.empContribType;
    $('in-catchup50').value = inp.catchup50 ? 'Yes' : 'No';
    setSelectWithCustom($('in-emp401kMode'), inp.emp401kMode);
    $('wrap-afterTax401k').style.display = String(inp.emp401kMode) === 'Super Saver' ? '' : 'none';
    $('in-vacForfeitEnabled').value = inp.vacForfeitEnabled ? 'Yes' : 'No';
    $('wrap-vacForfeit').style.display = inp.vacForfeitEnabled ? '' : 'none';
    const iraScope = deriveIraScope(inp);
    $('in-iraScope').value = iraScope;
    $('wrap-iraMode').style.display = iraScope === 'none' ? 'none' : '';
    if (iraScope !== 'none') {
      lastActiveIraMode = String(inp.iraMode);
      setSelectWithCustom($('in-iraMode'), inp.iraMode);
    }
    const hsaScope = (inp.hsaScope === 'self' || inp.hsaScope === 'family') ? inp.hsaScope : 'none';
    const hsaMode = inp.hsaMode === 'fixed' ? 'fixed' : 'max';
    $('in-hsaScope').value = hsaScope;
    $('in-hsaMode').value = hsaMode;
    $('wrap-hsaOptions').style.display = hsaScope === 'none' ? 'none' : '';
    $('wrap-hsaFixed').style.display = (hsaScope !== 'none' && hsaMode === 'fixed') ? '' : 'none';
    $('in-coRothMode').value = inp.coRothMode || 'under_cap';
    $('wrap-coRothCap').style.display = (inp.coRothMode || 'under_cap') === 'under_cap' ? '' : 'none';
    const bMode = inp.brokerageMode === 'pct' ? 'pct' : (inp.brokerageMode === 'fixed' ? 'fixed' : 'none');
    $('in-brokerageMode').value = bMode;
    $('wrap-brokeragePct').style.display = bMode === 'pct' ? '' : 'none';
    $('wrap-brokerageFixed').style.display = bMode === 'fixed' ? '' : 'none';
    $('in-spouse401kEnabled').value = inp.spouse401kEnabled ? 'Yes' : 'No';
    $('in-spouseBirthMonth').value = String(inp.spouseBirthMonth || inp.birthMonth || 5);
    $('in-spouseRetireMonth').value = String(inp.spouseRetireMonth || inp.spouseBirthMonth || 5);
    $('in-spouse401kType').value = inp.spouse401kType === 'Roth' ? 'Roth' : 'Traditional';
    $('in-spouseAllowAbove402g').value = inp.spouseAllowAbove402g ? 'Yes' : 'No';
    $('in-spouse401kMode').value = inp.spouse401kMode || 'max_catchup';
    $('wrap-spouse401k').style.display = inp.spouse401kEnabled ? '' : 'none';
    $('wrap-spouseFixed').style.display = (inp.spouse401kEnabled && inp.spouse401kMode === 'fixed') ? 'flex' : 'none';
    $('in-milLeaveEnabled').value = inp.milLeaveEnabled ? 'Yes' : 'No';
    $('wrap-milLeave').style.display = inp.milLeaveEnabled ? '' : 'none';
    $('in-reReinvestCashFlow').value = inp.reReinvestCashFlow ? 'Yes' : 'No';
    syncYearDependentUI(inp.currentYear);

    // Sync Goal Solver controls
    setCurrencyInputValue($('in-goalMonthly'), state.goalMonthly);
    $('sl-goalMonthly').value = Math.min(50000, Math.max(3000, state.goalMonthly));
    $('in-goalAge').value = state.goalAge;
    $('sl-goalAge').value = Math.min(67, Math.max(45, state.goalAge));
    document.querySelectorAll('[data-goal-mo]').forEach(b => {
      b.classList.toggle('active', Number(b.dataset.goalMo) === Number(state.goalMonthly));
    });
    document.querySelectorAll('[data-goal-age]').forEach(b => {
      b.classList.toggle('active', Number(b.dataset.goalAge) === Number(state.goalAge));
    });

    // Sync chart controls, sensitivity band & hero age buttons
    $('chk-show-bands').checked = state.showBands;
    const activeBand = Number(inp.sensitivityBand) || 0.015;
    document.querySelectorAll('[data-sens-band]').forEach(b => {
      b.classList.toggle('active', Math.abs(Number(b.dataset.sensBand) - activeBand) < 0.0005);
    });
    document.querySelectorAll('[data-chart-mode]').forEach(b => {
      b.classList.toggle('active', b.dataset.chartMode === state.chartMode);
    });
    document.querySelectorAll('[data-hero-age]').forEach(b => {
      b.classList.toggle('active', Number(b.dataset.heroAge) === state.heroAge);
    });

    // Sync Pay Scale new-contract raise % default to Post-Contract COLA & 767-400 mix %
    const psRaiseEl = $('in-new-ps-raise');
    if (psRaiseEl) psRaiseEl.value = +(inp.cola * 100).toFixed(2);
    const ps764El = $('in-ps-pct764');
    if (ps764El) ps764El.value = +((Number(inp.pct764) || 0) * 100).toFixed(2);

    // Sync Stress Test controls
    syncStressAvShockOptions();
    $('in-stressTiming').value = state.stressTiming;
    $('in-stressAlloc').value = String(state.stressAlloc);
    $('in-stressShockDur').value = state.stressAvShock === 'stagnate5' ? state.stressStagnateYrs : state.stressFurloughYrs;
    $('in-stressBankruptcyYear').value = state.stressBankruptcyYear;
    $('in-stressBankruptcyCut').value = state.stressBankruptcyCut;
    $('in-stressBankruptcyFreeze').value = state.stressBankruptcyFreeze;
    $('in-stressBankruptcyEmpPct').value = state.stressBankruptcyEmpPct;
    $('in-stressShockStart').value = state.stressShockStartAge;
    lastValidCurrentYear = Math.round(Number(inp.currentYear) || lastValidCurrentYear);
    lastValidYearHired = Math.round(Number(inp.yearHired) || lastValidYearHired);
    $('in-stressMedStart').value = state.stressMedStartAge;
    $('in-stressMedEnd').value = state.stressMedEndAge;
    $('in-stressHistYear').value = state.stressHistYear;
    $('sl-stressHistYear').value = state.stressHistYear;
    $('chk-stress-band').checked = state.stressShowBand;
    document.querySelectorAll('[data-stress-age]').forEach(b => {
      b.classList.toggle('active', Number(b.dataset.stressAge) === state.stressTargetAge);
    });
    document.querySelectorAll('[data-stress-mode]').forEach(b => {
      b.classList.toggle('active', b.dataset.stressMode === state.stressMode);
    });
    if ($('in-agrTAFMS')) $('in-agrTAFMS').value = state.agrTAFMS;
    if ($('in-agrRank')) $('in-agrRank').value = state.agrRank;
    if ($('in-agrRetireRank')) $('in-agrRetireRank').value = state.agrRetireRank;
    if ($('in-agrPayYOS')) $('in-agrPayYOS').value = state.agrPayYOS;
    if ($('in-agrPoints')) $('in-agrPoints').value = state.agrPoints;
    if ($('in-agrReinvest')) $('in-agrReinvest').value = state.agrReinvestPct;
    if ($('sl-agrReinvest')) $('sl-agrReinvest').value = state.agrReinvestPct;
    if ($('in-agrBirthYear')) $('in-agrBirthYear').value = state.inputs.birthYear;
    if ($('in-agrPathCPoints')) {
      $('in-agrPathCPoints').value = state.agrPathCPointsManual && state.agrPathCPoints !== null
        ? state.agrPathCPoints
        : (state.agrPayYOS >= 20 ? '' : state.agrPoints);
    }
    if ($('in-agrReserveAge')) $('in-agrReserveAge').value = state.agrReserveAge;
    document.querySelectorAll('[data-agr-pathc]').forEach(b => {
      b.classList.toggle('active', b.dataset.agrPathc === state.agrPathCMode);
    });
    document.querySelectorAll('[data-agr-sys]').forEach(b => {
      b.classList.toggle('active', b.dataset.agrSys === state.agrMilSystem);
    });
    document.querySelectorAll('[data-agr-seat]').forEach(b => {
      b.classList.toggle('active', b.dataset.agrSeat === state.agrHighestSeat);
    });
    document.querySelectorAll('[data-agr-display]').forEach(b => {
      b.classList.toggle('active', b.dataset.agrDisplay === state.agrDisplayMode);
    });

    renderSeatMilestones();
    renderRealEstateList();
    renderPensionsList();
  }

  function renderSeatMilestones() {
    const listEl = $('seat-milestones-list');
    const ms = state.inputs.seatMilestones || [];
    listEl.innerHTML = ms.map((m, idx) => `
      <div class="seat-row" data-seat-idx="${idx}">
        <input type="number" class="seat-yr-in" value="${m.year}" min="1980" max="2080" step="1" aria-label="Effective year" />
        <select class="seat-name-in" aria-label="Aircraft seat">
          ${buildSeatOptionsHtml(m.seat)}
        </select>
        <button type="button" class="icon-btn seat-del-btn" title="Remove seat change" ${ms.length <= 1 ? 'disabled style="opacity:.35;cursor:not-allowed"' : ''}>×</button>
      </div>`).join('');

    listEl.querySelectorAll('.seat-row').forEach(row => {
      const idx = Number(row.dataset.seatIdx);
      row.querySelector('.seat-yr-in').addEventListener('input', e => {
        const val = parseInt(e.target.value, 10);
        if (Number.isFinite(val)) {
          state.inputs.seatMilestones[idx].year = val;
          recalculate();
        }
      });
      row.querySelector('.seat-name-in').addEventListener('change', e => {
        state.inputs.seatMilestones[idx].seat = e.target.value;
        recalculate();
      });
      const del = row.querySelector('.seat-del-btn');
      if (del && ms.length > 1) {
        del.addEventListener('click', () => {
          state.inputs.seatMilestones.splice(idx, 1);
          renderSeatMilestones();
          recalculate();
        });
      }
    });
  }

  function formatPropertySummaryHtml(p) {
    const val = Math.max(0, Number(p.value) || 0);
    const bal = Math.max(0, Number(p.balance) || 0);
    const yrs = Math.max(0, Number(p.yearsLeft) || 0);
    const rate = Math.max(0, Number(p.rate) || 0);
    const eq = val - (yrs > 0 ? bal : 0);
    const pi = (bal > 0 && yrs > 0 && window.PilotEngine && window.PilotEngine.computeMonthlyPI)
      ? window.PilotEngine.computeMonthlyPI(bal, rate, yrs)
      : 0;
    const curYr = Math.round(Number(state.inputs.currentYear) || new Date().getFullYear());
    const payoffTxt = (bal > 0 && yrs > 0) ? `Paid off ${curYr + Math.ceil(yrs)}` : 'Paid off';
    const piTxt = pi > 0 ? `P&amp;I: ${fmtDollar(pi)}/mo · ` : '';
    const cf = p.type === 'investment' ? (Number(p.monthlyCashFlow) || 0) : 0;
    const noiTxt = p.type === 'investment' ? ` · NOI: ${fmtDollar(cf + pi)}/mo` : '';
    return `<strong>Eq: ${fmtCompact(eq)}</strong> · ${piTxt}${payoffTxt}${noiTxt}`;
  }

  function renderRealEstateList() {
    const listEl = $('re-properties-list');
    if (!listEl) return;
    if (!Array.isArray(state.inputs.properties)) state.inputs.properties = [];
    const props = state.inputs.properties;
    const hasInv = props.some(p => p && p.type !== 'primary');
    const wrapReinv = $('wrap-reReinvest');
    if (wrapReinv) wrapReinv.style.display = hasInv ? '' : 'none';

    listEl.innerHTML = props.map((p, idx) => {
      const isInv = p.type !== 'primary';
      const ratePct = +((Number(p.rate) || 0) * 100).toFixed(3);
      const apprPct = +((Number(p.appreciation) || 0) * 100).toFixed(2);
      const cfVal = Number(p.monthlyCashFlow) || 0;
      return `
        <div class="re-prop-card" data-re-idx="${idx}">
          <div class="re-prop-head">
            <input type="text" class="re-name-in" value="${escapeHtmlAttr(p.name || `Property ${idx + 1}`)}" maxlength="28" placeholder="Property name" aria-label="Property name" />
            <select class="re-type-in" aria-label="Property type">
              <option value="investment" ${isInv ? 'selected' : ''}>Investment</option>
              <option value="primary" ${!isInv ? 'selected' : ''}>Primary</option>
            </select>
            <button type="button" class="icon-btn re-del-btn" title="Remove property">×</button>
          </div>
          <div class="field-grid-2">
            <div class="field">
              <label>Current Value</label>
              <div class="input-wrap has-prefix">
                <span class="input-prefix">$</span>
                <input type="text" inputmode="numeric" autocomplete="off" class="re-val-in" value="${escapeHtmlAttr(fmtCommaNum(p.value || 0))}" />
              </div>
            </div>
            <div class="field">
              <label>Mortgage Bal.</label>
              <div class="input-wrap has-prefix">
                <span class="input-prefix">$</span>
                <input type="text" inputmode="numeric" autocomplete="off" class="re-bal-in" value="${escapeHtmlAttr(fmtCommaNum(p.balance || 0))}" />
              </div>
            </div>
            <div class="field">
              <label>Mortgage Rate</label>
              <div class="input-wrap has-suffix">
                <input type="number" class="re-rate-in" value="${ratePct}" min="0" max="20" step="0.125" />
                <span class="input-suffix">%</span>
              </div>
            </div>
            <div class="field">
              <label>Years Left</label>
              <input type="number" class="re-yrs-in" value="${Number(p.yearsLeft) || 0}" min="0" max="40" step="1" />
            </div>
            <div class="field">
              <label>Appreciation</label>
              <div class="input-wrap has-suffix">
                <input type="number" class="re-appr-in" value="${apprPct}" min="-10" max="15" step="0.25" />
                <span class="input-suffix">%</span>
              </div>
            </div>
            ${isInv ? `
            <div class="field">
              <label>Net Cash Flow <span class="help-dot" tabindex="0" role="button" aria-label="Info" data-tip="Current monthly net cash flow AFTER mortgage P&amp;I, taxes, insurance, HOA &amp; maintenance (can be negative). Underlying NOI grows with inflation while fixed P&amp;I stays flat and drops to $0 once paid off.">?</span></label>
              <div class="input-wrap has-prefix">
                <span class="input-prefix">$</span>
                <input type="number" class="re-cf-in" value="${cfVal}" min="-50000" max="100000" step="50" />
              </div>
            </div>` : ''}
          </div>
          <div class="re-prop-summary tnum">${formatPropertySummaryHtml(p)}</div>
        </div>`;
    }).join('');

    listEl.querySelectorAll('.re-prop-card').forEach(card => {
      const idx = Number(card.dataset.reIdx);
      const prop = state.inputs.properties[idx];
      const sumEl = card.querySelector('.re-prop-summary');
      const refreshSummary = () => { if (sumEl) sumEl.innerHTML = formatPropertySummaryHtml(prop); };

      card.querySelector('.re-name-in').addEventListener('input', e => {
        prop.name = e.target.value;
        saveState();
      });
      card.querySelector('.re-type-in').addEventListener('change', e => {
        prop.type = e.target.value === 'primary' ? 'primary' : 'investment';
        if (prop.type === 'primary') prop.monthlyCashFlow = 0;
        renderRealEstateList();
        recalculate();
      });
      card.querySelector('.re-del-btn').addEventListener('click', () => {
        state.inputs.properties.splice(idx, 1);
        renderRealEstateList();
        recalculate();
      });

      const wireMoney = (el, key) => {
        wireCurrencyInput(el, {
          emptyIsZero: true,
          getValue: () => prop[key],
          onChange: v => {
            prop[key] = Number.isFinite(v) ? Math.max(0, v) : 0;
            refreshSummary();
            recalculate();
          }
        });
      };
      wireMoney(card.querySelector('.re-val-in'), 'value');
      wireMoney(card.querySelector('.re-bal-in'), 'balance');

      card.querySelector('.re-rate-in').addEventListener('input', e => {
        const v = parseFloat(e.target.value);
        if (Number.isFinite(v)) {
          prop.rate = Math.max(0, Math.min(30, v)) / 100;
          refreshSummary();
          recalculate();
        }
      });
      card.querySelector('.re-yrs-in').addEventListener('input', e => {
        const v = parseFloat(e.target.value);
        if (Number.isFinite(v)) {
          prop.yearsLeft = Math.max(0, Math.min(50, v));
          refreshSummary();
          recalculate();
        }
      });
      card.querySelector('.re-appr-in').addEventListener('input', e => {
        const v = parseFloat(e.target.value);
        if (Number.isFinite(v)) {
          prop.appreciation = Math.max(-20, Math.min(25, v)) / 100;
          refreshSummary();
          recalculate();
        }
      });
      const cfIn = card.querySelector('.re-cf-in');
      if (cfIn) {
        cfIn.addEventListener('input', e => {
          const v = parseFloat(e.target.value);
          if (Number.isFinite(v)) {
            prop.monthlyCashFlow = v;
            refreshSummary();
            recalculate();
          }
        });
      }
    });
  }

  function formatPensionSummaryHtml(p) {
    const amt = Math.max(0, Number(p.monthlyAmount) || 0);
    const startAge = Math.max(18, Math.min(100, Math.round(Number(p.startAge) || 60)));
    const birthYr = Math.round(Number(state.inputs.birthYear) || 1996);
    const startYr = birthYr + startAge;
    const colaTxt = p.cola !== false ? 'Inflation COLA' : 'Fixed $';
    const reinvTxt = p.reinvest ? ' · → Brokerage' : '';
    return `<strong>Starts Age ${startAge} (${startYr})</strong> · ${fmtDollar(amt)}/mo Today's $ · ${colaTxt}${reinvTxt}`;
  }

  function renderPensionsList() {
    const listEl = $('pensions-list');
    if (!listEl) return;
    const pens = Array.isArray(state.inputs.pensions) ? state.inputs.pensions : [];
    listEl.innerHTML = pens.map((p, idx) => {
      const startAge = Math.max(18, Math.min(100, Math.round(Number(p.startAge) || 60)));
      const isCola = p.cola !== false;
      const isReinv = !!p.reinvest;
      return `
        <div class="re-prop-card" data-pen-idx="${idx}">
          <div class="pen-card-head">
            <input type="text" class="pen-name-in" value="${escapeHtmlAttr(p.name || `Pension ${idx + 1}`)}" placeholder="e.g. Military Pension" aria-label="Income name" />
            <button type="button" class="icon-btn pen-del-btn" title="Remove pension / income">×</button>
          </div>
          <div class="field-grid-2">
            <div class="field">
              <label>Monthly (Today's $)</label>
              <div class="input-wrap has-prefix">
                <span class="input-prefix">$</span>
                <input type="text" inputmode="numeric" autocomplete="off" class="pen-amt-in" value="${fmtCommaNum(p.monthlyAmount || 0)}" data-min="0" data-step="100" />
              </div>
            </div>
            <div class="field">
              <label>Start Age</label>
              <input type="number" class="pen-age-in" value="${startAge}" min="18" max="100" step="1" />
            </div>
            <div class="field">
              <label>Inflation COLA?</label>
              <select class="pen-cola-in">
                <option value="Yes"${isCola ? ' selected' : ''}>Yes — Tracks Infl.</option>
                <option value="No"${!isCola ? ' selected' : ''}>No — Fixed $</option>
              </select>
            </div>
            <div class="field">
              <label>Add to Brokerage?</label>
              <select class="pen-reinv-in">
                <option value="No"${!isReinv ? ' selected' : ''}>No — Spend Now</option>
                <option value="Yes"${isReinv ? ' selected' : ''}>Yes — Invest All</option>
              </select>
            </div>
          </div>
          <div class="re-prop-summary pen-card-summary">${formatPensionSummaryHtml(p)}</div>
        </div>`;
    }).join('');

    listEl.querySelectorAll('.re-prop-card[data-pen-idx]').forEach(card => {
      const idx = Number(card.dataset.penIdx);
      const pen = state.inputs.pensions[idx];
      if (!pen) return;
      const summaryEl = card.querySelector('.pen-card-summary');
      const refreshSummary = () => { if (summaryEl) summaryEl.innerHTML = formatPensionSummaryHtml(pen); };

      card.querySelector('.pen-name-in').addEventListener('input', e => {
        pen.name = e.target.value;
        saveState();
      });
      card.querySelector('.pen-del-btn').addEventListener('click', () => {
        state.inputs.pensions.splice(idx, 1);
        renderPensionsList();
        recalculate();
      });
      wireCurrencyInput(card.querySelector('.pen-amt-in'), {
        emptyIsZero: true,
        getValue: () => pen.monthlyAmount,
        onChange: v => {
          pen.monthlyAmount = Number.isFinite(v) ? Math.max(0, v) : 0;
          refreshSummary();
          recalculate();
        }
      });
      card.querySelector('.pen-age-in').addEventListener('input', e => {
        const v = parseInt(e.target.value, 10);
        if (Number.isFinite(v) && v >= 18 && v <= 100) {
          pen.startAge = v;
          refreshSummary();
          recalculate();
        }
      });
      card.querySelector('.pen-cola-in').addEventListener('change', e => {
        pen.cola = e.target.value === 'Yes';
        refreshSummary();
        recalculate();
      });
      card.querySelector('.pen-reinv-in').addEventListener('change', e => {
        pen.reinvest = e.target.value === 'Yes';
        refreshSummary();
        recalculate();
      });
    });
  }

  /* ---- Render Outputs ---- */
  function recalculate(opts) {
    if (!opts || !opts.skipSave) saveState();
    lastModel = window.PilotEngine.runModel(state.inputs, state.payscales);
    renderSidebarSummaries(lastModel);
    renderOverview(lastModel);
    if (state.activeTab === 'goal') renderGoalSolver();
    if (state.activeTab === 'stress') renderStressTab();
    if (state.activeTab === 'ledger') renderLedger(lastModel);
    if (state.activeTab === 'payscale') renderPayScaleTab(lastModel);
  }

  function renderStressChartOnly() {
    if (state.stressMode === 'agr') {
      if (!lastAgrSuite || !window.PilotCharts.renderAgrTimingChart) return;
      window.PilotCharts.renderAgrTimingChart(
        $('agr-svg'),
        $('agr-tooltip'),
        lastAgrSuite,
        { useReal: state.agrDisplayMode === 'real' }
      );
      return;
    }
    if (!lastStressSuite) return;
    window.PilotCharts.renderStressChart(
      $('stress-svg'),
      $('stress-tooltip'),
      lastStressSuite,
      { showBand: state.stressShowBand }
    );
  }

  function renderWealthChartOnly() {
    if (!lastModel) return;
    window.PilotCharts.renderWealthChart(
      $('wealth-svg'),
      $('wealth-tooltip'),
      lastModel,
      { useReal: state.chartMode === 'real', showBands: state.showBands }
    );
  }

  function renderSidebarSummaries(m) {
    const inp = state.inputs;
    $('meta-age-summary').textContent = `Age ${m.meta.startAge}`;
    const balTot = (m.currently.portfolioNW !== undefined ? m.currently.portfolioNW : m.currently.nw)
      + (m.currently.rha || 0)
      + (m.currently.hysa || 0);
    $('meta-bal-total').textContent = fmtCompact(balTot);
    const reMetaEl = $('meta-re-summary');
    if (reMetaEl) {
      const propCnt = m.meta.rePropertyCount || 0;
      const penCnt = m.meta.pensionCount || 0;
      if (propCnt > 0 && penCnt > 0) {
        reMetaEl.textContent = `${propCnt} ${propCnt === 1 ? 'Prop' : 'Props'} · ${penCnt} ${penCnt === 1 ? 'Pension' : 'Pensions'}`;
      } else if (propCnt > 0) {
        reMetaEl.textContent = `${propCnt} ${propCnt === 1 ? 'Prop' : 'Props'} · ${fmtCompact(m.currently.reEquity || 0)} Eq`;
      } else if (penCnt > 0) {
        reMetaEl.textContent = `${penCnt} ${penCnt === 1 ? 'Pension' : 'Pensions'} · ${fmtCompact(m.meta.pensionTotalTodayMo || 0)}/mo`;
      } else {
        reMetaEl.textContent = 'None';
      }
    }
    const penSummaryEls = document.querySelectorAll('#pensions-list .pen-card-summary');
    if (penSummaryEls.length && Array.isArray(inp.pensions)) {
      penSummaryEls.forEach((el, idx) => {
        if (inp.pensions[idx]) el.innerHTML = formatPensionSummaryHtml(inp.pensions[idx]);
      });
    }
    const wrapReinv = $('wrap-reReinvest');
    if (wrapReinv) wrapReinv.style.display = m.meta.hasInvestmentProperty ? '' : 'none';
    $('meta-real-ret').textContent = `${((inp.investmentReturn - inp.inflationRate) * 100).toFixed(1)}% Real`;
    $('meta-hours-ps').textContent = `${inp.hoursPerMonth} hrs/mo`;

    const sorted = (inp.seatMilestones || []).slice().sort((a, b) => a.year - b.year);
    const fmtShortSeat = seat => fmtSeatLbl(seat)
      .replace(/\bNarrowbody\b/g, 'NB')
      .replace(/\bWidebody\b/g, 'WB')
      .replace(/^Evaluator\b/, 'Eval');
    const seatPathEl = $('meta-seat-path');
    if (sorted.length >= 2) {
      const txt = `${fmtShortSeat(sorted[0].seat)} → ${fmtShortSeat(sorted[sorted.length - 1].seat)}`;
      seatPathEl.textContent = txt;
      seatPathEl.title = sorted.map(s => `${s.year}: ${fmtSeatLbl(s.seat)}`).join(' → ');
    } else if (sorted.length === 1) {
      seatPathEl.textContent = fmtShortSeat(sorted[0].seat);
      seatPathEl.title = `${sorted[0].year}: ${fmtSeatLbl(sorted[0].seat)}`;
    }
    const wrapPct764 = $('wrap-pct764');
    if (wrapPct764) wrapPct764.style.display = has757Selected() ? '' : 'none';
    const ps764El = $('in-ps-pct764');
    if (ps764El && document.activeElement !== ps764El) {
      ps764El.value = +((Number(inp.pct764) || 0) * 100).toFixed(2);
    }

    $('wrap-coRothCap').style.display = (inp.coRothMode || 'under_cap') === 'under_cap' ? '' : 'none';
    $('wrap-afterTax401k').style.display = String(inp.emp401kMode) === 'Super Saver' ? '' : 'none';
    $('wrap-vacForfeit').style.display = inp.vacForfeitEnabled ? '' : 'none';
    const vacHintEl = $('vac-forfeit-hint');
    if (vacHintEl && inp.vacForfeitEnabled) {
      const days = Math.min(21, Math.max(0, Number(inp.vacForfeitDays) || 0));
      const hrs = +(days * 4.25).toFixed(2);
      const yr1Val = m.rows[0] ? ((m.rows[0].contrib.vacToPrap || 0) + (m.rows[0].contrib.vacToCbp || 0)) : 0;
      const vCbp = Math.round(Math.min(1, Math.max(0, Number(inp.vacForfeitCbpPct !== undefined ? inp.vacForfeitCbpPct : 0.50))) * 100);
      vacHintEl.textContent = `${days} ${days === 1 ? 'day' : 'days'} × 4:15 = ${hrs} hrs/yr (${fmtDollar(yr1Val)} in ${m.meta.startYear}) · ${vCbp}% CBP / ${100 - vCbp}% PRAP`;
    }
    const hsaScopeNow = (inp.hsaScope === 'self' || inp.hsaScope === 'family') ? inp.hsaScope : 'none';
    const hsaModeNow = inp.hsaMode === 'fixed' ? 'fixed' : 'max';
    $('wrap-hsaOptions').style.display = hsaScopeNow === 'none' ? 'none' : '';
    $('wrap-hsaFixed').style.display = (hsaScopeNow !== 'none' && hsaModeNow === 'fixed') ? '' : 'none';
    const bMode = inp.brokerageMode === 'pct' ? 'pct' : (inp.brokerageMode === 'fixed' ? 'fixed' : 'none');
    $('wrap-brokeragePct').style.display = bMode === 'pct' ? '' : 'none';
    $('wrap-brokerageFixed').style.display = bMode === 'fixed' ? '' : 'none';
    $('wrap-spouse401k').style.display = inp.spouse401kEnabled ? '' : 'none';
    $('wrap-spouseFixed').style.display = (inp.spouse401kEnabled && inp.spouse401kMode === 'fixed') ? 'flex' : 'none';
    $('wrap-milLeave').style.display = inp.milLeaveEnabled ? '' : 'none';
    const milHint = $('mil-leave-hint');
    if (milHint && inp.milLeaveEnabled) {
      const msYr = Math.round(Number(inp.milLeaveStart) || 0);
      const meYr = Math.round(Number(inp.milLeaveEnd) || 0);
      if (!msYr || !meYr || meYr < msYr) {
        milHint.textContent = 'End Year must be on or after Start Year.';
        milHint.style.color = 'var(--amber)';
      } else if (meYr < m.meta.startYear) {
        milHint.textContent = `Leave ended before ${m.meta.startYear} — already reflected in your Current Balances.`;
        milHint.style.color = 'var(--amber)';
      } else if (m.meta.milPendingUnreturned > 0 && m.meta.milMakeupTotal === 0) {
        milHint.textContent = `Leave extends past horizon — USERRA PRAP lump sum (${fmtDollar(m.meta.milPendingUnreturned)}) requires returning to active flying.`;
        milHint.style.color = 'var(--amber)';
      } else {
        const yrs = m.meta.milLeaveYears || (meYr - msYr + 1);
        const yrSpan = msYr === meYr ? String(msYr) : `${msYr}–${meYr}`;
        const mbcPart = m.meta.milMakeupMbcbp > 0 ? ` + ${fmtDollar(m.meta.milMakeupMbcbp)} MBCBP` : '';
        const rhaPart = m.meta.milMakeupRha > 0 ? ` + ${fmtDollar(m.meta.milMakeupRha)} RHA` : '';
        milHint.textContent = `On leave ${yrSpan} (${yrs} ${yrs === 1 ? 'yr' : 'yrs'}) · Returns ${m.meta.milReturnYear} with ${fmtDollar(m.meta.milMakeupPrap)} PRAP${mbcPart}${rhaPart} lump sum.`;
        milHint.style.color = '';
      }
    }
    const spCapHint = $('spouse-cap-hint');
    if (spCapHint && inp.spouse401kEnabled) {
      const cap = m.meta.spouseYr1MaxCap || 0;
      const entered = Number(inp.spouseFixedAmount) || 0;
      const capName = m.meta.spouseAllowAbove402g ? '415(c) + catch-up' : 'employee 402(g) + catch-up';
      if (entered > cap && cap > 0) {
        spCapHint.textContent = `${m.meta.startYear} capped at ${fmtDollar(cap)} (${capName}); future years auto-unlock as IRS limits grow with inflation.`;
        spCapHint.style.color = 'var(--amber)';
      } else {
        spCapHint.textContent = `${m.meta.startYear} IRS max (${capName}): ${fmtDollar(cap)}`;
        spCapHint.style.color = '';
      }
    }
    syncYearDependentUI(inp.currentYear);
  }

  function renderOverview(m) {
    // 1. Hero KPIs for chosen target age (60 / 65 / 67)
    const targetMs = m.milestones.find(x => x.age === state.heroAge) || m.milestones[m.milestones.length - 1];
    $('kpi-nw-label').textContent = `Age ${state.heroAge} Net Worth (Today's $)`;
    $('kpi-spend-label').textContent = `Age ${state.heroAge} Monthly Spend (Today's $)`;

    if (targetMs && !targetMs.passed) {
      $('kpi-nw-val').textContent = fmtCompact(targetMs.realNW);
      if (m.meta.hasRHA || m.meta.hasHYSA || m.meta.hasRealEstate) {
        const nwParts = [`Portfolio: ${fmtCompact(targetMs.portfolioRealNW)}`];
        if (m.meta.hasRHA) nwParts.push(`RHA: ${fmtCompact(targetMs.rhaReal || 0)}`);
        if (m.meta.hasHYSA) nwParts.push(`HYSA: ${fmtCompact(targetMs.hysaReal || 0)}`);
        if (m.meta.hasRealEstate) nwParts.push(`RE Eq: ${fmtCompact(targetMs.reEquityReal || 0)}`);
        $('kpi-nw-sub').textContent = nwParts.join(' · ');
      } else {
        $('kpi-nw-sub').textContent = `Future $: ${fmtCompact(targetMs.nw)} (${fmtDollar(targetMs.nw)})`;
      }
      $('kpi-spend-val').textContent = fmtDollar(targetMs.realMo) + '/mo';
      const hasRentalAtMs = m.meta.hasInvestmentProperty && Math.abs(targetMs.reRealMo || 0) >= 0.5;
      const hasPenAtMs = m.meta.hasPensions && (targetMs.pensionRealMo || 0) >= 0.5;
      if (hasRentalAtMs || hasPenAtMs) {
        const portMo = targetMs.realMo - (targetMs.reRealMo || 0) - (targetMs.pensionRealMo || 0);
        const parts = [`Portfolio: ${fmtDollar(portMo)}/mo`];
        if (hasRentalAtMs) parts.push(`Rental: ${fmtDollar(targetMs.reRealMo)}/mo`);
        if (hasPenAtMs) parts.push(`Pension: ${fmtDollar(targetMs.pensionRealMo)}/mo`);
        $('kpi-spend-sub').textContent = parts.join(' + ');
      } else {
        $('kpi-spend-sub').textContent = `Future: ${fmtDollar(targetMs.mo)}/mo · ${fmtPctLabel(m.meta.swr)} SWR`;
      }
    } else {
      $('kpi-nw-val').textContent = 'Passed';
      $('kpi-nw-sub').textContent = `Currently: ${fmtCompact(m.currently.nw)}`;
      $('kpi-spend-val').textContent = fmtDollar(m.currently.realMo) + '/mo';
      $('kpi-spend-sub').textContent = `Based on current balances`;
    }

    const earnTarget = (m.meta.lifetimeEarningsByAge && m.meta.lifetimeEarningsByAge[state.heroAge])
      || { nom: m.meta.lifetimeEarnings65, real: m.meta.lifetimeEarnings65Real };
    $('kpi-earn-label').textContent = `Career Earnings (To Age ${state.heroAge})`;
    if (targetMs && !targetMs.passed) {
      $('kpi-earn-val').textContent = fmtCompact(earnTarget.nom);
      $('kpi-earn-sub').textContent = `Today's $: ${fmtCompact(earnTarget.real)}`;
    } else {
      $('kpi-earn-val').textContent = '—';
      $('kpi-earn-sub').textContent = `Age ${state.heroAge} already passed`;
    }

    // Tax-Free Share at KPI Focus age (Roth 401k + IRA if Roth + HSA)
    const activeBuckets = (m.taxBucketsByAge && m.taxBucketsByAge[state.heroAge]) || m.age65TaxBuckets;
    $('kpi-roth-label-txt').textContent = `Age ${state.heroAge} Tax-Free Share`;
    const bRoth = activeBuckets.find(b => b.key === 'roth401k');
    const bIRA = activeBuckets.find(b => b.key === 'ira');
    const bHSA = activeBuckets.find(b => b.key === 'hsa');
    const bMBC = activeBuckets.find(b => b.key === 'mbcbp');
    const bRHA = activeBuckets.find(b => b.key === 'rha');
    if (bRoth && bRoth.pct !== null) {
      const rothOnly = bRoth.pct * 100;
      const withTaxFree = (bRoth.pct + (bIRA ? bIRA.pct : 0) + (bHSA ? bHSA.pct : 0)) * 100;
      $('kpi-roth-val').textContent = `${withTaxFree.toFixed(1)}%`;
      const parts = [`Roth: ${rothOnly.toFixed(1)}%`];
      if (bHSA && bHSA.pct > 0.0005) parts.push(`HSA: ${(bHSA.pct * 100).toFixed(1)}%`);
      if (bMBC && bMBC.pct > 0.0005) parts.push(`CBP: ${(bMBC.pct * 100).toFixed(1)}%`);
      if (bRHA && bRHA.pct > 0.0005) parts.push(`RHA: ${(bRHA.pct * 100).toFixed(1)}%`);
      $('kpi-roth-sub').textContent = ((bHSA && bHSA.pct > 0.0005) || (bRHA && bRHA.pct > 0.0005))
        ? parts.join(' · ')
        : `Roth 401(k): ${rothOnly.toFixed(1)}% · MBCBP: ${(bMBC.pct * 100).toFixed(1)}%`;
    } else {
      $('kpi-roth-val').textContent = '—';
      $('kpi-roth-sub').textContent = `Age ${state.heroAge} already passed`;
    }

    // 2. Wealth Chart + Legend (dynamic sensitivity band)
    const bandLbl = fmtPctLabel(m.meta.sensBand);
    $('chart-sub').textContent = `Hover or tap any year to inspect account breakdown & ±${bandLbl} return sensitivity`;
    $('lbl-show-bands').textContent = `Show ±${bandLbl} Cone`;
    $('sens-low-badge').textContent = `-${bandLbl} Return`;
    $('sens-high-badge').textContent = `+${bandLbl} Return`;

    const legendEl = $('wealth-legend');
    const activeSeries = window.PilotCharts.getActiveSeries
      ? window.PilotCharts.getActiveSeries(m)
      : window.PilotCharts.SERIES;
    let legHtml = activeSeries.map(s =>
      `<span class="legend-item"><span class="legend-swatch" style="background:${s.color}"></span>${s.label}</span>`
    ).join('');
    if (state.showBands) {
      legHtml += `<span class="legend-item"><span class="legend-line" style="border-color:#10B981"></span>+${bandLbl} Return</span>`;
      legHtml += `<span class="legend-item"><span class="legend-line" style="border-color:#F59E0B"></span>-${bandLbl} Return</span>`;
    }
    legendEl.innerHTML = legHtml;

    window.PilotCharts.renderWealthChart(
      $('wealth-svg'),
      $('wealth-tooltip'),
      m,
      { useReal: state.chartMode === 'real', showBands: state.showBands }
    );

    // 3. Milestone Report Table
    const bmName = window.PilotData.MONTH_NAMES[m.meta.birthMonth - 1];
    $('milestone-sub').textContent = `Interpolated to your exact ${bmName} birthday · ${fmtPctLabel(m.meta.realReturnBase)} Real Return (${fmtPctLabel(m.meta.nomReturnBase)} Nominal, ${fmtPctLabel(m.meta.infl)} Inflation)`;

    const msRows = [];
    msRows.push(`
      <tr class="row-current">
        <td>Currently (Age ${m.meta.startAge})</td>
        <td>${fmtDollar(m.currently.realNW)}</td>
        <td>${fmtDollar(m.currently.realMo)}</td>
        <td>${fmtDollar(m.currently.nw)}</td>
        <td>${fmtDollar(m.currently.awd)}</td>
        <td>${fmtDollar(m.currently.mo)}</td>
      </tr>`);

    for (const ms of m.milestones) {
      if (ms.passed) continue;
      const cls = ms.age === 60 ? 'row-age-60' : (ms.age === 65 ? 'row-age-65' : (ms.age === 67 ? 'row-age-67' : ''));
      msRows.push(`
        <tr class="${cls}">
          <td>Age ${ms.age}</td>
          <td>${fmtDollar(ms.realNW)}</td>
          <td>${fmtDollar(ms.realMo)}</td>
          <td>${fmtDollar(ms.nw)}</td>
          <td>${fmtDollar(ms.awd)}</td>
          <td>${fmtDollar(ms.mo)}</td>
        </tr>`);
    }
    $('tbody-milestones').innerHTML = msRows.join('');

    // 4. Return Sensitivity Tables (shifts 401(k), IRA, Brokerage, MBCBP, and HRA/RHA)
    const rhaLowPart = m.meta.hasRHA ? ` · ${fmtPctLabel(m.meta.rhaReturnLow)} RHA` : '';
    const rhaHighPart = m.meta.hasRHA ? ` · ${fmtPctLabel(m.meta.rhaReturnHigh)} RHA` : '';
    $('sens-low-sub').textContent = `${fmtPctLabel(m.meta.realReturnLow)} Real Return (${fmtPctLabel(m.meta.nomReturnLow)} Nom · ${fmtPctLabel(m.meta.mbcbpReturnLow)} MBCBP${rhaLowPart} · ${fmtPctLabel(m.meta.infl)} Infl · ${fmtPctLabel(m.meta.cola)} COLA)`;
    $('sens-high-sub').textContent = `${fmtPctLabel(m.meta.realReturnHigh)} Real Return (${fmtPctLabel(m.meta.nomReturnHigh)} Nom · ${fmtPctLabel(m.meta.mbcbpReturnHigh)} MBCBP${rhaHighPart} · ${fmtPctLabel(m.meta.infl)} Infl · ${fmtPctLabel(m.meta.cola)} COLA)`;

    function renderSensRows(list) {
      const future = list.filter(ms => !ms.passed);
      if (!future.length) {
        return `<tr><td colspan="4" style="text-align:center;color:var(--text-muted)">Scenario ages (57–67) already passed</td></tr>`;
      }
      return future.map(ms => {
        const cls = ms.age === 60 ? 'row-age-60' : (ms.age === 65 ? 'row-age-65' : (ms.age === 67 ? 'row-age-67' : ''));
        return `<tr class="${cls}">
          <td>Age ${ms.age}</td>
          <td>${fmtDollar(ms.realNW)}</td>
          <td>${fmtDollar(ms.realMo)}</td>
          <td>${fmtDollar(ms.nw)}</td>
        </tr>`;
      }).join('');
    }
    $('tbody-sens-low').innerHTML = renderSensRows(m.sensitivityLow);
    $('tbody-sens-high').innerHTML = renderSensRows(m.sensitivityHigh);

    // 5. Tax-Bucket Breakdown (matches KPI Focus age: 60 / 65 / 67)
    $('bucket-card-title').textContent = `Age ${state.heroAge} Tax-Bucket Breakdown (Base Return)`;
    $('bucket-th-bal').textContent = `Age ${state.heroAge} Balance`;
    $('bucket-th-real').innerHTML = `Age ${state.heroAge} <span class="th-sub">(Today's $)</span>`;
    window.PilotCharts.renderBucketBar($('bucket-bar'), activeBuckets);
    $('tbody-buckets').innerHTML = activeBuckets.map(b => {
      const pillCls = b.isRHA ? 'tax-rha'
        : (b.tax === 'Tax-Free' ? 'tax-free'
        : (b.tax === 'Capital Gains' ? 'tax-cap'
        : (b.tax.includes('Roth') ? 'tax-ira' : 'tax-ord')));
      return `<tr>
        <td><span class="legend-swatch" style="background:${b.color};margin-right:7px;vertical-align:middle"></span><strong>${b.name}</strong></td>
        <td>${fmtDollar(b.bal)}</td>
        <td>${fmtPct1(b.pct)}</td>
        <td>${fmtDollar(b.real)}</td>
        <td>${fmtDollar(b.realMo)}</td>
        <td><span class="tax-pill ${pillCls}">${b.tax}</span></td>
      </tr>`;
    }).join('');
  }

  /* ---- Tab 1B: Retirement Goal Solver ---- */
  function fmtModeStep(val, kind) {
    if (val === '0' || val === 0) return '0% (None needed)';
    if (val === 'Max First') return 'Max First (Full 402(g))';
    if (val === 'Max') return kind === 'ira' ? 'Max (Full IRA)' : 'Max';
    const num = Number(val);
    if (Number.isFinite(num)) return `${(num * 100).toFixed(1)}% of Pay`;
    return String(val);
  }

  function fmtCompactRecipe(sol, bcLbl) {
    if (!sol || sol.stage === 'passed') return 'Age passed';
    if (sol.stage === 'company_only') return `0% personal (Company ${bcLbl || '18%'} enough!)`;
    if (sol.stage === '401k_only') {
      const k = sol.emp401kMode === 'Max First' ? 'Max 401(k)' : `${(Number(sol.emp401kMode) * 100).toFixed(1)}% 401(k)`;
      return k;
    }
    if (sol.stage === '401k_ira') {
      const i = sol.iraMode === 'Max' ? 'Max IRA' : `${(Number(sol.iraMode) * 100).toFixed(1)}% IRA`;
      return `Max 401(k) + ${i}`;
    }
    if (sol.stage === '401k_ira_brok') {
      return `Max 401(k) + Max IRA + ${(sol.brokeragePct * 100).toFixed(1)}% Brok.`;
    }
    return `Short (${fmtDollar(sol.achievedRealMo)}/mo max)`;
  }

  function fmtEarliestAge(e) {
    if (!e) return 'Beyond 50-yr horizon';
    if (e.alreadyMet) return `Already met (Age ${e.ageYears})`;
    if (e.extraMonths > 0) return `Age ${e.ageYears} yrs ${e.extraMonths} mos (${e.year})`;
    return `Age ${e.ageYears} (${e.year})`;
  }

  function renderRecipeCard(prefix, sol, realRet, nomRet, targetMo, targetAge, applyBtnId) {
    const badgeEl = $(`goal-${prefix}-badge`);
    const subEl = $(`goal-${prefix}-sub`);
    const stepsEl = $(`goal-${prefix}-steps`);
    const compEl = $(`goal-${prefix}-comp`);
    const avgEl = $(`goal-${prefix}-avg`);
    const yr1El = $(`goal-${prefix}-yr1`);
    const footEl = $(`goal-${prefix}-foot`);
    const btnEl = $(applyBtnId);

    subEl.textContent = `${fmtPctLabel(realRet)} Real Return (${fmtPctLabel(nomRet)} Nominal)`;

    if (!sol || sol.stage === 'passed') {
      badgeEl.className = 'tax-pill tax-cap';
      badgeEl.textContent = 'Age Passed';
      stepsEl.innerHTML = `<div class="recipe-step"><span>Select a target age above your current age</span><span class="recipe-step-val">—</span></div>`;
      compEl.textContent = '—';
      avgEl.textContent = '—';
      yr1El.textContent = '—';
      footEl.textContent = '';
      btnEl.disabled = true;
      return;
    }

    let badgeCls = 'tax-free';
    let badgeTxt = 'Goal Achievable';
    if (sol.stage === 'company_only') {
      badgeCls = 'tax-free';
      badgeTxt = '0% Personal Needed';
    } else if (sol.stage === '401k_only') {
      badgeCls = 'tax-free';
      badgeTxt = '401(k) Only';
    } else if (sol.stage === '401k_ira') {
      badgeCls = 'tax-ira';
      badgeTxt = '401(k) + IRA';
    } else if (sol.stage === '401k_ira_brok') {
      badgeCls = 'tax-cap';
      badgeTxt = '401(k) + IRA + Brok.';
    } else if (sol.stage === 'unreachable') {
      badgeCls = 'tax-ord';
      badgeTxt = 'Exceeds 100% Pay';
    }
    badgeEl.className = `tax-pill ${badgeCls}`;
    badgeEl.textContent = badgeTxt;

    const brokTxt = sol.brokeragePct > 0 ? `${(sol.brokeragePct * 100).toFixed(1)}% of Pay` : '0% (None needed)';
    stepsEl.innerHTML = `
      <div class="recipe-step">
        <span>1. Employee 401(k)</span>
        <span class="recipe-step-val tnum ${sol.emp401kMode !== '0' ? 'highlight' : ''}">${fmtModeStep(sol.emp401kMode, '401k')}</span>
      </div>
      <div class="recipe-step">
        <span>2. IRA Contribution</span>
        <span class="recipe-step-val tnum ${sol.iraMode !== '0' ? 'highlight' : ''}">${fmtModeStep(sol.iraMode, 'ira')}</span>
      </div>
      <div class="recipe-step">
        <span>3. Taxable Brokerage</span>
        <span class="recipe-step-val tnum ${sol.brokeragePct > 0 ? 'highlight' : ''}">${brokTxt}</span>
      </div>`;

    compEl.textContent = `${fmtDollar(sol.compOnlyMo)}/mo`;
    avgEl.textContent = fmtPct1(sol.avgEmpPct);
    yr1El.textContent = `${fmtDollar(sol.yr1PersonalMo)}/mo`;

    if (sol.stage === 'unreachable') {
      footEl.textContent = `Max possible at Age ${targetAge}: ${fmtDollar(sol.achievedRealMo)}/mo (try later age or lower spend)`;
      btnEl.disabled = true;
    } else {
      footEl.textContent = `Delivers ${fmtDollar(sol.achievedRealMo)}/mo (${fmtCompact(sol.achievedRealNW)} Today's $) at Age ${targetAge}`;
      btnEl.disabled = false;
    }
  }

  function renderGoalSolver() {
    const targetMo = Math.max(500, Number(state.goalMonthly) || 15000);
    const targetAge = Math.max(25, Math.min(85, Math.round(Number(state.goalAge) || 60)));

    const res = window.PilotEngine.solveRetirementGoal(state.inputs, state.payscales, targetMo, targetAge);
    lastGoalResult = res;

    // Update active quick-select pills
    document.querySelectorAll('[data-goal-mo]').forEach(b => {
      b.classList.toggle('active', Number(b.dataset.goalMo) === targetMo);
    });
    document.querySelectorAll('[data-goal-age]').forEach(b => {
      b.classList.toggle('active', Number(b.dataset.goalAge) === targetAge);
    });

    // Required nest egg box
    $('goal-req-nw').textContent = fmtCompact(res.requiredRealNW);
    const hasReCred = !!(res.targetReRealMo && Math.abs(res.targetReRealMo) >= 0.5);
    const hasPenAct = !!(res.targetPensionActiveMo && res.targetPensionActiveMo >= 0.5);
    const hasPenBridge = !!(res.targetPensionBridgeReserve && res.targetPensionBridgeReserve >= 1);
    if (hasPenBridge) {
      const defAgeLbl = res.targetPensionEarliestDeferredAge ? `Age ${res.targetPensionEarliestDeferredAge}` : 'deferred';
      const extraParts = [];
      if (hasReCred) extraParts.push(`+${fmtDollar(res.targetReRealMo)}/mo rental`);
      if (hasPenAct) extraParts.push(`+${fmtDollar(res.targetPensionActiveMo)}/mo active pension`);
      const extraTxt = extraParts.length ? ` · ${extraParts.join(', ')}` : '';
      $('goal-req-sub').textContent = `${fmtCompact(res.targetPensionPermPort)} perm + ${fmtCompact(res.targetPensionBridgeReserve)} bridge (until ${defAgeLbl} pension)${extraTxt}`;
    } else if (hasReCred || hasPenAct) {
      const credParts = [];
      if (hasReCred) credParts.push(`${fmtDollar(res.targetReRealMo)}/mo rental`);
      if (hasPenAct) credParts.push(`${fmtDollar(res.targetPensionActiveMo)}/mo pension`);
      const netPortMo = Math.max(0, targetMo - (res.targetReRealMo || 0) - (res.targetPensionActiveMo || 0));
      $('goal-req-sub').textContent = `${fmtDollar(netPortMo * 12)}/yr portfolio (+ ${credParts.join(' + ')})`;
    } else {
      $('goal-req-sub').textContent = `${fmtDollar(targetMo * 12)}/yr at ${fmtPctLabel(res.swr)} SWR`;
    }

    // Transparent Other Assets & Income / HYSA flow breakdown in Goal Solver
    const otherBannerEl = $('goal-other-banner');
    const hasAnyOther = !!(res.meta.hasPensions || res.meta.hasRealEstate || res.meta.hasHYSA);
    if (otherBannerEl) {
      if (!hasAnyOther || !res.currentAtTarget) {
        otherBannerEl.style.display = 'none';
        otherBannerEl.innerHTML = '';
      } else {
        const items = [];
        const swrVal = res.swr > 0 ? res.swr : 0.04;
        const pens = res.meta.pensions || [];
        const hasReinvPen = pens.some(p => p.monthlyAmount > 0 && p.reinvest);
        const beyondBridgePens = pens.filter(p => p.monthlyAmount > 0 && p.startAge > targetAge && ((p.startAge - targetAge) * swrVal >= 1));

        if (hasPenAct) {
          const nwSaved = (res.targetPensionActiveMo * 12) / swrVal;
          const reinvTxt = hasReinvPen ? ' · also reinvests into Brokerage while working' : '';
          items.push(`<div class="goal-other-row"><span><strong>Active Pensions (at Age ${targetAge}):</strong> +${fmtDollar(res.targetPensionActiveMo)}/mo Today's $${reinvTxt}</span><span class="goal-other-impact tnum">−${fmtCompact(nwSaved)} Nest Egg</span></div>`);
        }
        if (hasPenBridge) {
          const nwSaved = (res.targetPensionBridgeCreditMo * 12) / swrVal;
          const defAge = res.targetPensionEarliestDeferredAge;
          const gapYrs = defAge ? Math.max(0, defAge - targetAge) : 0;
          items.push(`<div class="goal-other-row"><span><strong>Deferred Pension Bridge (starts Age ${defAge}, ${gapYrs}-yr gap):</strong> ${fmtDollar(res.targetPensionDeferredAppliedMo)}/mo → +${fmtDollar(res.targetPensionBridgeCreditMo)}/mo net credit (${fmtCompact(res.targetPensionPermPort)} perm + ${fmtCompact(res.targetPensionBridgeReserve)} cash bridge)</span><span class="goal-other-impact tnum">−${fmtCompact(nwSaved)} Nest Egg</span></div>`);
        }
        if (beyondBridgePens.length) {
          const labels = beyondBridgePens.map(p => `${escapeHtmlAttr(p.name)} (Age ${p.startAge})`).join(', ');
          items.push(`<div class="goal-other-row"><span><strong>Deferred Beyond Bridge Window:</strong> ${labels} — gap exceeds ${fmtPctLabel(swrVal)} SWR horizon at Age ${targetAge}</span><span class="goal-other-impact is-neutral">$0 bridge credit</span></div>`);
        }
        if (hasReinvPen && !hasPenAct) {
          items.push(`<div class="goal-other-row"><span><strong>Reinvested Pension:</strong> Active pension payments before Age ${targetAge} compound inside Brokerage</span><span class="goal-other-impact is-neutral">Boosts Portfolio</span></div>`);
        }
        if (hasReCred) {
          const nwSaved = (res.targetReRealMo * 12) / swrVal;
          const reReinvTxt = res.meta.reReinvestCashFlow ? ' · annual CF also reinvests into Brokerage' : '';
          const signTxt = res.targetReRealMo >= 0 ? '+' : '−';
          const impactTxt = res.targetReRealMo >= 0 ? `−${fmtCompact(nwSaved)} Nest Egg` : `+${fmtCompact(Math.abs(nwSaved))} Nest Egg`;
          items.push(`<div class="goal-other-row"><span><strong>Rental Cash Flow (at Age ${targetAge}):</strong> ${signTxt}${fmtDollar(Math.abs(res.targetReRealMo))}/mo Today's $${reReinvTxt}</span><span class="goal-other-impact${res.targetReRealMo < 0 ? ' is-neutral' : ''} tnum">${impactTxt}</span></div>`);
        }
        if (res.meta.hasHYSA) {
          const hysaRealVal = Math.max(0, res.currentAtTarget.hysaReal || 0);
          const hysaTxt = hysaRealVal >= 1 ? fmtCompact(hysaRealVal) : '';
          items.push(`<div class="goal-other-row"><span><strong>HYSA / Cash${hysaTxt ? ` (${hysaTxt} at Age ${targetAge})` : ''}:</strong> Emergency fund tracked in Net Worth only (fixed ${fmtPctLabel(res.meta.hysaReturn)}, excluded from SWR)</span><span class="goal-other-impact is-neutral">Excluded from SWR</span></div>`);
        }
        if (res.meta.hasRealEstate) {
          const reEqReal = Math.max(0, res.currentAtTarget.reEquityReal || 0);
          const eqTxt = reEqReal >= 1 ? fmtCompact(reEqReal) : '';
          items.push(`<div class="goal-other-row"><span><strong>Real Estate Equity${eqTxt ? ` (${eqTxt} at Age ${targetAge})` : ''}:</strong> Tracked in Net Worth only (illiquid equity excluded from SWR)</span><span class="goal-other-impact is-neutral">Excluded from SWR</span></div>`);
        }

        if (items.length) {
          otherBannerEl.style.display = '';
          const bannerTitle = (res.meta.hasPensions || res.meta.hasRealEstate)
            ? `Other Assets &amp; Income Flow (Age ${targetAge})`
            : `Emergency Fund / HYSA Note (Age ${targetAge})`;
          otherBannerEl.innerHTML = `<div class="goal-other-title">${bannerTitle}</div><div class="goal-other-items">${items.join('')}</div>`;
        } else {
          otherBannerEl.style.display = 'none';
          otherBannerEl.innerHTML = '';
        }
      }
    }

    const bandLbl = fmtPctLabel(res.meta.sensBand);
    const bcLbl = res.meta.bcSteppedTo18 ? '17%→18%' : fmtPctLabel(res.meta.bcRate);
    const spLbl = res.meta.spouse401kEnabled ? ' + Spouse 401(k)' : '';
    const hasPenFlow = !!(res.meta.hasPensions);
    const hasRentFlow = !!(res.meta.hasInvestmentProperty);
    const otherRecipeLbl = (hasPenFlow && hasRentFlow)
      ? ' + Pension + Rental'
      : (hasPenFlow ? ' + Pension' : (hasRentFlow ? ' + Rental' : ''));
    const otherMatrixLbl = (hasPenFlow && hasRentFlow)
      ? ' + Other Inc.'
      : (hasPenFlow ? ' + Pension' : (hasRentFlow ? ' + Rental' : ''));
    $('goal-base-comp-lbl').textContent = `Company ${bcLbl}${spLbl} + Current Bal.${otherRecipeLbl || ' Alone'}`;
    $('goal-low-comp-lbl').textContent = `Company ${bcLbl}${spLbl} + Current Bal.${otherRecipeLbl || ' Alone'}`;
    $('goal-low-badge-chip').textContent = `-${bandLbl} Return`;
    $('goal-matrix-comp-th').textContent = `Company ${bcLbl}${spLbl}${otherMatrixLbl || ' Alone'}`;
    $('goal-matrix-low-th').textContent = `Conservative (-${bandLbl}) Recipe`;
    const applyLowBtn = $('btn-apply-low');
    if (applyLowBtn && applyLowBtn.textContent !== 'Applied ✓') {
      applyLowBtn.textContent = `Apply -${bandLbl} Recipe`;
      applyLowBtn.dataset.origLabel = `Apply -${bandLbl} Recipe`;
    }

    // Current plan status banner
    const bannerEl = $('goal-status-banner');
    if (!res.currentAtTarget) {
      bannerEl.className = 'goal-status-banner needs-more';
      $('goal-status-title').textContent = `Age ${targetAge} is outside your projection range (currently Age ${res.meta.startAge}).`;
      $('goal-status-detail').textContent = `Pick a target retirement age higher than ${res.meta.startAge} to solve your required savings rate.`;
    } else {
      const curEffMo = res.currentAtTarget.effectiveRealMo !== undefined ? res.currentAtTarget.effectiveRealMo : res.currentAtTarget.realMo;
      const diff = curEffMo - targetMo;
      const onTrack = diff >= -0.5;
      bannerEl.className = `goal-status-banner ${onTrack ? 'on-track' : 'needs-more'}`;
      if (onTrack) {
        $('goal-status-title').textContent = `On Track! Your current sidebar plan delivers ${fmtDollar(curEffMo)}/mo at Age ${targetAge} (+${fmtDollar(diff)}/mo surplus).`;
      } else {
        $('goal-status-title').textContent = `Current plan projects ${fmtDollar(curEffMo)}/mo at Age ${targetAge} (${fmtDollar(Math.abs(diff))}/mo short of ${fmtDollar(targetMo)}/mo).`;
      }
      const lowEffMo = res.currentAtTargetLow
        ? (res.currentAtTargetLow.effectiveRealMo !== undefined ? res.currentAtTargetLow.effectiveRealMo : res.currentAtTargetLow.realMo)
        : null;
      const lowMoTxt = lowEffMo !== null ? fmtDollar(lowEffMo) + '/mo' : '—';
      const bridgeNote = hasPenBridge
        ? ` Includes ${fmtDollar(res.targetPensionBridgeCreditMo)}/mo net bridge credit for your Age ${res.targetPensionEarliestDeferredAge} pension.`
        : '';
      $('goal-status-detail').textContent = `At -${bandLbl} conservative return, your current plan delivers ${lowMoTxt} at Age ${targetAge}.${bridgeNote} See exact recipes below to hit ${fmtDollar(targetMo)}/mo cleanly.`;
    }

    $('goal-earliest-val').textContent = fmtEarliestAge(res.earliestBase);
    $('goal-earliest-low').textContent = `-${bandLbl} Return: ${fmtEarliestAge(res.earliestLow)}`;

    // Side-by-side recipe cards
    renderRecipeCard('base', res.baseSol, res.meta.realReturnBase, res.meta.nomReturnBase, targetMo, targetAge, 'btn-apply-base');
    renderRecipeCard('low', res.lowSol, res.meta.realReturnLow, res.meta.nomReturnLow, targetMo, targetAge, 'btn-apply-low');

    // Age comparison matrix
    $('goal-matrix-sub').textContent = (hasPenFlow || hasRentFlow)
      ? `Minimum savings waterfall needed to generate ${fmtDollar(targetMo)}/mo in Today's $ (after rental cash flow & pension / bridge credits at each age)`
      : `Minimum savings waterfall needed to generate ${fmtDollar(targetMo)}/mo (${fmtCompact(res.requiredRealNW)} Today's $ at ${fmtPctLabel(res.swr)} SWR) at each age`;
    $('tbody-goal-matrix').innerHTML = res.matrix.map(row => {
      const isSelected = row.age === targetAge;
      const cls = isSelected ? 'row-age-60' : (row.age === 65 ? 'row-age-65' : '');
      return `<tr class="${cls}">
        <td><strong>Age ${row.age}</strong></td>
        <td>${fmtDollar(row.base.compOnlyMo)}/mo</td>
        <td><strong>${fmtCompactRecipe(row.base, bcLbl)}</strong></td>
        <td>${fmtPct1(row.base.avgEmpPct)}</td>
        <td>${fmtCompactRecipe(row.low, bcLbl)}</td>
        <td><button type="button" class="btn btn-sm goal-pick-age" data-pick-age="${row.age}" ${isSelected ? 'disabled style="opacity:.45"' : ''}>${isSelected ? 'Selected' : 'Select'}</button></td>
      </tr>`;
    }).join('');

    $('tbody-goal-matrix').querySelectorAll('.goal-pick-age').forEach(btn => {
      btn.addEventListener('click', () => {
        const a = Number(btn.dataset.pickAge);
        state.goalAge = a;
        $('in-goalAge').value = a;
        $('sl-goalAge').value = Math.min(67, Math.max(45, a));
        saveState();
        renderGoalSolver();
      });
    });
    syncGoalBannerWrap();
  }

  function syncGoalBannerWrap() {
    const banner = $('goal-status-banner');
    if (!banner || banner.offsetParent === null) return;
    const mainEl = banner.querySelector('.goal-status-main');
    const rightEl = banner.querySelector('.goal-status-earliest');
    if (!mainEl || !rightEl) return;
    rightEl.classList.remove('is-wrapped');
    if (rightEl.offsetTop > mainEl.offsetTop + 4) {
      rightEl.classList.add('is-wrapped');
    }
  }

  function applyRecipe(sol, btnEl) {
    if (!sol || sol.stage === 'passed' || sol.stage === 'unreachable') return;
    state.inputs.emp401kMode = String(sol.emp401kMode);
    state.inputs.iraMode = String(sol.iraMode);
    const solvedBrokPct = Number(sol.brokeragePct) || 0;
    if (solvedBrokPct > 0) {
      state.inputs.brokerageMode = 'pct';
      state.inputs.brokeragePct = solvedBrokPct;
    } else {
      state.inputs.brokerageMode = 'none';
      state.inputs.brokeragePct = 0;
      state.inputs.brokerageFixedAmount = 0;
    }
    syncDomFromState();
    recalculate();
    if (btnEl) {
      const orig = btnEl.dataset.origLabel || btnEl.textContent;
      btnEl.dataset.origLabel = orig;
      btnEl.textContent = 'Applied ✓';
      setTimeout(() => { btnEl.textContent = orig; }, 1800);
    }
  }

  /* ---- Tab 2: Year-by-Year Ledger (capped at Age 67 + inline Balance & Contribution overrides) ---- */
  const BAL_TO_START_KEY = {
    trad401k: 'balTrad401k',
    roth401k: 'balRoth401k',
    ira: 'balIRA',
    hsa: 'balHSA',
    brokerage: 'balBrokerage',
    mbcbp: 'balMBCBP',
    rha: 'balRHA',
    hysa: 'balHYSA'
  };

  function countNestedOverrides(map) {
    let n = 0;
    if (!map || typeof map !== 'object') return 0;
    for (const yr of Object.keys(map)) {
      const row = map[yr];
      if (row && typeof row === 'object') {
        n += Object.keys(row).filter(k => row[k] !== undefined && row[k] !== '').length;
      }
    }
    return n;
  }

  function renderEditableCell(kind, yr, idx, field, numVal, ovMap, extraCls, customTip) {
    const ovRow = ovMap && ovMap[String(yr)];
    const hasOv = idx > 0 && ovRow && ovRow[field] !== undefined && ovRow[field] !== '';
    const ovRaw = hasOv ? ovRow[field] : null;
    const isDelta = hasOv && typeof ovRaw === 'string' && /^[+-]/.test(ovRaw.trim());
    const dispVal = fmtDollar(numVal);
    const editVal = hasOv ? String(ovRaw) : String(Math.round(numVal || 0));
    const deltaSign = isDelta ? (ovRaw.trim().startsWith('-') ? '−' : '+') : '';
    const tipTxt = isDelta
      ? `Manual adjustment (${deltaSign}${fmtDollar(Math.abs(Number(ovRaw)))}). Click to edit or clear to restore auto.`
      : (hasOv
        ? 'Manual override. Click to edit or clear cell to restore auto-calculation.'
        : (customTip
          ? customTip
          : (kind === 'bal'
            ? 'Click to override balance, or prefix with + or - to add/subtract a one-time adjustment (e.g., windfall or expense).'
            : 'Click to override this year\'s contribution.')));
    const cls = `ledger-num-input${extraCls ? ' ' + extraCls : ''}${hasOv ? ' is-overridden' : ''}`;
    return `<td><input type="text" inputmode="numeric" class="${cls}" data-kind="${kind}" data-yr="${yr}" data-idx="${idx}" data-field="${field}" data-disp="${dispVal}" data-edit="${editVal}" value="${dispVal}" title="${escapeHtmlAttr(tipTxt)}" aria-label="${field} ${yr}" /></td>`;
  }

  function commitLedgerInput(inp) {
    const raw = inp.value.trim();
    const orig = inp.dataset.origVal;
    if (raw === orig) {
      inp.value = inp.dataset.disp;
      return;
    }
    const kind = inp.dataset.kind;
    const yr = String(inp.dataset.yr);
    const idx = Number(inp.dataset.idx);
    const field = inp.dataset.field;
    const cleaned = raw.replace(/[$,\s]/g, '');

    if (kind === 'bal') {
      if (idx === 0) {
        // Year 0 starting balance maps directly to sidebar Current Balances
        const startKey = BAL_TO_START_KEY[field];
        if (!startKey) { inp.value = inp.dataset.disp; return; }
        let nextVal;
        if (cleaned === '') {
          nextVal = 0;
        } else if (/^[+-]\d+(\.\d+)?$/.test(cleaned)) {
          nextVal = Math.max(0, (Number(state.inputs[startKey]) || 0) + Number(cleaned));
        } else {
          const parsed = Number(cleaned);
          if (!Number.isFinite(parsed) || parsed < 0) { inp.value = inp.dataset.disp; return; }
          nextVal = parsed;
        }
        state.inputs[startKey] = Math.round(nextVal);
        syncDomFromState();
        recalculate();
        return;
      }

      if (!state.inputs.balanceOverrides) state.inputs.balanceOverrides = {};
      if (cleaned === '') {
        if (state.inputs.balanceOverrides[yr]) {
          delete state.inputs.balanceOverrides[yr][field];
          if (Object.keys(state.inputs.balanceOverrides[yr]).length === 0) {
            delete state.inputs.balanceOverrides[yr];
          }
        }
        recalculate();
        return;
      }

      if (/^[+-]\d+(\.\d+)?$/.test(cleaned)) {
        const sign = cleaned[0];
        const mag = Math.round(Math.abs(Number(cleaned)));
        if (!state.inputs.balanceOverrides[yr]) state.inputs.balanceOverrides[yr] = {};
        state.inputs.balanceOverrides[yr][field] = sign + String(mag);
        recalculate();
        return;
      }

      const parsed = Number(cleaned);
      if (!Number.isFinite(parsed) || parsed < 0) {
        inp.value = inp.dataset.disp;
        return;
      }
      if (!state.inputs.balanceOverrides[yr]) state.inputs.balanceOverrides[yr] = {};
      state.inputs.balanceOverrides[yr][field] = Math.round(parsed);
      recalculate();
      return;
    }

    if (kind === 'contrib') {
      if (!state.inputs.contribOverrides) state.inputs.contribOverrides = {};
      if (cleaned === '') {
        if (state.inputs.contribOverrides[yr]) {
          delete state.inputs.contribOverrides[yr][field];
          if (Object.keys(state.inputs.contribOverrides[yr]).length === 0) {
            delete state.inputs.contribOverrides[yr];
          }
        }
        recalculate();
        return;
      }
      let nextVal;
      if (/^[+-]\d+(\.\d+)?$/.test(cleaned)) {
        const baseVal = Number(inp.dataset.edit) || 0;
        nextVal = Math.max(0, baseVal + Number(cleaned));
      } else {
        const parsed = Number(cleaned);
        if (!Number.isFinite(parsed) || parsed < 0) {
          inp.value = inp.dataset.disp;
          return;
        }
        nextVal = parsed;
      }
      if (field === 'spouse401k' && lastModel) {
        const matchRow = lastModel.rows.find(r => String(r.year) === yr);
        if (matchRow && matchRow.contrib && matchRow.contrib.spouseMaxCap > 0) {
          nextVal = Math.min(nextVal, matchRow.contrib.spouseMaxCap);
        }
      }
      if (!state.inputs.contribOverrides[yr]) state.inputs.contribOverrides[yr] = {};
      state.inputs.contribOverrides[yr][field] = Math.round(nextVal);
      recalculate();
    }
  }

  function wireLedgerInputs(tbody) {
    tbody.querySelectorAll('.ledger-num-input').forEach(inp => {
      inp.addEventListener('focus', () => {
        inp.dataset.origVal = inp.dataset.edit;
        inp.value = inp.dataset.edit;
      });
      inp.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          inp.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          inp.value = inp.dataset.origVal;
          inp.blur();
        }
      });
      inp.addEventListener('blur', () => commitLedgerInput(inp));
    });
  }

  function renderLedger(m) {
    const mode = state.activeLedger;
    const thead = $('ledger-thead');
    const tbody = $('ledger-tbody');
    const hintEl = $('ledger-hint');
    const clearBtn = $('btn-clear-overrides');
    const seats = window.PilotData.SEAT_LIST;
    const displayRows = m.rows.filter(r => r.age <= 67);

    const balCount = countNestedOverrides(state.inputs.balanceOverrides);
    const contribCount = countNestedOverrides(state.inputs.contribOverrides);
    const seatCount = Object.keys(state.inputs.seatOverrides || {}).length;

    if (mode === 'balances') {
      clearBtn.style.display = balCount > 0 ? 'inline-flex' : 'none';
      clearBtn.textContent = `Clear Balance Overrides (${balCount})`;
      hintEl.textContent = 'Tip: Click any balance cell to enter a custom value, or prefix with + or - to add or subtract a one-time adjustment (such as a windfall or major expense). Clear a cell to restore auto-calculation. Shown through Age 67.';
    } else if (mode === 'contributions') {
      clearBtn.style.display = contribCount > 0 ? 'inline-flex' : 'none';
      clearBtn.textContent = `Clear Contrib Overrides (${contribCount})`;
      hintEl.textContent = 'Tip: Click any contribution cell to set a custom annual dollar amount (e.g., lower early-career contributions). Clear a cell to restore auto-calculation. Shown through Age 67.';
    } else if (mode === 'income') {
      clearBtn.style.display = seatCount > 0 ? 'inline-flex' : 'none';
      clearBtn.textContent = `Clear Seat Overrides (${seatCount})`;
      hintEl.textContent = 'Tip: Change any row\'s Position dropdown to override a single year\'s aircraft seat without altering your sidebar milestones. Hover any Pay Rate to see active COLA vs. 2-year negotiation pause years. Shown through Age 67.';
    } else {
      clearBtn.style.display = 'none';
      if (m.meta.startYear >= 2023 && m.meta.startYear <= 2026) {
        const dcNote = m.meta.bcSteppedTo18 ? ' (plus 17%→18% PRAP DC in Jan 2026)' : '';
        hintEl.textContent = `${m.meta.startYear}–2027 use official published IRS limits${dcNote}; 2028+ automatically index by your Inflation Rate and floor to statutory IRS increments. Shown through Age 67.`;
      } else {
        hintEl.textContent = 'Annual IRS limits automatically index by your Inflation Rate and floor to statutory IRS increments. Shown through Age 67.';
      }
    }

    if (!displayRows.length) {
      thead.innerHTML = '<tr><th>Year-by-Year Schedule</th></tr>';
      tbody.innerHTML = '<tr><td style="text-align:center;color:var(--text-muted);padding:18px">Current age is already above Age 67.</td></tr>';
      return;
    }

    const ledgerTable = $('ledger-table');
    if (ledgerTable) {
      ledgerTable.classList.toggle('ledger-compact', mode === 'balances' || mode === 'contributions');
    }

    function colSizeClass(maxVal, isContrib) {
      if (maxVal < 0.5) return 'is-col-zero';
      if (maxVal < 100000) return 'is-col-sm';
      if (maxVal < 1000000) return 'is-col-md';
      return isContrib ? 'is-col-md' : 'is-col-lg';
    }

    if (mode === 'balances') {
      const showHSA = !!m.meta.hasHSA;
      const showRHA = !!m.meta.hasRHA;
      const showHYSA = !!m.meta.hasHYSA;
      const showRE = !!m.meta.hasRealEstate;
      const maxCol = key => displayRows.reduce((mx, r) => Math.max(mx, Number(r.bal[key]) || 0), 0);
      const clsMap = {
        trad401k: colSizeClass(maxCol('trad401k'), false),
        roth401k: colSizeClass(maxCol('roth401k'), false),
        ira: colSizeClass(maxCol('ira'), false),
        hsa: colSizeClass(maxCol('hsa'), false),
        brokerage: colSizeClass(maxCol('brokerage'), false),
        mbcbp: colSizeClass(maxCol('mbcbp'), false),
        rha: colSizeClass(maxCol('rha'), false),
        hysa: colSizeClass(maxCol('hysa'), false)
      };
      thead.innerHTML = `<tr>
        <th>Age</th><th>Year</th><th>Total<br>Net Worth</th><th>Today's $</th>
        <th>Traditional<br>401(k)</th><th>Roth<br>401(k)</th><th>IRA</th><th>Brokerage</th><th>MBCBP</th>${showRHA ? '<th>HRA /<br>RHA</th>' : ''}${showHSA ? '<th>HSA</th>' : ''}${showHYSA ? '<th>HYSA /<br>Cash</th>' : ''}${showRE ? '<th>Real Estate<br>Equity</th>' : ''}<th>Cum.<br>Saved</th>
      </tr>`;
      const ovMap = state.inputs.balanceOverrides || {};
      tbody.innerHTML = displayRows.map(r => {
        const cls = r.age === 60 ? 'row-age-60' : (r.age === 65 ? 'row-age-65' : (r.age === 67 ? 'row-age-67' : ''));
        const reTip = (showRE && r.re)
          ? `Value: ${fmtDollar(r.re.value)} − Debt: ${fmtDollar(r.re.debt)} (Principal paid this yr: +${fmtDollar(r.re.principalPaid)})`
          : '';
        return `<tr class="${cls}">
          <td>${r.age}</td><td>${r.year}</td>
          <td><strong>${fmtDollar(r.bal.totalNW)}</strong></td>
          <td>${fmtDollar(r.bal.realNW)}</td>
          ${renderEditableCell('bal', r.year, r.idx, 'trad401k', r.bal.trad401k, ovMap, clsMap.trad401k)}
          ${renderEditableCell('bal', r.year, r.idx, 'roth401k', r.bal.roth401k, ovMap, clsMap.roth401k)}
          ${renderEditableCell('bal', r.year, r.idx, 'ira', r.bal.ira, ovMap, clsMap.ira)}
          ${renderEditableCell('bal', r.year, r.idx, 'brokerage', r.bal.brokerage, ovMap, clsMap.brokerage)}
          ${renderEditableCell('bal', r.year, r.idx, 'mbcbp', r.bal.mbcbp, ovMap, clsMap.mbcbp)}
          ${showRHA ? renderEditableCell('bal', r.year, r.idx, 'rha', r.bal.rha || 0, ovMap, clsMap.rha) : ''}
          ${showHSA ? renderEditableCell('bal', r.year, r.idx, 'hsa', r.bal.hsa || 0, ovMap, clsMap.hsa) : ''}
          ${showHYSA ? renderEditableCell('bal', r.year, r.idx, 'hysa', r.bal.hysa || 0, ovMap, clsMap.hysa) : ''}
          ${showRE ? `<td title="${escapeHtmlAttr(reTip)}">${fmtDollar(r.bal.realEstate || 0)}</td>` : ''}
          <td>${fmtDollar(r.bal.cumSaved)}</td>
        </tr>`;
      }).join('');
      wireLedgerInputs(tbody);
    } else if (mode === 'contributions') {
      const showSpouse = !!m.meta.spouse401kEnabled;
      const showHSA = !!m.meta.hasHSA;
      const showRHA = !!m.meta.hasRHA;
      const showHYSA = !!m.meta.hasHYSA;
      const maxCol = key => displayRows.reduce((mx, r) => Math.max(mx, Number(r.contrib[key]) || 0), 0);
      const clsMap = {
        ira: colSizeClass(maxCol('ira'), true),
        hsa: colSizeClass(maxCol('hsa'), true),
        emp401k: colSizeClass(maxCol('emp401k'), true),
        coTrad: colSizeClass(maxCol('coTrad'), true),
        coRoth: colSizeClass(maxCol('coRoth'), true),
        mbcbp: colSizeClass(maxCol('mbcbp'), true),
        rha: colSizeClass(maxCol('rha'), true),
        brokerage: colSizeClass(maxCol('brokerage'), true),
        hysa: colSizeClass(maxCol('hysa'), true),
        spouse401k: colSizeClass(maxCol('spouse401k'), true)
      };
      thead.innerHTML = `<tr>
        <th>Age</th><th>Year</th><th>Company<br>Trad</th><th>Company<br>Roth</th>
        <th>Employee<br>401(k)</th>${showSpouse ? '<th>Spouse<br>401(k)</th>' : ''}<th>IRA</th><th>Brokerage</th><th>MBCBP<br>Spill</th>${showRHA ? '<th>HRA /<br>RHA</th>' : ''}${showHSA ? '<th>HSA</th>' : ''}${showHYSA ? '<th>HYSA /<br>Cash</th>' : ''}<th>Total<br>Saved</th><th>Emp %</th>
      </tr>`;
      const ovMap = state.inputs.contribOverrides || {};
      tbody.innerHTML = displayRows.map(r => {
        const cls = r.age === 60 ? 'row-age-60' : (r.age === 65 ? 'row-age-65' : (r.age === 67 ? 'row-age-67' : ''));
        let yrBadge = '';
        if (r.milLeave) {
          const accTot = (r.milAccruedPrap || 0) + (r.milAccruedMbcbp || 0) + (r.milAccruedRha || 0);
          const milTip = `Military Leave (USERRA): Airline pay & Employee 401(k) deferrals paused (IRA & Brokerage continue). Accrued ${fmtDollar(accTot)} in Company PRAP/Spill (0% lost earnings) for lump-sum deposit in ${m.meta.milReturnYear}.`;
          yrBadge = `<span class="mil-badge" title="${escapeHtmlAttr(milTip)}">Mil</span>`;
        } else if (r.milMakeupTotal > 0) {
          const mbcTxt = r.milMakeupMbcbp > 0 ? ` + ${fmtDollar(r.milMakeupMbcbp)} MBCBP` : '';
          const rhaTxt = r.milMakeupRha > 0 ? ` + ${fmtDollar(r.milMakeupRha)} RHA` : '';
          const retTip = `USERRA Return Make-Up (IRC § 414(u)): Includes ${fmtDollar(r.milMakeupPrap)} PRAP${mbcTxt}${rhaTxt} lump sum from ${m.meta.milLeaveStart}–${m.meta.milLeaveEnd} military leave.`;
          yrBadge = `<span class="userra-badge" title="${escapeHtmlAttr(retTip)}">USERRA</span>`;
        }
        const hsaTip = r.age >= 65
          ? 'Age 65+: HSA contributions stop upon Medicare eligibility (IRC § 223(b)(7)). Click to override.'
          : (r.milLeave
            ? 'Paused during Military Leave (Tricare ineligible for HSA). Click to override.'
            : (r.age >= 55 && state.inputs.catchup50 && (r.contrib.hsa || 0) > 0.5
              ? 'Includes +$1,000 Age 55+ HSA catch-up. Click to override.'
              : ''));
        const empTip = (r.contrib.empAfterTax || 0) > 0.5
          ? `402(g)/CU: ${fmtDollar(Math.max(0, r.contrib.emp401k - r.contrib.empAfterTax))} + After-Tax (Roth): ${fmtDollar(r.contrib.empAfterTax)}. Click to override.`
          : '';
        const vacPrapTip = (r.contrib.vacToPrap || 0) > 0.5
          ? `Includes ${fmtDollar(r.contrib.vacToPrap)} Vacation Forfeiture. Click to override.`
          : '';
        const coTradTip = (vacPrapTip && r.contrib.coTrad > 0 && r.contrib.coRoth === 0) ? vacPrapTip : '';
        const coRothTip = (vacPrapTip && r.contrib.coRoth > 0) ? vacPrapTip : '';
        const mbcParts = [];
        const mbcSpillPart = Math.max(0, (r.contrib.mbcbp || 0) - (r.contrib.vacToCbp || 0) - (r.milMakeupMbcbp || 0));
        if (mbcSpillPart > 0.5) mbcParts.push(`${fmtDollar(mbcSpillPart)} 401(a)(17) spill`);
        if ((r.contrib.vacToCbp || 0) > 0.5) mbcParts.push(`${fmtDollar(r.contrib.vacToCbp)} Vac. Forfeit`);
        if ((r.milMakeupMbcbp || 0) > 0.5) mbcParts.push(`${fmtDollar(r.milMakeupMbcbp)} USERRA`);
        const mbcTip = ((r.contrib.vacToCbp || 0) > 0.5 || (r.milMakeupMbcbp || 0) > 0.5)
          ? `MBCBP: ${mbcParts.join(' + ')}. Click to override.`
          : '';
        const rhaParts = [];
        if ((r.contrib.rhaHourly || 0) > 0.5) rhaParts.push(`${fmtDollar(r.contrib.rhaHourly)} ($1/hr)`);
        if ((r.contrib.spill415c || 0) > 0.5) rhaParts.push(`${fmtDollar(r.contrib.spill415c)} 415(c) spill`);
        const rha401 = Math.max(0, (r.contrib.rha || 0) - (r.contrib.rhaHourly || 0) - (r.contrib.spill415c || 0) - (r.milMakeupRha || 0));
        if (rha401 > 0.5) rhaParts.push(`${fmtDollar(rha401)} 401(a)(17) spill`);
        if ((r.milMakeupRha || 0) > 0.5) rhaParts.push(`${fmtDollar(r.milMakeupRha)} USERRA`);
        const rhaTip = rhaParts.length ? `HRA / RHA: ${rhaParts.join(' + ')}. Click to override.` : '';
        return `<tr class="${cls}">
          <td>${r.age}</td><td>${r.year}${yrBadge}</td>
          ${renderEditableCell('contrib', r.year, r.idx + 1, 'coTrad', r.contrib.coTrad, ovMap, clsMap.coTrad, coTradTip)}
          ${renderEditableCell('contrib', r.year, r.idx + 1, 'coRoth', r.contrib.coRoth, ovMap, clsMap.coRoth, coRothTip)}
          ${renderEditableCell('contrib', r.year, r.idx + 1, 'emp401k', r.contrib.emp401k, ovMap, clsMap.emp401k, empTip)}
          ${showSpouse ? renderEditableCell('contrib', r.year, r.idx + 1, 'spouse401k', r.contrib.spouse401k, ovMap, clsMap.spouse401k) : ''}
          ${renderEditableCell('contrib', r.year, r.idx + 1, 'ira', r.contrib.ira, ovMap, clsMap.ira)}
          ${renderEditableCell('contrib', r.year, r.idx + 1, 'brokerage', r.contrib.brokerage, ovMap, clsMap.brokerage)}
          ${renderEditableCell('contrib', r.year, r.idx + 1, 'mbcbp', r.contrib.mbcbp, ovMap, clsMap.mbcbp, mbcTip)}
          ${showRHA ? renderEditableCell('contrib', r.year, r.idx + 1, 'rha', r.contrib.rha || 0, ovMap, clsMap.rha, rhaTip) : ''}
          ${showHSA ? renderEditableCell('contrib', r.year, r.idx + 1, 'hsa', r.contrib.hsa || 0, ovMap, clsMap.hsa, hsaTip) : ''}
          ${showHYSA ? renderEditableCell('contrib', r.year, r.idx + 1, 'hysa', r.contrib.hysa || 0, ovMap, clsMap.hysa) : ''}
          <td><strong>${fmtDollar(r.contrib.total)}</strong></td>
          <td>${fmtPct1(r.contrib.empPct)}</td>
        </tr>`;
      }).join('');
      wireLedgerInputs(tbody);
    } else if (mode === 'income') {
      const showRentalCF = !!m.meta.hasInvestmentProperty;
      const showPension = !!m.meta.hasPensions;
      thead.innerHTML = `<tr>
        <th>Age</th><th>Year</th><th>Longevity</th><th>Position</th>
        <th>Pay Rate</th><th>Monthly Pay</th><th>Annual Pay <span class="th-sub">(w/ PS)</span></th><th>Annual <span class="th-sub">(Today's $)</span></th>${showRentalCF ? '<th>Rental<br>Cash Flow</th>' : ''}${showPension ? '<th>Pension /<br>Fixed</th>' : ''}<th>Cum. Earnings</th>
      </tr>`;
      tbody.innerHTML = displayRows.map(r => {
        const cls = r.age === 60 ? 'row-age-60' : (r.age === 65 ? 'row-age-65' : (r.age === 67 ? 'row-age-67' : ''));
        const isOverridden = !!(state.inputs.seatOverrides && state.inputs.seatOverrides[String(r.year)]);
        const colaCnt = r.colaYears || 0;
        const rateTip = r.milLeave
          ? `${r.year}: Military Leave (USERRA deemed rate — longevity continues accruing; airline pay $0 while on orders; ${fmtDollar((r.milAccruedPrap || 0) + (r.milAccruedMbcbp || 0))} PRAP/MBCBP accrued for ${m.meta.milReturnYear} return)`
          : (r.colaPhase === 'contract'
            ? `${r.year}: Scheduled Pay Scale contract rate`
            : (r.colaPhase === 'active'
              ? `${r.year}: Active contract COLA (+${fmtPctLabel(m.meta.cola)}; ${colaCnt} cumulative COLA ${colaCnt === 1 ? 'raise' : 'raises'})`
              : `${r.year}: Negotiation pause (0% COLA; ${colaCnt} cumulative COLA ${colaCnt === 1 ? 'raise' : 'raises'})`));
        const incBadge = r.milLeave
          ? `<span class="mil-badge" title="On Military Leave (AGR / Orders) — airline pay $0; USERRA PRAP make-up deposits in ${m.meta.milReturnYear}">Mil</span>`
          : '';
        const cfTip = (showRentalCF && r.re)
          ? `Run-rate: ${fmtDollar(r.re.cashFlowMo)}/mo (${fmtDollar(r.re.cashFlowMoReal)}/mo in Today's $)`
          : '';
        const penTip = (showPension && r.pension && r.pension.annual > 0)
          ? `${fmtDollar(r.pension.mo)}/mo (${fmtDollar(r.pension.moReal)}/mo in Today's $)`
          : '';
        const hrsBadge = (r.hoursPerMonth && Math.abs(r.hoursPerMonth - state.inputs.hoursPerMonth) > 0.01)
          ? `<span class="ledger-hrs-badge" title="Training Center fixed credit: ${r.hoursPerMonth} hrs/mo (overrides sidebar ${state.inputs.hoursPerMonth} hrs/mo)">${r.hoursPerMonth}h</span>`
          : '';
        return `<tr class="${cls}">
          <td>${r.age}</td><td>${r.year}${incBadge}</td><td>Yr ${r.longevity}</td>
          <td>
            <select class="ledger-seat-select" data-yr="${r.year}" style="${isOverridden ? 'border-color:var(--amber)' : ''}">
              ${buildSeatOptionsHtml(r.seatKey || r.seat)}
            </select>
          </td>
          <td title="${escapeHtmlAttr(rateTip)}">$${r.payRate.toFixed(2)}${hrsBadge}</td>
          <td>${fmtDollar(r.monthlyPay)}</td>
          <td><strong>${fmtDollar(r.annualPay)}</strong></td>
          <td>${fmtDollar(r.annualPayReal)}</td>
          ${showRentalCF ? `<td title="${escapeHtmlAttr(cfTip)}">${fmtDollar(r.re ? r.re.cashFlowAnnual : 0)}</td>` : ''}
          ${showPension ? `<td title="${escapeHtmlAttr(penTip)}">${fmtDollar(r.pension ? r.pension.annual : 0)}</td>` : ''}
          <td>${fmtDollar(r.cumEarnings)}</td>
        </tr>`;
      }).join('');

      tbody.querySelectorAll('.ledger-seat-select').forEach(sel => {
        sel.addEventListener('change', e => {
          const yr = e.target.dataset.yr;
          if (!state.inputs.seatOverrides) state.inputs.seatOverrides = {};
          state.inputs.seatOverrides[yr] = e.target.value;
          recalculate();
        });
      });
    } else if (mode === 'limits') {
      const showHSA = !!m.meta.hasHSA;
      thead.innerHTML = `<tr>
        <th>Age</th><th>Year</th><th>IRA Limit</th>${showHSA ? '<th>HSA Limit</th>' : ''}<th>415(c) Limit</th>
        <th>402(g) Limit</th><th>50+ Catch-Up</th><th>60–63 Extra</th><th>IRA 50+</th><th>401(a)(17) Cap</th><th>Co. Roth Cap</th>
      </tr>`;
      tbody.innerHTML = displayRows.map(r => {
        const cls = r.age === 60 ? 'row-age-60' : (r.age === 65 ? 'row-age-65' : (r.age === 67 ? 'row-age-67' : ''));
        const rothCapTxt = m.meta.coRothMode === 'never'
          ? 'Never ($0)'
          : (m.meta.coRothMode === 'always' || r.limits.rothCap >= 5e8 ? 'Always (All)' : fmtDollar(r.limits.rothCap));
        return `<tr class="${cls}">
          <td>${r.age}</td><td>${r.year}</td>
          <td>${fmtDollar(r.limits.ira)}</td>
          ${showHSA ? `<td>${fmtDollar(r.limits.hsa || 0)}</td>` : ''}
          <td>${fmtDollar(r.limits.c415)}</td>
          <td>${fmtDollar(r.limits.c402g)}</td>
          <td>${fmtDollar(r.limits.c50)}</td>
          <td>${fmtDollar(r.limits.c6063)}</td>
          <td>${fmtDollar(r.limits.ira50)}</td>
          <td>${fmtDollar(r.limits.c401a17)}</td>
          <td>${rothCapTxt}</td>
        </tr>`;
      }).join('');
    }
  }

  /* ---- Tab 3: Stacked Multi-Year Pay Scale Editor ---- */
  function renderPayScaleTab(m) {
    const latest = m.meta.latestContractYear;
    const allYears = [...new Set(state.payscales.map(r => Number(r.year)))].sort((a, b) => a - b);
    const curYr = Math.round(Number(state.inputs.currentYear) || 2027);
    let activeBaseYr = allYears[0];
    for (const y of allYears) {
      if (y <= curYr) activeBaseYr = y;
    }
    const visibleYears = allYears.filter(y => y >= activeBaseYr);
    const visibleYearSet = new Set(visibleYears);
    const canDeleteYear = visibleYears.length > 1;

    const isContiguous = visibleYears.length > 5 && visibleYears.every((y, idx) => idx === 0 || y === visibleYears[idx - 1] + 1);
    const yrsLabel = isContiguous
      ? `${visibleYears[0]}–${visibleYears[visibleYears.length - 1]} (${visibleYears.length} yrs)`
      : visibleYears.join(', ');
    const byYrMap = new Map();
    for (const r of state.payscales) {
      const y = Number(r.year);
      if (!byYrMap.has(y)) byYrMap.set(y, []);
      byYrMap.get(y).push(r);
    }
    const autoColaYrs = [];
    for (let i = 0; i < allYears.length; i++) {
      const y = allYears[i];
      if (y <= 2027 || y >= latest) continue;
      const yrRows = byYrMap.get(y) || [];
      if (yrRows.some(r => r.autoCola)) {
        autoColaYrs.push(y);
      } else if (m.meta.cola > 0 && i > 0 && allYears[i - 1] === y - 1) {
        const prevBySeat = new Map((byYrMap.get(y - 1) || []).map(r => [r.seat, r.rates]));
        if (yrRows.length && yrRows.every(r => {
          const pr = prevBySeat.get(r.seat);
          return pr && pr.length === r.rates.length && r.rates.every((val, k) => Math.abs(val - pr[k] * (1 + m.meta.cola)) <= 0.05);
        })) {
          autoColaYrs.push(y);
        }
      }
    }
    const colaRanges = [];
    for (const y of autoColaYrs) {
      if (!colaRanges.length || y !== colaRanges[colaRanges.length - 1][1] + 1) colaRanges.push([y, y]);
      else colaRanges[colaRanges.length - 1][1] = y;
    }
    const colaRangeTxt = colaRanges.map(([a, b]) => (a === b ? String(a) : `${a}–${b}`)).join(', ');
    const nextWin1 = `${latest + 3}–${latest + 6}`;
    const nextWin2 = `${latest + 9}–${latest + 12}`;
    const colaSummary = colaRangeTxt
      ? `Post-contract COLA (${fmtPctLabel(m.meta.cola)}) applied ${colaRangeTxt}, then repeats 4 yrs active / 2 yrs pause (${nextWin1}, ${nextWin2}, …)`
      : `Post-contract COLA (${fmtPctLabel(m.meta.cola)}) repeats 4 yrs active / 2 yrs pause (${nextWin1}, ${nextWin2}, …)`;
    $('ps-meta').textContent = `Active Contract Years: ${yrsLabel} · ${colaSummary}`;
    $('in-new-ps-year').value = latest + 1;

    if (state.psYearFilter !== 'all' && !visibleYears.some(y => String(y) === state.psYearFilter)) {
      state.psYearFilter = String(activeBaseYr);
    }

    const yrFilterEl = $('ps-year-filter');
    if (yrFilterEl) {
      const yrBtns = visibleYears.length > 1
        ? [
            `<button type="button" class="seg-btn${state.psYearFilter === 'all' ? ' active' : ''}" data-ps-yr="all">All (${visibleYears.length})</button>`,
            ...visibleYears.map(y => `<button type="button" class="seg-btn${state.psYearFilter === String(y) ? ' active' : ''}" data-ps-yr="${y}">${y}</button>`)
          ]
        : visibleYears.map(y => `<button type="button" class="seg-btn active" data-ps-yr="${y}">${y}</button>`);
      yrFilterEl.innerHTML = yrBtns.join('');
      yrFilterEl.querySelectorAll('[data-ps-yr]').forEach(btn => {
        btn.addEventListener('click', () => {
          state.psYearFilter = btn.dataset.psYr;
          renderPayScaleTab(lastModel || m);
        });
      });
    }
    const hasAnySpecial = state.payscales.some(r => r && isSpecialSeat(r.seat));
    const spRoleBtn = $('btn-ps-role-special');
    if (spRoleBtn) spRoleBtn.style.display = hasAnySpecial ? '' : 'none';
    if (state.psRoleFilter === 'special' && !hasAnySpecial) state.psRoleFilter = 'all';
    document.querySelectorAll('[data-ps-role]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.psRole === state.psRoleFilter);
    });

    // Keep "+ Add Aircraft" Copy-Rates dropdown & 767-400 Mix input synced with active aircraft families
    const copyFromEl = $('in-new-ps-copy-from');
    const activeFamilies = getActiveAircraftFamilies();
    const wrapPs764 = $('wrap-ps-pct764');
    if (wrapPs764) wrapPs764.style.display = activeFamilies.includes('757/767') ? '' : 'none';
    const ps764El = $('in-ps-pct764');
    if (ps764El && document.activeElement !== ps764El) {
      ps764El.value = +((Number(state.inputs.pct764) || 0) * 100).toFixed(2);
    }
    if (copyFromEl) {
      const prevCopy = copyFromEl.value;
      const opts = [
        ...activeFamilies.map(a => `<option value="${escapeHtmlAttr(a)}">${escapeHtmlAttr(fmtAirLbl(a))}</option>`),
        '<option value="__blank__">Blank ($0.00)</option>'
      ];
      copyFromEl.innerHTML = opts.join('');
      if (prevCopy && (activeFamilies.includes(prevCopy) || prevCopy === '__blank__')) {
        copyFromEl.value = prevCopy;
      } else if (activeFamilies.includes('Widebody')) {
        copyFromEl.value = 'Widebody';
      } else if (activeFamilies.includes('Wide Body')) {
        copyFromEl.value = 'Wide Body';
      } else if (activeFamilies.includes('WB')) {
        copyFromEl.value = 'WB';
      }
    }
    const canDeleteAircraft = activeFamilies.length > 1;
    const defaultAirSet = new Set(window.PilotData.AIRCRAFT_FAMILIES || []);
    const activePct764 = Math.min(1, Math.max(0, Number(state.inputs.pct764) || 0));

    const filtered = state.payscales
      .map((row, rIdx) => ({ row, rIdx }))
      .filter(({ row }) => {
        if (!visibleYearSet.has(Number(row.year))) return false;
        if (state.psYearFilter !== 'all' && String(row.year) !== state.psYearFilter) return false;
        if (state.psRoleFilter === 'FO' && !row.seat.endsWith(' FO')) return false;
        if (state.psRoleFilter === 'CA' && !row.seat.endsWith(' CA')) return false;
        if (state.psRoleFilter === 'special' && !isSpecialSeat(row.seat)) return false;
        return true;
      });

    $('tbody-payscale').innerHTML = filtered.map(({ row, rIdx }, visIdx) => {
      const isFirstOfYr = visIdx === 0 || filtered[visIdx - 1].row.year !== row.year;
      const parsed = parseSeatRole(row.seat);
      const spInfo = parseSpecialSeat(row.seat);
      const dispAir = spInfo ? fmtSeatLbl(row.seat) : fmtAirLbl(parsed.aircraft);
      const dispRates = getBlendedRowRates(row);
      const is764Blended = activePct764 > 0 && (row.seat === '757/767 FO' || row.seat === '757/767 CA');
      const rateTitle = is764Blended
        ? `Blended rate (${Math.round((1 - activePct764) * 100)}% 757/767 + ${Math.round(activePct764 * 100)}% 767-400/Widebody)`
        : '';
      const cells = dispRates.map((rate, cIdx) =>
        `<td><input type="number" class="ps-rate-input" data-r="${rIdx}" data-c="${cIdx}" value="${rate.toFixed(2)}" step="0.50" min="0"${rateTitle ? ` title="${escapeHtmlAttr(rateTitle)}"` : ''} /></td>`
      ).join('');
      const delBtn = (isFirstOfYr && canDeleteYear)
        ? `<button type="button" class="icon-btn ps-del-yr" data-yr="${row.year}" title="Delete all ${row.year} rows">×</button>`
        : '';
      const canDelThisRow = spInfo ? true : (canDeleteAircraft && !defaultAirSet.has(parsed.aircraft));
      const delAirBtn = canDelThisRow
        ? `<button type="button" class="icon-btn ps-del-air" data-air="${escapeHtmlAttr(spInfo ? row.seat : parsed.aircraft)}" title="Remove ${escapeHtmlAttr(spInfo ? fmtSeatLbl(row.seat) : `${parsed.aircraft} (FO & CA)`)} from all contract years">×</button>`
        : '';
      let roleBadgeHtml = '';
      if (parsed.role) {
        roleBadgeHtml = `<span class="ps-role-badge">${parsed.role}</span>`;
      } else if (spInfo) {
        const spHrs = Number(row.fixedHours) || 90;
        const spLbl = (spInfo.kind === 'pi' || spInfo.kind === 'evaluator')
          ? `${spHrs}h`
          : (row.lcpOverridePct !== undefined ? `${row.lcpOverridePct}% ovr` : 'LCP');
        roleBadgeHtml = `<span class="ps-role-badge special">${spLbl}</span>`;
      }
      return `<tr ${isFirstOfYr && visIdx > 0 ? 'style="border-top:2px solid var(--border-strong)"' : ''}>
        <td><strong>${row.year}</strong></td>
        <td>
          <div class="ps-aircraft-cell">
            <input type="text" class="ps-aircraft-input" data-orig-seat="${escapeHtmlAttr(row.seat)}" data-orig-air="${escapeHtmlAttr(dispAir)}" value="${escapeHtmlAttr(dispAir)}" title="Click to rename ${spInfo ? 'seat' : 'aircraft (FO & CA)'} across all contract years" aria-label="Aircraft name for ${escapeHtmlAttr(fmtSeatLbl(row.seat))}" />
            ${roleBadgeHtml}
            ${delAirBtn}
          </div>
        </td>
        ${cells}
        <td>${delBtn}</td>
      </tr>`;
    }).join('');

    $('tbody-payscale').querySelectorAll('.ps-aircraft-input').forEach(inp => {
      inp.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          inp.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          inp.value = inp.dataset.origAir;
          inp.blur();
        }
      });
      inp.addEventListener('change', () => {
        const origSeat = inp.dataset.origSeat;
        const ok = renameAircraftInPayScales(origSeat, inp.value);
        if (!ok) inp.value = inp.dataset.origAir;
      });
    });

    $('tbody-payscale').querySelectorAll('.ps-rate-input').forEach(inp => {
      inp.addEventListener('change', e => {
        const r = Number(e.target.dataset.r);
        const c = Number(e.target.dataset.c);
        const val = parseFloat(e.target.value);
        if (Number.isFinite(val) && val >= 0) {
          const targetRow = state.payscales[r];
          const w = Math.min(1, Math.max(0, Number(state.inputs.pct764) || 0));
          if (w > 0 && (targetRow.seat === '757/767 FO' || targetRow.seat === '757/767 CA')) {
            const wbRow = findWideBodyRow(targetRow.year, targetRow.seat.endsWith(' CA'));
            if (wbRow && w < 0.999) {
              const wbVal = Number(wbRow.rates[c]) || 0;
              targetRow.rates[c] = Math.max(0, +((val - w * wbVal) / (1 - w)).toFixed(2));
            } else {
              // At 100% 767-400 mix, bake current blended rates into 757/767 and clear mix so custom edit sticks
              for (const row of state.payscales) {
                if (row.seat === '757/767 FO' || row.seat === '757/767 CA') {
                  row.rates = getBlendedRowRates(row);
                }
              }
              state.inputs.pct764 = 0;
              targetRow.rates[c] = val;
              syncDomFromState();
            }
          } else {
            targetRow.rates[c] = val;
          }
          const editYr = Number(targetRow.year);
          for (const row of state.payscales) {
            if (Number(row.year) === editYr && row.autoCola) delete row.autoCola;
          }
          recalculate();
        }
      });
    });

    $('tbody-payscale').querySelectorAll('.ps-del-air').forEach(btn => {
      btn.addEventListener('click', () => {
        deleteAircraftFromPayScales(btn.dataset.air);
      });
    });

    $('tbody-payscale').querySelectorAll('.ps-del-yr').forEach(btn => {
      btn.addEventListener('click', e => {
        const yr = Number(e.target.dataset.yr);
        state.payscales = state.payscales.filter(r => Number(r.year) !== yr);
        if (state.psYearFilter === String(yr)) state.psYearFilter = 'all';
        recalculate();
      });
    });
  }

  /* ---- Tab 5: Historical Market & Career Stress Test ---- */
  function buildStressOpts() {
    return {
      scenarioId: state.stressScenario,
      timing: state.stressTiming,
      equityWeight: state.stressAlloc,
      aviationShock: state.stressAvShock,
      furloughYears: state.stressFurloughYrs,
      stagnateYears: state.stressStagnateYrs,
      bankruptcyYear: state.stressBankruptcyYear,
      bankruptcyCutPct: (Number(state.stressBankruptcyCut) || 35) / 100,
      bankruptcyFreezeYrs: state.stressBankruptcyFreeze,
      bankruptcyEmpPct: (Number(state.stressBankruptcyEmpPct) || 0) / 100,
      shockCustomAge: state.stressShockStartAge,
      medStartAge: state.stressMedStartAge,
      medEndAge: state.stressMedEndAge,
      targetAge: state.stressTargetAge,
      customStartYear: state.stressHistYear
    };
  }

  function describeAviationShock(suite) {
    if (!suite || suite.aviationShock === 'none') return 'Market Only';
    if (suite.aviationShock === 'furlough2') {
      const startTxt = suite.shockCustomAge ? ` @ Age ${suite.shockCustomAge}` : '';
      return `${suite.furloughYears}-Yr Furlough${startTxt}`;
    }
    if (suite.aviationShock === 'stagnate5') {
      const startTxt = suite.shockCustomAge ? ` @ Age ${suite.shockCustomAge}` : '';
      return `${suite.stagnateYears}-Yr Stagnation${startTxt}`;
    }
    if (suite.aviationShock === 'bankruptcy') {
      const cutPct = Math.round((suite.bankruptcyCutPct || 0.35) * 100);
      const yrTxt = suite.bankruptcyYear ? ` (${suite.bankruptcyYear})` : '';
      const frzTxt = suite.bankruptcyFreezeYrs > 0 ? ` + ${suite.bankruptcyFreezeYrs}-Yr Freeze` : '';
      const empTxt = `, ${fmtPctLabel(suite.bankruptcyEmpPct || 0)} Emp`;
      return `-${cutPct}% Bankruptcy${yrTxt}${frzTxt}${empTxt}`;
    }
    if (suite.aviationShock === 'medical') {
      return suite.medEndAge
        ? `Loss of Medical (Ages ${suite.medStartAge}–${suite.medEndAge - 1}, Return @ ${suite.medEndAge})`
        : `Loss of Medical (Age ${suite.medStartAge}–65 Perm)`;
    }
    return 'Market Only';
  }

  function syncStressAvShockOptions() {
    const sel = $('in-stressAvShock');
    if (!sel) return;
    const isLinearOnly = state.stressScenario === 'linear_only';
    if (isLinearOnly && state.stressAvShock === 'none') {
      state.stressAvShock = 'medical';
    }
    const list = (window.PilotData.AVIATION_SHOCKS || []).filter(o => !isLinearOnly || o.value !== 'none');
    const sig = list.map(o => o.value).join(',');
    if (sel.dataset.optsSig !== sig) {
      sel.innerHTML = list.map(o => `<option value="${o.value}">${o.label}</option>`).join('');
      sel.dataset.optsSig = sig;
    }
    sel.value = state.stressAvShock;
  }

  function renderAgrTimingMode() {
    const suite = window.PilotEngine.runAgrTimingSuite(state.inputs, state.payscales, {
      currentTAFMS: state.agrTAFMS,
      rank: state.agrRank,
      retireRank: state.agrRetireRank,
      payYOS: state.agrPayYOS,
      totalPoints: state.agrPoints,
      pointsManual: state.agrPointsManual,
      milSystem: state.agrMilSystem,
      reinvestPct: state.agrReinvestPct,
      highestSeat: state.agrHighestSeat,
      pathCMode: state.agrPathCMode,
      pathCPoints: state.agrPathCPointsManual
        ? state.agrPathCPoints
        : (state.agrPayYOS >= 20 ? '' : null),
      reserveRetireAge: state.agrReserveAge,
      targetAge: state.stressTargetAge
    });
    lastAgrSuite = suite;

    const m = suite.meta;
    const useReal = state.agrDisplayMode === 'real';
    const unitLbl = useReal ? "Today's $" : 'Future $';

    // Sync controls & derived indicators
    if ($('in-agrTAFMS') && document.activeElement !== $('in-agrTAFMS')) $('in-agrTAFMS').value = m.currentTAFMS;
    if ($('in-agrRank')) $('in-agrRank').value = m.rank;
    if ($('in-agrRetireRank')) $('in-agrRetireRank').value = m.retireRank;
    if ($('in-agrPayYOS') && document.activeElement !== $('in-agrPayYOS')) $('in-agrPayYOS').value = m.currentPayYOS;
    if ($('in-agrPoints') && document.activeElement !== $('in-agrPoints')) $('in-agrPoints').value = Math.round(m.currentTotalPoints);
    if ($('in-agrReinvest') && document.activeElement !== $('in-agrReinvest')) $('in-agrReinvest').value = m.reinvestPct;
    if ($('sl-agrReinvest')) $('sl-agrReinvest').value = m.reinvestPct;
    if ($('in-agrBirthYear') && document.activeElement !== $('in-agrBirthYear')) $('in-agrBirthYear').value = m.birthYear;
    if ($('agr-birth-age')) $('agr-birth-age').textContent = `Age ${m.startAge}`;
    if ($('in-agrPathCPoints') && document.activeElement !== $('in-agrPathCPoints')) {
      $('in-agrPathCPoints').value = m.pathCPointsPending
        ? ''
        : Math.round(m.pathCHasReservePension ? m.pathCPoints : m.currentTotalPoints);
    }
    if ($('in-agrPathCPoints')) {
      $('in-agrPathCPoints').classList.toggle('agr-input-needed', !!m.pathCPointsPending);
    }
    if ($('in-agrReserveAge') && document.activeElement !== $('in-agrReserveAge')) $('in-agrReserveAge').value = m.reserveRetireAge;
    document.querySelectorAll('[data-agr-sys]').forEach(b => {
      b.classList.toggle('active', b.dataset.agrSys === m.milSystem);
    });
    document.querySelectorAll('[data-agr-seat]').forEach(b => {
      b.classList.toggle('active', b.dataset.agrSeat === m.highestSeat);
    });
    document.querySelectorAll('[data-agr-pathc]').forEach(b => {
      b.classList.toggle('active', b.dataset.agrPathc === m.pathCMode);
    });
    document.querySelectorAll('[data-agr-display]').forEach(b => {
      b.classList.toggle('active', b.dataset.agrDisplay === state.agrDisplayMode);
    });
    document.querySelectorAll('[data-stress-age]').forEach(b => {
      b.classList.toggle('active', Number(b.dataset.stressAge) === m.targetAge);
    });

    const rraStr = m.reserveRetireAge % 1 === 0 ? String(m.reserveRetireAge) : m.reserveRetireAge.toFixed(2).replace(/0$/, '');
    const wrapPathCToggle = $('wrap-agrPathCMode');
    const auto20El = $('agr-pathc-auto-20');
    const wrapRraEl = $('wrap-agrReserveAge');
    if (wrapPathCToggle) wrapPathCToggle.style.display = m.pathCAlready20Yos ? 'none' : '';
    if (auto20El) auto20El.style.display = m.pathCAlready20Yos ? '' : 'none';
    if (wrapRraEl) wrapRraEl.style.display = m.pathCReserveEligible ? '' : 'none';
    const lblPathCPts = $('lbl-agrPathCPoints');
    if (lblPathCPts) {
      lblPathCPts.textContent = m.pathCAlready20Yos
        ? 'Path C: Current Points & Draw Age'
        : 'Path C Points at Retirement & Draw Age';
    }
    const pathCMetaEl = $('agr-pathc-meta');
    if (pathCMetaEl) {
      if (m.pathCPointsPending) {
        pathCMetaEl.textContent = `Enter your current retirement points → to calculate Path C Reserve pension`;
      } else if (m.pathCAlready20Yos) {
        pathCMetaEl.textContent = `${Math.round(m.pathCPoints).toLocaleString()} pts (${m.pathCEquivYOS.toFixed(2)} yrs) → ${(m.pathCMultiplier * 100).toFixed(1)}% ${m.retireRank} pension`;
      } else if (m.pathCHasReservePension) {
        pathCMetaEl.textContent = `${Math.round(m.pathCPoints).toLocaleString()} pts (${m.pathCEquivYOS.toFixed(2)} yrs) → ${(m.pathCMultiplier * 100).toFixed(1)}% ${m.retireRank} pension`;
      } else {
        pathCMetaEl.textContent = `Leaving with <20 good years ($0 Reserve pension)`;
      }
    }
    const rraMetaEl = $('agr-rra-meta');
    if (rraMetaEl && m.pathCReserveEligible) {
      rraMetaEl.textContent = m.pathCPointsPending
        ? `Required: enter current Guard/Reserve points (not auto-copied from AGR)`
        : `Pays ${fmtDollar(m.pathCPensionAnnualReal)}/yr (Today's $) starting Age ${rraStr}`;
    }

    const syncEl = $('agr-sync-age');
    if (syncEl) {
      syncEl.style.display = '';
      syncEl.textContent = `Synced to Overview Age ${m.startAge} (${m.startYear})`;
    }
    const yRemEl = $('agr-years-rem');
    if (yRemEl) {
      yRemEl.textContent = m.agrYears > 0
        ? `Paths A & B: +${m.agrYears.toFixed(1)} yrs → 20.0 TAFMS (Age ${m.agrRetireAge} / ${m.agrRetireYear})`
        : `Already at 20.0 TAFMS (Immediate AGR Pension)`;
    }
    const warnEl = $('agr-userra-warn');
    if (warnEl) warnEl.style.display = m.exceedsUserra5Yr ? '' : 'none';

    const payYosStr = m.retirePayYOS % 1 === 0 ? String(m.retirePayYOS) : m.retirePayYOS.toFixed(1);
    const rankLabel = m.promoted ? `${m.rank} → ${m.retireRank}` : m.rank;
    const payMetaEl = $('agr-payyos-meta');
    if (payMetaEl) {
      payMetaEl.textContent = `Paths A & B: ${rankLabel} @ ${payYosStr} Pay YOS · High-3 ${fmtDollar(m.high3MonthlyAtRetireNom)}/mo`;
    }
    const multMetaEl = $('agr-mult-meta');
    if (multMetaEl) {
      multMetaEl.textContent = `Paths A & B (20-Yr AGR): ${m.multiplierYOS.toFixed(2)} Mult YOS (${Math.round(m.inactivePoints).toLocaleString()} inactive) · ${(m.finalMultiplier * 100).toFixed(1)}%`;
    }
    const reinvAgeEl = $('lbl-agrReinvestAge');
    if (reinvAgeEl) reinvAgeEl.textContent = String(m.targetAge);
    const reinvMetaEl = $('agr-reinv-meta');
    if (reinvMetaEl) {
      if (m.reinvestPct > 0) {
        const cReinvNote = (m.pathCHasReservePension && m.reserveRetireAge < m.targetAge)
          ? ` · C: Age ${rraStr}–${m.targetAge}`
          : '';
        reinvMetaEl.textContent = `${m.reinvestPct}% reinvested in Brokerage (A/B: Age ${m.agrRetireAge}–${m.targetAge}${cReinvNote})`;
      } else {
        reinvMetaEl.textContent = `0% reinvested pre-Age ${m.targetAge} (spent as current income — early draws show in Career Cash)`;
      }
    }
    const seatMetaEl = $('agr-seat-meta');
    if (seatMetaEl) {
      const sShort = m.highestSeat === 'Widebody CA' ? 'WB CA' : (m.highestSeat === 'Narrowbody CA' ? 'NB CA' : 'WB FO');
      const acUpg = m.acUpgradeAge ? `Age ${m.acUpgradeAge}` : '—';
      const bUpg = m.bUpgradeAge ? `Age ${m.bUpgradeAge}` : '—';
      seatMetaEl.textContent = `Top seat (${sShort}): Paths A/C @ ${acUpg} · Path B @ ${bUpg}`;
    }

    // 1. 3-Column Comparison Cards
    const paths = suite.paths;
    const maxComb = Math.max(...paths.map(p => useReal ? p.combinedWealthReal : p.combinedWealthNom));
    const cardsEl = $('agr-cards-grid');
    if (cardsEl) {
      cardsEl.innerHTML = paths.map(p => {
        const isA = p.id === 'pathA';
        const isB = p.id === 'pathB';
        const cls = isA ? 'is-path-a' : (isB ? 'is-path-b' : 'is-path-c');
        const cash = useReal ? p.cashReal : p.cashNom;
        const inv = useReal ? p.investableReal : p.investableNom;
        const penAnn = useReal ? p.agrPenAnnualReal : p.agrPenAnnualNom;
        const penEquiv = useReal ? p.penEquivReal : p.penEquivNom;
        const comb = useReal ? p.combinedWealthReal : p.combinedWealthNom;
        const combMo = useReal ? p.combinedMoReal : p.combinedMoNom;
        const delta = useReal ? p.deltaVsBReal : p.deltaVsBNom;
        const isWinner = comb >= maxComb - 1;

        const pathSub = isA
          ? `Hire now → ${m.agrYears.toFixed(1)}-yr USERRA leave → 20 AGR → return w/ banked seniority`
          : (isB
            ? `Finish ${m.agrYears.toFixed(1)} yrs AGR first → start airline Yr 1 at Age ${m.agrRetireAge} (shifted upgrades)`
            : (p.isReservePension
              ? (m.pathCAlready20Yos
                ? `Leave AGR into Retired Reserve → full-time airline Day 1 + Reserve pension @ Age ${rraStr}`
                : `Drop to DSG (${m.dsgYearsNeeded.toFixed(0)} yrs) → full-time airline Day 1 + Reserve pension @ Age ${rraStr}`)
              : `Separate now → full-time airline from Day 1 ($0 military pension)`));

        const invSub = isA
          ? `USERRA DC make-up: ${fmtCompact(p.userraMakeupTotal)}${p.dodTspMatchTotal > 0 ? ` · BRS match: ${fmtCompact(p.dodTspMatchTotal)}` : ''}`
          : (isB
            ? `${p.dodTspMatchTotal > 0 ? `BRS match: ${fmtCompact(p.dodTspMatchTotal)} · ` : ''}$0 USERRA (${fmtCompact(p.airlineDcMissedTotal)} airline DC forgone)`
            : `Uninterrupted ${fmtPctLabel(m.bcRate)} airline DC + compounding from Day 1`);

        const penValTxt = p.hasAgrPension
          ? (p.pensionActiveAtTarget ? `${fmtDollar(penAnn)}/yr` : `$0/yr @ Age ${m.targetAge}`)
          : (m.pathCPointsPending && !isA && !isB ? 'Enter pts above' : '$0/yr');
        const defPen = useReal ? p.deferredPenAnnualReal : p.deferredPenAnnualNom;
        const penSubTxt = p.hasAgrPension
          ? (p.isReservePension
            ? (p.pensionActiveAtTarget
              ? `${(m.pathCMultiplier * 100).toFixed(1)}% Reserve (${Math.round(m.pathCPoints).toLocaleString()} pts, ${m.retireRank}) · Equiv.: <strong>${fmtCompact(penEquiv)}</strong> @ ${fmtPctLabel(m.swr)}`
              : `Starts Age ${rraStr}: <strong>${fmtDollar(defPen)}/yr</strong> (${(m.pathCMultiplier * 100).toFixed(1)}% Reserve · ${Math.round(m.pathCPoints).toLocaleString()} pts)`)
            : `${(m.finalMultiplier * 100).toFixed(1)}% (${m.retireRank} @ ${payYosStr} Pay YOS) · Equiv. Portfolio: <strong>${fmtCompact(penEquiv)}</strong> @ ${fmtPctLabel(m.swr)} SWR`)
          : (m.pathCPointsPending && !isA && !isB
            ? `20+ YOS eligible — enter your current retirement points above to include Path C's Reserve pension`
            : `Equivalent Portfolio Value: $0 (separates before 20 good yrs)`);

        const cashSubTxt = p.hasAgrPension
          ? (p.isReservePension
            ? `Airline ${fmtCompact(cash.airline)}${cash.pensionPreTarget > 0 ? ` · Pre-${m.targetAge} Res. Pen ${fmtCompact(cash.pensionPreTarget)}` : ' (100% uninterrupted airline career)'}`
            : `Airline ${fmtCompact(cash.airline)} · Active Mil ${fmtCompact(cash.military)} · Pre-${m.targetAge} Pen ${fmtCompact(cash.pensionPreTarget)}`)
          : `Airline ${fmtCompact(cash.airline)} (100% uninterrupted airline career)`;

        const isPendingC = !!(m.pathCPointsPending && !isA && !isB);
        const deltaTxt = isB
          ? 'Baseline'
          : (isPendingC ? '???' : `${delta >= 0 ? '+' : '−'}${fmtCompact(Math.abs(delta))}`);
        const deltaCls = (isB || isPendingC) ? 'is-base' : (delta >= 0 ? 'is-pos' : 'is-neg');

        return `
          <div class="agr-path-card ${cls}${isWinner ? ' is-winner' : ''}">
            <div class="agr-card-head">
              <div class="agr-card-head-top">
                <span class="agr-card-title">${p.shortLabel}</span>
                ${isWinner ? '<span class="agr-winner-pill">Top Path</span>' : ''}
              </div>
              <div class="agr-card-sub">${pathSub}</div>
            </div>
            <div class="agr-card-body">
              <div class="agr-metric">
                <span class="agr-metric-lbl">Cumulative Career Cash (${unitLbl})</span>
                <span class="agr-metric-val tnum">${fmtCompact(cash.total)}</span>
                <span class="agr-metric-sub tnum">${cashSubTxt}</span>
              </div>
              <div class="agr-metric">
                <span class="agr-metric-lbl">Investable Net Worth @ Age ${m.targetAge}</span>
                <span class="agr-metric-val tnum">${fmtCompact(inv)}</span>
                <span class="agr-metric-sub tnum">${invSub}</span>
              </div>
              <div class="agr-metric">
                <span class="agr-metric-lbl">${isA || isB ? 'Annual AGR Pension' : (m.pathCReserveEligible ? 'Annual Reserve Pension' : 'Annual Mil Pension')} &amp; Equiv. Value</span>
                <span class="agr-metric-val tnum">${penValTxt}</span>
                <span class="agr-metric-sub tnum">${penSubTxt}</span>
              </div>
              <div class="agr-metric">
                <span class="agr-metric-lbl">Combined Total Wealth &amp; Monthly Spend</span>
                <span class="agr-metric-val is-hero tnum">${fmtCompact(comb)}</span>
                <span class="agr-metric-sub tnum">Combined Monthly Spend: <strong>${fmtDollar(combMo)}/mo</strong> (${unitLbl})</span>
              </div>
              <div class="agr-delta-bar">
                <span style="color:var(--text-secondary);font-weight:600">Delta vs. Path B (20 AGR First)</span>
                <span class="agr-delta-val ${deltaCls} tnum">${deltaTxt}</span>
              </div>
            </div>
          </div>`;
      }).join('');
    }

    // 2. Combined Wealth Trajectory Chart & Legend
    $('agr-chart-title').textContent = `Combined Wealth Trajectory (${unitLbl} · Age ${m.startAge}–${m.targetAge})`;
    $('agr-chart-sub').textContent = `Investable Net Worth + Active Military Pension Equivalent (÷ ${fmtPctLabel(m.swr)} SWR) — hover or tap any year to inspect all 3 paths`;
    const legendEl = $('agr-legend');
    if (legendEl) {
      legendEl.innerHTML = [
        `<span class="legend-item"><span class="legend-line" style="border-color:#10B981"></span>Path A: Hire First + USERRA</span>`,
        `<span class="legend-item"><span class="legend-line" style="border-color:#F59E0B;border-top-style:dashed"></span>Path B: Finish 20 AGR First</span>`,
        `<span class="legend-item"><span class="legend-line" style="border-color:#3B82F6"></span>${suite.pathC.shortLabel}${m.pathCReserveEligible ? '' : ' ($0 Pension)'}</span>`
      ].join('');
    }
    if (window.PilotCharts && window.PilotCharts.renderAgrTimingChart) {
      window.PilotCharts.renderAgrTimingChart($('agr-svg'), $('agr-tooltip'), suite, { useReal });
    }

    // 3. Notes & Rules Footer
    const footerEl = $('agr-notes-footer');
    if (footerEl) {
      const dcPct = fmtPctLabel(m.bcRate);
      const gapLegacy = dcPct;
      const gapBrs = fmtPctLabel(Math.max(0, m.bcRate - 0.05));
      footerEl.innerHTML = `
        <h3>Military Transition Planner — Rules &amp; Modeling Assumptions</h3>
        <ul>
          <li><strong>Three Separate Guard Military Clocks (Paths A &amp; B Identical at Retirement):</strong> <em>TAFMS at Airline Hire</em> (${m.currentTAFMS.toFixed(1)} yrs → <strong>${m.agrYears.toFixed(1)} yrs remaining</strong>) assumes Day 1 at the airline starts today; both Path A and Path B serve the exact same remaining AGR years and retire at identical <strong>20.0 TAFMS</strong> and <strong>${payYosStr} Pay YOS</strong>. <em>Rank &amp; YOS (PEBD)</em> (${m.currentPayYOS} → ${payYosStr}, ${rankLabel}) drives DFAS 2026 taxable basic pay (+ ${fmtPctLabel(m.infl)} annual COLA, excluding non-taxable BAH/BAS) and 36-month High-3 base pay${m.promoted ? ` (applying promotion to ${m.retireRank} for the final 36-month High-3 window under 10 U.S.C. § 1370)` : ''}. <em>10 U.S.C. § 1405 Multiplier YOS</em> = <code>20.0 + (Inactive Reserve Points ÷ 360)</code> = <strong>${m.multiplierYOS.toFixed(2)} yrs</strong> (crediting ${Math.round(m.inactivePoints).toLocaleString()} prior inactive points above TAFMS × 365).</li>
          <li><strong>Employer DC Gap (Legacy vs. BRS) &amp; USERRA Make-Up:</strong> Legacy / High-3 pays <code>2.5% × Multiplier YOS</code> (${(0.025 * m.multiplierYOS * 100).toFixed(1)}%) with <strong>0% DoD TSP match</strong> (full <strong>${gapLegacy}</strong> employer DC gap vs. airline); BRS pays <code>2.0% × Multiplier YOS</code> (${(0.020 * m.multiplierYOS * 100).toFixed(1)}%) with <strong>5% DoD TSP auto/match</strong> (<strong>~${gapBrs}</strong> employer DC gap). In <strong>Path A</strong>, the remaining ${m.agrYears.toFixed(1)} AGR years feed directly into the existing USERRA IRC § 414(u) make-up engine (0% lost earnings, deposited upon return into PRAP/MBCBP). In <strong>Path B</strong>, those pre-hire airline DC years are permanently forgone.</li>
          <li><strong>Equal-Dollar Employee Savings Parity:</strong> No separate TSP % input is used—Paths A &amp; B save the exact same annual employee dollar amounts during the ${m.agrYears.toFixed(1)} AGR years as Path C saves at the airline in those same calendar years. Elective deferrals fill TSP up to IRS 402(g) (+ catch-up), and any overflow (such as extra scheduled savings TSP cannot accept) routes into Brokerage/IRA.</li>
          <li><strong>5-Year USERRA Non-Exempt Cap (38 U.S.C. § 4312(c)):</strong> Cumulative non-exempt uniformed service with a single employer is generally capped at <strong>5 years</strong>${m.exceedsUserra5Yr ? ` (your ${m.agrYears.toFixed(1)}-year AGR gap exceeds 5 years and requires statutory exempt orders such as 10 U.S.C. § 12301(d)/12302/12304b or Title 32 § 502(f) operational support to preserve reemployment rights)` : ' (your remaining AGR duration is within the 5-year threshold)'}.</li>
          <li><strong>Path C Guard/Reserve Pension &amp; Reduced Retirement Age (10 U.S.C. § 12733 / § 12731(f)):</strong> If you already have <strong>20+ YOS</strong> at hire, enter your current points directly to compute a Retired Reserve pension (<code>Points ÷ 360 × ${m.milSystem === 'brs' ? '2.0%' : '2.5%'}</code> at <strong>${m.retireRank}</strong> Retired Reserve pay); if under 20 YOS, choose <strong>Separate Now ($0)</strong> or <strong>Drop to DSG</strong> (Path C points default to your TAFMS × 365 hire points and can be edited independently without changing Paths A &amp; B). Set <strong>Draw Age (RRA)</strong> from Age 60 down to Age 50 for qualifying post-2008 mobilization days — at 0% reinvested, earlier draws appear in Cumulative Career Cash, while sliding <strong>Mil Pension Reinvested</strong> above 0% compounds early draws in Brokerage from Draw Age through Age ${m.targetAge}.</li>
          <li><strong>Path C Early Compounding vs. Path A Pension + Seniority:</strong> Path C maximizes early-career airline compounding and avoids 0%-lost-earnings USERRA lag, while Path A trades those ${m.agrYears.toFixed(1)} years of early airline pay &amp; compounding for an immediate lifetime inflation-adjusted AGR pension (${fmtCompact(m.agrPensionAnnualReal / m.swr)} Today's $ equivalent at ${fmtPctLabel(m.swr)} SWR) while preserving your original airline seniority number and upgrade timeline.</li>
        </ul>`;
    }
  }

  function renderStressTab() {
    const isAgr = state.stressMode === 'agr';
    const histView = $('stress-historical-view');
    const agrView = $('stress-agr-view');
    if (histView) histView.style.display = isAgr ? 'none' : '';
    if (agrView) agrView.style.display = isAgr ? '' : 'none';
    const syncEl = $('agr-sync-age');
    if (syncEl && !isAgr) syncEl.style.display = 'none';
    document.querySelectorAll('[data-stress-mode]').forEach(b => {
      b.classList.toggle('active', b.dataset.stressMode === state.stressMode);
    });
    updateScreenshotBtnVisibility();
    if (isAgr) {
      renderAgrTimingMode();
      return;
    }

    syncStressAvShockOptions();
    const suite = window.PilotEngine.runStressSuite(state.inputs, state.payscales, buildStressOpts());
    lastStressSuite = suite;

    const sel = suite.selected;
    const sim = sel.sim;
    const bt = suite.backtest;
    const m = suite.baseModel.meta;
    const isCustom = state.stressScenario === 'custom_cohort';
    const isLinearOnly = state.stressScenario === 'linear_only';
    const isMedShock = state.stressAvShock === 'medical';
    const isFurlShock = state.stressAvShock === 'furlough2';
    const isStagShock = state.stressAvShock === 'stagnate5';
    const isBankShock = state.stressAvShock === 'bankruptcy';
    const hasCustomStart = state.stressShockStartAge !== '' && Number.isFinite(Number(state.stressShockStartAge));

    // Toggle timing, custom start year, and aviation shock timeline bar
    $('wrap-stressTiming').style.display = (isCustom || isBankShock || (isLinearOnly && (isMedShock || hasCustomStart))) ? 'none' : '';
    $('wrap-stressHistYear').style.display = isCustom ? '' : 'none';
    $('in-stressTiming').value = state.stressTiming;
    $('in-stressAlloc').value = String(state.stressAlloc);
    $('in-stressAvShock').value = state.stressAvShock;
    $('in-stressHistYear').value = state.stressHistYear;
    $('sl-stressHistYear').value = state.stressHistYear;
    $('chk-stress-band').checked = state.stressShowBand;

    const timelineWrap = $('wrap-stressShockTimeline');
    if (state.stressAvShock === 'none') {
      timelineWrap.style.display = 'none';
      timelineWrap.classList.remove('has-4-fields');
    } else {
      timelineWrap.style.display = '';
      timelineWrap.classList.toggle('has-4-fields', isBankShock);
      $('wrap-stressShockDur').style.display = (isFurlShock || isStagShock) ? '' : 'none';
      $('wrap-stressBankruptcyYear').style.display = isBankShock ? '' : 'none';
      $('wrap-stressBankruptcyCut').style.display = isBankShock ? '' : 'none';
      $('wrap-stressBankruptcyFreeze').style.display = isBankShock ? '' : 'none';
      $('wrap-stressBankruptcyEmpPct').style.display = isBankShock ? '' : 'none';
      $('wrap-stressShockStart').style.display = (isFurlShock || isStagShock) ? '' : 'none';
      $('wrap-stressMedStart').style.display = isMedShock ? '' : 'none';
      $('wrap-stressMedEnd').style.display = isMedShock ? '' : 'none';

      if (isFurlShock) {
        $('lbl-stressShockDur').textContent = 'Furlough Length (Yrs)';
        if (document.activeElement !== $('in-stressShockDur')) $('in-stressShockDur').value = state.stressFurloughYrs;
        if (document.activeElement !== $('in-stressShockStart')) $('in-stressShockStart').value = state.stressShockStartAge;
        $('stress-shock-note').textContent = `${suite.furloughYears}-yr furlough: $0 pay & contributions plus a ${suite.furloughYears}-yr longevity & upgrade delay${suite.shockCustomAge ? ` starting at Age ${suite.shockCustomAge}` : ' aligned with Crisis / Shock Timing'}.`;
      } else if (isStagShock) {
        $('lbl-stressShockDur').textContent = 'Stagnation Length (Yrs)';
        if (document.activeElement !== $('in-stressShockDur')) $('in-stressShockDur').value = state.stressStagnateYrs;
        if (document.activeElement !== $('in-stressShockStart')) $('in-stressShockStart').value = state.stressShockStartAge;
        $('stress-shock-note').textContent = `${suite.stagnateYears}-yr stagnation: post-contract COLA paused & a ${suite.stagnateYears}-yr upgrade delay${suite.shockCustomAge ? ` starting at Age ${suite.shockCustomAge}` : ' aligned with Crisis / Shock Timing'}.`;
      } else if (isBankShock) {
        if (document.activeElement !== $('in-stressBankruptcyYear')) $('in-stressBankruptcyYear').value = state.stressBankruptcyYear;
        if (document.activeElement !== $('in-stressBankruptcyCut')) $('in-stressBankruptcyCut').value = state.stressBankruptcyCut;
        if (document.activeElement !== $('in-stressBankruptcyFreeze')) $('in-stressBankruptcyFreeze').value = state.stressBankruptcyFreeze;
        if (document.activeElement !== $('in-stressBankruptcyEmpPct')) $('in-stressBankruptcyEmpPct').value = state.stressBankruptcyEmpPct;
        const cutPct = Math.round((suite.bankruptcyCutPct || 0.35) * 100);
        const bkYr = suite.bankruptcyYear || (m.startYear + 5);
        const bkAge = m.startAge + (bkYr - m.startYear);
        const empPctVal = suite.bankruptcyEmpPct || 0;
        const empNote = empPctVal > 0
          ? `Personal savings reset to ${fmtPctLabel(empPctVal)} of reduced pay (401(k) → IRA → Brokerage); Company DC continues.`
          : `Personal employee contributions drop to 0% (Employee 401(k)/IRA/Brokerage stop; Company DC continues).`;
        $('stress-shock-note').textContent = suite.bankruptcyFreezeYrs > 0
          ? `${cutPct}% permanent pay cut starting in ${bkYr} (Age ${bkAge}) with a ${suite.bankruptcyFreezeYrs}-yr COLA freeze, $0 profit sharing & upgrade delay (COLA resumes from the reduced rate). ${empNote}`
          : `${cutPct}% permanent pay cut starting in ${bkYr} (Age ${bkAge}); COLA resumes the next year from the reduced rate. ${empNote}`;
      } else if (isMedShock) {
        if (document.activeElement !== $('in-stressMedStart')) $('in-stressMedStart').value = state.stressMedStartAge;
        if (document.activeElement !== $('in-stressMedEnd')) $('in-stressMedEnd').value = state.stressMedEndAge;
        const dc2x = fmtPctLabel((m.bcSteppedTo18 ? 0.18 : m.bcRate) * 2);
        $('stress-shock-note').textContent = suite.medEndAge
          ? `UPA 23.3 § 24-H LTD (Ages ${suite.medStartAge}–${suite.medEndAge - 1}, returning to flying at Age ${suite.medEndAge}): 42.75 hrs/mo up to disability-date cap · 2× DC (${dc2x}, locked at onset) paid to MBCBP; no employee 401(k)/IRA during LTD.`
          : `UPA 23.3 § 24-H LTD (Age ${suite.medStartAge}–65 permanent): 42.75 hrs/mo up to disability-date cap · 2× DC (${dc2x}, locked at onset) paid to MBCBP until Age 65; no employee 401(k)/IRA during LTD.`;
      }
    }

    document.querySelectorAll('[data-stress-age]').forEach(b => {
      b.classList.toggle('active', Number(b.dataset.stressAge) === state.stressTargetAge);
    });

    // Scenario selector pills
    const pillsEl = $('stress-scenario-pills');
    pillsEl.innerHTML = (window.PilotData.STRESS_SCENARIOS || []).map(sc =>
      `<button type="button" class="stress-pill${sc.id === state.stressScenario ? ' active' : ''}" data-stress-sc="${sc.id}">${sc.shortLabel}</button>`
    ).join('');
    pillsEl.querySelectorAll('[data-stress-sc]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.stressScenario = btn.dataset.stressSc;
        if (state.stressScenario === 'linear_only' && state.stressAvShock === 'none') {
          state.stressAvShock = 'medical';
        }
        saveState();
        renderStressTab();
      });
    });

    const avSummaryTxt = describeAviationShock(suite);
    let histSpanTxt = '';
    if (isLinearOnly) {
      if (state.stressAvShock === 'none') {
        histSpanTxt = 'Select an Aviation Career Shock below (Furlough, Industry Stagnation, or Loss of Medical) to isolate its impact without a market crash.';
      } else if (isMedShock) {
        histSpanTxt = suite.medEndAge
          ? `Modeling UPA23 Loss of Medical (LTD) from Age ${suite.medStartAge} until returning to flying at Age ${suite.medEndAge} under steady Base Plan returns.`
          : `Modeling permanent UPA23 Loss of Medical (LTD) starting at Age ${suite.medStartAge} through Age 65 under steady Base Plan returns.`;
      } else if (isBankShock) {
        const cutPct = Math.round((suite.bankruptcyCutPct || 0.35) * 100);
        const bkYr = suite.bankruptcyYear || (m.startYear + 5);
        histSpanTxt = `Modeling a -${cutPct}% Bankruptcy Pay Cut starting in ${bkYr} (Age ${sim.shockStartAge})${suite.bankruptcyFreezeYrs > 0 ? ` with a ${suite.bankruptcyFreezeYrs}-yr COLA freeze` : ''} under steady Base Plan returns.`;
      } else {
        histSpanTxt = `Applying ${avSummaryTxt} during Ages ${sim.shockStartAge}–${sim.shockEndAge} under steady Base Plan returns.`;
      }
    } else if (sim.histYearsApplied > 0) {
      histSpanTxt = `Replaying ${sim.meta.histStartYear}–${Math.min(2025, sim.meta.histStartYear + sim.histYearsApplied - 1)} during Ages ${sim.shockStartAge}–${sim.shockEndAge}.`;
    }
    $('stress-scenario-desc').textContent = `${sel.scenario.desc} ${histSpanTxt}`.trim();

    // 4 Hero KPIs
    const stAt = sim.atTarget;
    const baseAt = suite.baseAtTarget;
    const diffPct = sel.diffPct * 100;
    const nwCard = $('st-kpi-nw-card');
    nwCard.className = `kpi-card ${sel.diffPct < -0.05 ? 'kpi-rose' : (sel.diffPct > 0.05 ? 'kpi-emerald' : 'kpi-amber')}`;

    $('st-kpi-nw-lbl').textContent = `Stressed Age ${suite.targetAge} NW (Today's $)`;
    $('st-kpi-nw-val').textContent = stAt ? fmtCompact(stAt.realNW) : '—';
    $('st-kpi-nw-sub').textContent = baseAt
      ? `vs. Base ${fmtCompact(baseAt.realNW)} (${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(1)}%)`
      : 'Target age outside horizon';

    $('st-kpi-mo-lbl').textContent = `Stressed Monthly Spend (Today's $)`;
    $('st-kpi-mo-val').textContent = stAt ? `${fmtDollar(stAt.realMo)}/mo` : '—';
    $('st-kpi-mo-sub').textContent = baseAt
      ? `Base Plan: ${fmtDollar(baseAt.realMo)}/mo at ${fmtPctLabel(m.swr)} SWR`
      : '';

    $('st-kpi-dd-val').textContent = `${(sim.maxRealDrawdown * 100).toFixed(1)}%`;
    $('st-kpi-dd-sub').textContent = sim.worstYearHist
      ? `Worst Mkt Yr: ${(sim.worstYearRet * 100).toFixed(1)}% (${sim.worstYearHist})`
      : `Worst Yr: ${(sim.worstYearRet * 100).toFixed(1)}%`;

    $('st-kpi-med-lbl').textContent = `Historical Median (${bt.cohortCount} Cohorts)`;
    $('st-kpi-med-val').textContent = bt.cohortCount ? fmtCompact(bt.p50RealNW) : '—';
    $('st-kpi-med-sub').textContent = bt.cohortCount
      ? `${fmtDollar(bt.p50RealMo)}/mo · ${(bt.pctBeatBase * 100).toFixed(0)}% beat Base Plan`
      : '—';

    // Chart Legend & SVG Chart
    const stressCol = sel.diffPct < -0.05 ? '#EF4444' : (sel.diffPct > 0.05 ? '#10B981' : '#F59E0B');
    let legHtml = `
      <span class="legend-item"><span class="legend-swatch" style="background:${stressCol}"></span>${sel.label}</span>
      <span class="legend-item"><span class="legend-line" style="border-color:var(--text-secondary)"></span>Linear Base Plan</span>`;
    if (state.stressShowBand) {
      legHtml += `
        <span class="legend-item"><span class="legend-line" style="border-color:var(--accent)"></span>Hist. Median (50th)</span>
        <span class="legend-item"><span class="legend-swatch" style="background:var(--accent);opacity:0.25"></span>10th–90th Historical Band</span>`;
    }
    if (!isCustom && (!isLinearOnly || state.stressAvShock !== 'none')) {
      legHtml += `<span class="legend-item"><span class="legend-swatch" style="background:#EF4444;opacity:0.22"></span>Shock Window</span>`;
    }
    $('stress-legend').innerHTML = legHtml;

    $('stress-chart-sub').textContent = `Hover or tap any year to inspect historical market return, CPI inflation, and vs. Linear Base Plan (${fmtPctLabel(m.nomReturnBase)} Nom / ${fmtPctLabel(m.infl)} Infl)`;
    window.PilotCharts.renderStressChart($('stress-svg'), $('stress-tooltip'), suite, { showBand: state.stressShowBand });

    // Rolling Historical Backtest Strip
    $('stress-cohort-title').textContent = `Rolling Historical Career Backtest (${bt.cohortCount} Full Careers, ${bt.minHistYear}–${bt.lastFullStart} Starts)`;
    $('stress-cohort-sub').textContent = `Age ${suite.targetAge} outcomes in Today's $ using ${Math.round(suite.equityWeight * 100)}/${Math.round((1 - suite.equityWeight) * 100)} Stocks/Bonds · Click Worst or Best to inspect that exact cohort`;

    const cohortStats = [
      {
        lbl: 'Worst Historical',
        val: bt.worst ? fmtCompact(bt.worst.realNW) : '—',
        sub: bt.worst ? `${bt.worst.startHistYear} start · ${fmtDollar(bt.worst.realMo)}/mo` : '—',
        col: 'var(--rose)',
        pickYr: bt.worst ? bt.worst.startHistYear : null
      },
      {
        lbl: '10th Percentile',
        val: fmtCompact(bt.p10RealNW),
        sub: `${fmtDollar(bt.p10RealMo)}/mo (Bad Luck)`,
        col: 'var(--amber)',
        pickYr: null
      },
      {
        lbl: 'Median (50th)',
        val: fmtCompact(bt.p50RealNW),
        sub: `${fmtDollar(bt.p50RealMo)}/mo (Typical)`,
        col: 'var(--accent)',
        pickYr: null
      },
      {
        lbl: '90th Percentile',
        val: fmtCompact(bt.p90RealNW),
        sub: `${fmtDollar(bt.p90RealMo)}/mo (Tailwind)`,
        col: 'var(--emerald)',
        pickYr: null
      },
      {
        lbl: 'Best Historical',
        val: bt.best ? fmtCompact(bt.best.realNW) : '—',
        sub: bt.best ? `${bt.best.startHistYear} start · ${fmtDollar(bt.best.realMo)}/mo` : '—',
        col: 'var(--emerald)',
        pickYr: bt.best ? bt.best.startHistYear : null
      }
    ];
    $('stress-cohort-grid').innerHTML = cohortStats.map(cs => `
      <div class="cohort-stat${cs.pickYr ? ' clickable' : ''}" ${cs.pickYr ? `data-pick-hist-yr="${cs.pickYr}" title="Click to replay the ${cs.pickYr} historical cohort"` : ''}>
        <div class="cohort-lbl">${cs.lbl}</div>
        <div class="cohort-val tnum" style="color:${cs.col}">${cs.val}</div>
        <div class="cohort-sub tnum">${cs.sub}</div>
      </div>`).join('');
    $('stress-cohort-grid').querySelectorAll('[data-pick-hist-yr]').forEach(el => {
      el.addEventListener('click', () => {
        state.stressScenario = 'custom_cohort';
        state.stressHistYear = Number(el.dataset.pickHistYr);
        saveState();
        renderStressTab();
      });
    });

    // Scenario Comparison Matrix
    $('st-th-age').innerHTML = `Age ${suite.targetAge} NW <span class="th-sub">(Today's $)</span>`;
    $('stress-matrix-sub').textContent = `Compared with ${Math.round(suite.equityWeight * 100)}/${Math.round((1 - suite.equityWeight) * 100)} Stocks/Bonds · ${avSummaryTxt} · Click any row to plot`;

    const matrixRows = [];
    matrixRows.push(`
      <tr class="row-current">
        <td>Linear Base Plan (${fmtPctLabel(m.nomReturnBase)} Nom / ${fmtPctLabel(m.infl)} Infl)</td>
        <td>${baseAt ? fmtDollar(baseAt.realNW) : '—'}</td>
        <td>${baseAt ? fmtDollar(baseAt.realMo) + '/mo' : '—'}</td>
        <td>Baseline</td>
        <td>0.0%</td>
        <td>${fmtPctLabel(m.nomReturnBase)}</td>
      </tr>`);
    for (const c of suite.comparisons) {
      const isAct = c.scenario.id === state.stressScenario;
      const pctTxt = `${c.diffPct >= 0 ? '+' : ''}${(c.diffPct * 100).toFixed(1)}%`;
      const pctCol = c.diffPct < -0.05 ? 'var(--rose)' : (c.diffPct > 0.05 ? 'var(--emerald)' : 'var(--amber)');
      const worstTxt = c.sim.worstYearHist
        ? `${(c.sim.worstYearRet * 100).toFixed(1)}% (${c.sim.worstYearHist})`
        : `${(c.sim.worstYearRet * 100).toFixed(1)}%`;
      matrixRows.push(`
        <tr class="stress-row-click${isAct ? ' stress-row-active' : ''}" data-pick-stress="${c.scenario.id}">
          <td><strong>${c.label}</strong></td>
          <td>${c.sim.atTarget ? fmtDollar(c.sim.atTarget.realNW) : '—'}</td>
          <td>${c.sim.atTarget ? fmtDollar(c.sim.atTarget.realMo) + '/mo' : '—'}</td>
          <td style="color:${pctCol};font-weight:700">${pctTxt}</td>
          <td>${(c.sim.maxRealDrawdown * 100).toFixed(1)}%</td>
          <td>${worstTxt}</td>
        </tr>`);
    }
    $('tbody-stress-matrix').innerHTML = matrixRows.join('');
    $('tbody-stress-matrix').querySelectorAll('[data-pick-stress]').forEach(tr => {
      tr.addEventListener('click', () => {
        state.stressScenario = tr.dataset.pickStress;
        saveState();
        renderStressTab();
      });
    });
  }

  /* ---- Export CSV & JSON Backup ---- */
  function exportCSV() {
    if (!lastModel) return;
    const bandTag = fmtPctLabel(lastModel.meta.sensBand).replace('%', 'Pct');
    const includeSpouse = !!lastModel.meta.spouse401kEnabled;
    const includeHSA = !!lastModel.meta.hasHSA;
    const includeRHA = !!lastModel.meta.hasRHA;
    const includeHYSA = !!lastModel.meta.hasHYSA;
    const includeRE = !!lastModel.meta.hasRealEstate;
    const includePen = !!lastModel.meta.hasPensions;
    const headers = [
      'Age', 'Year', 'Longevity', 'Seat', 'PayRate', 'AnnualPay', 'AnnualPay_Todays$',
      'CoTrad_Contrib', 'CoRoth_Contrib', 'Emp401k_Contrib',
      ...(includeSpouse ? ['Spouse401k_Contrib'] : []),
      'IRA_Contrib', 'Brok_Contrib', 'MBCBP_Spill',
      ...(includeRHA ? ['RHA_Contrib'] : []),
      ...(includeHSA ? ['HSA_Contrib'] : []),
      ...(includeHYSA ? ['HYSA_Contrib'] : []),
      'TotalSaved',
      'TotalNW', 'TotalNW_Todays$', 'Trad401k_Bal', 'Roth401k_Bal', 'IRA_Bal', 'Brokerage_Bal', 'MBCBP_Bal',
      ...(includeRHA ? ['RHA_Bal'] : []),
      ...(includeHSA ? ['HSA_Bal'] : []),
      ...(includeHYSA ? ['HYSA_Bal'] : []),
      ...(includeRE ? ['RealEstate_Equity', 'RealEstate_Value', 'RealEstate_Debt', 'Rental_CashFlow_Annual'] : []),
      ...(includePen ? ['Pension_Annual'] : []),
      `NW_Minus${bandTag}`, `NW_Plus${bandTag}`
    ];
    const lines = [headers.join(',')];
    const rowsToExport = lastModel.rows.filter(r => r.age <= 67);
    const list = rowsToExport.length ? rowsToExport : lastModel.rows;
    for (const r of list) {
      lines.push([
        r.age, r.year, r.longevity, `"${r.seat}"`, r.payRate.toFixed(2), r.annualPay.toFixed(2), r.annualPayReal.toFixed(2),
        r.contrib.coTrad.toFixed(2), r.contrib.coRoth.toFixed(2), r.contrib.emp401k.toFixed(2),
        ...(includeSpouse ? [(r.contrib.spouse401k || 0).toFixed(2)] : []),
        r.contrib.ira.toFixed(2), r.contrib.brokerage.toFixed(2), r.contrib.mbcbp.toFixed(2),
        ...(includeRHA ? [(r.contrib.rha || 0).toFixed(2)] : []),
        ...(includeHSA ? [(r.contrib.hsa || 0).toFixed(2)] : []),
        ...(includeHYSA ? [(r.contrib.hysa || 0).toFixed(2)] : []),
        r.contrib.total.toFixed(2),
        r.bal.totalNW.toFixed(2), r.bal.realNW.toFixed(2), r.bal.trad401k.toFixed(2), r.bal.roth401k.toFixed(2),
        r.bal.ira.toFixed(2), r.bal.brokerage.toFixed(2), r.bal.mbcbp.toFixed(2),
        ...(includeRHA ? [(r.bal.rha || 0).toFixed(2)] : []),
        ...(includeHSA ? [(r.bal.hsa || 0).toFixed(2)] : []),
        ...(includeHYSA ? [(r.bal.hysa || 0).toFixed(2)] : []),
        ...(includeRE ? [
          (r.re ? r.re.equity : 0).toFixed(2),
          (r.re ? r.re.value : 0).toFixed(2),
          (r.re ? r.re.debt : 0).toFixed(2),
          (r.re ? r.re.cashFlowAnnual : 0).toFixed(2)
        ] : []),
        ...(includePen ? [(r.pension ? r.pension.annual : 0).toFixed(2)] : []),
        r.bal.totalNWLow.toFixed(2), r.bal.totalNWHigh.toFixed(2)
      ].join(','));
    }
    downloadFile('Airline_Pilot_Earnings_Retirement_Model_v27.2.csv', lines.join('\n'), 'text/csv');
  }

  function exportOverviewScreenshot(btnEl) {
    if (!lastModel || !window.PilotCharts || !window.PilotCharts.exportOverviewPNG) return;
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    window.PilotCharts.exportOverviewPNG(lastModel, {
      inputs: state.inputs,
      heroAge: state.heroAge,
      useReal: state.chartMode === 'real',
      showBands: state.showBands,
      isDark,
      monthNames: window.PilotData.MONTH_NAMES
    }, () => {
      if (btnEl) {
        const orig = btnEl.dataset.origLabel || btnEl.textContent;
        btnEl.dataset.origLabel = orig;
        btnEl.textContent = 'Saved PNG ✓';
        setTimeout(() => { btnEl.textContent = orig; }, 1800);
      }
    });
  }

  function exportGoalSolverScreenshot(btnEl) {
    if (!window.PilotCharts || !window.PilotCharts.exportGoalSolverPNG) return;
    const targetMo = Math.max(500, Number(state.goalMonthly) || 15000);
    const targetAge = Math.max(25, Math.min(85, Math.round(Number(state.goalAge) || 60)));
    const goalRes = lastGoalResult || window.PilotEngine.solveRetirementGoal(state.inputs, state.payscales, targetMo, targetAge);
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    window.PilotCharts.exportGoalSolverPNG(goalRes, {
      inputs: state.inputs,
      currentNW: lastModel ? lastModel.currently.nw : 0,
      isDark
    }, () => {
      if (btnEl) {
        const orig = btnEl.dataset.origLabel || btnEl.textContent;
        btnEl.dataset.origLabel = orig;
        btnEl.textContent = 'Saved PNG ✓';
        setTimeout(() => { btnEl.textContent = orig; }, 1800);
      }
    });
  }

  function exportLedgerScreenshot(btnEl) {
    if (!lastModel || !window.PilotCharts || !window.PilotCharts.exportLedgerPNG) return;
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    window.PilotCharts.exportLedgerPNG(lastModel, {
      inputs: state.inputs,
      ledgerMode: state.activeLedger,
      isDark
    }, () => {
      if (btnEl) {
        const orig = btnEl.dataset.origLabel || btnEl.textContent;
        btnEl.dataset.origLabel = orig;
        btnEl.textContent = 'Saved PNG ✓';
        setTimeout(() => { btnEl.textContent = orig; }, 1800);
      }
    });
  }

  function exportStressScreenshot(btnEl) {
    if (!window.PilotCharts || !window.PilotCharts.exportStressPNG) return;
    const suite = lastStressSuite || window.PilotEngine.runStressSuite(state.inputs, state.payscales, buildStressOpts());
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    window.PilotCharts.exportStressPNG(suite, {
      inputs: state.inputs,
      showBand: state.stressShowBand,
      isDark
    }, () => {
      if (btnEl) {
        const orig = btnEl.dataset.origLabel || btnEl.textContent;
        btnEl.dataset.origLabel = orig;
        btnEl.textContent = 'Saved PNG ✓';
        setTimeout(() => { btnEl.textContent = orig; }, 1800);
      }
    });
  }

  function exportAgrScreenshot(btnEl) {
    if (!window.PilotCharts || !window.PilotCharts.exportAgrPNG) return;
    const suite = lastAgrSuite || window.PilotEngine.runAgrTimingSuite(state.inputs, state.payscales, buildAgrOpts());
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    window.PilotCharts.exportAgrPNG(suite, {
      inputs: state.inputs,
      useReal: state.agrDisplayMode === 'real',
      isDark
    }, () => {
      if (btnEl) {
        const orig = btnEl.dataset.origLabel || btnEl.textContent;
        btnEl.dataset.origLabel = orig;
        btnEl.textContent = 'Saved PNG ✓';
        setTimeout(() => { btnEl.textContent = orig; }, 1800);
      }
    });
  }

  function updateScreenshotBtnVisibility() {
    const topBtn = $('btn-export-png');
    if (!topBtn) return;
    const allowed = state.activeTab === 'overview'
      || state.activeTab === 'ledger'
      || state.activeTab === 'goal'
      || state.activeTab === 'stress';
    topBtn.style.display = allowed ? '' : 'none';
  }

  function downloadJSON() {
    const payload = JSON.stringify({
      version: APP_VERSION,
      appVersion: APP_VERSION,
      seatNamingVersion: 3,
      inputs: state.inputs,
      payscales: state.payscales,
      stress: getStressSnapshot()
    }, null, 2);
    downloadFile('pilot-earnings-retirement-backup-v27.2.json', payload, 'application/json');
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  /* ---- Wire Events ---- */
  function bindEvents() {
    for (const [id, key, slId] of PCT_FIELDS) {
      $(id).addEventListener('input', e => {
        let v = parseFloat(e.target.value);
        if (Number.isFinite(v)) {
          if (key === 'pct764' || key === 'spillCbpPct' || key === 'vacForfeitCbpPct') v = Math.min(100, Math.max(0, v));
          state.inputs[key] = v / 100;
          if (slId && $(slId)) $(slId).value = v;
          if (key === 'cola' && $('in-new-ps-raise')) $('in-new-ps-raise').value = v;
          if (key === 'pct764') {
            if ($('in-ps-pct764')) $('in-ps-pct764').value = v;
            renderSeatMilestones();
          }
          recalculate();
        }
      });
      if (slId && $(slId)) {
        $(slId).addEventListener('input', e => {
          let v = parseFloat(e.target.value);
          if (key === 'pct764' || key === 'spillCbpPct' || key === 'vacForfeitCbpPct') v = Math.min(100, Math.max(0, v));
          state.inputs[key] = v / 100;
          $(id).value = v;
          if (key === 'pct764') {
            if ($('in-ps-pct764')) $('in-ps-pct764').value = v;
            renderSeatMilestones();
          }
          recalculate();
        });
      }
    }

    const YEAR_KEYS = new Set(['currentYear', 'yearHired', 'birthYear', 'spouseBirthYear', 'spouseRetireYear', 'milLeaveStart', 'milLeaveEnd']);
    for (const [id, key, slId] of NUM_FIELDS) {
      if (CURRENCY_INPUT_IDS.has(id)) {
        const allowEmptyZero = EMPTY_ZERO_CURRENCY_IDS.has(id);
        wireCurrencyInput($(id), {
          emptyIsZero: allowEmptyZero,
          getValue: () => state.inputs[key],
          onChange: v => {
            if (!Number.isFinite(v)) {
              if (allowEmptyZero) {
                state.inputs[key] = 0;
                recalculate();
              }
              return;
            }
            state.inputs[key] = Math.max(0, v);
            if (slId && $(slId)) $(slId).value = state.inputs[key];
            recalculate();
          }
        });
      } else {
        $(id).addEventListener('input', e => {
          const v = parseFloat(e.target.value);
          if (Number.isFinite(v)) {
            if (key === 'currentYear' && (v < 2023 || v > 2060)) return;
            if (YEAR_KEYS.has(key) && (v < 1900 || v > 2100)) return;
            const prevVal = key === 'currentYear'
              ? lastValidCurrentYear
              : (key === 'yearHired' ? lastValidYearHired : state.inputs[key]);
            state.inputs[key] = v;
            if (key === 'yearHired' && v >= 1980 && v <= 2060 && prevVal >= 1980 && prevVal <= 2060 && prevVal !== v && Array.isArray(state.inputs.seatMilestones)) {
              const defBuilder = window.PilotData && window.PilotData.buildDefaultSeatMilestones;
              const prevDefault = defBuilder ? defBuilder(prevVal) : null;
              const matchesDefault = prevDefault && prevDefault.length === state.inputs.seatMilestones.length && prevDefault.every((m, idx) =>
                Math.round(Number(state.inputs.seatMilestones[idx].year)) === m.year && state.inputs.seatMilestones[idx].seat === m.seat
              );
              if (matchesDefault) {
                state.inputs.seatMilestones = defBuilder(v);
              } else {
                const delta = v - prevVal;
                state.inputs.seatMilestones = state.inputs.seatMilestones.map(m => ({
                  year: m.year + delta,
                  seat: m.seat
                }));
              }
              renderSeatMilestones();
              lastValidYearHired = v;
            } else if (key === 'yearHired' && v >= 1980 && v <= 2060) {
              lastValidYearHired = v;
            }
            if (key === 'currentYear' && v >= 2023 && v <= 2060 && prevVal !== v && window.PilotData.getIrsForYear) {
              const infl = state.inputs.inflationRate;
              const prevIrs = window.PilotData.getIrsForYear(prevVal, infl);
              const nextIrs = window.PilotData.getIrsForYear(v, infl);
              if (prevIrs && nextIrs && prevIrs !== nextIrs) {
                ['irs401a17', 'irs415c', 'irs402g', 'irs50Catchup', 'irs6063Add'].forEach(ik => {
                  if (Number(state.inputs[ik]) === prevIrs[ik]) {
                    state.inputs[ik] = nextIrs[ik];
                  }
                });
                // Sync Married or Single IRA limit cleanly across 2023-2060
                if (Number(state.inputs.irsIRA) === prevIrs.irsIRA) {
                  state.inputs.irsIRA = nextIrs.irsIRA;
                } else if (Math.abs(Number(state.inputs.irsIRA) - prevIrs.irsIRA / 2) <= 250) {
                  state.inputs.irsIRA = getSingleIraAmt(v, nextIrs);
                }
                // Sync 1-person or 2-person 50+ IRA catch-up
                if (Number(state.inputs.irs50IRA) === prevIrs.irs50IRA) {
                  state.inputs.irs50IRA = nextIrs.irs50IRA;
                } else if (Number(state.inputs.irs50IRA) === prevIrs.irs50IRA * 2) {
                  state.inputs.irs50IRA = nextIrs.irs50IRA * 2;
                }
                // Sync UPA23 § 22-A-1-a PRAP DC rate (17% in 2023-2025 <-> 18% in 2026+)
                if (prevIrs.bcRate !== undefined && nextIrs.bcRate !== undefined && Math.abs(Number(state.inputs.bcRate) - prevIrs.bcRate) < 1e-6) {
                  state.inputs.bcRate = nextIrs.bcRate;
                  $('in-bcRate').value = +(nextIrs.bcRate * 100).toFixed(2);
                }
                if (prevIrs.brackets && nextIrs.brackets) {
                  for (const bk of Object.keys(prevIrs.brackets)) {
                    if (Number(state.inputs.coRothCap) === prevIrs.brackets[bk]) {
                      state.inputs.coRothCap = nextIrs.brackets[bk];
                      setCurrencyInputValue($('in-coRothCap'), nextIrs.brackets[bk]);
                      break;
                    }
                  }
                }
              }
              if (state.stressBankruptcyYear === prevVal + 5 || state.stressBankruptcyYear < v) {
                state.stressBankruptcyYear = v + 5;
                const bkYrEl = $('in-stressBankruptcyYear');
                if (bkYrEl) bkYrEl.value = state.stressBankruptcyYear;
              }
              if (state.psYearFilter === String(prevVal) && state.payscales.some(r => Number(r.year) === v)) {
                state.psYearFilter = String(v);
              }
              lastValidCurrentYear = v;
            }
            if (slId && $(slId)) $(slId).value = v;
            recalculate();
          }
        });
      }
      if (slId && $(slId)) {
        $(slId).addEventListener('input', e => {
          const v = parseFloat(e.target.value);
          state.inputs[key] = v;
          $(id).value = CURRENCY_INPUT_IDS.has(id) ? fmtCommaNum(v) : v;
          recalculate();
        });
      }
    }

    $('in-currentMonth').addEventListener('change', e => { state.inputs.currentMonth = Number(e.target.value); recalculate(); });
    $('in-hireMonth').addEventListener('change', e => { state.inputs.hireMonth = Number(e.target.value); recalculate(); });
    $('in-birthMonth').addEventListener('change', e => { state.inputs.birthMonth = Number(e.target.value); recalculate(); });
    $('in-profitSharing').addEventListener('change', e => { state.inputs.profitSharing = Number(e.target.value); recalculate(); });
    $('in-empContribType').addEventListener('change', e => { state.inputs.empContribType = e.target.value; recalculate(); });
    $('in-catchup50').addEventListener('change', e => { state.inputs.catchup50 = e.target.value === 'Yes'; recalculate(); });
    $('in-emp401kMode').addEventListener('change', e => {
      state.inputs.emp401kMode = e.target.value;
      Array.from(e.target.querySelectorAll('option[data-custom="1"]')).forEach(o => { if (o.value !== e.target.value) o.remove(); });
      $('wrap-afterTax401k').style.display = state.inputs.emp401kMode === 'Super Saver' ? '' : 'none';
      recalculate();
    });
    $('in-vacForfeitEnabled').addEventListener('change', e => {
      state.inputs.vacForfeitEnabled = e.target.value === 'Yes';
      $('wrap-vacForfeit').style.display = state.inputs.vacForfeitEnabled ? '' : 'none';
      recalculate();
    });
    $('in-iraScope').addEventListener('change', e => {
      const scope = e.target.value;
      if (scope === 'none') {
        if (String(state.inputs.iraMode) !== '0') lastActiveIraMode = String(state.inputs.iraMode);
        state.inputs.iraMode = '0';
        $('wrap-iraMode').style.display = 'none';
      } else {
        const yr = Math.round(Number(state.inputs.currentYear) || 2027);
        const irs = window.PilotData.getIrsForYear ? window.PilotData.getIrsForYear(yr, state.inputs.inflationRate) : null;
        if (irs) {
          state.inputs.irsIRA = scope === 'single' ? getSingleIraAmt(yr, irs) : irs.irsIRA;
        }
        if (String(state.inputs.iraMode) === '0') {
          state.inputs.iraMode = (lastActiveIraMode && lastActiveIraMode !== '0') ? lastActiveIraMode : 'Max';
        }
        setSelectWithCustom($('in-iraMode'), state.inputs.iraMode);
        $('wrap-iraMode').style.display = '';
      }
      recalculate();
    });
    $('in-iraMode').addEventListener('change', e => {
      state.inputs.iraMode = e.target.value;
      if (String(e.target.value) !== '0') lastActiveIraMode = String(e.target.value);
      Array.from(e.target.querySelectorAll('option[data-custom="1"]')).forEach(o => { if (o.value !== e.target.value) o.remove(); });
      recalculate();
    });
    $('in-hsaScope').addEventListener('change', e => {
      const sc = (e.target.value === 'self' || e.target.value === 'family') ? e.target.value : 'none';
      state.inputs.hsaScope = sc;
      $('wrap-hsaOptions').style.display = sc === 'none' ? 'none' : '';
      $('wrap-hsaFixed').style.display = (sc !== 'none' && state.inputs.hsaMode === 'fixed') ? '' : 'none';
      recalculate();
    });
    $('in-hsaMode').addEventListener('change', e => {
      state.inputs.hsaMode = e.target.value === 'fixed' ? 'fixed' : 'max';
      $('wrap-hsaFixed').style.display = (state.inputs.hsaScope !== 'none' && state.inputs.hsaMode === 'fixed') ? '' : 'none';
      recalculate();
    });
    $('in-coRothMode').addEventListener('change', e => {
      state.inputs.coRothMode = e.target.value;
      $('wrap-coRothCap').style.display = state.inputs.coRothMode === 'under_cap' ? '' : 'none';
      recalculate();
    });
    $('in-brokerageMode').addEventListener('change', e => {
      state.inputs.brokerageMode = e.target.value === 'pct' ? 'pct' : (e.target.value === 'fixed' ? 'fixed' : 'none');
      $('wrap-brokeragePct').style.display = state.inputs.brokerageMode === 'pct' ? '' : 'none';
      $('wrap-brokerageFixed').style.display = state.inputs.brokerageMode === 'fixed' ? '' : 'none';
      recalculate();
    });
    $('in-spouse401kEnabled').addEventListener('change', e => {
      state.inputs.spouse401kEnabled = e.target.value === 'Yes';
      $('wrap-spouse401k').style.display = state.inputs.spouse401kEnabled ? '' : 'none';
      $('wrap-spouseFixed').style.display = (state.inputs.spouse401kEnabled && state.inputs.spouse401kMode === 'fixed') ? 'flex' : 'none';
      recalculate();
    });
    $('in-milLeaveEnabled').addEventListener('change', e => {
      state.inputs.milLeaveEnabled = e.target.value === 'Yes';
      if (state.inputs.milLeaveEnabled) {
        const curYr = Math.round(Number(state.inputs.currentYear) || new Date().getFullYear());
        if (!Number.isFinite(Number(state.inputs.milLeaveStart)) || Number(state.inputs.milLeaveStart) < 2023) {
          state.inputs.milLeaveStart = curYr + 1;
          $('in-milLeaveStart').value = state.inputs.milLeaveStart;
        }
        if (!Number.isFinite(Number(state.inputs.milLeaveEnd)) || Number(state.inputs.milLeaveEnd) < Number(state.inputs.milLeaveStart)) {
          state.inputs.milLeaveEnd = Number(state.inputs.milLeaveStart) + 2;
          $('in-milLeaveEnd').value = state.inputs.milLeaveEnd;
        }
      }
      $('wrap-milLeave').style.display = state.inputs.milLeaveEnabled ? '' : 'none';
      recalculate();
    });
    $('in-spouseBirthMonth').addEventListener('change', e => { state.inputs.spouseBirthMonth = Number(e.target.value); recalculate(); });
    $('in-spouseRetireMonth').addEventListener('change', e => { state.inputs.spouseRetireMonth = Number(e.target.value); recalculate(); });
    $('in-spouse401kType').addEventListener('change', e => { state.inputs.spouse401kType = e.target.value; recalculate(); });
    $('in-spouseAllowAbove402g').addEventListener('change', e => {
      state.inputs.spouseAllowAbove402g = e.target.value === 'Yes';
      if (state.inputs.spouseAllowAbove402g && state.inputs.spouse401kMode !== 'fixed') {
        state.inputs.spouse401kMode = 'fixed';
        $('in-spouse401kMode').value = 'fixed';
      }
      $('wrap-spouseFixed').style.display = (state.inputs.spouse401kEnabled && state.inputs.spouse401kMode === 'fixed') ? 'flex' : 'none';
      recalculate();
    });
    $('in-spouse401kMode').addEventListener('change', e => {
      state.inputs.spouse401kMode = e.target.value;
      $('wrap-spouseFixed').style.display = (state.inputs.spouse401kEnabled && state.inputs.spouse401kMode === 'fixed') ? 'flex' : 'none';
      recalculate();
    });
    document.querySelectorAll('[data-spill-cbp]').forEach(btn => {
      btn.addEventListener('click', () => {
        const pct = Math.min(100, Math.max(0, Number(btn.dataset.spillCbp)));
        state.inputs.spillCbpPct = pct / 100;
        if ($('in-spillCbpPct')) $('in-spillCbpPct').value = pct;
        if ($('sl-spillCbpPct')) $('sl-spillCbpPct').value = pct;
        recalculate();
      });
    });
    document.querySelectorAll('[data-vac-cbp]').forEach(btn => {
      btn.addEventListener('click', () => {
        const pct = Math.min(100, Math.max(0, Number(btn.dataset.vacCbp)));
        state.inputs.vacForfeitCbpPct = pct / 100;
        if ($('in-vacForfeitCbpPct')) $('in-vacForfeitCbpPct').value = pct;
        if ($('sl-vacForfeitCbpPct')) $('sl-vacForfeitCbpPct').value = pct;
        recalculate();
      });
    });
    document.querySelectorAll('[data-roth-cap]').forEach(btn => {
      btn.addEventListener('click', () => {
        const cap = Number(btn.dataset.rothCap);
        state.inputs.coRothMode = 'under_cap';
        state.inputs.coRothCap = cap;
        $('in-coRothMode').value = 'under_cap';
        setCurrencyInputValue($('in-coRothCap'), cap);
        $('wrap-coRothCap').style.display = '';
        recalculate();
      });
    });

    // Goal Solver inputs, sliders, presets, and Apply buttons
    wireCurrencyInput($('in-goalMonthly'), {
      emptyIsZero: false,
      getValue: () => state.goalMonthly,
      onChange: v => {
        if (Number.isFinite(v) && v >= 500) {
          state.goalMonthly = v;
          $('sl-goalMonthly').value = Math.min(50000, Math.max(3000, v));
          saveState();
          renderGoalSolver();
        }
      }
    });
    $('sl-goalMonthly').addEventListener('input', e => {
      const v = parseFloat(e.target.value);
      state.goalMonthly = v;
      setCurrencyInputValue($('in-goalMonthly'), v);
      saveState();
      renderGoalSolver();
    });
    $('in-goalAge').addEventListener('input', e => {
      const v = parseInt(e.target.value, 10);
      if (Number.isFinite(v) && v >= 25 && v <= 85) {
        state.goalAge = v;
        $('sl-goalAge').value = Math.min(67, Math.max(45, v));
        saveState();
        renderGoalSolver();
      }
    });
    $('sl-goalAge').addEventListener('input', e => {
      const v = parseInt(e.target.value, 10);
      state.goalAge = v;
      $('in-goalAge').value = v;
      saveState();
      renderGoalSolver();
    });
    document.querySelectorAll('[data-goal-mo]').forEach(btn => {
      btn.addEventListener('click', () => {
        const v = Number(btn.dataset.goalMo);
        state.goalMonthly = v;
        setCurrencyInputValue($('in-goalMonthly'), v);
        $('sl-goalMonthly').value = v;
        saveState();
        renderGoalSolver();
      });
    });
    document.querySelectorAll('[data-goal-age]').forEach(btn => {
      btn.addEventListener('click', () => {
        const v = Number(btn.dataset.goalAge);
        state.goalAge = v;
        $('in-goalAge').value = v;
        $('sl-goalAge').value = v;
        saveState();
        renderGoalSolver();
      });
    });
    $('btn-apply-base').addEventListener('click', () => {
      if (lastGoalResult) applyRecipe(lastGoalResult.baseSol, $('btn-apply-base'));
    });
    $('btn-apply-low').addEventListener('click', () => {
      if (lastGoalResult) applyRecipe(lastGoalResult.lowSol, $('btn-apply-low'));
    });

    $('btn-add-seat').addEventListener('click', () => {
      const ms = state.inputs.seatMilestones;
      const last = ms[ms.length - 1] || { year: state.inputs.currentYear, seat: 'Narrowbody FO' };
      ms.push({ year: Number(last.year) + 4, seat: suggestNextSeat(last.seat) });
      renderSeatMilestones();
      recalculate();
    });

    // Section 5: Add PI / Evaluator & LCP Seat Configurator
    let spPanelKind = 'pi'; // 'pi' | 'evaluator' | 'lcp'
    const spPanel = $('seat-special-panel');
    const spEqSelect = $('in-sp-equipment');
    const spHoursInput = $('in-sp-hours');
    const spEvalInput = $('in-sp-eval-override');
    const spLcpInput = $('in-sp-lcp-pct');
    const spLcpSlider = $('sl-sp-lcp-pct');
    const spYearInput = $('in-sp-year');
    const spAddMsCheck = $('in-sp-add-milestone');

    function getSpecialPreviewText(kind, baseAir, evalOv, lcpPct, spHrsRaw) {
      const curYr = Math.round(Number(state.inputs.currentYear) || 2027);
      const yrs = [...new Set((state.payscales || []).map(r => Number(r.year)).filter(Number.isFinite))].sort((a, b) => a - b);
      let refYr = yrs[yrs.length - 1] || 2027;
      for (const y of yrs) { if (y <= curYr) refYr = y; }
      const caRow = state.payscales.find(r => Number(r.year) === refYr && r.seat === `${baseAir} CA`)
        || state.payscales.find(r => Number(r.year) === refYr && r.seat.endsWith(' CA') && !isSpecialSeat(r.seat));
      const rates = caRow ? getBlendedRowRates(caRow) : Array(12).fill(0);
      const yr12 = Number(rates[rates.length - 1]) || 0;
      const dispAir = shortAirCode(fmtAirLbl(baseAir));
      const hrs = Math.max(1, Math.min(200, Number(spHrsRaw) || 90));
      if (kind === 'pi') {
        const mo = Math.round(yr12 * hrs);
        return `Adds "PI (${dispAir})" · ${refYr} 12-Yr CA: $${yr12.toFixed(2)}/hr × ${hrs} hrs/mo (${fmtDollar(mo)}/mo, ignores sidebar hrs).`;
      }
      if (kind === 'evaluator') {
        const ov = Math.max(0, Number(evalOv) || 0);
        const effHr = yr12 + ov / hrs;
        const mo = Math.round(effHr * hrs);
        return `Adds "Eval (${dispAir})" · ${refYr}: $${effHr.toFixed(2)}/hr × ${hrs} hrs/mo (${fmtDollar(mo)}/mo incl. ${fmtDollar(ov)}/mo override).`;
      }
      const pct = Math.min(100, Math.max(0, Number(lcpPct) || 0));
      const maxCaYr12 = getHighestCaYr12ForYear(refYr) || yr12;
      const fullOvr = 0.25 * maxCaYr12;
      const avgAdd = (pct / 100) * fullOvr;
      return `Adds "LCP (${dispAir})" · ${refYr} LCP override: +$${avgAdd.toFixed(2)}/hr (${pct}% of $${fullOvr.toFixed(2)}/hr) on top of CA longevity scale · uses sidebar hrs/mo.`;
    }

    function populateSpecialEquipmentSelect(selEl) {
      if (!selEl) return;
      const families = getActiveAircraftFamilies();
      const prev = selEl.value;
      selEl.innerHTML = families.map(a => `<option value="${escapeHtmlAttr(a)}">${escapeHtmlAttr(shortAirCode(fmtAirLbl(a)))}</option>`).join('');
      if (prev && families.includes(prev)) selEl.value = prev;
      else if (families.includes('Narrowbody')) selEl.value = 'Narrowbody';
    }

    function refreshSpecialPanelUi() {
      const isLcp = spPanelKind === 'lcp';
      const isEval = spPanelKind === 'evaluator';
      $('sp-seat-title').textContent = isLcp ? 'Add Line Check Pilot (LCP) Seat' : 'Add Pilot Instructor (PI) / Eval Seat';
      $('sp-role-wrap').style.display = isLcp ? 'none' : '';
      $('lbl-sp-equipment').textContent = isLcp ? 'Captain Equipment (Longevity Scale)' : '12-Yr Captain Pay Rate';
      $('sp-hours-wrap').style.display = isLcp ? 'none' : '';
      $('sp-eval-ov-wrap').style.display = isEval ? '' : 'none';
      $('sp-lcp-pct-wrap').style.display = isLcp ? '' : 'none';
      document.querySelectorAll('[data-sp-role]').forEach(b => {
        b.classList.toggle('active', b.dataset.spRole === (isEval ? 'evaluator' : 'pi'));
      });
      const baseAir = spEqSelect ? spEqSelect.value : 'Narrowbody';
      const targetName = `${spPanelKind === 'pi' ? 'PI' : (isEval ? 'Eval' : 'LCP')} (${shortAirCode(baseAir)})`;
      const seatExists = state.payscales.some(r => r && r.seat === targetName);
      $('btn-confirm-sp-seat').textContent = seatExists ? 'Update & Add' : 'Add Seat';
      $('sp-seat-preview').textContent = getSpecialPreviewText(
        spPanelKind,
        baseAir,
        spEvalInput ? spEvalInput.value : 1200,
        spLcpInput ? spLcpInput.value : 50,
        spHoursInput ? spHoursInput.value : 90
      );
    }

    function openSpecialPanel(kind) {
      if (!spPanel) return;
      const wasOpen = spPanel.style.display !== 'none';
      const sameGroup = (kind === 'lcp' && spPanelKind === 'lcp') || (kind !== 'lcp' && spPanelKind !== 'lcp');
      if (wasOpen && sameGroup) {
        spPanel.style.display = 'none';
        return;
      }
      spPanelKind = kind;
      populateSpecialEquipmentSelect(spEqSelect);
      const ms = state.inputs.seatMilestones || [];
      const last = ms[ms.length - 1] || { year: state.inputs.currentYear };
      if (spYearInput) spYearInput.value = Number(last.year) + 4;
      if (spAddMsCheck) spAddMsCheck.checked = true;
      spPanel.style.display = '';
      refreshSpecialPanelUi();
    }

    $('btn-add-pi').addEventListener('click', () => openSpecialPanel('pi'));
    $('btn-add-lcp').addEventListener('click', () => openSpecialPanel('lcp'));
    $('btn-cancel-sp-seat').addEventListener('click', () => {
      if (spPanel) spPanel.style.display = 'none';
    });
    document.querySelectorAll('[data-sp-role]').forEach(btn => {
      btn.addEventListener('click', () => {
        spPanelKind = btn.dataset.spRole === 'evaluator' ? 'evaluator' : 'pi';
        refreshSpecialPanelUi();
      });
    });
    if (spEqSelect) spEqSelect.addEventListener('change', refreshSpecialPanelUi);
    if (spHoursInput) spHoursInput.addEventListener('input', refreshSpecialPanelUi);
    if (spEvalInput) spEvalInput.addEventListener('input', refreshSpecialPanelUi);
    if (spLcpInput) {
      spLcpInput.addEventListener('input', () => {
        const v = Math.min(100, Math.max(0, Number(spLcpInput.value) || 0));
        if (spLcpSlider) spLcpSlider.value = v;
        refreshSpecialPanelUi();
      });
    }
    if (spLcpSlider) {
      spLcpSlider.addEventListener('input', () => {
        if (spLcpInput) spLcpInput.value = spLcpSlider.value;
        refreshSpecialPanelUi();
      });
    }
    $('btn-confirm-sp-seat').addEventListener('click', () => {
      addSpecialSeatToPayScales({
        kind: spPanelKind,
        baseAircraft: spEqSelect ? spEqSelect.value : 'Narrowbody',
        fixedHours: spHoursInput ? Number(spHoursInput.value) : 90,
        evalMonthlyOverride: spEvalInput ? Number(spEvalInput.value) : 1200,
        lcpOverridePct: spLcpInput ? Number(spLcpInput.value) : 50,
        addMilestone: spAddMsCheck ? spAddMsCheck.checked : true,
        effectiveYear: spYearInput ? Number(spYearInput.value) : state.inputs.currentYear
      });
      if (spPanel) spPanel.style.display = 'none';
    });

    $('btn-add-property').addEventListener('click', () => {
      if (!Array.isArray(state.inputs.properties)) state.inputs.properties = [];
      const n = state.inputs.properties.length + 1;
      state.inputs.properties.push({
        name: n === 1 ? 'Rental #1' : `Property ${n}`,
        type: 'investment',
        value: 450000,
        balance: 320000,
        rate: 0.0625,
        yearsLeft: 25,
        appreciation: Number(state.inputs.inflationRate) || 0.03,
        monthlyCashFlow: 400
      });
      renderRealEstateList();
      recalculate();
    });

    $('in-reReinvestCashFlow').addEventListener('change', e => {
      state.inputs.reReinvestCashFlow = e.target.value === 'Yes';
      recalculate();
    });

    $('btn-add-pension').addEventListener('click', () => {
      if (!Array.isArray(state.inputs.pensions)) state.inputs.pensions = [];
      const n = state.inputs.pensions.length + 1;
      const preset = n === 1
        ? { name: 'Military Pension', monthlyAmount: 4000, startAge: 60, cola: true, reinvest: false }
        : (n === 2
          ? { name: 'Social Security', monthlyAmount: 3000, startAge: 67, cola: true, reinvest: false }
          : { name: `Pension ${n}`, monthlyAmount: 2000, startAge: 60, cola: true, reinvest: false });
      state.inputs.pensions.push(preset);
      renderPensionsList();
      recalculate();
    });

    // Tabs
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeTab = btn.dataset.tab;
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + state.activeTab));
        syncUrlHash();
        updateScreenshotBtnVisibility();
        if (lastModel) {
          if (state.activeTab === 'overview') renderWealthChartOnly();
          if (state.activeTab === 'goal') renderGoalSolver();
          if (state.activeTab === 'stress') renderStressTab();
          if (state.activeTab === 'ledger') renderLedger(lastModel);
          if (state.activeTab === 'payscale') renderPayScaleTab(lastModel);
        }
        const mainCol = document.querySelector('.main-col');
        if (mainCol && mainCol.getBoundingClientRect().top < 0) {
          const topY = mainCol.getBoundingClientRect().top + window.scrollY - 6;
          window.scrollTo({ top: Math.max(0, topY), behavior: 'smooth' });
        }
      });
    });

    // Hero KPI focus age
    document.querySelectorAll('[data-hero-age]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.heroAge = Number(btn.dataset.heroAge);
        document.querySelectorAll('[data-hero-age]').forEach(b => b.classList.toggle('active', b === btn));
        recalculate();
      });
    });

    // Chart mode, sensitivity band & cone toggle
    document.querySelectorAll('[data-sens-band]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.inputs.sensitivityBand = Number(btn.dataset.sensBand);
        document.querySelectorAll('[data-sens-band]').forEach(b => b.classList.toggle('active', b === btn));
        recalculate();
      });
    });
    document.querySelectorAll('[data-chart-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.chartMode = btn.dataset.chartMode;
        document.querySelectorAll('[data-chart-mode]').forEach(b => b.classList.toggle('active', b === btn));
        recalculate();
      });
    });
    $('chk-show-bands').addEventListener('change', e => {
      state.showBands = e.target.checked;
      recalculate();
    });

    // Ledger subnav
    document.querySelectorAll('[data-ledger]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeLedger = btn.dataset.ledger;
        document.querySelectorAll('[data-ledger]').forEach(b => b.classList.toggle('active', b === btn));
        if (lastModel) renderLedger(lastModel);
      });
    });
    $('btn-clear-overrides').addEventListener('click', () => {
      if (state.activeLedger === 'balances') state.inputs.balanceOverrides = {};
      else if (state.activeLedger === 'contributions') state.inputs.contribOverrides = {};
      else if (state.activeLedger === 'income') state.inputs.seatOverrides = {};
      recalculate();
    });

    // Pay Scale seat role filter, add aircraft, add contract year & reset
    document.querySelectorAll('[data-ps-role]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.psRoleFilter = btn.dataset.psRole;
        if (lastModel) renderPayScaleTab(lastModel);
      });
    });

    const ps764Input = $('in-ps-pct764');
    if (ps764Input) {
      ps764Input.addEventListener('input', e => {
        const raw = parseFloat(e.target.value);
        if (Number.isFinite(raw)) {
          const v = Math.min(100, Math.max(0, raw));
          state.inputs.pct764 = v / 100;
          if ($('in-pct764')) $('in-pct764').value = v;
          if ($('sl-pct764')) $('sl-pct764').value = v;
          renderSeatMilestones();
          recalculate();
        }
      });
    }

    const addAirBar = $('ps-add-aircraft-bar');
    const addAirInput = $('in-new-ps-aircraft');
    const addAirCopy = $('in-new-ps-copy-from');
    const closeAddAirBar = () => {
      if (addAirBar) addAirBar.style.display = 'none';
      if (addAirInput) addAirInput.value = '';
    };
    const submitAddAir = () => {
      if (!addAirInput) return;
      const ok = addAircraftToPayScales(addAirInput.value, addAirCopy ? addAirCopy.value : '');
      if (ok) closeAddAirBar();
    };
    $('btn-add-aircraft').addEventListener('click', () => {
      if (!addAirBar) return;
      if ($('ps-add-special-bar')) $('ps-add-special-bar').style.display = 'none';
      const isOpen = addAirBar.style.display !== 'none';
      if (isOpen) {
        closeAddAirBar();
      } else {
        addAirBar.style.display = '';
        if (addAirInput) { addAirInput.value = ''; addAirInput.focus(); }
      }
    });
    $('btn-confirm-add-aircraft').addEventListener('click', submitAddAir);
    $('btn-cancel-add-aircraft').addEventListener('click', closeAddAirBar);
    if (addAirInput) {
      addAirInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); submitAddAir(); }
        else if (e.key === 'Escape') { e.preventDefault(); closeAddAirBar(); }
      });
    }

    // Pay Scale Tab: Add PI / Evaluator & LCP bar
    let psSpKind = 'pi';
    const psSpBar = $('ps-add-special-bar');
    const psSpEq = $('in-ps-sp-equipment');
    const psSpHrs = $('in-ps-sp-hours');
    const psSpEval = $('in-ps-sp-eval-override');
    const psSpLcp = $('in-ps-sp-lcp-pct');
    function refreshPsSpecialBar() {
      const isLcp = psSpKind === 'lcp';
      const isEval = psSpKind === 'evaluator';
      $('ps-sp-bar-title').textContent = isLcp ? 'Add LCP:' : 'Add PI / Evaluator:';
      $('ps-sp-role-toggle').style.display = isLcp ? 'none' : '';
      $('ps-sp-eq-label').textContent = isLcp ? 'Equipment:' : '12-Yr CA Rate:';
      $('ps-sp-hrs-lbl').style.display = isLcp ? 'none' : '';
      $('ps-sp-hrs-wrap').style.display = isLcp ? 'none' : '';
      $('ps-sp-eval-lbl').style.display = isEval ? '' : 'none';
      $('ps-sp-eval-wrap').style.display = isEval ? '' : 'none';
      $('ps-sp-lcp-lbl').style.display = isLcp ? '' : 'none';
      $('ps-sp-lcp-wrap').style.display = isLcp ? '' : 'none';
      document.querySelectorAll('[data-ps-sp-role]').forEach(b => {
        b.classList.toggle('active', b.dataset.psSpRole === (isEval ? 'evaluator' : 'pi'));
      });
      const baseAir = psSpEq ? psSpEq.value : 'Narrowbody';
      $('ps-sp-preview').textContent = getSpecialPreviewText(
        psSpKind,
        baseAir,
        psSpEval ? psSpEval.value : 1200,
        psSpLcp ? psSpLcp.value : 50,
        psSpHrs ? psSpHrs.value : 90
      );
    }
    function openPsSpecialBar(kind) {
      if (!psSpBar) return;
      closeAddAirBar();
      const wasOpen = psSpBar.style.display !== 'none';
      const sameGroup = (kind === 'lcp' && psSpKind === 'lcp') || (kind !== 'lcp' && psSpKind !== 'lcp');
      if (wasOpen && sameGroup) {
        psSpBar.style.display = 'none';
        return;
      }
      psSpKind = kind;
      populateSpecialEquipmentSelect(psSpEq);
      psSpBar.style.display = '';
      refreshPsSpecialBar();
    }
    $('btn-ps-add-pi').addEventListener('click', () => openPsSpecialBar('pi'));
    $('btn-ps-add-lcp').addEventListener('click', () => openPsSpecialBar('lcp'));
    $('btn-cancel-ps-special').addEventListener('click', () => {
      if (psSpBar) psSpBar.style.display = 'none';
    });
    document.querySelectorAll('[data-ps-sp-role]').forEach(btn => {
      btn.addEventListener('click', () => {
        psSpKind = btn.dataset.psSpRole === 'evaluator' ? 'evaluator' : 'pi';
        refreshPsSpecialBar();
      });
    });
    if (psSpEq) psSpEq.addEventListener('change', refreshPsSpecialBar);
    if (psSpHrs) psSpHrs.addEventListener('input', refreshPsSpecialBar);
    if (psSpEval) psSpEval.addEventListener('input', refreshPsSpecialBar);
    if (psSpLcp) psSpLcp.addEventListener('input', refreshPsSpecialBar);
    $('btn-confirm-ps-special').addEventListener('click', () => {
      addSpecialSeatToPayScales({
        kind: psSpKind,
        baseAircraft: psSpEq ? psSpEq.value : 'Narrowbody',
        fixedHours: psSpHrs ? Number(psSpHrs.value) : 90,
        evalMonthlyOverride: psSpEval ? Number(psSpEval.value) : 1200,
        lcpOverridePct: psSpLcp ? Number(psSpLcp.value) : 50,
        addMilestone: false
      });
      if (psSpBar) psSpBar.style.display = 'none';
    });

    $('btn-add-ps-year').addEventListener('click', () => {
      const newYr = parseInt($('in-new-ps-year').value, 10);
      const raisePct = parseFloat($('in-new-ps-raise').value) || 0;
      if (!Number.isFinite(newYr)) return;
      if (state.payscales.some(r => Number(r.year) === newYr)) {
        alert(`Year ${newYr} already exists in Pay Scale. Edit its rates directly or pick another year.`);
        return;
      }
      const existingYrs = [...new Set(state.payscales.map(r => Number(r.year)))].sort((a, b) => a - b);
      let prevYr = existingYrs[existingYrs.length - 1] || 2027;
      for (let i = existingYrs.length - 1; i >= 0; i--) {
        if (existingYrs[i] < newYr) { prevYr = existingYrs[i]; break; }
      }
      const baseRows = state.payscales.filter(r => Number(r.year) === prevYr);
      const colaRate = Number(state.inputs.cola) || 0;
      const existingSet = new Set(existingYrs);

      // Fill any in-between years (prevYr+1 .. newYr-1) with their projected base/COLA rates so every year is visible & editable
      if (newYr > prevYr + 1) {
        const useCycle = state.inputs.colaCycle !== false;
        for (let y = prevYr + 1; y < newYr; y++) {
          if (existingSet.has(y)) continue;
          const gapColaYrs = window.PilotData.getColaYears
            ? window.PilotData.getColaYears(y, prevYr, useCycle)
            : Math.max(0, y - prevYr - 2);
          const gapMult = Math.pow(1 + colaRate, gapColaYrs);
          const isStepActive = window.PilotData.isColaActiveYear
            ? window.PilotData.isColaActiveYear(y, prevYr, useCycle)
            : (gapColaYrs > 0);
          const isAutoCola = isStepActive && colaRate !== 0;
          for (const r of baseRows) {
            const rowObj = {
              year: y,
              seat: r.seat,
              rates: r.rates.map(x => +(x * gapMult).toFixed(2))
            };
            if (isAutoCola) rowObj.autoCola = true;
            if (r.seatKind) rowObj.seatKind = r.seatKind;
            if (r.baseAircraft) rowObj.baseAircraft = r.baseAircraft;
            if (r.fixedHours) rowObj.fixedHours = r.fixedHours;
            if (r.lcpOverridePct !== undefined) rowObj.lcpOverridePct = r.lcpOverridePct;
            if (r.evalMonthlyOverride !== undefined) rowObj.evalMonthlyOverride = r.evalMonthlyOverride;
            state.payscales.push(rowObj);
          }
        }
      }

      // Apply raisePct directly to the prior contract table (prevYr), e.g., +70% over 2027
      const mult = 1 + raisePct / 100;
      for (const r of baseRows) {
        const newRow = {
          year: newYr,
          seat: r.seat,
          rates: r.rates.map(x => +(x * mult).toFixed(2))
        };
        if (r.seatKind) newRow.seatKind = r.seatKind;
        if (r.baseAircraft) newRow.baseAircraft = r.baseAircraft;
        if (r.fixedHours) newRow.fixedHours = r.fixedHours;
        if (r.lcpOverridePct !== undefined) newRow.lcpOverridePct = r.lcpOverridePct;
        if (r.evalMonthlyOverride !== undefined) newRow.evalMonthlyOverride = r.evalMonthlyOverride;
        state.payscales.push(newRow);
      }
      state.payscales = sortPayScales(state.payscales);
      if (state.psYearFilter !== 'all') state.psYearFilter = String(newYr);
      recalculate();
    });
    $('btn-reset-ps').addEventListener('click', () => {
      const prevSeats = getActiveSeatList();
      const defSeats = window.PilotData.SEAT_LIST || [];
      const defSet = new Set(defSeats);
      const restoreMap = {};
      if (prevSeats.length === defSeats.length) {
        for (let i = 0; i < prevSeats.length; i++) {
          if (prevSeats[i] !== defSeats[i]) restoreMap[prevSeats[i]] = defSeats[i];
        }
      }
      state.payscales = window.PilotData.clonePayScales();
      state.inputs.pct764 = 0;
      if ($('in-pct764')) $('in-pct764').value = 0;
      if ($('sl-pct764')) $('sl-pct764').value = 0;
      if ($('in-ps-pct764')) $('in-ps-pct764').value = 0;
      const normSeat = window.PilotData.normalizeSeatName || (s => s);
      const mapToDefaultSeat = s => {
        const mapped = restoreMap[s] || normSeat(s);
        if (defSet.has(mapped)) return mapped;
        return parseSeatRole(s).role === 'CA' ? 'Narrowbody CA' : 'Narrowbody FO';
      };
      if (Array.isArray(state.inputs.seatMilestones)) {
        for (const m of state.inputs.seatMilestones) {
          if (m && !defSet.has(m.seat)) m.seat = mapToDefaultSeat(m.seat);
        }
      }
      if (state.inputs.seatOverrides && typeof state.inputs.seatOverrides === 'object') {
        for (const yr of Object.keys(state.inputs.seatOverrides)) {
          const sv = state.inputs.seatOverrides[yr];
          if (!defSet.has(sv)) state.inputs.seatOverrides[yr] = mapToDefaultSeat(sv);
        }
      }
      renderSeatMilestones();
      closeAddAirBar();
      const curYrStr = String(state.inputs.currentYear);
      state.psYearFilter = state.payscales.some(r => String(r.year) === curYrStr) ? curYrStr : 'all';
      state.psRoleFilter = 'all';
      recalculate();
    });

    // Stress Test controls
    $('in-stressTiming').addEventListener('change', e => {
      state.stressTiming = e.target.value;
      saveState();
      renderStressTab();
    });
    $('in-stressAlloc').addEventListener('change', e => {
      state.stressAlloc = Number(e.target.value);
      saveState();
      renderStressTab();
    });
    $('in-stressAvShock').addEventListener('change', e => {
      state.stressAvShock = e.target.value;
      saveState();
      renderStressTab();
    });
    $('in-stressShockDur').addEventListener('input', e => {
      const v = parseInt(e.target.value, 10);
      if (Number.isFinite(v) && v >= 1 && v <= 30) {
        if (state.stressAvShock === 'stagnate5') state.stressStagnateYrs = v;
        else state.stressFurloughYrs = v;
        saveState();
        renderStressTab();
      }
    });
    $('in-stressBankruptcyYear').addEventListener('input', e => {
      const v = parseInt(e.target.value, 10);
      if (Number.isFinite(v) && v >= 2023 && v <= 2090) {
        state.stressBankruptcyYear = v;
        saveState();
        renderStressTab();
      }
    });
    $('in-stressBankruptcyCut').addEventListener('input', e => {
      const v = parseFloat(e.target.value);
      if (Number.isFinite(v) && v >= 1 && v <= 80) {
        state.stressBankruptcyCut = v;
        saveState();
        renderStressTab();
      }
    });
    $('in-stressBankruptcyFreeze').addEventListener('input', e => {
      const v = parseInt(e.target.value, 10);
      if (Number.isFinite(v) && v >= 0 && v <= 20) {
        state.stressBankruptcyFreeze = v;
        saveState();
        renderStressTab();
      }
    });
    $('in-stressBankruptcyEmpPct').addEventListener('input', e => {
      const v = parseFloat(e.target.value);
      if (Number.isFinite(v) && v >= 0 && v <= 100) {
        state.stressBankruptcyEmpPct = v;
        saveState();
        renderStressTab();
      }
    });
    $('in-stressShockStart').addEventListener('input', e => {
      const raw = e.target.value.trim();
      if (raw === '') {
        state.stressShockStartAge = '';
        saveState();
        renderStressTab();
        return;
      }
      const v = parseInt(raw, 10);
      if (Number.isFinite(v) && v >= 20 && v <= 67) {
        state.stressShockStartAge = v;
        saveState();
        renderStressTab();
      }
    });
    $('in-stressMedStart').addEventListener('input', e => {
      const v = parseInt(e.target.value, 10);
      if (Number.isFinite(v) && v >= 20 && v <= 64) {
        state.stressMedStartAge = v;
        saveState();
        renderStressTab();
      }
    });
    $('in-stressMedEnd').addEventListener('input', e => {
      const raw = e.target.value.trim();
      if (raw === '') {
        state.stressMedEndAge = '';
        saveState();
        renderStressTab();
        return;
      }
      const v = parseInt(raw, 10);
      if (Number.isFinite(v) && v >= 21 && v <= 67) {
        state.stressMedEndAge = v;
        saveState();
        renderStressTab();
      }
    });
    $('in-stressHistYear').addEventListener('input', e => {
      const v = parseInt(e.target.value, 10);
      if (Number.isFinite(v) && v >= 1928 && v <= 2023) {
        state.stressHistYear = v;
        $('sl-stressHistYear').value = v;
        saveState();
        renderStressTab();
      }
    });
    $('sl-stressHistYear').addEventListener('input', e => {
      const v = parseInt(e.target.value, 10);
      state.stressHistYear = v;
      $('in-stressHistYear').value = v;
      saveState();
      renderStressTab();
    });
    document.querySelectorAll('[data-stress-age]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.stressTargetAge = Number(btn.dataset.stressAge);
        saveState();
        renderStressTab();
      });
    });
    $('chk-stress-band').addEventListener('change', e => {
      state.stressShowBand = e.target.checked;
      saveState();
      renderStressTab();
    });

    // Stress Test Mode Switcher & AGR / Mil-Leave Timing controls
    document.querySelectorAll('[data-stress-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.stressMode = btn.dataset.stressMode === 'agr' ? 'agr' : 'historical';
        syncUrlHash();
        saveState();
        renderStressTab();
      });
    });
    document.querySelectorAll('[data-agr-display]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.agrDisplayMode = btn.dataset.agrDisplay === 'nominal' ? 'nominal' : 'real';
        saveState();
        renderAgrTimingMode();
      });
    });
    $('in-agrTAFMS').addEventListener('input', e => {
      const v = parseFloat(e.target.value);
      if (Number.isFinite(v) && v >= 0 && v <= 20) {
        state.agrTAFMS = v;
        if (!state.agrPointsManual) {
          state.agrPoints = Math.round(v * 365);
          if ($('in-agrPoints')) $('in-agrPoints').value = state.agrPoints;
        }
        saveState();
        renderAgrTimingMode();
      }
    });
    $('in-agrRank').addEventListener('change', e => {
      state.agrRank = e.target.value;
      const rOrd = { 'O-3': 3, 'O-4': 4, 'O-5': 5, 'O-6': 6 };
      if ((rOrd[state.agrRetireRank] || 4) < (rOrd[state.agrRank] || 4)) {
        state.agrRetireRank = state.agrRank;
      }
      saveState();
      renderAgrTimingMode();
    });
    $('in-agrRetireRank').addEventListener('change', e => {
      state.agrRetireRank = e.target.value;
      const rOrd = { 'O-3': 3, 'O-4': 4, 'O-5': 5, 'O-6': 6 };
      if ((rOrd[state.agrRetireRank] || 4) < (rOrd[state.agrRank] || 4)) {
        state.agrRetireRank = state.agrRank;
      }
      saveState();
      renderAgrTimingMode();
    });
    $('in-agrPayYOS').addEventListener('input', e => {
      const v = parseFloat(e.target.value);
      if (Number.isFinite(v) && v >= 0 && v <= 40) {
        state.agrPayYOS = v;
        saveState();
        renderAgrTimingMode();
      }
    });
    $('in-agrPoints').addEventListener('input', e => {
      const raw = e.target.value.trim();
      if (raw === '') {
        state.agrPointsManual = false;
        state.agrPoints = Math.round(state.agrTAFMS * 365);
        saveState();
        renderAgrTimingMode();
        return;
      }
      const v = parseInt(raw, 10);
      if (Number.isFinite(v) && v >= 0 && v <= 15000) {
        state.agrPoints = v;
        state.agrPointsManual = true;
        saveState();
        renderAgrTimingMode();
      }
    });
    document.querySelectorAll('[data-agr-sys]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.agrMilSystem = btn.dataset.agrSys === 'brs' ? 'brs' : 'legacy';
        saveState();
        renderAgrTimingMode();
      });
    });
    $('in-agrReinvest').addEventListener('input', e => {
      const v = parseFloat(e.target.value);
      if (Number.isFinite(v) && v >= 0 && v <= 100) {
        state.agrReinvestPct = v;
        if ($('sl-agrReinvest')) $('sl-agrReinvest').value = v;
        saveState();
        renderAgrTimingMode();
      }
    });
    $('sl-agrReinvest').addEventListener('input', e => {
      const v = parseFloat(e.target.value);
      state.agrReinvestPct = v;
      if ($('in-agrReinvest')) $('in-agrReinvest').value = v;
      saveState();
      renderAgrTimingMode();
    });
    document.querySelectorAll('[data-agr-seat]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.agrHighestSeat = btn.dataset.agrSeat;
        saveState();
        renderAgrTimingMode();
      });
    });
    $('in-agrBirthYear').addEventListener('input', e => {
      const v = parseInt(e.target.value, 10);
      if (Number.isFinite(v) && v >= 1950 && v <= 2015) {
        state.inputs.birthYear = v;
        if ($('in-birthYear')) $('in-birthYear').value = v;
        recalculate();
      }
    });
    document.querySelectorAll('[data-agr-pathc]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.agrPathCMode = btn.dataset.agrPathc === 'dsg' ? 'dsg' : 'separate';
        saveState();
        renderAgrTimingMode();
      });
    });
    $('in-agrPathCPoints').addEventListener('input', e => {
      const raw = e.target.value.trim();
      if (raw === '') {
        state.agrPathCPointsManual = false;
        state.agrPathCPoints = null;
        saveState();
        renderAgrTimingMode();
        return;
      }
      const v = parseInt(raw, 10);
      if (Number.isFinite(v) && v >= 0 && v <= 15000) {
        state.agrPathCPoints = v;
        state.agrPathCPointsManual = true;
        saveState();
        renderAgrTimingMode();
      }
    });
    $('in-agrReserveAge').addEventListener('input', e => {
      const v = parseFloat(e.target.value);
      if (Number.isFinite(v) && v >= 50 && v <= 60) {
        state.agrReserveAge = Math.round(v * 4) / 4;
        saveState();
        renderAgrTimingMode();
      }
    });

    // Mobile quick jump to results
    const jumpBtn = $('btn-jump-results');
    if (jumpBtn) {
      jumpBtn.addEventListener('click', () => {
        const mainCol = document.querySelector('.main-col');
        if (mainCol) mainCol.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }

    // Header actions
    $('btn-export-png').addEventListener('click', () => {
      if (state.activeTab === 'goal') exportGoalSolverScreenshot($('btn-export-png'));
      else if (state.activeTab === 'stress') {
        if (state.stressMode === 'agr') exportAgrScreenshot($('btn-export-png'));
        else exportStressScreenshot($('btn-export-png'));
      } else if (state.activeTab === 'ledger') exportLedgerScreenshot($('btn-export-png'));
      else if (state.activeTab === 'overview') exportOverviewScreenshot($('btn-export-png'));
    });
    $('btn-overview-png').addEventListener('click', () => exportOverviewScreenshot($('btn-overview-png')));
    $('btn-ledger-png').addEventListener('click', () => exportLedgerScreenshot($('btn-ledger-png')));
    $('btn-goal-png').addEventListener('click', () => exportGoalSolverScreenshot($('btn-goal-png')));
    $('btn-stress-png').addEventListener('click', () => exportStressScreenshot($('btn-stress-png')));
    if ($('btn-agr-png')) $('btn-agr-png').addEventListener('click', () => exportAgrScreenshot($('btn-agr-png')));
    $('btn-ledger-csv').addEventListener('click', exportCSV);
    $('btn-download-json').addEventListener('click', downloadJSON);
    $('btn-backup').addEventListener('click', () => {
      document.querySelector('.tab-btn[data-tab="rules"]').click();
      const card = $('card-backup');
      if (card) {
        setTimeout(() => {
          card.scrollIntoView({ behavior: 'smooth', block: 'center' });
          card.classList.add('is-highlighted');
          setTimeout(() => card.classList.remove('is-highlighted'), 1600);
        }, 40);
      }
    });
    $('in-import-json').addEventListener('change', e => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (parsed.inputs) state.inputs = migrateLegacyInputs(parsed.inputs, window.PilotData.getLiveDefaults(), parsed.payscales, parsed);
          if (Array.isArray(parsed.payscales) && parsed.payscales.length) {
            state.payscales = upgradeStoredPayScales(parsed.payscales, parsed);
          }
          if (parsed.stress) applyStressSnapshot(parsed.stress);
          syncDomFromState();
          recalculate();
        } catch (err) {
          alert('Could not read backup JSON file.');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    $('btn-reset').addEventListener('click', () => {
      if (!confirm('Reset all inputs, seat progression, and Pay Scale to defaults?')) return;
      state.inputs = window.PilotData.getLiveDefaults();
      state.payscales = window.PilotData.clonePayScales();
      state.inputs.pct764 = 0;
      if ($('in-pct764')) $('in-pct764').value = 0;
      if ($('sl-pct764')) $('sl-pct764').value = 0;
      if ($('in-ps-pct764')) $('in-ps-pct764').value = 0;
      resetStressDefaults();
      const curYrStr = String(state.inputs.currentYear);
      state.psYearFilter = state.payscales.some(r => String(r.year) === curYrStr) ? curYrStr : 'all';
      state.psRoleFilter = 'all';
      try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
      syncDomFromState();
      recalculate({ skipSave: true });
    });

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (state.activeTab === 'overview') renderWealthChartOnly();
        if (state.activeTab === 'stress') renderStressChartOnly();
      }, 90);
    });

    $('btn-theme').addEventListener('click', () => {
      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
      if (isDark) {
        document.documentElement.removeAttribute('data-theme');
        localStorage.setItem(THEME_KEY, 'light');
      } else {
        document.documentElement.setAttribute('data-theme', 'dark');
        localStorage.setItem(THEME_KEY, 'dark');
      }
      updateThemeIcon();
    });
  }

  /* ---- Floating Help Note Popovers ---- */
  function bindHelpPopovers() {
    const pop = $('help-popover');
    if (!pop) return;
    let activeDot = null;

    function showPop(dot) {
      const tip = dot.getAttribute('data-tip');
      if (!tip) return;
      activeDot = dot;
      pop.textContent = tip;
      pop.classList.add('visible');
      pop.setAttribute('aria-hidden', 'false');

      const r = dot.getBoundingClientRect();
      const pw = pop.offsetWidth || 260;
      const ph = pop.offsetHeight || 60;
      const margin = 10;

      let left = r.left + r.width / 2 - pw / 2;
      left = Math.max(margin, Math.min(window.innerWidth - pw - margin, left));

      let top = r.top - ph - 9;
      if (top < margin) top = r.bottom + 9;
      top = Math.max(margin, Math.min(window.innerHeight - ph - margin, top));

      pop.style.left = Math.round(left) + 'px';
      pop.style.top = Math.round(top) + 'px';
    }

    function hidePop() {
      activeDot = null;
      pop.classList.remove('visible');
      pop.setAttribute('aria-hidden', 'true');
    }

    document.addEventListener('mouseover', e => {
      const dot = e.target.closest && e.target.closest('.help-dot[data-tip]');
      if (dot) showPop(dot);
    });
    document.addEventListener('mouseout', e => {
      const dot = e.target.closest && e.target.closest('.help-dot[data-tip]');
      if (dot && dot === activeDot) hidePop();
    });
    document.addEventListener('focusin', e => {
      const dot = e.target.closest && e.target.closest('.help-dot[data-tip]');
      if (dot) showPop(dot);
    });
    document.addEventListener('focusout', e => {
      const dot = e.target.closest && e.target.closest('.help-dot[data-tip]');
      if (dot && dot === activeDot) hidePop();
    });
    document.addEventListener('click', e => {
      const dot = e.target.closest && e.target.closest('.help-dot[data-tip]');
      if (dot) {
        e.preventDefault();
        e.stopPropagation();
        if (activeDot === dot && pop.classList.contains('visible')) hidePop();
        else showPop(dot);
      } else if (activeDot) {
        hidePop();
      }
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && activeDot) hidePop();
    });
    window.addEventListener('scroll', () => { if (activeDot) hidePop(); }, true);
  }

  /* ---- Move Caret to Far Right on Initial Input Focus ---- */
  function bindInputCaretEnd() {
    let justFocused = null;

    function placeAtEnd(el) {
      if (!el || document.activeElement !== el) return;
      try {
        if (el.type === 'number') {
          const v = el.value;
          el.value = '';
          el.value = v;
        } else if (typeof el.setSelectionRange === 'function') {
          if (el.selectionStart !== el.selectionEnd) return;
          const len = el.value.length;
          el.setSelectionRange(len, len);
        }
      } catch (e) {
        // ignore unsupported input types
      }
    }

    document.addEventListener('focusin', e => {
      const el = e.target;
      if (!el || el.tagName !== 'INPUT') return;
      if (el.type !== 'number' && el.type !== 'text') return;
      justFocused = el;
      setTimeout(() => placeAtEnd(el), 0);
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => placeAtEnd(el));
      }
    });

    document.addEventListener('mouseup', e => {
      if (justFocused && e.target === justFocused) {
        const el = justFocused;
        justFocused = null;
        setTimeout(() => placeAtEnd(el), 0);
      }
    });

    document.addEventListener('touchend', e => {
      if (justFocused && e.target === justFocused) {
        const el = justFocused;
        justFocused = null;
        setTimeout(() => placeAtEnd(el), 20);
      }
    }, { passive: true });

    document.addEventListener('focusout', e => {
      if (justFocused && e.target === justFocused) justFocused = null;
    });
  }

  function syncUrlHash() {
    try {
      if (typeof window === 'undefined' || !window.history || !window.history.replaceState) return;
      const targetHash = state.activeTab === 'stress'
        ? (state.stressMode === 'agr' ? '#mtp' : '#scenarios')
        : (state.activeTab === 'overview' ? '' : `#${state.activeTab}`);
      const base = `${window.location.pathname}${window.location.search}`;
      if (window.location.hash !== targetHash) {
        window.history.replaceState(null, '', base + targetHash);
      }
    } catch (e) {}
  }

  function applyUrlHash(shouldRender) {
    try {
      const raw = (window.location.hash || '').replace(/^#/, '').trim().toLowerCase();
      if (!raw) return;
      let tab = null;
      if (raw === 'mtp' || raw === 'agr' || raw === 'mil-leave' || raw === 'agr-timing' || raw === 'stress-agr' || raw === 'military-transition') {
        tab = 'stress';
        state.stressMode = 'agr';
      } else if (raw === 'scenarios' || raw === 'stress' || raw === 'stress-test' || raw === 'historical') {
        tab = 'stress';
        state.stressMode = 'historical';
      } else if (['overview', 'payscale', 'ledger', 'goal', 'rules'].includes(raw)) {
        tab = raw;
      }
      if (!tab) return;
      state.activeTab = tab;
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + tab));
      updateScreenshotBtnVisibility();
      if (shouldRender && lastModel) {
        if (tab === 'overview') renderWealthChartOnly();
        if (tab === 'goal') renderGoalSolver();
        if (tab === 'stress') renderStressTab();
        if (tab === 'ledger') renderLedger(lastModel);
        if (tab === 'payscale') renderPayScaleTab(lastModel);
      }
    } catch (e) {}
  }

  /* ---- Boot ---- */
  document.addEventListener('DOMContentLoaded', () => {
    const sidebarCards = Array.from(document.querySelectorAll('.sidebar details.input-card'));
    const appShellEl = $('app-shell');
    const toggleSidebarBtn = $('btn-toggle-sidebar');
    let sidebarCollapsed = false;

    const applySidebarCollapsed = (collapsed, opts) => {
      sidebarCollapsed = !!collapsed;
      if (appShellEl) appShellEl.classList.toggle('sidebar-collapsed', sidebarCollapsed);
      if (toggleSidebarBtn) {
        const lbl = sidebarCollapsed ? 'Show Inputs sidebar' : 'Hide Inputs sidebar';
        toggleSidebarBtn.classList.toggle('is-collapsed', sidebarCollapsed);
        toggleSidebarBtn.setAttribute('aria-expanded', sidebarCollapsed ? 'false' : 'true');
        toggleSidebarBtn.setAttribute('aria-label', lbl);
        toggleSidebarBtn.title = lbl;
      }
      if (!opts || !opts.skipSave) {
        try { localStorage.setItem(SIDEBAR_COLLAPSED_KEY, sidebarCollapsed ? '1' : '0'); } catch (e) {}
      }
      if (!opts || !opts.skipRedraw) {
        requestAnimationFrame(() => {
          renderWealthChartOnly();
          renderStressChartOnly();
          syncGoalBannerWrap();
        });
      }
    };

    try {
      if (localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1') {
        applySidebarCollapsed(true, { skipSave: true, skipRedraw: true });
      }
    } catch (e) {}

    if (toggleSidebarBtn) {
      toggleSidebarBtn.addEventListener('click', () => {
        applySidebarCollapsed(!sidebarCollapsed);
      });
    }
    const cardEdited = new Set();
    const cardManuallyToggled = new Set();
    let isCompactViewport = window.innerWidth <= 900;
    let savedCardStates = null;
    try {
      const rawCards = localStorage.getItem(CARD_STATE_KEY);
      if (rawCards) {
        const parsedCards = JSON.parse(rawCards);
        if (Array.isArray(parsedCards) && parsedCards.length) savedCardStates = parsedCards;
      }
    } catch (e) {}

    let hasSavedCardStates = Array.isArray(savedCardStates);
    const saveCardStates = () => {
      try {
        localStorage.setItem(CARD_STATE_KEY, JSON.stringify(sidebarCards.map(c => !!c.open)));
      } catch (e) {}
    };

    const initHash = (window.location.hash || '').replace(/^#/, '').trim().toLowerCase();
    const isAgrDeepLink = (initHash === 'mtp' || initHash === 'agr' || initHash === 'mil-leave' || initHash === 'agr-timing' || initHash === 'stress-agr' || initHash === 'military-transition');

    if (isAgrDeepLink) {
      sidebarCards.forEach(card => card.removeAttribute('open'));
    } else if (hasSavedCardStates) {
      sidebarCards.forEach((card, idx) => {
        if (typeof savedCardStates[idx] === 'boolean') {
          if (savedCardStates[idx]) card.setAttribute('open', '');
          else card.removeAttribute('open');
          cardManuallyToggled.add(idx);
        }
      });
    } else if (isCompactViewport) {
      sidebarCards.forEach((card, idx) => {
        if (idx >= 2) card.removeAttribute('open');
      });
    }

    const expectedOpen = sidebarCards.map(c => !!c.open);

    sidebarCards.forEach((card, idx) => {
      card.addEventListener('toggle', () => {
        if (!!card.open === expectedOpen[idx]) return;
        expectedOpen[idx] = !!card.open;
        hasSavedCardStates = true;
        cardManuallyToggled.add(idx);
        saveCardStates();
      });
      if (idx < 2) return;
      const markEdited = () => { cardEdited.add(idx); };
      card.addEventListener('input', markEdited);
      card.addEventListener('change', markEdited);
      card.addEventListener('click', e => {
        if (e.target && e.target.closest('button')) cardEdited.add(idx);
      });
    });

    window.addEventListener('resize', () => {
      syncGoalBannerWrap();
      const nowCompact = window.innerWidth <= 900;
      if (nowCompact === isCompactViewport) return;
      isCompactViewport = nowCompact;
      if (hasSavedCardStates || isAgrDeepLink) return;
      if (nowCompact) {
        sidebarCards.forEach((card, idx) => {
          if (idx >= 2 && !cardEdited.has(idx) && !cardManuallyToggled.has(idx)) {
            expectedOpen[idx] = false;
            card.removeAttribute('open');
          }
        });
      } else {
        sidebarCards.forEach((card, idx) => {
          if (idx >= 2 && idx <= 4 && !cardManuallyToggled.has(idx)) {
            expectedOpen[idx] = true;
            card.setAttribute('open', '');
          }
        });
      }
    });
    populateDropdowns();
    loadState();
    syncDomFromState();
    bindEvents();
    bindHelpPopovers();
    bindInputCaretEnd();
    applyUrlHash(false);
    window.addEventListener('hashchange', () => applyUrlHash(true));
    updateScreenshotBtnVisibility();
    recalculate({ skipSave: true });
  });
})();
