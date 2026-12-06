/* ==========================================================================
   Airline Pilot Earnings & Retirement Model v27.0 — Default Data & Constants
   Matches Airline Pilot Earnings & Retirement Model v27.0 (Shared)
   ========================================================================== */
(function (root) {
  'use strict';

  const AIRCRAFT_FAMILIES = [
    'CRJ900',
    'E190/195',
    'A220',
    '737',
    'A320/A321',
    '757/767-300',
    '767-400',
    '777/787',
    'A330/A350',
    'A380'
  ];

  const SEAT_LIST = [
    ...AIRCRAFT_FAMILIES.map(a => `${a} FO`),
    ...AIRCRAFT_FAMILIES.map(a => `${a} CA`)
  ];

  // Backward-compatible mapping for saved v27.0 localStorage / JSON backups / benchmark tests
  const LEGACY_SEAT_MAP = {
    'NB FO':               '737 FO',
    '757 FO':              '757/767-300 FO',
    'WB FO':               '777/787 FO',
    'NB CA':               '737 CA',
    '757 CA':              '757/767-300 CA',
    'WB CA':               '777/787 CA',
    '787 FO':              '777/787 FO',
    '777 FO':              '777/787 FO',
    '787 CA':              '777/787 CA',
    '777 CA':              '777/787 CA',
    'A330 FO':             'A330/A350 FO',
    'A350 FO':             'A330/A350 FO',
    'A330 CA':             'A330/A350 CA',
    'A350 CA':             'A330/A350 CA',
    'A220-100 FO':         'A220 FO',
    'A220-300 FO':         'A220 FO',
    'A220-100 CA':         'A220 CA',
    'A220-300 CA':         'A220 CA',
    'A319/A320 FO':        'A320/A321 FO',
    'A321 FO':             'A320/A321 FO',
    'A321neo/XLR FO':      'A320/A321 FO',
    'A319/A320 CA':        'A320/A321 CA',
    'A321 CA':             'A320/A321 CA',
    'A321neo/XLR CA':      'A320/A321 CA',
    '737-700/800 FO':      '737 FO',
    '737-700/800/Max8 FO': '737 FO',
    '737-900/Max FO':      '737 FO',
    '737-900/Max9/10 FO':  '737 FO',
    '737-700/800 CA':      '737 CA',
    '737-700/800/Max8 CA': '737 CA',
    '737-900/Max CA':      '737 CA',
    '737-900/Max9/10 CA':  '737 CA'
  };

  function normalizeSeatName(seat) {
    if (!seat) return '737 FO';
    return LEGACY_SEAT_MAP[seat] || seat;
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

  // Exact UPA 23.3 Pay Bands (2023 Post-Snap-Up through January 2027 Bid Period, incl. non-property fleets)
  // Combined families (A220, 737, A320/A321) use equal blended averages across their UPA sub-variant pay bands.
  const RAW_2023 = {
    crj900_fo:  [110.52, 110.52, 127.24, 130.33, 133.43, 136.81, 140.62, 143.87, 145.40, 147.39, 148.77, 150.06],
    e190_fo:    [110.52, 127.81, 149.57, 153.21, 156.86, 160.83, 165.29, 169.10, 170.92, 173.26, 174.87, 176.43],
    a220_1_fo:  [110.52, 156.49, 183.11, 187.54, 192.06, 196.92, 202.43, 207.09, 209.33, 212.19, 214.14, 216.09],
    a220_3_fo:  [110.52, 163.17, 190.94, 195.56, 200.27, 205.33, 211.07, 215.94, 218.27, 221.26, 223.29, 225.32],
    nb_lo_fo:   [110.52, 169.25, 197.99, 202.81, 207.69, 212.88, 218.82, 223.88, 226.26, 229.32, 231.43, 233.50],
    nb_hi_fo:   [110.52, 169.95, 198.87, 203.69, 208.58, 213.89, 219.88, 224.95, 227.36, 230.45, 232.57, 234.73],
    mid_fo:     [110.52, 174.89, 204.66, 209.64, 214.78, 220.15, 226.22, 231.53, 233.87, 237.76, 240.68, 243.51],
    wb_fo:      [110.52, 210.81, 246.68, 252.66, 258.69, 265.25, 272.63, 278.88, 281.92, 285.75, 288.31, 290.96],
    a380_fo:    [110.52, 296.45, 346.92, 355.36, 363.85, 373.01, 383.45, 392.22, 396.46, 401.84, 405.46, 409.13],

    crj900_ca:  [201.74, 203.24, 204.94, 206.58, 208.16, 209.83, 211.47, 213.13, 214.78, 216.46, 218.12, 219.74],
    e190_ca:    [237.13, 238.88, 240.84, 242.84, 244.69, 246.67, 248.56, 250.51, 252.46, 254.41, 256.40, 258.28],
    a220_1_ca:  [290.09, 292.50, 294.84, 297.24, 299.64, 302.06, 304.42, 306.81, 309.18, 311.57, 313.99, 316.39],
    a220_3_ca:  [302.48, 304.97, 307.43, 309.92, 312.43, 314.95, 317.43, 319.91, 322.38, 324.88, 327.40, 329.90],
    nb_lo_ca:   [313.88, 316.33, 318.81, 321.40, 323.99, 326.54, 329.08, 331.65, 334.24, 336.77, 339.36, 341.87],
    nb_hi_ca:   [315.25, 317.73, 320.21, 322.82, 325.44, 328.04, 330.62, 333.21, 335.86, 338.36, 341.02, 343.67],
    mid_ca:     [324.15, 326.91, 329.56, 332.23, 335.06, 337.67, 340.17, 342.98, 345.42, 349.14, 352.89, 356.53],
    wb_ca:      [390.83, 394.00, 397.22, 400.42, 403.64, 406.80, 410.01, 413.17, 416.37, 419.55, 422.74, 425.94],
    a380_ca:    [549.64, 554.07, 558.61, 563.11, 567.65, 572.10, 576.63, 581.07, 585.58, 589.98, 594.50, 599.03]
  };

  const RAW_2024 = {
    crj900_fo:  [116.05, 116.05, 133.60, 136.85, 140.10, 143.65, 147.65, 151.06, 152.67, 154.75, 156.21, 157.57],
    e190_fo:    [116.05, 134.20, 157.05, 160.87, 164.71, 168.87, 173.55, 177.56, 179.47, 181.92, 183.61, 185.25],
    a220_1_fo:  [116.05, 164.31, 192.27, 196.91, 201.66, 206.77, 212.55, 217.45, 219.79, 222.80, 224.85, 226.89],
    a220_3_fo:  [116.05, 171.33, 200.48, 205.34, 210.29, 215.59, 221.63, 226.73, 229.19, 232.33, 234.45, 236.59],
    nb_lo_fo:   [116.05, 177.71, 207.89, 212.95, 218.07, 223.52, 229.76, 235.07, 237.58, 240.79, 243.00, 245.19],
    nb_hi_fo:   [116.05, 178.45, 208.82, 213.87, 219.01, 224.58, 230.87, 236.20, 238.73, 241.98, 244.20, 246.47],
    mid_fo:     [116.05, 183.63, 214.89, 220.13, 225.52, 231.16, 237.53, 243.10, 245.56, 249.64, 252.71, 255.69],
    wb_fo:      [116.05, 221.35, 259.02, 265.29, 271.63, 278.51, 286.26, 292.82, 296.02, 300.04, 302.72, 305.50],
    a380_fo:    [116.05, 311.27, 364.27, 373.13, 382.04, 391.66, 402.62, 411.83, 416.28, 421.93, 425.73, 429.59],

    crj900_ca:  [211.83, 213.40, 215.19, 216.92, 218.56, 220.31, 222.05, 223.79, 225.52, 227.28, 229.03, 230.73],
    e190_ca:    [248.98, 250.83, 252.88, 254.98, 256.92, 259.01, 260.99, 263.04, 265.08, 267.13, 269.22, 271.20],
    a220_1_ca:  [304.60, 307.13, 309.59, 312.11, 314.62, 317.16, 319.64, 322.15, 324.63, 327.15, 329.69, 332.21],
    a220_3_ca:  [317.60, 320.23, 322.81, 325.42, 328.05, 330.70, 333.30, 335.90, 338.50, 341.12, 343.77, 346.39],
    nb_lo_ca:   [329.57, 332.14, 334.75, 337.47, 340.19, 342.87, 345.53, 348.24, 350.95, 353.61, 356.33, 358.97],
    nb_hi_ca:   [331.01, 333.61, 336.23, 338.95, 341.71, 344.44, 347.16, 349.87, 352.65, 355.28, 358.06, 360.85],
    mid_ca:     [340.36, 343.25, 346.03, 348.84, 351.81, 354.55, 357.17, 360.13, 362.69, 366.59, 370.54, 374.36],
    wb_ca:      [410.37, 413.70, 417.09, 420.44, 423.82, 427.14, 430.51, 433.83, 437.19, 440.53, 443.87, 447.24],
    a380_ca:    [577.12, 581.77, 586.54, 591.27, 596.03, 600.71, 605.46, 610.12, 614.86, 619.48, 624.23, 628.98]
  };

  const RAW_2025 = {
    crj900_fo:  [120.69, 120.69, 138.95, 142.33, 145.70, 149.40, 153.56, 157.10, 158.78, 160.94, 162.46, 163.87],
    e190_fo:    [120.69, 139.56, 163.33, 167.31, 171.30, 175.62, 180.50, 184.66, 186.65, 189.19, 190.96, 192.66],
    a220_1_fo:  [120.69, 170.88, 199.96, 204.79, 209.73, 215.04, 221.05, 226.15, 228.59, 231.72, 233.85, 235.97],
    a220_3_fo:  [120.69, 178.18, 208.50, 213.55, 218.70, 224.21, 230.50, 235.80, 238.36, 241.63, 243.83, 246.05],
    nb_lo_fo:   [120.69, 184.82, 216.20, 221.47, 226.79, 232.45, 238.95, 244.47, 247.08, 250.42, 252.72, 254.99],
    nb_hi_fo:   [120.69, 185.59, 217.17, 222.43, 227.77, 233.57, 240.11, 245.64, 248.28, 251.66, 253.97, 256.33],
    mid_fo:     [120.69, 190.98, 223.49, 228.93, 234.54, 240.40, 247.03, 252.83, 255.39, 259.63, 262.82, 265.92],
    wb_fo:      [120.69, 230.20, 269.38, 275.90, 282.49, 289.65, 297.70, 304.54, 307.86, 312.03, 314.83, 317.73],
    a380_fo:    [120.69, 323.72, 378.84, 388.06, 397.32, 407.33, 418.72, 428.30, 432.93, 438.81, 442.76, 446.77],

    crj900_ca:  [220.30, 221.94, 223.80, 225.60, 227.30, 229.13, 230.93, 232.75, 234.54, 236.37, 238.19, 239.96],
    e190_ca:    [258.94, 260.86, 263.00, 265.18, 267.19, 269.37, 271.42, 273.55, 275.68, 277.81, 279.99, 282.04],
    a220_1_ca:  [316.78, 319.41, 321.97, 324.59, 327.21, 329.86, 332.43, 335.04, 337.62, 340.24, 342.88, 345.50],
    a220_3_ca:  [330.30, 333.04, 335.72, 338.43, 341.17, 343.93, 346.64, 349.34, 352.03, 354.77, 357.52, 360.24],
    nb_lo_ca:   [342.75, 345.42, 348.15, 350.96, 353.80, 356.58, 359.36, 362.16, 364.99, 367.76, 370.58, 373.33],
    nb_hi_ca:   [344.25, 346.95, 349.68, 352.51, 355.38, 358.22, 361.04, 363.87, 366.76, 369.49, 372.38, 375.28],
    mid_ca:     [353.98, 356.98, 359.88, 362.79, 365.88, 368.73, 371.47, 374.54, 377.20, 381.25, 385.36, 389.34],
    wb_ca:      [426.79, 430.24, 433.76, 437.26, 440.77, 444.23, 447.73, 451.18, 454.68, 458.15, 461.62, 465.13],
    a380_ca:    [600.20, 605.04, 610.00, 614.92, 619.87, 624.74, 629.68, 634.52, 639.45, 644.26, 649.20, 654.14]
  };

  const RAW_2026 = {
    crj900_fo:  [125.52, 125.52, 144.51, 148.02, 151.53, 155.37, 159.70, 163.38, 165.14, 167.38, 168.96, 170.43],
    e190_fo:    [125.52, 145.14, 169.86, 174.00, 178.15, 182.65, 187.72, 192.05, 194.12, 196.76, 198.60, 200.36],
    a220_1_fo:  [125.52, 177.71, 207.96, 212.98, 218.11, 223.64, 229.89, 235.20, 237.73, 240.99, 243.21, 245.41],
    a220_3_fo:  [125.52, 185.31, 216.85, 222.09, 227.46, 233.18, 239.72, 245.24, 247.90, 251.29, 253.58, 255.90],
    nb_lo_fo:   [125.52, 192.22, 224.85, 230.32, 235.86, 241.75, 248.51, 254.25, 256.97, 260.44, 262.83, 265.19], // A319/A320, 737-500/700/800/Max7/Max8
    nb_hi_fo:   [125.52, 193.02, 225.86, 231.32, 236.88, 242.91, 249.70, 255.47, 258.21, 261.73, 264.13, 266.58], // A321, 737-900/Max9/Max10
    mid_fo:     [125.52, 198.62, 232.42, 238.10, 243.92, 250.02, 256.92, 262.94, 265.60, 270.01, 273.34, 276.56], // A321neo/XLR, 757-200/300, 767-200/300
    wb_fo:      [125.52, 239.41, 280.15, 286.94, 293.79, 301.24, 309.61, 316.72, 320.17, 324.52, 327.42, 330.44], // 767-400, 787, 777, A330, A350
    a380_fo:    [125.52, 336.67, 393.99, 403.58, 413.21, 423.62, 435.47, 445.43, 450.25, 456.36, 460.47, 464.64],

    crj900_ca:  [229.12, 230.81, 232.76, 234.63, 236.39, 238.29, 240.18, 242.06, 243.92, 245.83, 247.72, 249.56],
    e190_ca:    [269.29, 271.30, 273.51, 275.79, 277.88, 280.14, 282.28, 284.50, 286.70, 288.92, 291.19, 293.32],
    a220_1_ca:  [329.45, 332.18, 334.84, 337.58, 340.30, 343.05, 345.72, 348.44, 351.12, 353.85, 356.59, 359.33],
    a220_3_ca:  [343.51, 346.36, 349.15, 351.97, 354.82, 357.69, 360.50, 363.31, 366.11, 368.96, 371.82, 374.66],
    nb_lo_ca:   [356.46, 359.23, 362.07, 365.00, 367.95, 370.84, 373.73, 376.65, 379.59, 382.47, 385.40, 388.27],
    nb_hi_ca:   [358.02, 360.83, 363.66, 366.61, 369.59, 372.56, 375.48, 378.42, 381.43, 384.27, 387.28, 390.30],
    mid_ca:     [368.14, 371.26, 374.27, 377.31, 380.51, 383.48, 386.33, 389.52, 392.29, 396.50, 400.77, 404.92],
    wb_ca:      [443.85, 447.45, 451.12, 454.76, 458.40, 462.00, 465.64, 469.22, 472.87, 476.47, 480.09, 483.74],
    a380_ca:    [624.21, 629.24, 634.40, 639.52, 644.66, 649.73, 654.87, 659.90, 665.03, 670.03, 675.17, 680.31]
  };

  const RAW_2027 = {
    crj900_fo:  [129.29, 129.29, 148.85, 152.46, 156.08, 160.03, 164.49, 168.28, 170.09, 172.40, 174.03, 175.54],
    e190_fo:    [129.29, 149.49, 174.96, 179.22, 183.49, 188.13, 193.35, 197.81, 199.94, 202.66, 204.56, 206.37],
    a220_1_fo:  [129.29, 183.04, 214.20, 219.37, 224.65, 230.35, 236.79, 242.26, 244.86, 248.22, 250.51, 252.77],
    a220_3_fo:  [129.29, 190.87, 223.36, 228.75, 234.28, 240.18, 246.91, 252.60, 255.34, 258.83, 261.19, 263.58],
    nb_lo_fo:   [129.29, 197.99, 231.60, 237.23, 242.94, 249.00, 255.97, 261.88, 264.68, 268.25, 270.71, 273.15],
    nb_hi_fo:   [129.29, 198.81, 232.64, 238.26, 243.99, 250.20, 257.19, 263.13, 265.96, 269.58, 272.05, 274.58],
    mid_fo:     [129.29, 204.58, 239.39, 245.24, 251.24, 257.52, 264.63, 270.83, 273.57, 278.11, 281.54, 284.86],
    wb_fo:      [129.29, 246.59, 288.55, 295.55, 302.60, 310.28, 318.90, 326.22, 329.78, 334.26, 337.24, 340.35],
    a380_fo:    [129.29, 346.77, 405.81, 415.69, 425.61, 436.33, 448.53, 458.79, 463.76, 470.05, 474.28, 478.58],

    crj900_ca:  [235.99, 237.73, 239.74, 241.67, 243.48, 245.44, 247.39, 249.32, 251.24, 253.20, 255.15, 257.05],
    e190_ca:    [277.37, 279.44, 281.72, 284.06, 286.22, 288.54, 290.75, 293.04, 295.30, 297.59, 299.93, 302.12],
    a220_1_ca:  [339.33, 342.15, 344.89, 347.71, 350.51, 353.34, 356.09, 358.89, 361.65, 364.47, 367.29, 370.11],
    a220_3_ca:  [353.82, 356.75, 359.62, 362.53, 365.46, 368.42, 371.32, 374.21, 377.09, 380.03, 382.97, 385.90],
    nb_lo_ca:   [367.15, 370.01, 372.93, 375.95, 378.99, 381.97, 384.94, 387.95, 390.98, 393.94, 396.96, 399.92],
    nb_hi_ca:   [368.76, 371.65, 374.57, 377.61, 380.68, 383.74, 386.74, 389.77, 392.87, 395.80, 398.90, 402.01],
    mid_ca:     [379.18, 382.40, 385.50, 388.63, 391.93, 394.98, 397.92, 401.21, 404.06, 408.40, 412.79, 417.07],
    wb_ca:      [457.17, 460.87, 464.65, 468.40, 472.15, 475.86, 479.61, 483.30, 487.06, 490.76, 494.49, 498.25],
    a380_ca:    [642.94, 648.12, 653.43, 658.71, 664.00, 669.22, 674.52, 679.70, 684.98, 690.13, 695.43, 700.72]
  };

  function buildPayBands(raw) {
    return {
      'CRJ900 FO':      raw.crj900_fo.slice(),
      'E190/195 FO':    raw.e190_fo.slice(),
      'A220 FO':        blendRates(raw.a220_1_fo, raw.a220_3_fo),
      '737 FO':         blendRates(raw.nb_lo_fo, raw.nb_hi_fo),
      'A320/A321 FO':   blendRates(raw.nb_lo_fo, raw.nb_hi_fo, raw.mid_fo),
      '757/767-300 FO': raw.mid_fo.slice(),
      '767-400 FO':     raw.wb_fo.slice(),
      '777/787 FO':     raw.wb_fo.slice(),
      'A330/A350 FO':   raw.wb_fo.slice(),
      'A380 FO':        raw.a380_fo.slice(),

      'CRJ900 CA':      raw.crj900_ca.slice(),
      'E190/195 CA':    raw.e190_ca.slice(),
      'A220 CA':        blendRates(raw.a220_1_ca, raw.a220_3_ca),
      '737 CA':         blendRates(raw.nb_lo_ca, raw.nb_hi_ca),
      'A320/A321 CA':   blendRates(raw.nb_lo_ca, raw.nb_hi_ca, raw.mid_ca),
      '757/767-300 CA': raw.mid_ca.slice(),
      '767-400 CA':     raw.wb_ca.slice(),
      '777/787 CA':     raw.wb_ca.slice(),
      'A330/A350 CA':   raw.wb_ca.slice(),
      'A380 CA':        raw.a380_ca.slice()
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

  // UPA 23.3 § 24-H-3 Maximum Monthly LTD Plan Benefit Caps (p. 317; 2023 uses After Snap-Up to match 2023 Pay Scale)
  // Increases by the same % and on the same date as Section 3-A-1 hourly pay rates; locked as of the Pilot's disability date.
  const LTD_MONTHLY_CAP_BY_YEAR = {
    2023: 13656.70,
    2024: 14339.63,
    2025: 14913.23,
    2026: 15509.91,
    2027: 15975.14
  };

  function getLtdMonthlyCap(year, latestContractYear, cola, post2027ScaleRatio) {
    const y = Math.round(Number(year) || 2027);
    if (LTD_MONTHLY_CAP_BY_YEAR[y]) return LTD_MONTHLY_CAP_BY_YEAR[y];
    if (y < 2023) return LTD_MONTHLY_CAP_BY_YEAR[2023];
    const scaleMult = (Number.isFinite(Number(post2027ScaleRatio)) && Number(post2027ScaleRatio) > 0)
      ? Number(post2027ScaleRatio)
      : 1;
    const colaYrs = Math.max(0, y - (Number(latestContractYear) || 2027) - 2);
    return LTD_MONTHLY_CAP_BY_YEAR[2027] * scaleMult * Math.pow(1 + (Number(cola) || 0), colaYrs);
  }

  const AVIATION_SHOCKS = [
    { value: 'none',       label: 'None (Market Sequence Only)' },
    { value: 'furlough2',  label: 'Furlough' },
    { value: 'stagnate5',  label: 'Industry Stagnation' },
    { value: 'bankruptcy', label: 'Bankruptcy / Pay Cut' },
    { value: 'medical',    label: 'Loss of Medical' }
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
    coRothMode: 'never',          // 'never' | 'under_cap' | 'always'
    coRothCap: 218250,            // Today's $ income cap for In-Plan Roth conversion (inflation-indexed)
    brokerageMode: 'fixed',       // 'fixed' | 'pct'
    brokeragePct: 0,
    brokerageFixedAmount: 0,      // Manual annual $ brokerage contribution (prorated Yr 1)
    brokerageAnnualIncrease: 0,   // Optional annual % increase for fixed brokerage contribution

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

    // 5. Career Seat Milestones (effective year -> seat: 5 yrs 737 FO, 20 yrs 777/787 FO, 777/787 CA at Yr +25)
    seatMilestones: [
      { year: 2027, seat: '737 FO' },
      { year: 2032, seat: '777/787 FO' },
      { year: 2052, seat: '777/787 CA' }
    ],
    // Optional per-year manual overrides in Year-by-Year tab
    seatOverrides: {},            // { "2035": "NB CA" }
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

  function getLiveDefaults(nowDate) {
    const d = cloneDefaults();
    const now = nowDate instanceof Date ? nowDate : new Date();
    const yr = now.getFullYear();
    const mo = now.getMonth() + 1;
    d.currentYear = yr;
    d.currentMonth = mo;
    d.yearHired = Math.min(yr, 2024);
    d.hireMonth = 2;
    d.seatMilestones = [
      { year: yr, seat: '737 FO' },
      { year: yr + 5, seat: '777/787 FO' },
      { year: yr + 25, seat: '777/787 CA' }
    ];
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
    AVIATION_SHOCKS,
    SPOUSE_401K_MODES,
    DEFAULT_INPUTS,
    cloneDefaults,
    getLiveDefaults,
    clonePayScales
  };
})(typeof window !== 'undefined' ? window : globalThis);
