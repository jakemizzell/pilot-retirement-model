/* ==========================================================================
   Airline Pilot Earnings & Retirement Model v27.2 — Default Data & Constants
   Matches Airline Pilot Earnings & Retirement Model v27.0 (Shared)
   ========================================================================== */
(function (root) {
  'use strict';

  const AIRCRAFT_FAMILIES = [
    'Narrowbody',
    '757/767',
    'Widebody'
  ];

  const SEAT_LIST = [
    ...AIRCRAFT_FAMILIES.map(a => `${a} FO`),
    ...AIRCRAFT_FAMILIES.map(a => `${a} CA`)
  ];

  // Backward-compatible mapping for saved localStorage / JSON backups / benchmark tests
  const LEGACY_SEAT_MAP = {
    'NB FO':               'Narrowbody FO',
    'Narrow Body FO':      'Narrowbody FO',
    'WB FO':               'Widebody FO',
    'Wide Body FO':        'Widebody FO',
    '737 FO':              'Narrowbody FO',
    'A320/A321 FO':        'Narrowbody FO',
    '757 FO':              '757/767 FO',
    '757/764 FO':          '757/767 FO',
    '757/767-300 FO':      '757/767 FO',
    '767-400 FO':          'Widebody FO',
    '777/787 FO':          'Widebody FO',
    '787 FO':              'Widebody FO',
    '777 FO':              'Widebody FO',
    'A330/A350 FO':        'Widebody FO',
    'A330 FO':             'Widebody FO',
    'A350 FO':             'Widebody FO',
    'A380 FO':             'Widebody FO',
    'A220 FO':             'Narrowbody FO',
    'A220-100 FO':         'Narrowbody FO',
    'A220-300 FO':         'Narrowbody FO',
    'CRJ900 FO':           'Narrowbody FO',
    'E190/195 FO':         'Narrowbody FO',
    'A319/A320 FO':        'Narrowbody FO',
    'A321 FO':             'Narrowbody FO',
    'A321neo/XLR FO':      'Narrowbody FO',
    '737-700/800 FO':      'Narrowbody FO',
    '737-700/800/Max8 FO': 'Narrowbody FO',
    '737-900/Max FO':      'Narrowbody FO',
    '737-900/Max9/10 FO':  'Narrowbody FO',

    'NB CA':               'Narrowbody CA',
    'Narrow Body CA':      'Narrowbody CA',
    'WB CA':               'Widebody CA',
    'Wide Body CA':        'Widebody CA',
    '737 CA':              'Narrowbody CA',
    'A320/A321 CA':        'Narrowbody CA',
    '757 CA':              '757/767 CA',
    '757/764 CA':          '757/767 CA',
    '757/767-300 CA':      '757/767 CA',
    '767-400 CA':          'Widebody CA',
    '777/787 CA':          'Widebody CA',
    '787 CA':              'Widebody CA',
    '777 CA':              'Widebody CA',
    'A330/A350 CA':        'Widebody CA',
    'A330 CA':             'Widebody CA',
    'A350 CA':             'Widebody CA',
    'A380 CA':             'Widebody CA',
    'A220 CA':             'Narrowbody CA',
    'A220-100 CA':         'Narrowbody CA',
    'A220-300 CA':         'Narrowbody CA',
    'CRJ900 CA':           'Narrowbody CA',
    'E190/195 CA':         'Narrowbody CA',
    'A319/A320 CA':        'Narrowbody CA',
    'A321 CA':             'Narrowbody CA',
    'A321neo/XLR CA':      'Narrowbody CA',
    '737-700/800 CA':      'Narrowbody CA',
    '737-700/800/Max8 CA': 'Narrowbody CA',
    '737-900/Max CA':      'Narrowbody CA',
    '737-900/Max9/10 CA':  'Narrowbody CA'
  };

  function normalizeSeatName(seat) {
    if (!seat) return 'Narrowbody FO';
    return LEGACY_SEAT_MAP[seat] || seat;
  }

  function formatAircraftLabel(air, pct764) {
    if ((Number(pct764) || 0) > 0 && air === '757/767') return '757/764';
    return air;
  }

  const PI_FIXED_HOURS = 90;
  const LCP_OVERRIDE_RATE = 0.25;
  const DEFAULT_EVAL_MONTHLY_OVERRIDE = 1200;

  function shortAircraftCode(air) {
    if (air === 'Narrowbody') return 'NB';
    if (air === 'Widebody') return 'WB';
    return air;
  }

  function parseSpecialSeat(seat) {
    const s = String(seat || '').trim();
    const m = s.match(/^(PI|Eval|Evaluator|LCP)\s*\((.+?)(?:\s+CA)?\)$/i);
    if (!m) return null;
    const rawKind = m[1].toLowerCase();
    const kind = rawKind === 'pi' ? 'pi' : ((rawKind === 'eval' || rawKind === 'evaluator') ? 'evaluator' : 'lcp');
    const prefix = kind === 'pi' ? 'PI' : (kind === 'evaluator' ? 'Eval' : 'LCP');
    const rawAir = m[2].trim();
    const baseAircraft = rawAir === 'NB' ? 'Narrowbody' : (rawAir === 'WB' ? 'Widebody' : rawAir);
    return {
      kind,
      prefix,
      baseAircraft,
      shortAir: shortAircraftCode(baseAircraft),
      fixedHours: (kind === 'pi' || kind === 'evaluator') ? PI_FIXED_HOURS : null
    };
  }

  function isSpecialSeat(seat) {
    return !!parseSpecialSeat(seat);
  }

  function getSeatFixedHours(seat) {
    const sp = parseSpecialSeat(seat);
    return sp ? sp.fixedHours : null;
  }

  function formatSeatLabel(seat, pct764) {
    if ((Number(pct764) || 0) > 0) {
      if (seat === '757/767 FO') return '757/764 FO';
      if (seat === '757/767 CA') return '757/764 CA';
      if (typeof seat === 'string') {
        if (seat.includes('(757/767)')) return seat.replace('(757/767)', '(757/764)');
        if (seat.includes('(757/767 CA)')) return seat.replace('(757/767 CA)', '(757/764 CA)');
      }
    }
    return seat;
  }

  function blendRates(...bands) {
    const len = bands[0].length;
    const out = [];
    for (let i = 0; i < len; i++) {
      let sum = 0;
      for (let b = 0; b < bands.length; b++) sum += bands[b][i];
      out.push(Math.round((sum / bands.length) * 100) / 100);
    }
    return out;
  }

  // Exact UPA 23.3 Pay Bands (2023 Post-Snap-Up through January 2027 Bid Period)
  // NB blends 737/A320 narrowbody sub-bands; 757/767 covers 757-200, 757-300, and 767-300ER (identical UPA band);
  // WB covers 767-400, 777, and 787.
  const RAW_2023 = {
    nb_lo_fo:   [110.52, 169.25, 197.99, 202.81, 207.69, 212.88, 218.82, 223.88, 226.26, 229.32, 231.43, 233.50],
    nb_hi_fo:   [110.52, 169.95, 198.87, 203.69, 208.58, 213.89, 219.88, 224.95, 227.36, 230.45, 232.57, 234.73],
    mid_fo:     [110.52, 174.89, 204.66, 209.64, 214.78, 220.15, 226.22, 231.53, 233.87, 237.76, 240.68, 243.51],
    wb_fo:      [110.52, 210.81, 246.68, 252.66, 258.69, 265.25, 272.63, 278.88, 281.92, 285.75, 288.31, 290.96],

    nb_lo_ca:   [313.88, 316.33, 318.81, 321.40, 323.99, 326.54, 329.08, 331.65, 334.24, 336.77, 339.36, 341.87],
    nb_hi_ca:   [315.25, 317.73, 320.21, 322.82, 325.44, 328.04, 330.62, 333.21, 335.86, 338.36, 341.02, 343.67],
    mid_ca:     [324.15, 326.91, 329.56, 332.23, 335.06, 337.67, 340.17, 342.98, 345.42, 349.14, 352.89, 356.53],
    wb_ca:      [390.83, 394.00, 397.22, 400.42, 403.64, 406.80, 410.01, 413.17, 416.37, 419.55, 422.74, 425.94]
  };

  const RAW_2024 = {
    nb_lo_fo:   [116.05, 177.71, 207.89, 212.95, 218.07, 223.52, 229.76, 235.07, 237.58, 240.79, 243.00, 245.19],
    nb_hi_fo:   [116.05, 178.45, 208.82, 213.87, 219.01, 224.58, 230.87, 236.20, 238.73, 241.98, 244.20, 246.47],
    mid_fo:     [116.05, 183.63, 214.89, 220.13, 225.52, 231.16, 237.53, 243.10, 245.56, 249.64, 252.71, 255.69],
    wb_fo:      [116.05, 221.35, 259.02, 265.29, 271.63, 278.51, 286.26, 292.82, 296.02, 300.04, 302.72, 305.50],

    nb_lo_ca:   [329.57, 332.14, 334.75, 337.47, 340.19, 342.87, 345.53, 348.24, 350.95, 353.61, 356.33, 358.97],
    nb_hi_ca:   [331.01, 333.61, 336.23, 338.95, 341.71, 344.44, 347.16, 349.87, 352.65, 355.28, 358.06, 360.85],
    mid_ca:     [340.36, 343.25, 346.03, 348.84, 351.81, 354.55, 357.17, 360.13, 362.69, 366.59, 370.54, 374.36],
    wb_ca:      [410.37, 413.70, 417.09, 420.44, 423.82, 427.14, 430.51, 433.83, 437.19, 440.53, 443.87, 447.24]
  };

  const RAW_2025 = {
    nb_lo_fo:   [120.69, 184.82, 216.20, 221.47, 226.79, 232.45, 238.95, 244.47, 247.08, 250.42, 252.72, 254.99],
    nb_hi_fo:   [120.69, 185.59, 217.17, 222.43, 227.77, 233.57, 240.11, 245.64, 248.28, 251.66, 253.97, 256.33],
    mid_fo:     [120.69, 190.98, 223.49, 228.93, 234.54, 240.40, 247.03, 252.83, 255.39, 259.63, 262.82, 265.92],
    wb_fo:      [120.69, 230.20, 269.38, 275.90, 282.49, 289.65, 297.70, 304.54, 307.86, 312.03, 314.83, 317.73],

    nb_lo_ca:   [342.75, 345.42, 348.15, 350.96, 353.80, 356.58, 359.36, 362.16, 364.99, 367.76, 370.58, 373.33],
    nb_hi_ca:   [344.25, 346.95, 349.68, 352.51, 355.38, 358.22, 361.04, 363.87, 366.76, 369.49, 372.38, 375.28],
    mid_ca:     [353.98, 356.98, 359.88, 362.79, 365.88, 368.73, 371.47, 374.54, 377.20, 381.25, 385.36, 389.34],
    wb_ca:      [426.79, 430.24, 433.76, 437.26, 440.77, 444.23, 447.73, 451.18, 454.68, 458.15, 461.62, 465.13]
  };

  const RAW_2026 = {
    nb_lo_fo:   [125.52, 192.22, 224.85, 230.32, 235.86, 241.75, 248.51, 254.25, 256.97, 260.44, 262.83, 265.19], // A319/A320, 737-500/700/800/Max7/Max8
    nb_hi_fo:   [125.52, 193.02, 225.86, 231.32, 236.88, 242.91, 249.70, 255.47, 258.21, 261.73, 264.13, 266.58], // A321, 737-900/Max9/Max10
    mid_fo:     [125.52, 198.62, 232.42, 238.10, 243.92, 250.02, 256.92, 262.94, 265.60, 270.01, 273.34, 276.56], // A321neo/XLR, 757-200/300, 767-200/300
    wb_fo:      [125.52, 239.41, 280.15, 286.94, 293.79, 301.24, 309.61, 316.72, 320.17, 324.52, 327.42, 330.44], // 767-400, 777, 787

    nb_lo_ca:   [356.46, 359.23, 362.07, 365.00, 367.95, 370.84, 373.73, 376.65, 379.59, 382.47, 385.40, 388.27],
    nb_hi_ca:   [358.02, 360.83, 363.66, 366.61, 369.59, 372.56, 375.48, 378.42, 381.43, 384.27, 387.28, 390.30],
    mid_ca:     [368.14, 371.26, 374.27, 377.31, 380.51, 383.48, 386.33, 389.52, 392.29, 396.50, 400.77, 404.92],
    wb_ca:      [443.85, 447.45, 451.12, 454.76, 458.40, 462.00, 465.64, 469.22, 472.87, 476.47, 480.09, 483.74]
  };

  const RAW_2027 = {
    nb_lo_fo:   [129.29, 197.99, 231.60, 237.23, 242.94, 249.00, 255.97, 261.88, 264.68, 268.25, 270.71, 273.15],
    nb_hi_fo:   [129.29, 198.81, 232.64, 238.26, 243.99, 250.20, 257.19, 263.13, 265.96, 269.58, 272.05, 274.58],
    mid_fo:     [129.29, 204.58, 239.39, 245.24, 251.24, 257.52, 264.63, 270.83, 273.57, 278.11, 281.54, 284.86],
    wb_fo:      [129.29, 246.59, 288.55, 295.55, 302.60, 310.28, 318.90, 326.22, 329.78, 334.26, 337.24, 340.35],

    nb_lo_ca:   [367.15, 370.01, 372.93, 375.95, 378.99, 381.97, 384.94, 387.95, 390.98, 393.94, 396.96, 399.92],
    nb_hi_ca:   [368.76, 371.65, 374.57, 377.61, 380.68, 383.74, 386.74, 389.77, 392.87, 395.80, 398.90, 402.01],
    mid_ca:     [379.18, 382.40, 385.50, 388.63, 391.93, 394.98, 397.92, 401.21, 404.06, 408.40, 412.79, 417.07],
    wb_ca:      [457.17, 460.87, 464.65, 468.40, 472.15, 475.86, 479.61, 483.30, 487.06, 490.76, 494.49, 498.25]
  };

  function buildPayBands(raw) {
    return {
      'Narrowbody FO': blendRates(raw.nb_lo_fo, raw.nb_hi_fo),
      '757/767 FO':    raw.mid_fo.slice(),
      'Widebody FO':   raw.wb_fo.slice(),

      'Narrowbody CA': blendRates(raw.nb_lo_ca, raw.nb_hi_ca),
      '757/767 CA':    raw.mid_ca.slice(),
      'Widebody CA':   raw.wb_ca.slice()
    };
  }

  const PAY_BANDS_2023 = buildPayBands(RAW_2023);
  const PAY_BANDS_2024 = buildPayBands(RAW_2024);
  const PAY_BANDS_2025 = buildPayBands(RAW_2025);
  const PAY_BANDS_2026 = buildPayBands(RAW_2026);
  const PAY_BANDS_2027 = buildPayBands(RAW_2027);

  const DEFAULT_PAYSCALES = [
    ...SEAT_LIST.map(seat => ({ year: 2023, seat, rates: PAY_BANDS_2023[seat].slice() })),
    ...SEAT_LIST.map(seat => ({ year: 2024, seat, rates: PAY_BANDS_2024[seat].slice() })),
    ...SEAT_LIST.map(seat => ({ year: 2025, seat, rates: PAY_BANDS_2025[seat].slice() })),
    ...SEAT_LIST.map(seat => ({ year: 2026, seat, rates: PAY_BANDS_2026[seat].slice() })),
    ...SEAT_LIST.map(seat => ({ year: 2027, seat, rates: PAY_BANDS_2027[seat].slice() }))
  ];

  // Published Official IRS Retirement Limits, Tax Brackets & UPA23 § 22-A-1-a PRAP DC Rates (2023-2027)
  const IRS_LIMITS_BY_YEAR = {
    2023: {
      notice: 'IRS Notice 2022-55',
      revProc: 'Rev. Proc. 2022-38',
      bcRate: 0.17,
      irs401a17: 330000,
      irs415c: 66000,
      irs402g: 22500,
      irsIRA: 13000,
      irs50Catchup: 7500,
      irs6063Add: 0,
      irs50IRA: 1000,
      irsHsaSelf: 3850,
      irsHsaFamily: 7750,
      brackets: {
        single12: 44725,
        single22: 95375,
        single24: 182100,
        mfj12: 89450,
        mfj22: 190750,
        mfj24: 364200
      }
    },
    2024: {
      notice: 'IRS Notice 2023-75',
      revProc: 'Rev. Proc. 2023-34',
      bcRate: 0.17,
      irs401a17: 345000,
      irs415c: 69000,
      irs402g: 23000,
      irsIRA: 14000,
      irs50Catchup: 7500,
      irs6063Add: 0,
      irs50IRA: 1000,
      irsHsaSelf: 4150,
      irsHsaFamily: 8300,
      brackets: {
        single12: 47150,
        single22: 100525,
        single24: 191950,
        mfj12: 94300,
        mfj22: 201050,
        mfj24: 383900
      }
    },
    2025: {
      notice: 'IRS Notice 2024-80',
      revProc: 'Rev. Proc. 2024-40',
      bcRate: 0.17,
      irs401a17: 350000,
      irs415c: 70000,
      irs402g: 23500,
      irsIRA: 14000,
      irs50Catchup: 7500,
      irs6063Add: 3750,
      irs50IRA: 1000,
      irsHsaSelf: 4300,
      irsHsaFamily: 8550,
      brackets: {
        single12: 48475,
        single22: 103350,
        single24: 197300,
        mfj12: 96950,
        mfj22: 206700,
        mfj24: 394600
      }
    },
    2026: {
      notice: 'IRS Notice 2025-67',
      revProc: 'Rev. Proc. 2025-32',
      bcRate: 0.18,
      irs401a17: 360000,
      irs415c: 72000,
      irs402g: 24500,
      irsIRA: 15000,
      irs50Catchup: 8000,
      irs6063Add: 3250,
      irs50IRA: 1100,
      irsHsaSelf: 4400,
      irsHsaFamily: 8750,
      brackets: {
        single12: 50400,
        single22: 105700,
        single24: 201775,
        mfj12: 100800,
        mfj22: 211400,
        mfj24: 403550
      }
    },
    2027: {
      notice: 'IRS Notice 2026-66',
      revProc: 'Rev. Proc. 2026-35',
      bcRate: 0.18,
      irs401a17: 375000,
      irs415c: 75000,
      irs402g: 25500,
      irsIRA: 15000,
      irs50Catchup: 8500,
      irs6063Add: 3250,
      irs50IRA: 1100,
      irsHsaSelf: 4500,
      irsHsaFamily: 9000,
      brackets: {
        single12: 52025,
        single22: 109125,
        single24: 208325,
        mfj12: 104050,
        mfj22: 218250,
        mfj24: 416650
      }
    }
  };

  function getIrsForYear(year, infl) {
    const y = Math.round(Number(year) || 2027);
    if (IRS_LIMITS_BY_YEAR[y]) return IRS_LIMITS_BY_YEAR[y];
    if (y < 2023) return IRS_LIMITS_BY_YEAR[2023];
    const b27 = IRS_LIMITS_BY_YEAR[2027];
    if (infl === undefined || infl === null || !Number.isFinite(Number(infl))) {
      return b27;
    }
    const r = Math.max(-0.5, Number(infl));
    const mult = Math.pow(1 + r, y - 2027);
    const flr = (v, step) => Math.floor((v + 1e-9) / step) * step;
    const projBrackets = {};
    if (b27.brackets) {
      for (const k of Object.keys(b27.brackets)) {
        projBrackets[k] = Math.round((b27.brackets[k] * mult) / 25) * 25;
      }
    }
    return {
      notice: `Projected ${y} IRS Limits`,
      revProc: `Projected from 2027`,
      bcRate: b27.bcRate,
      irs401a17: flr(b27.irs401a17 * mult, 5000),
      irs415c: flr(b27.irs415c * mult, 500),
      irs402g: flr(b27.irs402g * mult, 500),
      irsIRA: flr(b27.irsIRA * mult, 500),
      irs50Catchup: flr(b27.irs50Catchup * mult, 500),
      irs6063Add: flr(b27.irs6063Add * mult, 500),
      irs50IRA: flr(b27.irs50IRA * mult, 100),
      irsHsaSelf: flr(b27.irsHsaSelf * mult, 50),
      irsHsaFamily: flr(b27.irsHsaFamily * mult, 50),
      brackets: projBrackets
    };
  }

  function getRothPresetsForYear(year) {
    const yRaw = Math.round(Number(year) || 2027);
    const y = IRS_LIMITS_BY_YEAR[yRaw] ? yRaw : (yRaw < 2023 ? 2023 : 2027);
    const b = IRS_LIMITS_BY_YEAR[y].brackets;
    return [
      { key: 'single12', short: 'Single 12%', label: `Single 12% ($${Math.round(b.single12 / 1000)}k)`, cap: b.single12, title: `${y} Single 12% taxable cap ($${b.single12.toLocaleString('en-US')})` },
      { key: 'single22', short: 'Single 22%', label: `Single 22% ($${Math.round(b.single22 / 1000)}k)`, cap: b.single22, title: `${y} Single 22% taxable cap ($${b.single22.toLocaleString('en-US')})` },
      { key: 'single24', short: 'Single 24%', label: `Single 24% ($${Math.round(b.single24 / 1000)}k)`, cap: b.single24, title: `${y} Single 24% taxable cap ($${b.single24.toLocaleString('en-US')})` },
      { key: 'mfj12',    short: 'MFJ 12%',    label: `MFJ 12% ($${Math.round(b.mfj12 / 1000)}k)`,       cap: b.mfj12,    title: `${y} Married Filing Jointly (MFJ) 12% taxable cap ($${b.mfj12.toLocaleString('en-US')})` },
      { key: 'mfj22',    short: 'MFJ 22%',    label: `MFJ 22% ($${Math.round(b.mfj22 / 1000)}k)`,       cap: b.mfj22,    title: `${y} Married Filing Jointly (MFJ) 22% taxable cap ($${b.mfj22.toLocaleString('en-US')})` },
      { key: 'mfj24',    short: 'MFJ 24%',    label: `MFJ 24% ($${Math.round(b.mfj24 / 1000)}k)`,       cap: b.mfj24,    title: `${y} Married Filing Jointly (MFJ) 24% taxable cap ($${b.mfj24.toLocaleString('en-US')})` }
    ];
  }

  // 2027 Quick-Fill Reference Thresholds (kept for compatibility)
  const ROTH_CAP_PRESETS = getRothPresetsForYear(2027);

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
    { value: 'Super Saver', label: 'Super Saver (Max + After-Tax)' },
    { value: 'Max First',   label: 'Max First (Fill 402(g) first)' },
    { value: 'Max',         label: 'Max (Minimize 415(c) spill)' },
    { value: '0.15',        label: '15% of Income' },
    { value: '0.12',        label: '12% of Income' },
    { value: '0.10',        label: '10% of Income' },
    { value: '0.08',        label: '8% of Income' },
    { value: '0.05',        label: '5% of Income' },
    { value: '0',           label: '0% (Company contrib only)' }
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

  // Historical Annual Market & Inflation Data (1928-2025, 98 years)
  // Format: [year, sp500TotalReturn, us10YrBondReturn, usCpiInflation] (decimals)
  // Sources: NYU Stern (Aswath Damodaran histretSP) for S&P 500 & 10-Yr US Treasury; US BLS CPI-U.
  const HISTORICAL_MARKETS = [
    [1928,  0.4381,  0.0084, -0.0170], [1929, -0.0830,  0.0420,  0.0000],
    [1930, -0.2512,  0.0454, -0.0230], [1931, -0.4384, -0.0256, -0.0900],
    [1932, -0.0864,  0.0879, -0.0990], [1933,  0.4998,  0.0186, -0.0510],
    [1934, -0.0119,  0.0796,  0.0350], [1935,  0.4674,  0.0447,  0.0300],
    [1936,  0.3194,  0.0502,  0.0150], [1937, -0.3534,  0.0138,  0.0290],
    [1938,  0.2928,  0.0421, -0.0280], [1939, -0.0110,  0.0441,  0.0000],
    [1940, -0.1067,  0.0540,  0.0070], [1941, -0.1277, -0.0202,  0.0990],
    [1942,  0.1917,  0.0229,  0.0900], [1943,  0.2506,  0.0249,  0.0300],
    [1944,  0.1903,  0.0258,  0.0230], [1945,  0.3582,  0.0380,  0.0230],
    [1946, -0.0843,  0.0313,  0.1810], [1947,  0.0520,  0.0092,  0.0880],
    [1948,  0.0570,  0.0195,  0.0300], [1949,  0.1830,  0.0466, -0.0120],
    [1950,  0.3081,  0.0043,  0.0130], [1951,  0.2368, -0.0030,  0.0790],
    [1952,  0.1815,  0.0227,  0.0190], [1953, -0.0121,  0.0414,  0.0080],
    [1954,  0.5256,  0.0329,  0.0070], [1955,  0.3260, -0.0134, -0.0040],
    [1956,  0.0744, -0.0226,  0.0150], [1957, -0.1046,  0.0680,  0.0330],
    [1958,  0.4372, -0.0210,  0.0280], [1959,  0.1206, -0.0265,  0.0070],
    [1960,  0.0031,  0.1164,  0.0150], [1961,  0.2658,  0.0206,  0.0067],
    [1962, -0.0873,  0.0569,  0.0133], [1963,  0.2261,  0.0168,  0.0164],
    [1964,  0.1642,  0.0373,  0.0097], [1965,  0.1240,  0.0072,  0.0192],
    [1966, -0.0997,  0.0291,  0.0346], [1967,  0.2380, -0.0158,  0.0304],
    [1968,  0.1076,  0.0327,  0.0472], [1969, -0.0824, -0.0501,  0.0620],
    [1970,  0.0356,  0.1675,  0.0557], [1971,  0.1431,  0.0979,  0.0327],
    [1972,  0.1898,  0.0282,  0.0341], [1973, -0.1431,  0.0366,  0.0871],
    [1974, -0.2590,  0.0199,  0.1234], [1975,  0.3700,  0.0361,  0.0694],
    [1976,  0.2383,  0.1598,  0.0486], [1977, -0.0698,  0.0129,  0.0670],
    [1978,  0.0651, -0.0078,  0.0902], [1979,  0.1852,  0.0067,  0.1329],
    [1980,  0.3174, -0.0299,  0.1252], [1981, -0.0470,  0.0820,  0.0892],
    [1982,  0.2042,  0.3281,  0.0383], [1983,  0.2234,  0.0320,  0.0379],
    [1984,  0.0615,  0.1373,  0.0395], [1985,  0.3124,  0.2571,  0.0380],
    [1986,  0.1849,  0.2428,  0.0110], [1987,  0.0581, -0.0496,  0.0443],
    [1988,  0.1654,  0.0822,  0.0442], [1989,  0.3148,  0.1769,  0.0465],
    [1990, -0.0306,  0.0624,  0.0611], [1991,  0.3023,  0.1500,  0.0306],
    [1992,  0.0749,  0.0936,  0.0290], [1993,  0.0997,  0.1421,  0.0275],
    [1994,  0.0133, -0.0804,  0.0267], [1995,  0.3720,  0.2348,  0.0254],
    [1996,  0.2268,  0.0143,  0.0290], [1997,  0.3310,  0.0994,  0.0170],
    [1998,  0.2834,  0.1492,  0.0160], [1999,  0.2089, -0.0825,  0.0270],
    [2000, -0.0903,  0.1666,  0.0340], [2001, -0.1185,  0.0557,  0.0160],
    [2002, -0.2197,  0.1512,  0.0240], [2003,  0.2836,  0.0038,  0.0190],
    [2004,  0.1074,  0.0449,  0.0330], [2005,  0.0483,  0.0287,  0.0340],
    [2006,  0.1561,  0.0196,  0.0250], [2007,  0.0548,  0.1021,  0.0410],
    [2008, -0.3655,  0.2010,  0.0010], [2009,  0.2594, -0.1112,  0.0270],
    [2010,  0.1482,  0.0846,  0.0150], [2011,  0.0210,  0.1604,  0.0300],
    [2012,  0.1589,  0.0297,  0.0170], [2013,  0.3215, -0.0910,  0.0150],
    [2014,  0.1352,  0.1075,  0.0080], [2015,  0.0138,  0.0128,  0.0070],
    [2016,  0.1177,  0.0069,  0.0210], [2017,  0.2161,  0.0280,  0.0210],
    [2018, -0.0423, -0.0002,  0.0190], [2019,  0.3121,  0.0964,  0.0230],
    [2020,  0.1802,  0.1133,  0.0140], [2021,  0.2847, -0.0442,  0.0700],
    [2022, -0.1804, -0.1783,  0.0650], [2023,  0.2606,  0.0528,  0.0340],
    [2024,  0.2488, -0.0164,  0.0290], [2025,  0.1778,  0.0780,  0.0270]
  ];

  const STRESS_SCENARIOS = [
    {
      id: 'linear_only',
      label: 'Steady Returns (Career Shock Only)',
      shortLabel: 'Career Shock Only',
      useHistorical: false,
      startHistYear: null,
      windowYears: 0,
      defaultTiming: 'mid',
      desc: 'Uses your steady Base Plan return & inflation assumptions (no historical market crash) so you can isolate the pure impact of an Aviation Career Shock.'
    },
    {
      id: 'gfc_2008',
      label: '2008 Financial Crisis',
      shortLabel: '2008 GFC',
      startHistYear: 2008,
      windowYears: 5,
      defaultTiming: 'pre_retire',
      desc: 'Replays 2008–2012 (-36.6% stock crash & recovery) inside your career while other years follow your Base Plan.'
    },
    {
      id: 'lost_decade',
      label: '2000–2010 Lost Decade',
      shortLabel: 'Lost Decade',
      startHistYear: 2000,
      windowYears: 11,
      defaultTiming: 'pre_retire',
      desc: 'Replays the entire 2000–2010 Dot-Com bust + 2008 GFC double-crash sequence (11 years of real S&P 500, bonds & CPI).'
    },
    {
      id: 'stagflation_70s',
      label: '1970s Stagflation (1969–82)',
      shortLabel: '70s Stagflation',
      startHistYear: 1969,
      windowYears: 14,
      defaultTiming: 'pre_retire',
      desc: 'Replays 1969–1982: persistent 6%–13.5% CPI inflation plus the 1973–74 bear market (-40%). Tests real purchasing power.'
    },
    {
      id: 'depression_1929',
      label: '1929 Great Depression',
      shortLabel: '1929 Crash',
      startHistYear: 1929,
      windowYears: 13,
      defaultTiming: 'pre_retire',
      desc: 'Extreme historical tail risk: replays 1929–1941 (-8.3%, -25.1%, -43.8%, -8.6%) with real deflation & recovery.'
    },
    {
      id: 'rate_shock_2022',
      label: '2021–2025 Inflation & Rate Shock',
      shortLabel: '2022 Shock',
      startHistYear: 2021,
      windowYears: 5,
      defaultTiming: 'pre_retire',
      desc: 'Replays 2021–2025: 7% inflation + simultaneous stock (-18.0%) & bond (-17.8%) drop in 2022 followed by rebound.'
    },
    {
      id: 'custom_cohort',
      label: 'Full Historical Career Replay',
      shortLabel: 'Historical Cohort',
      startHistYear: 1985,
      windowYears: 50,
      defaultTiming: 'start',
      desc: 'Replays consecutive real US market & CPI history year-by-year from your chosen Historical Start Year (1928–2023).'
    }
  ];

  const STRESS_TIMINGS = [
    { value: 'pre_retire', label: 'Right Before Retirement (Sequence Risk)' },
    { value: 'mid',        label: 'Mid-Career' },
    { value: 'start',      label: 'Start of Career (Early Years)' }
  ];

  const STRESS_ALLOCATIONS = [
    { value: 1.0, label: '100% S&P 500 Stocks' },
    { value: 0.8, label: '80% Stocks / 20% Bonds' },
    { value: 0.6, label: '60% Stocks / 40% Bonds' }
  ];

  // Post-contract COLA cycle: 2-year negotiation pause + 4-year active contract, repeating until retirement
  const COLA_PAUSE_YEARS = 2;
  const COLA_ACTIVE_YEARS = 4;
  const COLA_CYCLE_YEARS = COLA_PAUSE_YEARS + COLA_ACTIVE_YEARS;

  function isColaActiveYear(year, latestContractYear, colaCycle) {
    const d = Math.round(Number(year)) - (Number(latestContractYear) || 2027);
    if (d <= COLA_PAUSE_YEARS) return false;
    if (colaCycle === false) return true;
    const posInCycle = ((d - 1) % COLA_CYCLE_YEARS) + 1; // 1..6: 1-2 negotiation pause, 3-6 active contract
    return posInCycle > COLA_PAUSE_YEARS;
  }

  function getColaYears(year, latestContractYear, colaCycle) {
    const d = Math.round(Number(year)) - (Number(latestContractYear) || 2027);
    if (d <= COLA_PAUSE_YEARS) return 0;
    if (colaCycle === false) return d - COLA_PAUSE_YEARS;
    const fullCycles = Math.floor(d / COLA_CYCLE_YEARS);
    const rem = d % COLA_CYCLE_YEARS;
    return fullCycles * COLA_ACTIVE_YEARS + Math.max(0, rem - COLA_PAUSE_YEARS);
  }

  // UPA 23.3 § 24-H-3 Maximum Monthly LTD Plan Benefit Caps (p. 317; 2023 uses After Snap-Up to match 2023 Pay Scale)
  // Increases by the same % and on the same date as Section 3-A-1 hourly pay rates; locked as of the Pilot's disability date.
  const LTD_MONTHLY_CAP_BY_YEAR = {
    2023: 13656.70,
    2024: 14339.63,
    2025: 14913.23,
    2026: 15509.91,
    2027: 15975.14
  };

  function getLtdMonthlyCap(year, latestContractYear, cola, post2027ScaleRatio, colaCycle) {
    const y = Math.round(Number(year) || 2027);
    if (LTD_MONTHLY_CAP_BY_YEAR[y]) return LTD_MONTHLY_CAP_BY_YEAR[y];
    if (y < 2023) return LTD_MONTHLY_CAP_BY_YEAR[2023];
    const scaleMult = (Number.isFinite(Number(post2027ScaleRatio)) && Number(post2027ScaleRatio) > 0)
      ? Number(post2027ScaleRatio)
      : 1;
    const colaYrs = getColaYears(y, latestContractYear, colaCycle);
    return LTD_MONTHLY_CAP_BY_YEAR[2027] * scaleMult * Math.pow(1 + (Number(cola) || 0), colaYrs);
  }

  const AVIATION_SHOCKS = [
    { value: 'medical',    label: 'Loss of Medical' },
    { value: 'stagnate5',  label: 'Industry Stagnation' },
    { value: 'bankruptcy', label: 'Pay Cut' },
    { value: 'furlough2',  label: 'Furlough' },
    { value: 'none',       label: 'None (Market Sequence Only)' }
  ];

  const SPOUSE_401K_MODES = [
    { value: 'max_catchup', label: 'Max Employee + Catch-Up' },
    { value: 'max',         label: 'Max Employee Only' },
    { value: 'fixed',       label: 'Fixed Annual Amount (Manual)' }
  ];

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
    balHSA: 0,
    balRoth401k: 0,
    balTrad401k: 0,
    balBrokerage: 0,
    balMBCBP: 0,
    balRHA: 0,
    balHYSA: 0,

    // 3. Investment Assumptions
    inflationRate: 0.03,
    investmentReturn: 0.09,
    mbcbpReturn: 0.065,
    rhaReturn: 0.07,
    hysaReturn: 0.038,
    withdrawalRate: 0.04,
    sensitivityBand: 0.015,       // 0.01 | 0.015 | 0.02

    // 4. Income & Contribution Assumptions
    hoursPerMonth: 75,
    cola: 0.0275,
    profitSharing: 0,
    empContribType: 'Roth',       // 'Roth' | 'Traditional'
    emp401kMode: 'Max',           // 'Super Saver' | 'Max First' | 'Max' | numeric string e.g. '0.10'
    afterTax401kAmount: 0,        // Manual annual $ Voluntary After-Tax 401(k) (Super Saver / Mega Backdoor Roth; capped at remaining 415(c))
    spillCbpPct: 0.50,            // 0..1 share of 401(a)(17) spill routed to CBP (remainder to Active HRA / RHA; Schwab default 50/50)
    spill415cToRha: true,         // true = UPA rule (415(c) spill always 100% -> HRA/RHA); false = legacy Sheet parity (all spill -> CBP)
    rhaHourlyRate: 1,             // UPA $1.00 per paid flight credit hour into Active HRA / RHA (e.g., 75 hrs/mo = $900/yr)
    vacForfeitEnabled: false,     // Optional post-CBP UPA23 § 24-G-4 Vacation Forfeiture (Schwab Election #2: split between CBP & PRAP, $0 to HRA/RHA)
    vacForfeitDays: 7,            // 1..21 vacation days forfeited/yr when vacForfeitEnabled is true
    vacForfeitCbpPct: 0.50,       // 0..1 share of forfeited vacation routed to CBP (remainder to PRAP 401(k); Schwab default 50/50)
    iraMode: 'Max',               // 'Max' | numeric string e.g. '0.06'
    hsaScope: 'none',             // 'none' | 'family' | 'self' (HDHP only; stops at Age 65 for Medicare)
    hsaMode: 'max',               // 'max' (full IRS limit + 55+ catch-up) | 'fixed'
    hsaFixedAmount: 4500,         // Manual annual $ HSA contribution (capped at IRS HSA limit)
    catchup50: true,              // true ('Yes') | false ('No')
    coRothMode: 'never',          // 'never' | 'under_cap' | 'always'
    coRothCap: 218250,            // Today's $ income cap for In-Plan Roth conversion (inflation-indexed)
    brokerageMode: 'none',        // 'none' | 'fixed' | 'pct'
    brokeragePct: 0,
    brokerageFixedAmount: 0,      // Manual annual $ brokerage contribution (prorated Yr 1)
    brokerageAnnualIncrease: 0,   // Optional annual % increase for fixed brokerage contribution
    hysaFixedAmount: 0,           // Optional annual $ HYSA / money market contribution (prorated Yr 1)
    hysaAnnualIncrease: 0,        // Optional annual % increase for HYSA contribution

    // 4B. Optional Spouse 401(k) Contributions
    spouse401kEnabled: false,
    spouseBirthYear: 1996,
    spouseBirthMonth: 5,
    spouseRetireYear: 2061,
    spouseRetireMonth: 5,
    spouse401kType: 'Traditional',  // 'Traditional' | 'Roth'
    spouseAllowAbove402g: false,    // false = cap at 402(g)+CU | true = allow employer match up to 415(c)+CU
    spouse401kMode: 'max_catchup',  // 'max_catchup' | 'max' | 'fixed'
    spouseFixedAmount: 15000,       // Manual annual $
    spouseAnnualIncrease: 0,        // Optional annual % increase for Fixed Annual Amount

    // 5. Career Seat Milestones (effective year -> seat: 5 yrs Narrowbody FO, 20 yrs Widebody FO, Widebody CA at Yr +25)
    pct764: 0,                    // Optional 0..1 share of 757/767 flying on 767-400 (Widebody pay); labels seat 757/764 when > 0
    milLeaveEnabled: false,       // Optional extended military leave (AGR / orders) under USERRA
    milLeaveStart: 2028,          // First calendar year on military leave (inclusive)
    milLeaveEnd: 2030,            // Last calendar year on military leave (inclusive; returns milLeaveEnd + 1)
    seatMilestones: [
      { year: 2027, seat: 'Narrowbody FO' },
      { year: 2032, seat: 'Widebody FO' },
      { year: 2052, seat: 'Widebody CA' }
    ],
    // 6. Other Assets & Income (optional — Real Estate & Pensions / Fixed Income)
    reReinvestCashFlow: false,    // If true, positive annual net rental cash flow reinvests into Brokerage
    properties: [],               // [{ name, type: 'investment'|'primary', value, balance, rate, yearsLeft, appreciation, monthlyCashFlow }]
    pensions: [],                 // [{ name, monthlyAmount, startAge, cola: true, reinvest: false }]
    // Optional per-year manual overrides in Year-by-Year tab
    seatOverrides: {},            // { "2035": "Narrowbody CA" }
    balanceOverrides: {},         // { "2038": { brokerage: "+50000" | 500000 } }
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

  // Default seat progression anchored directly to Year Hired:
  // Yr 0 (Hire): Narrowbody FO -> Yr +6: Widebody FO -> Yr +12: Narrowbody CA -> Yr +25: Widebody CA
  function buildDefaultSeatMilestones(yearHired) {
    const yh = Math.round(Number(yearHired) || new Date().getFullYear());
    return [
      { year: yh, seat: 'Narrowbody FO' },
      { year: yh + 6, seat: 'Widebody FO' },
      { year: yh + 12, seat: 'Narrowbody CA' },
      { year: yh + 25, seat: 'Widebody CA' }
    ];
  }

  function getLiveDefaults(nowDate) {
    const d = cloneDefaults();
    const now = nowDate instanceof Date ? nowDate : new Date();
    const yr = now.getFullYear();
    const mo = now.getMonth() + 1;
    d.currentYear = yr;
    d.currentMonth = mo;
    d.yearHired = Math.min(yr, 2024);
    d.hireMonth = 2;
    d.milLeaveEnabled = false;
    d.milLeaveStart = yr + 1;
    d.milLeaveEnd = yr + 3;
    d.seatMilestones = buildDefaultSeatMilestones(d.yearHired, yr);
    const irs = getIrsForYear(yr);
    if (irs) {
      d.bcRate = irs.bcRate !== undefined ? irs.bcRate : d.bcRate;
      d.irs401a17 = irs.irs401a17;
      d.irs415c = irs.irs415c;
      d.irs402g = irs.irs402g;
      d.irsIRA = irs.irsIRA;
      d.irs50Catchup = irs.irs50Catchup;
      d.irs6063Add = irs.irs6063Add;
      d.irs50IRA = irs.irs50IRA;
      d.coRothCap = irs.brackets.mfj22;
    }
    return d;
  }

  // Official 2026 DFAS Active-Duty Monthly Basic Pay Table (Effective Jan 1, 2026; +3.8% pay raise)
  // Taxable basic pay only (excludes BAH/BAS allowances); indexed forward by inflation/COLA for future years
  const DFAS_YOS_STEPS = [0, 2, 3, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26];
  const DFAS_BASIC_PAY_2026 = {
    'O-3': [5534.10, 6273.90, 6770.40, 7382.70, 7737.00, 8125.50, 8375.70, 8788.20, 9004.20, 9004.20, 9004.20, 9004.20, 9004.20, 9004.20, 9004.20],
    'O-4': [6294.60, 7286.40, 7773.60, 7881.00, 8332.20, 8816.40, 9420.00, 9888.30, 10214.40, 10401.60, 10509.90, 10509.90, 10509.90, 10509.90, 10509.90],
    'O-5': [7295.40, 8218.20, 8787.00, 8894.10, 9249.60, 9461.40, 9928.50, 10271.70, 10715.10, 11391.30, 11713.80, 12032.70, 12394.80, 12394.80, 12394.80],
    'O-6': [7295.40, 8218.20, 8787.00, 8894.10, 9249.60, 9461.40, 9928.50, 10271.70, 11396.40, 12479.70, 13115.40, 13751.10, 14112.90, 14112.90, 14112.90]
  };

  function lookupDfasMonthlyPay(rank, payYos, year, inflRate) {
    const table = DFAS_BASIC_PAY_2026[rank] || DFAS_BASIC_PAY_2026['O-4'];
    const yos = Math.max(0, Number(payYos) || 0);
    let idx = 0;
    for (let k = 0; k < DFAS_YOS_STEPS.length; k++) {
      if (yos >= DFAS_YOS_STEPS[k]) idx = k;
      else break;
    }
    const base2026 = table[idx];
    const yr = Number.isFinite(Number(year)) ? Number(year) : 2026;
    const rate = Number.isFinite(Number(inflRate)) ? Math.max(-0.5, Number(inflRate)) : 0.03;
    return base2026 * Math.pow(1 + rate, yr - 2026);
  }

  const AGR_TIMING_DEFAULTS = {
    currentTAFMS: 15.0,
    rank: 'O-4',
    retireRank: 'O-5',
    payYOS: 15,
    totalPoints: 5475,      // Defaults to Math.round(currentTAFMS * 365)
    pointsManual: false,
    milSystem: 'legacy',    // 'legacy' (High-3: 2.5% × YOS, 0% match) | 'brs' (2.0% × YOS, 5% match)
    reinvestPct: 0,         // 0..100 (% of AGR/Reserve pension reinvested into Brokerage pre-Target Age)
    highestSeat: 'Widebody CA', // 'Widebody FO' | 'Narrowbody CA' | 'Widebody CA'
    pathCMode: 'separate',  // 'separate' ($0 if <20 YOS) | 'dsg' (finish 20 good yrs part-time -> Reserve pension)
    pathCPoints: null,      // Defaults to totalPoints at airline hire (TAFMS * 365); editable independently for DSG
    pathCPointsManual: false,
    reserveRetireAge: 60,   // 50..60 (Reduced Retirement Age under 10 U.S.C. § 12731(f))
    displayMode: 'real'     // 'real' (Today's $) | 'nominal' (Future $)
  };

  function clonePayScales() {
    return JSON.parse(JSON.stringify(DEFAULT_PAYSCALES));
  }

  root.PilotData = {
    RAW_2023,
    RAW_2024,
    RAW_2025,
    RAW_2026,
    RAW_2027,
    AIRCRAFT_FAMILIES,
    SEAT_LIST,
    LEGACY_SEAT_MAP,
    normalizeSeatName,
    formatAircraftLabel,
    formatSeatLabel,
    PI_FIXED_HOURS,
    LCP_OVERRIDE_RATE,
    DEFAULT_EVAL_MONTHLY_OVERRIDE,
    shortAircraftCode,
    parseSpecialSeat,
    isSpecialSeat,
    getSeatFixedHours,
    DEFAULT_PAYSCALES,
    IRS_LIMITS_BY_YEAR,
    getIrsForYear,
    getRothPresetsForYear,
    ROTH_CAP_PRESETS,
    MFJ_TAX_BRACKETS,
    CO_ROTH_MODES,
    SENSITIVITY_BANDS,
    EMP_401K_MODES,
    IRA_MODES,
    PROFIT_SHARING_OPTIONS,
    MONTH_NAMES,
    MILESTONE_AGES,
    HISTORICAL_MARKETS,
    STRESS_SCENARIOS,
    STRESS_TIMINGS,
    STRESS_ALLOCATIONS,
    LTD_MONTHLY_CAP_BY_YEAR,
    getLtdMonthlyCap,
    COLA_PAUSE_YEARS,
    COLA_ACTIVE_YEARS,
    COLA_CYCLE_YEARS,
    isColaActiveYear,
    getColaYears,
    AVIATION_SHOCKS,
    SPOUSE_401K_MODES,
    DFAS_YOS_STEPS,
    DFAS_BASIC_PAY_2026,
    lookupDfasMonthlyPay,
    AGR_TIMING_DEFAULTS,
    DEFAULT_INPUTS,
    buildDefaultSeatMilestones,
    cloneDefaults,
    getLiveDefaults,
    clonePayScales
  };
})(typeof window !== 'undefined' ? window : globalThis);
