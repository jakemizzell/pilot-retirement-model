/* ==========================================================================
   Airline Pilot Earnings & Retirement Model v27.2 — Responsive SVG Charts
   Zero external chart library dependencies; interactive hover crosshair
   ========================================================================== */
(function (root) {
  'use strict';

  const SERIES = [
    { key: 'trad401k',  label: 'Traditional 401(k)', color: '#F59E0B' },
    { key: 'roth401k',  label: 'Roth 401(k)',        color: '#10B981' },
    { key: 'ira',       label: 'IRA',                color: '#3B82F6' },
    { key: 'brokerage', label: 'Brokerage',          color: '#8B5CF6' },
    { key: 'mbcbp',     label: 'MBCBP',              color: '#64748B' }
  ];

  const HSA_SERIES_ITEM = { key: 'hsa', label: 'HSA', color: '#14B8A6' };
  const RHA_SERIES_ITEM = { key: 'rha', label: 'HRA / RHA', color: '#EC4899' };
  const HYSA_SERIES_ITEM = { key: 'hysa', label: 'HYSA / Cash', color: '#06B6D4' };
  const RE_SERIES_ITEM = { key: 'realEstate', label: 'Real Estate Equity', color: '#0D9488' };

  function getActiveSeries(model) {
    const out = SERIES.slice();
    if (model && model.meta && model.meta.hasRHA) out.push(RHA_SERIES_ITEM);
    if (model && model.meta && model.meta.hasHSA) out.push(HSA_SERIES_ITEM);
    if (model && model.meta && model.meta.hasHYSA) out.push(HYSA_SERIES_ITEM);
    if (model && model.meta && model.meta.hasRealEstate) out.push(RE_SERIES_ITEM);
    return out;
  }

  function fmtCompact(n) {
    if (n === null || n === undefined || !Number.isFinite(n)) return '-';
    const abs = Math.abs(n);
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(abs >= 1e7 ? 1 : 2) + 'M';
    if (abs >= 1e3) return '$' + Math.round(n / 1e3) + 'k';
    return '$' + Math.round(n);
  }

  function fmtDollar(n) {
    if (n === null || n === undefined || !Number.isFinite(n)) return '-';
    return '$' + Math.round(n).toLocaleString('en-US');
  }

  function fmtBand(b) {
    const pct = (Number.isFinite(b) && b > 0 ? b : 0.015) * 100;
    return Math.abs(Math.round(pct) - pct) < 0.05 ? `${Math.round(pct)}%` : `${pct.toFixed(1)}%`;
  }

  function renderWealthChart(svgEl, tooltipEl, model, opts) {
    if (!svgEl || !model || !model.rows || !model.rows.length) return;
    const useReal = !!opts.useReal;
    const showBands = !!opts.showBands;

    // Slice rows up to Age 67 (or max available if already past 67)
    let pts = model.rows.filter(r => r.age <= 67);
    if (pts.length < 2) pts = model.rows.slice(0, Math.min(20, model.rows.length));

    const measuredW = (svgEl.clientWidth && svgEl.clientWidth > 100)
      ? svgEl.clientWidth
      : (svgEl.parentElement && svgEl.parentElement.clientWidth > 136 ? svgEl.parentElement.clientWidth - 36 : 820);
    const W = Math.max(520, Math.round(measuredW));
    const H = 310;
    const pad = { top: 18, right: 24, bottom: 34, left: 66 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    // Build real-adjusted account values for each point
    const activeSeries = getActiveSeries(model);
    const data = pts.map(r => {
      const ratio = useReal && r.bal.totalNW > 0 ? (r.bal.realNW / r.bal.totalNW) : 1;
      const d = {
        age: r.age,
        year: r.year,
        seat: r.seat,
        milLeave: !!r.milLeave,
        milMakeupTotal: r.milMakeupTotal || 0,
        reCashFlowMo: r.re ? (useReal ? r.re.cashFlowMoReal : r.re.cashFlowMo) : 0,
        pensionMo: r.pension ? (useReal ? r.pension.moReal : r.pension.mo) : 0,
        total: useReal ? r.bal.realNW : r.bal.totalNW,
        low: useReal ? r.bal.realNWLow : r.bal.totalNWLow,
        high: useReal ? r.bal.realNWHigh : r.bal.totalNWHigh,
        vals: {}
      };
      let cum = 0;
      d.stacks = [];
      for (const s of activeSeries) {
        const rawV = (r.bal[s.key] || 0) * ratio;
        const v = Math.max(0, rawV);
        d.vals[s.key] = rawV;
        d.stacks.push({ key: s.key, color: s.color, y0: cum, y1: cum + v });
        cum += v;
      }
      return d;
    });

    const maxYRaw = Math.max(
      100000,
      ...data.map(d => showBands ? Math.max(d.total, d.high) : d.total)
    );
    // Nice ceiling
    const mag = Math.pow(10, Math.floor(Math.log10(maxYRaw)));
    const maxY = Math.ceil((maxYRaw * 1.06) / (mag / 2)) * (mag / 2);

    const xAt = idx => pad.left + (data.length > 1 ? (idx / (data.length - 1)) * plotW : 0);
    const yAt = val => pad.top + plotH - (Math.max(0, val) / maxY) * plotH;

    const parts = [];

    // Subtle gridlines + Y labels
    const yTicks = 5;
    for (let t = 0; t <= yTicks; t++) {
      const val = (maxY / yTicks) * t;
      const y = yAt(val);
      parts.push(`<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-width="1" />`);
      parts.push(`<text x="${pad.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--text-muted)" font-size="11" font-weight="600">${fmtCompact(val)}</text>`);
    }

    // X axis age labels (every 5 yrs + endpoints)
    data.forEach((d, idx) => {
      if (idx === 0 || idx === data.length - 1 || d.age % 5 === 0) {
        const x = xAt(idx);
        parts.push(`<text x="${x.toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="var(--text-muted)" font-size="11" font-weight="600">${d.age}</text>`);
      }
    });

    // Vertical reference lines for Age 60 & Age 65
    [60, 65].forEach(refAge => {
      const idx = data.findIndex(d => d.age === refAge);
      if (idx > 0) {
        const x = xAt(idx);
        const col = refAge === 65 ? '#F59E0B' : '#10B981';
        parts.push(`<line x1="${x.toFixed(1)}" y1="${pad.top}" x2="${x.toFixed(1)}" y2="${pad.top + plotH}" stroke="${col}" stroke-opacity="0.45" stroke-dasharray="3 3" stroke-width="1.2" />`);
        parts.push(`<text x="${x.toFixed(1)}" y="${pad.top + 11}" text-anchor="middle" fill="${col}" font-size="10" font-weight="700">Age ${refAge}</text>`);
      }
    });

    // Optional +/-2% translucent cone
    if (showBands) {
      const highPts = data.map((d, i) => `${xAt(i).toFixed(1)},${yAt(d.high).toFixed(1)}`);
      const lowPtsRev = data.map((d, i) => `${xAt(i).toFixed(1)},${yAt(d.low).toFixed(1)}`).reverse();
      parts.push(`<polygon points="${highPts.concat(lowPtsRev).join(' ')}" fill="var(--accent)" fill-opacity="0.06" />`);
    }

    // Stacked area polygons
    for (let sIdx = 0; sIdx < activeSeries.length; sIdx++) {
      const s = activeSeries[sIdx];
      const topPts = data.map((d, i) => `${xAt(i).toFixed(1)},${yAt(d.stacks[sIdx].y1).toFixed(1)}`);
      const botPts = data.map((d, i) => `${xAt(i).toFixed(1)},${yAt(d.stacks[sIdx].y0).toFixed(1)}`).reverse();
      parts.push(`<polygon points="${topPts.concat(botPts).join(' ')}" fill="${s.color}" fill-opacity="0.78" />`);
    }

    // Base total top line
    const baseLine = data.map((d, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(d.total).toFixed(1)}`).join(' ');
    parts.push(`<path d="${baseLine}" fill="none" stroke="var(--navy)" stroke-width="2" stroke-opacity="0.7" />`);

    // +/-2% dashed curves
    if (showBands) {
      const highPath = data.map((d, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(d.high).toFixed(1)}`).join(' ');
      const lowPath = data.map((d, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(d.low).toFixed(1)}`).join(' ');
      parts.push(`<path d="${highPath}" fill="none" stroke="#10B981" stroke-width="1.8" stroke-dasharray="5 4" />`);
      parts.push(`<path d="${lowPath}" fill="none" stroke="#F59E0B" stroke-width="1.8" stroke-dasharray="5 4" />`);
    }

    // Interactive hover guide + dot (updated via JS pointer events)
    parts.push(`<line id="chart-crosshair" x1="0" y1="${pad.top}" x2="0" y2="${pad.top + plotH}" stroke="var(--text-primary)" stroke-opacity="0.4" stroke-width="1.2" visibility="hidden" />`);
    parts.push(`<circle id="chart-dot" cx="0" cy="0" r="4.5" fill="var(--accent)" stroke="#FFFFFF" stroke-width="2" visibility="hidden" />`);
    parts.push(`<rect id="chart-plot-box" x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="transparent" pointer-events="none" />`);
    parts.push(`<rect id="chart-hit" x="${pad.left - 14}" y="${pad.top - 8}" width="${plotW + 28}" height="${plotH + 16}" fill="transparent" style="cursor:crosshair" />`);

    svgEl.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svgEl.innerHTML = parts.join('');

    const hit = svgEl.querySelector('#chart-hit');
    const plotBox = svgEl.querySelector('#chart-plot-box');
    const crosshair = svgEl.querySelector('#chart-crosshair');
    const dot = svgEl.querySelector('#chart-dot');

    function handleMove(clientX) {
      const plotRect = (plotBox && typeof plotBox.getBoundingClientRect === 'function')
        ? plotBox.getBoundingClientRect()
        : svgEl.getBoundingClientRect();
      if (!plotRect || plotRect.width <= 0) return;

      const frac = Math.min(1, Math.max(0, (clientX - plotRect.left) / plotRect.width));
      const idx = Math.round(frac * (data.length - 1));
      const d = data[Math.min(data.length - 1, Math.max(0, idx))];
      const cx = xAt(idx);
      const cy = yAt(d.total);

      crosshair.setAttribute('x1', cx.toFixed(1));
      crosshair.setAttribute('x2', cx.toFixed(1));
      crosshair.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', cx.toFixed(1));
      dot.setAttribute('cy', cy.toFixed(1));
      dot.setAttribute('visibility', 'visible');

      const unitLbl = useReal ? "Today's $" : 'Future $';
      let rowsHtml = activeSeries.map(s => `
        <div class="tt-row">
          <span><span class="legend-swatch" style="background:${s.color};margin-right:5px"></span>${s.label}</span>
          <span class="tnum">${fmtDollar(d.vals[s.key])}</span>
        </div>`).join('');

      if (Math.abs(d.reCashFlowMo) >= 0.5) {
        const cfSign = d.reCashFlowMo >= 0 ? '+' : '-';
        rowsHtml += `
          <div class="tt-row" style="color:#5EEAD4;margin-top:4px">
            <span>Rental Cash Flow</span><span class="tnum">${cfSign}${fmtDollar(Math.abs(d.reCashFlowMo))}/mo</span>
          </div>`;
      }

      if (d.pensionMo >= 0.5) {
        rowsHtml += `
          <div class="tt-row" style="color:#93C5FD;margin-top:4px">
            <span>Pension / Fixed</span><span class="tnum">+${fmtDollar(d.pensionMo)}/mo</span>
          </div>`;
      }

      if (d.milMakeupTotal > 0) {
        rowsHtml += `
          <div class="tt-row" style="color:#6EE7B7;margin-top:4px">
            <span>USERRA Lump Sum</span><span class="tnum">+${fmtDollar(d.milMakeupTotal)}</span>
          </div>`;
      }

      if (showBands) {
        const bandLbl = fmtBand(model.meta && model.meta.sensBand);
        rowsHtml += `
          <div class="tt-row" style="color:#6EE7B7;margin-top:4px">
            <span>+${bandLbl} Return</span><span class="tnum">${fmtDollar(d.high)}</span>
          </div>
          <div class="tt-row" style="color:#FCD34D">
            <span>-${bandLbl} Return</span><span class="tnum">${fmtDollar(d.low)}</span>
          </div>`;
      }

      tooltipEl.innerHTML = `
        <div class="tt-head">
          <span>Age ${d.age} (${d.year})</span>
          <span style="color:${d.milLeave ? '#FCD34D' : '#93C5FD'}">${d.milLeave ? `${d.seat} · Mil Leave` : d.seat}</span>
        </div>
        ${rowsHtml}
        <div class="tt-row tt-row-total">
          <span>Total (${unitLbl})</span>
          <span class="tnum">${fmtDollar(d.total)}</span>
        </div>`;

      const wrapRect = svgEl.parentElement.getBoundingClientRect();
      const idxFrac = data.length > 1 ? idx / (data.length - 1) : 0;
      const px = (plotRect.left - wrapRect.left) + idxFrac * plotRect.width;
      const ttW = tooltipEl.offsetWidth || 230;
      const leftPos = (px + ttW + 20 > wrapRect.width) ? Math.max(8, px - ttW - 14) : px + 14;
      tooltipEl.style.left = leftPos + 'px';
      tooltipEl.style.top = '42px';
      tooltipEl.classList.add('visible');
    }

    function handleLeave() {
      crosshair.setAttribute('visibility', 'hidden');
      dot.setAttribute('visibility', 'hidden');
      tooltipEl.classList.remove('visible');
    }

    hit.addEventListener('mousemove', e => handleMove(e.clientX));
    hit.addEventListener('mouseleave', handleLeave);
    hit.addEventListener('touchmove', e => {
      if (e.touches && e.touches[0]) handleMove(e.touches[0].clientX);
    }, { passive: true });
    hit.addEventListener('touchend', handleLeave);
  }

  function renderBucketBar(barEl, buckets) {
    if (!barEl) return;
    if (!buckets || !buckets.length || buckets[0].pct === null) {
      barEl.innerHTML = '';
      return;
    }
    barEl.innerHTML = buckets
      .filter(b => b.pct > 0.0005)
      .map(b => `<div class="bucket-seg" style="width:${(b.pct * 100).toFixed(2)}%;background:${b.color}" title="${b.name}: ${(b.pct * 100).toFixed(1)}%"></div>`)
      .join('');
  }

  /* ---- High-DPI (2x Retina) Overview PNG Screenshot Renderer ---- */
  function rrPath(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function fmtPctLabel(v) {
    const pct = (Number(v) || 0) * 100;
    if (Math.abs(Math.round(pct) - pct) < 0.005) return `${Math.round(pct)}%`;
    if (Math.abs(Math.round(pct * 10) - pct * 10) < 0.05) return `${pct.toFixed(1)}%`;
    return `${pct.toFixed(2)}%`;
  }

  function fmtSeatLbl(seat, pct764) {
    if (root.PilotData && typeof root.PilotData.formatSeatLabel === 'function') {
      return root.PilotData.formatSeatLabel(seat, pct764);
    }
    if ((Number(pct764) || 0) > 0) {
      if (seat === '757/767 FO') return '757/764 FO';
      if (seat === '757/767 CA') return '757/764 CA';
    }
    return seat;
  }

  function fmtDollarDash(n) {
    if (n === null || n === undefined || !Number.isFinite(n)) return '—';
    return '$' + Math.round(n).toLocaleString('en-US');
  }

  function fmtCompactCard(n) {
    if (n === null || n === undefined || !Number.isFinite(n)) return '—';
    const abs = Math.abs(n);
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
    if (abs >= 1e3) return '$' + Math.round(n / 1e3).toLocaleString('en-US') + 'k';
    return '$' + Math.round(n).toLocaleString('en-US');
  }

  function getIrsNoticeLabel() {
    return '2023–2027 IRS Limits (Notice 2022-55 - 2026-66)';
  }

  function renderOverviewCanvas(canvas, model, opts) {
    if (!canvas || !model || !model.rows || !model.rows.length) return null;
    const isDark = !!(opts && opts.isDark);
    const useReal = opts && opts.useReal !== undefined ? !!opts.useReal : true;
    const showBands = opts && opts.showBands !== undefined ? !!opts.showBands : true;
    const heroAge = (opts && opts.heroAge) || 65;
    const inp = (opts && opts.inputs) || {};
    const monthNames = (opts && opts.monthNames) || ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

    const pal = isDark ? {
      bg: '#081221', card: '#0F1E34', subtle: '#142742', border: '#1E3454',
      navy: '#071426', navy2: '#0F2747', accent: '#4C8BF5',
      text1: '#F1F5F9', text2: '#B8C7DC', muted: '#8298B8',
      emerald: '#34D399', emeraldBg: 'rgba(16,185,129,0.16)',
      amber: '#FBBF24', amberBg: 'rgba(245,158,11,0.16)',
      iraCol: '#93C5FD', iraBg: 'rgba(59,130,246,0.18)',
      capCol: '#60A5FA', capBg: 'rgba(76,139,245,0.18)',
      rhaCol: '#F472B6', rhaBg: 'rgba(236,72,153,0.18)',
      row60: 'rgba(16,185,129,0.14)', row65: 'rgba(245,158,11,0.16)', row67: 'rgba(239,68,68,0.14)',
      chartLine: '#E2E8F0'
    } : {
      bg: '#F3F6FA', card: '#FFFFFF', subtle: '#F8FAFC', border: '#E2E8F0',
      navy: '#0B2545', navy2: '#133C6D', accent: '#1D63DC',
      text1: '#0F172A', text2: '#475569', muted: '#64748B',
      emerald: '#059669', emeraldBg: '#ECFDF5',
      amber: '#D97706', amberBg: '#FFFBEB',
      iraCol: '#2563EB', iraBg: 'rgba(59,130,246,0.14)',
      capCol: '#1D63DC', capBg: 'rgba(29,99,220,0.10)',
      rhaCol: '#DB2777', rhaBg: 'rgba(236,72,153,0.12)',
      row60: 'rgba(16,185,129,0.11)', row65: 'rgba(245,158,11,0.14)', row67: 'rgba(239,68,68,0.11)',
      chartLine: '#0B2545'
    };

    const FONT = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
    const W = 1240;
    const padX = 32;
    const CW = W - padX * 2;
    const gap = 18;

    const futureMilestones = model.milestones.filter(ms => !ms.passed);
    const futureSensLow = model.sensitivityLow.filter(ms => !ms.passed);
    const futureSensHigh = model.sensitivityHigh.filter(ms => !ms.passed);
    const sensRowCount = Math.max(1, futureSensLow.length, futureSensHigh.length);

    const hHeader = 96;
    const hKpi = 104;
    const hChart = 376;
    const hMilestones = 56 + 32 + (1 + futureMilestones.length) * 32 + 10;
    const hSens = 58 + 30 + sensRowCount * 32 + 10;
    const activeBuckets = (model.taxBucketsByAge && model.taxBucketsByAge[heroAge]) || model.age65TaxBuckets;
    const hBuckets = 56 + 40 + 32 + activeBuckets.length * 34 + 10;
    const hFooter = 42;

    const totalH = hHeader + gap + hKpi + gap + hChart + gap + hMilestones + gap + hSens + gap + hBuckets + hFooter;
    const DPR = 2;
    canvas.width = W * DPR;
    canvas.height = totalH * DPR;

    const ctx = canvas.getContext('2d');
    ctx.scale(DPR, DPR);
    ctx.textBaseline = 'middle';

    // Page Background
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, totalH);

    // 1. Header Banner
    const hdrGrad = ctx.createLinearGradient(0, 0, W, hHeader);
    hdrGrad.addColorStop(0, pal.navy);
    hdrGrad.addColorStop(1, pal.navy2);
    ctx.fillStyle = hdrGrad;
    ctx.fillRect(0, 0, W, hHeader);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 20px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText('Airline Pilot Earnings & Retirement Model', padX, 30);

    // Version pill
    const titleW = ctx.measureText('Airline Pilot Earnings & Retirement Model').width;
    rrPath(ctx, padX + titleW + 10, 19, 48, 22, 11);
    ctx.fillStyle = 'rgba(76,139,245,0.28)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(147,197,253,0.4)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#DBEAFE';
    ctx.font = `700 11px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('v27.2', padX + titleW + 34, 30);

    ctx.fillStyle = 'rgba(226,232,240,0.82)';
    ctx.font = `500 12px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(getIrsNoticeLabel(model.meta.startYear), padX, 50);

    // Date & Focus badge (top right)
    const todayStr = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    ctx.fillStyle = 'rgba(226,232,240,0.88)';
    ctx.font = `600 12px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(`Overview Snapshot · ${todayStr}`, W - padX, 30);

    // Key Assumptions strip
    const sortedSeats = (inp.seatMilestones || []).slice().sort((a, b) => a.year - b.year);
    const seatPath = sortedSeats.length >= 2
      ? sortedSeats.map(s => fmtSeatLbl(s.seat, model.meta.pct764)).join(' → ')
      : (sortedSeats[0] ? fmtSeatLbl(sortedSeats[0].seat, model.meta.pct764) : 'Narrowbody FO');
    const summaryStr = [
      `Age ${model.meta.startAge}`,
      `Current Bal: ${fmtCompactCard(model.currently.nw)}`,
      `${inp.hoursPerMonth || 75} hrs/mo`,
      `${model.meta.bcSteppedTo18 ? '17%→18%' : fmtPctLabel(model.meta.bcRate)} Co. 401(k)`,
      `${fmtPctLabel(model.meta.nomReturnBase)} Return / ${fmtPctLabel(model.meta.infl)} Infl / ${fmtPctLabel(model.meta.swr)} SWR`,
      `Seats: ${seatPath}`
    ].join('  ·  ');

    ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
    ctx.fillRect(0, 66, W, 30);
    ctx.fillStyle = '#CBD5E1';
    ctx.font = `500 11.5px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(summaryStr, padX, 81);

    let y = hHeader + gap;

    function drawCardShell(x, cy, w, h) {
      rrPath(ctx, x, cy, w, h, 12);
      ctx.fillStyle = pal.card;
      ctx.fill();
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // 2. Four Hero KPI Cards
    const targetMs = model.milestones.find(x => x.age === heroAge) || model.milestones[model.milestones.length - 1];
    const bRoth = activeBuckets.find(b => b.key === 'roth401k');
    const bIRA = activeBuckets.find(b => b.key === 'ira');
    const bHSA = activeBuckets.find(b => b.key === 'hsa');
    const bMBC = activeBuckets.find(b => b.key === 'mbcbp');
    const bRHA = activeBuckets.find(b => b.key === 'rha');
    const hasRothTarget = bRoth && bRoth.pct !== null;

    const earnTarget = (model.meta.lifetimeEarningsByAge && model.meta.lifetimeEarningsByAge[heroAge])
      || { nom: model.meta.lifetimeEarnings65, real: model.meta.lifetimeEarnings65Real };
    const spendSubTxt = (() => {
      if (!targetMs || targetMs.passed) return 'Based on current balances';
      const hasRent = model.meta.hasInvestmentProperty && Math.abs(targetMs.reRealMo || 0) >= 0.5;
      const hasPen = model.meta.hasPensions && (targetMs.pensionRealMo || 0) >= 0.5;
      if (hasRent || hasPen) {
        const portMo = targetMs.realMo - (targetMs.reRealMo || 0) - (targetMs.pensionRealMo || 0);
        const parts = [`Port: ${fmtDollarDash(portMo)}`];
        if (hasRent) parts.push(`Rent: ${fmtDollarDash(targetMs.reRealMo)}`);
        if (hasPen) parts.push(`Pen: ${fmtDollarDash(targetMs.pensionRealMo)}`);
        return parts.join(' + ') + '/mo';
      }
      return `Future: ${fmtDollarDash(targetMs.mo)}/mo · ${fmtPctLabel(model.meta.swr)} SWR`;
    })();
    const nwSubTxt = (() => {
      if (!targetMs || targetMs.passed) return `Currently: ${fmtCompactCard(model.currently.nw)}`;
      if (model.meta.hasRHA || model.meta.hasHYSA || model.meta.hasRealEstate) {
        const parts = [`Port: ${fmtCompactCard(targetMs.portfolioRealNW)}`];
        if (model.meta.hasRHA) parts.push(`RHA: ${fmtCompactCard(targetMs.rhaReal || 0)}`);
        if (model.meta.hasHYSA) parts.push(`HYSA: ${fmtCompactCard(targetMs.hysaReal || 0)}`);
        if (model.meta.hasRealEstate) parts.push(`RE: ${fmtCompactCard(targetMs.reEquityReal || 0)}`);
        return parts.join(' · ');
      }
      return `Future $: ${fmtCompactCard(targetMs.nw)}`;
    })();
    const kpis = [
      {
        accent: pal.accent,
        label: `AGE ${heroAge} NET WORTH (TODAY'S $)`,
        val: (targetMs && !targetMs.passed) ? fmtCompactCard(targetMs.realNW) : 'Passed',
        sub: nwSubTxt
      },
      {
        accent: '#10B981',
        label: `AGE ${heroAge} MONTHLY SPEND (TODAY'S $)`,
        val: (targetMs && !targetMs.passed) ? `${fmtDollarDash(targetMs.realMo)}/mo` : `${fmtDollarDash(model.currently.realMo)}/mo`,
        sub: spendSubTxt
      },
      {
        accent: '#F59E0B',
        label: `CAREER EARNINGS (TO AGE ${heroAge})`,
        val: (targetMs && !targetMs.passed) ? fmtCompactCard(earnTarget.nom) : '—',
        sub: (targetMs && !targetMs.passed) ? `Today's $: ${fmtCompactCard(earnTarget.real)}` : `Age ${heroAge} already passed`
      },
      {
        accent: pal.navy2,
        label: `AGE ${heroAge} TAX-FREE SHARE`,
        val: hasRothTarget ? `${((bRoth.pct + (bIRA ? bIRA.pct : 0) + (bHSA ? bHSA.pct : 0)) * 100).toFixed(1)}%` : '—',
        sub: hasRothTarget
          ? (() => {
            const parts = [`Roth: ${(bRoth.pct * 100).toFixed(1)}%`];
            if (bHSA && bHSA.pct > 0.0005) parts.push(`HSA: ${(bHSA.pct * 100).toFixed(1)}%`);
            if (bMBC && bMBC.pct > 0.0005) parts.push(`CBP: ${(bMBC.pct * 100).toFixed(1)}%`);
            if (bRHA && bRHA.pct > 0.0005) parts.push(`RHA: ${(bRHA.pct * 100).toFixed(1)}%`);
            return parts.length >= 2 ? parts.join(' · ') : `Roth 401(k): ${(bRoth.pct * 100).toFixed(1)}% · MBCBP: ${(bMBC.pct * 100).toFixed(1)}%`;
          })()
          : `Age ${heroAge} already passed`
      }
    ];

    const kpiGap = 14;
    const kpiW = (CW - kpiGap * 3) / 4;
    kpis.forEach((k, idx) => {
      const kx = padX + idx * (kpiW + kpiGap);
      ctx.save();
      drawCardShell(kx, y, kpiW, hKpi);
      rrPath(ctx, kx, y, kpiW, hKpi, 12);
      ctx.clip();
      ctx.fillStyle = k.accent;
      ctx.fillRect(kx, y, kpiW, 3.5);
      ctx.restore();

      ctx.textAlign = 'left';
      ctx.fillStyle = pal.muted;
      ctx.font = `700 10.5px ${FONT}`;
      ctx.fillText(k.label, kx + 16, y + 24);

      ctx.fillStyle = pal.text1;
      ctx.font = `800 25px ${FONT}`;
      ctx.fillText(k.val, kx + 16, y + 55);

      ctx.fillStyle = pal.text2;
      ctx.font = `500 12px ${FONT}`;
      ctx.fillText(k.sub, kx + 16, y + 83);
    });

    y += hKpi + gap;

    // 3. Projected Net Worth Trajectory Chart Card
    drawCardShell(padX, y, CW, hChart);
    const bandLbl = fmtBand(model.meta.sensBand);
    ctx.strokeStyle = pal.border;
    ctx.beginPath();
    ctx.moveTo(padX, y + 54);
    ctx.lineTo(padX + CW, y + 54);
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = pal.text1;
    ctx.font = `700 15px ${FONT}`;
    ctx.fillText('Projected Net Worth Trajectory', padX + 18, y + 21);

    ctx.fillStyle = pal.muted;
    ctx.font = `500 12px ${FONT}`;
    const modeName = useReal ? "Today's $" : 'Future $';
    ctx.fillText(`Showing ${modeName} · ${showBands ? `Includes ±${bandLbl} return sensitivity cone` : 'Base return projection'}`, padX + 18, y + 39);

    // Chart mode pill (top right)
    rrPath(ctx, padX + CW - 102, y + 15, 84, 24, 7);
    ctx.fillStyle = pal.subtle;
    ctx.fill();
    ctx.strokeStyle = pal.border;
    ctx.stroke();
    ctx.fillStyle = pal.text1;
    ctx.font = `700 11.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(modeName, padX + CW - 60, y + 27);

    // Legend row
    const activeSeries = getActiveSeries(model);
    let lx = padX + 18;
    const ly = y + 72;
    ctx.font = `600 11.5px ${FONT}`;
    ctx.textAlign = 'left';
    for (const s of activeSeries) {
      rrPath(ctx, lx, ly - 5.5, 11, 11, 3);
      ctx.fillStyle = s.color;
      ctx.fill();
      ctx.fillStyle = pal.text2;
      ctx.fillText(s.label, lx + 16, ly);
      lx += 16 + ctx.measureText(s.label).width + 18;
    }
    if (showBands) {
      [{ col: '#10B981', lbl: `+${bandLbl} Return` }, { col: '#F59E0B', lbl: `-${bandLbl} Return` }].forEach(item => {
        ctx.save();
        ctx.strokeStyle = item.col;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(lx + 16, ly);
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = pal.text2;
        ctx.fillText(item.lbl, lx + 21, ly);
        lx += 21 + ctx.measureText(item.lbl).width + 18;
      });
    }

    // Plot area inside Chart Card
    let pts = model.rows.filter(r => r.age <= 67);
    if (pts.length < 2) pts = model.rows.slice(0, Math.min(20, model.rows.length));
    const cData = pts.map(r => {
      const ratio = useReal && r.bal.totalNW > 0 ? (r.bal.realNW / r.bal.totalNW) : 1;
      const d = {
        age: r.age,
        total: useReal ? r.bal.realNW : r.bal.totalNW,
        low: useReal ? r.bal.realNWLow : r.bal.totalNWLow,
        high: useReal ? r.bal.realNWHigh : r.bal.totalNWHigh,
        stacks: []
      };
      let cum = 0;
      for (const s of activeSeries) {
        const v = Math.max(0, (r.bal[s.key] || 0) * ratio);
        d.stacks.push({ color: s.color, y0: cum, y1: cum + v });
        cum += v;
      }
      return d;
    });

    const maxYRaw = Math.max(100000, ...cData.map(d => showBands ? Math.max(d.total, d.high) : d.total));
    const mag = Math.pow(10, Math.floor(Math.log10(maxYRaw)));
    const maxY = Math.ceil((maxYRaw * 1.06) / (mag / 2)) * (mag / 2);

    const plotL = padX + 74;
    const plotR = padX + CW - 26;
    const plotT = y + 96;
    const plotB = y + hChart - 32;
    const plotW = plotR - plotL;
    const plotH = plotB - plotT;
    const xAt = idx => plotL + (cData.length > 1 ? (idx / (cData.length - 1)) * plotW : 0);
    const yAt = val => plotT + plotH - (Math.max(0, val) / maxY) * plotH;

    // Gridlines + Y ticks
    for (let t = 0; t <= 5; t++) {
      const val = (maxY / 5) * t;
      const gy = yAt(val);
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(plotL, gy);
      ctx.lineTo(plotR, gy);
      ctx.stroke();

      ctx.fillStyle = pal.muted;
      ctx.font = `600 11px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(fmtCompact(val), plotL - 10, gy);
    }

    // X ticks
    ctx.fillStyle = pal.muted;
    ctx.font = `600 11px ${FONT}`;
    ctx.textAlign = 'center';
    cData.forEach((d, idx) => {
      if (idx === 0 || idx === cData.length - 1 || d.age % 5 === 0) {
        ctx.fillText(String(d.age), xAt(idx), plotB + 16);
      }
    });

    // Reference lines (Age 60 & 65)
    [60, 65].forEach(refAge => {
      const idx = cData.findIndex(d => d.age === refAge);
      if (idx > 0) {
        const rx = xAt(idx);
        const col = refAge === 65 ? '#F59E0B' : '#10B981';
        ctx.save();
        ctx.strokeStyle = col;
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(rx, plotT);
        ctx.lineTo(rx, plotB);
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = col;
        ctx.font = `700 10.5px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(`Age ${refAge}`, rx, plotT + 10);
      }
    });

    // Sensitivity cone
    if (showBands) {
      ctx.save();
      ctx.beginPath();
      cData.forEach((d, i) => {
        const px = xAt(i), py = yAt(d.high);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      for (let i = cData.length - 1; i >= 0; i--) {
        ctx.lineTo(xAt(i), yAt(cData[i].low));
      }
      ctx.closePath();
      ctx.fillStyle = pal.accent;
      ctx.globalAlpha = 0.07;
      ctx.fill();
      ctx.restore();
    }

    // Stacked area polygons
    for (let sIdx = 0; sIdx < activeSeries.length; sIdx++) {
      ctx.save();
      ctx.beginPath();
      cData.forEach((d, i) => {
        const px = xAt(i), py = yAt(d.stacks[sIdx].y1);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      for (let i = cData.length - 1; i >= 0; i--) {
        ctx.lineTo(xAt(i), yAt(cData[i].stacks[sIdx].y0));
      }
      ctx.closePath();
      ctx.fillStyle = activeSeries[sIdx].color;
      ctx.globalAlpha = 0.78;
      ctx.fill();
      ctx.restore();
    }

    // Base line
    ctx.save();
    ctx.strokeStyle = pal.chartLine;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 2;
    ctx.beginPath();
    cData.forEach((d, i) => {
      const px = xAt(i), py = yAt(d.total);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.restore();

    // Dashed sensitivity bounds
    if (showBands) {
      [{ key: 'high', col: '#10B981' }, { key: 'low', col: '#F59E0B' }].forEach(line => {
        ctx.save();
        ctx.strokeStyle = line.col;
        ctx.lineWidth = 1.8;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        cData.forEach((d, i) => {
          const px = xAt(i), py = yAt(d[line.key]);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        });
        ctx.stroke();
        ctx.restore();
      });
    }

    y += hChart + gap;

    // 4. Milestone Report Table
    drawCardShell(padX, y, CW, hMilestones);
    const bmName = monthNames[(model.meta.birthMonth || 1) - 1] || 'Jan';
    ctx.textAlign = 'left';
    ctx.fillStyle = pal.text1;
    ctx.font = `700 15px ${FONT}`;
    ctx.fillText('Milestone Report', padX + 18, y + 21);
    ctx.fillStyle = pal.muted;
    ctx.font = `500 12px ${FONT}`;
    ctx.fillText(
      `Interpolated to your exact ${bmName} birthday · ${fmtPctLabel(model.meta.realReturnBase)} Real Return (${fmtPctLabel(model.meta.nomReturnBase)} Nominal, ${fmtPctLabel(model.meta.infl)} Inflation)`,
      padX + 18, y + 40
    );

    const msCols = [
      { label: 'MILESTONE', hx: padX + 92 },
      { label: "NET WORTH (TODAY'S $)", hx: padX + 318 },
      { label: "MONTHLY SPEND (TODAY'S $)", hx: padX + 545 },
      { label: 'NET WORTH', hx: padX + 755 },
      { label: 'ANNUAL WITHDRAWAL', hx: padX + 950 },
      { label: 'MONTHLY SPEND', hx: padX + CW - 74 }
    ];

    let ty = y + 56;
    ctx.fillStyle = pal.subtle;
    ctx.fillRect(padX + 1, ty, CW - 2, 32);
    ctx.strokeStyle = pal.border;
    ctx.beginPath();
    ctx.moveTo(padX, ty); ctx.lineTo(padX + CW, ty);
    ctx.moveTo(padX, ty + 32); ctx.lineTo(padX + CW, ty + 32);
    ctx.stroke();

    ctx.fillStyle = pal.muted;
    ctx.font = `700 11px ${FONT}`;
    ctx.textAlign = 'center';
    msCols.forEach(c => { ctx.fillText(c.label, c.hx, ty + 16); });
    ty += 32;

    const allMsRows = [
      { label: `Currently (Age ${model.meta.startAge})`, data: model.currently, bg: pal.subtle, bold: true },
      ...futureMilestones.map(ms => ({
        label: `Age ${ms.age}`,
        data: ms,
        bg: ms.age === 60 ? pal.row60 : (ms.age === 65 ? pal.row65 : (ms.age === 67 ? pal.row67 : null)),
        bold: ms.age === 65
      }))
    ];

    allMsRows.forEach((row, rIdx) => {
      if (row.bg) {
        ctx.fillStyle = row.bg;
        ctx.fillRect(padX + 1, ty, CW - 2, 32);
      }
      if (rIdx > 0) {
        ctx.strokeStyle = pal.border;
        ctx.beginPath();
        ctx.moveTo(padX + 1, ty); ctx.lineTo(padX + CW - 1, ty);
        ctx.stroke();
      }
      ctx.fillStyle = pal.text1;
      ctx.font = `${row.bold ? '700' : '500'} 13px ${FONT}`;
      const vals = [
        row.label,
        fmtDollarDash(row.data.realNW),
        fmtDollarDash(row.data.realMo),
        fmtDollarDash(row.data.nw),
        fmtDollarDash(row.data.awd),
        fmtDollarDash(row.data.mo)
      ];
      ctx.textAlign = 'center';
      msCols.forEach((c, ci) => { ctx.fillText(vals[ci], c.hx, ty + 16); });
      ty += 32;
    });

    y += hMilestones + gap;

    // 5. Side-by-Side Conservative & Optimistic Scenario Cards
    const sensGap = 16;
    const sensW = (CW - sensGap) / 2;
    const sensSpecs = [
      {
        x: padX,
        badge: `-${bandLbl} Return`,
        badgeBg: pal.amberBg, badgeCol: pal.amber,
        title: 'Conservative Scenario',
        sub: `${fmtPctLabel(model.meta.realReturnLow)} Real Return (${fmtPctLabel(model.meta.nomReturnLow)} Nom. · ${fmtPctLabel(model.meta.mbcbpReturnLow)} MBCBP · ${fmtPctLabel(model.meta.infl)} Infl.)`,
        rows: futureSensLow
      },
      {
        x: padX + sensW + sensGap,
        badge: `+${bandLbl} Return`,
        badgeBg: pal.emeraldBg, badgeCol: pal.emerald,
        title: 'Optimistic Scenario',
        sub: `${fmtPctLabel(model.meta.realReturnHigh)} Real Return (${fmtPctLabel(model.meta.nomReturnHigh)} Nom. · ${fmtPctLabel(model.meta.mbcbpReturnHigh)} MBCBP · ${fmtPctLabel(model.meta.infl)} Infl.)`,
        rows: futureSensHigh
      }
    ];

    sensSpecs.forEach(spec => {
      drawCardShell(spec.x, y, sensW, hSens);
      ctx.font = `700 11px ${FONT}`;
      const bw = ctx.measureText(spec.badge).width + 16;
      rrPath(ctx, spec.x + 16, y + 12, bw, 20, 10);
      ctx.fillStyle = spec.badgeBg;
      ctx.fill();
      ctx.fillStyle = spec.badgeCol;
      ctx.textAlign = 'center';
      ctx.fillText(spec.badge, spec.x + 16 + bw / 2, y + 22);

      ctx.fillStyle = pal.text1;
      ctx.font = `700 14px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.fillText(spec.title, spec.x + 24 + bw, y + 22);

      ctx.fillStyle = pal.muted;
      ctx.font = `500 11.5px ${FONT}`;
      ctx.fillText(spec.sub, spec.x + 16, y + 43);

      const sCols = [
        { label: 'AGE', hx: spec.x + 42 },
        { label: "NET WORTH (TODAY'S $)", hx: spec.x + 178 },
        { label: "MONTHLY (TODAY'S $)", hx: spec.x + 356 },
        { label: 'NET WORTH', hx: spec.x + 516 }
      ];

      let sy = y + 58;
      ctx.fillStyle = pal.subtle;
      ctx.fillRect(spec.x + 1, sy, sensW - 2, 30);
      ctx.strokeStyle = pal.border;
      ctx.beginPath();
      ctx.moveTo(spec.x, sy); ctx.lineTo(spec.x + sensW, sy);
      ctx.moveTo(spec.x, sy + 30); ctx.lineTo(spec.x + sensW, sy + 30);
      ctx.stroke();

      ctx.fillStyle = pal.muted;
      ctx.font = `700 10.5px ${FONT}`;
      ctx.textAlign = 'center';
      sCols.forEach(c => { ctx.fillText(c.label, c.hx, sy + 15); });
      sy += 30;

      if (!spec.rows.length) {
        ctx.fillStyle = pal.muted;
        ctx.font = `500 12.5px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText('Scenario ages (57–67) already passed', spec.x + sensW / 2, sy + 16);
      } else {
        spec.rows.forEach((ms, rIdx) => {
          const rbg = ms.age === 60 ? pal.row60 : (ms.age === 65 ? pal.row65 : (ms.age === 67 ? pal.row67 : null));
          if (rbg) {
            ctx.fillStyle = rbg;
            ctx.fillRect(spec.x + 1, sy, sensW - 2, 32);
          }
          if (rIdx > 0) {
            ctx.strokeStyle = pal.border;
            ctx.beginPath();
            ctx.moveTo(spec.x + 1, sy); ctx.lineTo(spec.x + sensW - 1, sy);
            ctx.stroke();
          }
          ctx.fillStyle = pal.text1;
          ctx.font = `${ms.age === 65 ? '700' : '500'} 13px ${FONT}`;
          const vals = [`Age ${ms.age}`, fmtDollarDash(ms.realNW), fmtDollarDash(ms.realMo), fmtDollarDash(ms.nw)];
          ctx.textAlign = 'center';
          sCols.forEach((c, ci) => { ctx.fillText(vals[ci], c.hx, sy + 16); });
          sy += 32;
        });
      }
    });

    y += hSens + gap;

    // 6. Tax-Bucket Breakdown Card (matches KPI Focus age)
    drawCardShell(padX, y, CW, hBuckets);
    ctx.textAlign = 'left';
    ctx.fillStyle = pal.text1;
    ctx.font = `700 15px ${FONT}`;
    ctx.fillText(`Age ${heroAge} Tax-Bucket Breakdown (Base Return)`, padX + 18, y + 21);
    ctx.fillStyle = pal.muted;
    ctx.font = `500 12px ${FONT}`;
    ctx.fillText('Exact account split matching Balances (Current) — IRA shown separately; HRA/RHA & HYSA excluded from SWR', padX + 18, y + 40);

    // Stacked bucket progress bar
    const barX = padX + 18;
    const barY = y + 62;
    const barW = CW - 36;
    const barH = 20;
    ctx.save();
    rrPath(ctx, barX, barY, barW, barH, 10);
    ctx.fillStyle = pal.subtle;
    ctx.fill();
    ctx.clip();
    let bx = barX;
    for (const b of activeBuckets) {
      if (b.pct && b.pct > 0.0005) {
        const segW = b.pct * barW;
        ctx.fillStyle = b.color;
        ctx.fillRect(bx, barY, segW + 0.5, barH);
        bx += segW;
      }
    }
    ctx.restore();
    rrPath(ctx, barX, barY, barW, barH, 10);
    ctx.strokeStyle = pal.border;
    ctx.stroke();

    const bCols = [
      { label: 'TAX BUCKET', hx: padX + 18, align: 'left' },
      { label: `AGE ${heroAge} BALANCE`, hx: padX + 335 },
      { label: '% OF TOTAL', hx: padX + 492 },
      { label: `AGE ${heroAge} (TODAY'S $)`, hx: padX + 670 },
      { label: "MONTHLY SPEND (TODAY'S $)", hx: padX + 900 },
      { label: 'TAX TREATMENT', hx: padX + CW - 84 }
    ];

    let by = y + 96;
    ctx.fillStyle = pal.subtle;
    ctx.fillRect(padX + 1, by, CW - 2, 32);
    ctx.strokeStyle = pal.border;
    ctx.beginPath();
    ctx.moveTo(padX, by); ctx.lineTo(padX + CW, by);
    ctx.moveTo(padX, by + 32); ctx.lineTo(padX + CW, by + 32);
    ctx.stroke();
    ctx.fillStyle = pal.muted;
    ctx.font = `700 11px ${FONT}`;
    bCols.forEach(c => {
      ctx.textAlign = c.align || 'center';
      ctx.fillText(c.label, c.hx, by + 16);
    });
    by += 32;

    activeBuckets.forEach((b, idx) => {
      if (idx > 0) {
        ctx.strokeStyle = pal.border;
        ctx.beginPath();
        ctx.moveTo(padX + 1, by); ctx.lineTo(padX + CW - 1, by);
        ctx.stroke();
      }
      ctx.font = `700 13px ${FONT}`;
      const startX = bCols[0].hx;
      rrPath(ctx, startX, by + 11.5, 11, 11, 3);
      ctx.fillStyle = b.color;
      ctx.fill();

      ctx.fillStyle = pal.text1;
      ctx.textAlign = 'left';
      ctx.fillText(b.name, startX + 18, by + 17);

      ctx.font = `500 13px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(fmtDollarDash(b.bal), bCols[1].hx, by + 17);
      ctx.fillText(b.pct !== null && Number.isFinite(b.pct) ? (b.pct * 100).toFixed(1) + '%' : '—', bCols[2].hx, by + 17);
      ctx.fillText(fmtDollarDash(b.real), bCols[3].hx, by + 17);
      ctx.fillText(fmtDollarDash(b.realMo), bCols[4].hx, by + 17);

      // Tax treatment pill
      const pillBg = b.isRHA ? pal.rhaBg
        : (b.tax === 'Tax-Free' ? pal.emeraldBg
        : (b.tax === 'Capital Gains' ? pal.capBg
        : (b.tax.includes('Roth') ? pal.iraBg : pal.amberBg)));
      const pillCol = b.isRHA ? pal.rhaCol
        : (b.tax === 'Tax-Free' ? pal.emerald
        : (b.tax === 'Capital Gains' ? pal.capCol
        : (b.tax.includes('Roth') ? pal.iraCol : pal.amber)));
      ctx.font = `600 11px ${FONT}`;
      const pw = ctx.measureText(b.tax).width + 18;
      const px = bCols[5].hx - pw / 2;
      rrPath(ctx, px, by + 7, pw, 20, 10);
      ctx.fillStyle = pillBg;
      ctx.fill();
      ctx.fillStyle = pillCol;
      ctx.textAlign = 'center';
      ctx.fillText(b.tax, bCols[5].hx, by + 17);

      by += 34;
    });

    y += hBuckets;

    // 7. Footer
    ctx.fillStyle = pal.muted;
    ctx.font = `500 11px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText('Airline Pilot Earnings & Retirement Model v27.2 · 100% Private · Generated Locally', padX, y + 22);
    ctx.textAlign = 'right';
    ctx.fillText('For planning & illustration only — not financial advice', W - padX, y + 22);

    return { width: W, height: totalH };
  }

  function downloadCanvasPNG(canvas, prefix, onDone) {
    const now = new Date();
    const ymd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const filename = `${prefix}_${ymd}.png`;

    function triggerDownload(url, revoke) {
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      if (revoke) setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (typeof onDone === 'function') onDone();
    }

    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob(blob => {
        if (blob) triggerDownload(URL.createObjectURL(blob), true);
        else triggerDownload(canvas.toDataURL('image/png'), false);
      }, 'image/png');
    } else {
      triggerDownload(canvas.toDataURL('image/png'), false);
    }
  }

  function exportOverviewPNG(model, opts, onDone) {
    if (typeof document === 'undefined' || !model) return;
    const canvas = document.createElement('canvas');
    const info = renderOverviewCanvas(canvas, model, opts);
    if (!info) return;
    downloadCanvasPNG(canvas, 'Airline_Pilot_Earnings_Retirement_Overview', onDone);
  }

  /* ---- High-DPI (2x Retina) Goal Solver PNG Screenshot Renderer ---- */
  function gsFmtModeStep(val, kind) {
    if (val === '0' || val === 0) return '0% (None needed)';
    if (val === 'Max First') return 'Max First (Full 402(g))';
    if (val === 'Max') return kind === 'ira' ? 'Max (Full IRA)' : 'Max';
    const num = Number(val);
    if (Number.isFinite(num)) return `${(num * 100).toFixed(1)}% of Pay`;
    return String(val);
  }

  function gsFmtCompactRecipe(sol, bcLbl) {
    if (!sol || sol.stage === 'passed') return 'Age passed';
    if (sol.stage === 'company_only') return `0% personal (Company ${bcLbl} enough!)`;
    if (sol.stage === '401k_only') {
      return sol.emp401kMode === 'Max First' ? 'Max 401(k)' : `${(Number(sol.emp401kMode) * 100).toFixed(1)}% 401(k)`;
    }
    if (sol.stage === '401k_ira') {
      const i = sol.iraMode === 'Max' ? 'Max IRA' : `${(Number(sol.iraMode) * 100).toFixed(1)}% IRA`;
      return `Max 401(k) + ${i}`;
    }
    if (sol.stage === '401k_ira_brok') {
      return `Max 401(k) + Max IRA + ${(sol.brokeragePct * 100).toFixed(1)}% Brok.`;
    }
    return `Short (${fmtDollarDash(sol.achievedRealMo)}/mo max)`;
  }

  function gsFmtEarliestAge(e) {
    if (!e) return 'Beyond 50-yr horizon';
    if (e.alreadyMet) return `Already met (Age ${e.ageYears})`;
    if (e.extraMonths > 0) return `Age ${e.ageYears} yrs ${e.extraMonths} mos (${e.year})`;
    return `Age ${e.ageYears} (${e.year})`;
  }

  function gsBadgeInfo(sol, pal) {
    if (!sol || sol.stage === 'passed') return { txt: 'Age Passed', bg: pal.capBg, col: pal.capCol };
    if (sol.stage === 'company_only') return { txt: '0% Personal Needed', bg: pal.emeraldBg, col: pal.emerald };
    if (sol.stage === '401k_only') return { txt: '401(k) Only', bg: pal.emeraldBg, col: pal.emerald };
    if (sol.stage === '401k_ira') return { txt: '401(k) + IRA', bg: pal.iraBg, col: pal.iraCol };
    if (sol.stage === '401k_ira_brok') return { txt: '401(k) + IRA + Brok.', bg: pal.capBg, col: pal.capCol };
    return { txt: 'Exceeds 100% Pay', bg: pal.amberBg, col: pal.amber };
  }

  function renderGoalSolverCanvas(canvas, goalRes, opts) {
    if (!canvas || !goalRes || !goalRes.meta) return null;
    const isDark = !!(opts && opts.isDark);
    const inp = (opts && opts.inputs) || {};
    const currentNW = (opts && Number.isFinite(opts.currentNW)) ? opts.currentNW : 0;
    const m = goalRes.meta;

    const pal = isDark ? {
      bg: '#081221', card: '#0F1E34', subtle: '#142742', border: '#1E3454',
      navy: '#071426', navy2: '#0F2747', accent: '#4C8BF5',
      text1: '#F1F5F9', text2: '#B8C7DC', muted: '#8298B8',
      emerald: '#34D399', emeraldBg: 'rgba(16,185,129,0.16)',
      amber: '#FBBF24', amberBg: 'rgba(245,158,11,0.16)',
      iraCol: '#93C5FD', iraBg: 'rgba(59,130,246,0.18)',
      capCol: '#60A5FA', capBg: 'rgba(76,139,245,0.18)',
      row60: 'rgba(16,185,129,0.14)', row65: 'rgba(245,158,11,0.16)'
    } : {
      bg: '#F3F6FA', card: '#FFFFFF', subtle: '#F8FAFC', border: '#E2E8F0',
      navy: '#0B2545', navy2: '#133C6D', accent: '#1D63DC',
      text1: '#0F172A', text2: '#475569', muted: '#64748B',
      emerald: '#059669', emeraldBg: '#ECFDF5',
      amber: '#D97706', amberBg: '#FFFBEB',
      iraCol: '#2563EB', iraBg: 'rgba(59,130,246,0.14)',
      capCol: '#1D63DC', capBg: 'rgba(29,99,220,0.10)',
      row60: 'rgba(16,185,129,0.11)', row65: 'rgba(245,158,11,0.14)'
    };

    const FONT = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
    const W = 1240;
    const padX = 32;
    const CW = W - padX * 2;
    const gap = 18;

    const matrix = goalRes.matrix || [];
    const hHeader = 96;
    const hTargets = 98;
    const hBanner = 74;
    const hRecipes = 312;
    const hMatrix = 56 + 32 + Math.max(1, matrix.length) * 34 + 10;
    const hFooter = 42;
    const totalH = hHeader + gap + hTargets + gap + hBanner + gap + hRecipes + gap + hMatrix + hFooter;

    const DPR = 2;
    canvas.width = W * DPR;
    canvas.height = totalH * DPR;

    const ctx = canvas.getContext('2d');
    ctx.scale(DPR, DPR);
    ctx.textBaseline = 'middle';

    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, totalH);

    const bandLbl = fmtBand(m.sensBand);
    const bcLbl = m.bcSteppedTo18 ? '17%→18%' : fmtPctLabel(m.bcRate);

    // 1. Header Banner
    const hdrGrad = ctx.createLinearGradient(0, 0, W, hHeader);
    hdrGrad.addColorStop(0, pal.navy);
    hdrGrad.addColorStop(1, pal.navy2);
    ctx.fillStyle = hdrGrad;
    ctx.fillRect(0, 0, W, hHeader);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 20px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText('Airline Pilot Earnings & Retirement Model', padX, 30);

    const titleW = ctx.measureText('Airline Pilot Earnings & Retirement Model').width;
    rrPath(ctx, padX + titleW + 10, 19, 48, 22, 11);
    ctx.fillStyle = 'rgba(76,139,245,0.28)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(147,197,253,0.4)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#DBEAFE';
    ctx.font = `700 11px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('v27.2', padX + titleW + 34, 30);

    ctx.fillStyle = 'rgba(226,232,240,0.84)';
    ctx.font = `500 12px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(`Retirement Spending Goal Solver · ${getIrsNoticeLabel(m.startYear)}`, padX, 50);

    const todayStr = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    ctx.fillStyle = 'rgba(226,232,240,0.88)';
    ctx.font = `600 12px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(`Goal Solver Snapshot · ${todayStr}`, W - padX, 30);

    const sortedSeats = (inp.seatMilestones || []).slice().sort((a, b) => a.year - b.year);
    const seatPath = sortedSeats.length >= 2
      ? sortedSeats.map(s => fmtSeatLbl(s.seat, m.pct764)).join(' → ')
      : (sortedSeats[0] ? fmtSeatLbl(sortedSeats[0].seat, m.pct764) : 'Narrowbody FO');
    const summaryStr = [
      `Age ${m.startAge}`,
      `Current Bal: ${fmtCompactCard(currentNW)}`,
      `${inp.hoursPerMonth || 75} hrs/mo`,
      `${bcLbl} Co. 401(k)`,
      `${fmtPctLabel(m.nomReturnBase)} Return / ${fmtPctLabel(m.infl)} Infl / ${fmtPctLabel(m.swr)} SWR`,
      `Seats: ${seatPath}`
    ].join('  ·  ');

    ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
    ctx.fillRect(0, 66, W, 30);
    ctx.fillStyle = '#CBD5E1';
    ctx.font = `500 11.5px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(summaryStr, padX, 81);

    let y = hHeader + gap;

    function drawCardShell(x, cy, w, h) {
      rrPath(ctx, x, cy, w, h, 12);
      ctx.fillStyle = pal.card;
      ctx.fill();
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // 2. Three Goal Target Cards
    const tGap = 14;
    const tW = (CW - tGap * 2) / 3;
    const reqSubTxt = (() => {
      const hasRe = !!(goalRes.targetReRealMo && Math.abs(goalRes.targetReRealMo) >= 0.5);
      const hasPenAct = !!(goalRes.targetPensionActiveMo && goalRes.targetPensionActiveMo >= 0.5);
      const hasBridge = !!(goalRes.targetPensionBridgeReserve && goalRes.targetPensionBridgeReserve >= 1);
      if (hasBridge) {
        const ageLbl = goalRes.targetPensionEarliestDeferredAge ? `Age ${goalRes.targetPensionEarliestDeferredAge}` : 'deferred';
        return `${fmtCompactCard(goalRes.targetPensionPermPort)} perm + ${fmtCompactCard(goalRes.targetPensionBridgeReserve)} bridge (${ageLbl})`;
      }
      if (hasRe || hasPenAct) {
        const parts = [];
        if (hasRe) parts.push(`${fmtDollarDash(goalRes.targetReRealMo)}/mo rental`);
        if (hasPenAct) parts.push(`${fmtDollarDash(goalRes.targetPensionActiveMo)}/mo pen`);
        const netPort = Math.max(0, goalRes.targetMonthlyReal - (goalRes.targetReRealMo || 0) - (goalRes.targetPensionActiveMo || 0));
        return `${fmtDollarDash(netPort * 12)}/yr port (+ ${parts.join(', ')})`;
      }
      return `${fmtDollarDash(goalRes.targetMonthlyReal * 12)}/yr at ${fmtPctLabel(goalRes.swr)} SWR`;
    })();
    const targetCards = [
      {
        accent: pal.accent,
        label: "TARGET MONTHLY SPEND (TODAY'S $)",
        val: `${fmtDollarDash(goalRes.targetMonthlyReal)}/mo`,
        sub: `${fmtDollarDash(goalRes.targetMonthlyReal * 12)}/yr in today's purchasing power`
      },
      {
        accent: '#10B981',
        label: 'TARGET RETIREMENT AGE',
        val: `Age ${goalRes.targetAge}`,
        sub: 'Interpolated to your exact Birth Month'
      },
      {
        accent: '#F59E0B',
        label: "REQUIRED NEST EGG (TODAY'S $)",
        val: fmtCompactCard(goalRes.requiredRealNW),
        sub: reqSubTxt
      }
    ];

    targetCards.forEach((c, idx) => {
      const cx = padX + idx * (tW + tGap);
      ctx.save();
      drawCardShell(cx, y, tW, hTargets);
      rrPath(ctx, cx, y, tW, hTargets, 12);
      ctx.clip();
      ctx.fillStyle = c.accent;
      ctx.fillRect(cx, y, tW, 3.5);
      ctx.restore();

      ctx.textAlign = 'left';
      ctx.fillStyle = pal.muted;
      ctx.font = `700 10.5px ${FONT}`;
      ctx.fillText(c.label, cx + 16, y + 23);

      ctx.fillStyle = pal.text1;
      ctx.font = `800 25px ${FONT}`;
      ctx.fillText(c.val, cx + 16, y + 52);

      ctx.fillStyle = pal.text2;
      ctx.font = `500 12px ${FONT}`;
      ctx.fillText(c.sub, cx + 16, y + 79);
    });

    y += hTargets + gap;

    // 3. Current Plan Status Banner
    const curAt = goalRes.currentAtTarget;
    const curEffMo = curAt ? (curAt.effectiveRealMo !== undefined ? curAt.effectiveRealMo : curAt.realMo) : null;
    const onTrack = !!(curAt && (curEffMo - goalRes.targetMonthlyReal) >= -0.5);
    ctx.save();
    drawCardShell(padX, y, CW, hBanner);
    rrPath(ctx, padX, y, CW, hBanner, 12);
    ctx.clip();
    ctx.fillStyle = onTrack ? '#10B981' : '#F59E0B';
    ctx.fillRect(padX, y, 4.5, hBanner);
    ctx.restore();

    let statusTitle, statusSub;
    if (!curAt) {
      statusTitle = `Age ${goalRes.targetAge} is outside your projection range (currently Age ${m.startAge}).`;
      statusSub = `Pick a target retirement age higher than ${m.startAge} to solve your required savings rate.`;
    } else {
      const diff = curEffMo - goalRes.targetMonthlyReal;
      statusTitle = onTrack
        ? `On Track! Current sidebar plan delivers ${fmtDollarDash(curEffMo)}/mo at Age ${goalRes.targetAge} (+${fmtDollarDash(diff)}/mo surplus).`
        : `Current plan projects ${fmtDollarDash(curEffMo)}/mo at Age ${goalRes.targetAge} (${fmtDollarDash(Math.abs(diff))}/mo short of ${fmtDollarDash(goalRes.targetMonthlyReal)}/mo).`;
      const lowEffMo = goalRes.currentAtTargetLow
        ? (goalRes.currentAtTargetLow.effectiveRealMo !== undefined ? goalRes.currentAtTargetLow.effectiveRealMo : goalRes.currentAtTargetLow.realMo)
        : null;
      const lowTxt = lowEffMo !== null ? `${fmtDollarDash(lowEffMo)}/mo` : '—';
      statusSub = `At -${bandLbl} conservative return, your current plan delivers ${lowTxt} at Age ${goalRes.targetAge}.`;
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = pal.text1;
    ctx.font = `700 14px ${FONT}`;
    ctx.fillText(statusTitle, padX + 18, y + 27);
    ctx.fillStyle = pal.text2;
    ctx.font = `500 12px ${FONT}`;
    ctx.fillText(statusSub, padX + 18, y + 50);

    ctx.textAlign = 'right';
    ctx.fillStyle = pal.muted;
    ctx.font = `700 10.5px ${FONT}`;
    ctx.fillText('EARLIEST AGE ON CURRENT PLAN', padX + CW - 18, y + 19);
    ctx.fillStyle = pal.text1;
    ctx.font = `800 14px ${FONT}`;
    ctx.fillText(gsFmtEarliestAge(goalRes.earliestBase), padX + CW - 18, y + 38);
    ctx.fillStyle = pal.text2;
    ctx.font = `500 11.5px ${FONT}`;
    ctx.fillText(`-${bandLbl} Return: ${gsFmtEarliestAge(goalRes.earliestLow)}`, padX + CW - 18, y + 56);

    y += hBanner + gap;

    // 4. Side-by-Side Recipe Cards
    const rGap = 16;
    const rW = (CW - rGap) / 2;
    const recipeSpecs = [
      {
        x: padX,
        sol: goalRes.baseSol,
        chip: null,
        title: 'Base Return Recipe',
        sub: `${fmtPctLabel(m.realReturnBase)} Real Return (${fmtPctLabel(m.nomReturnBase)} Nominal)`
      },
      {
        x: padX + rW + rGap,
        sol: goalRes.lowSol,
        chip: `-${bandLbl} Return`,
        title: 'Conservative Recipe',
        sub: `${fmtPctLabel(m.realReturnLow)} Real Return (${fmtPctLabel(m.nomReturnLow)} Nominal)`
      }
    ];

    recipeSpecs.forEach(spec => {
      const sol = spec.sol;
      drawCardShell(spec.x, y, rW, hRecipes);

      // Card Header
      ctx.fillStyle = pal.subtle;
      ctx.save();
      rrPath(ctx, spec.x, y, rW, hRecipes, 12);
      ctx.clip();
      ctx.fillRect(spec.x, y, rW, 56);
      ctx.restore();

      ctx.strokeStyle = pal.border;
      ctx.beginPath();
      ctx.moveTo(spec.x, y + 56);
      ctx.lineTo(spec.x + rW, y + 56);
      ctx.stroke();

      let tx = spec.x + 16;
      if (spec.chip) {
        ctx.font = `700 11px ${FONT}`;
        const cw = ctx.measureText(spec.chip).width + 16;
        rrPath(ctx, tx, y + 11, cw, 20, 10);
        ctx.fillStyle = pal.amberBg;
        ctx.fill();
        ctx.fillStyle = pal.amber;
        ctx.textAlign = 'center';
        ctx.fillText(spec.chip, tx + cw / 2, y + 21);
        tx += cw + 8;
      }

      ctx.fillStyle = pal.text1;
      ctx.font = `700 14.5px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.fillText(spec.title, tx, y + 21);

      ctx.fillStyle = pal.muted;
      ctx.font = `500 11.5px ${FONT}`;
      ctx.fillText(spec.sub, spec.x + 16, y + 41);

      // Status pill (right)
      const badge = gsBadgeInfo(sol, pal);
      ctx.font = `600 11px ${FONT}`;
      const bpW = ctx.measureText(badge.txt).width + 18;
      rrPath(ctx, spec.x + rW - 16 - bpW, y + 14, bpW, 22, 11);
      ctx.fillStyle = badge.bg;
      ctx.fill();
      ctx.fillStyle = badge.col;
      ctx.textAlign = 'center';
      ctx.fillText(badge.txt, spec.x + rW - 16 - bpW / 2, y + 25);

      // 3 Waterfall Step Boxes
      const passed = !sol || sol.stage === 'passed';
      const steps = passed
        ? [{ lbl: 'Select a target age above your current age', val: '—', hi: false }]
        : [
            { lbl: '1. Employee 401(k)', val: gsFmtModeStep(sol.emp401kMode, '401k'), hi: sol.emp401kMode !== '0' },
            { lbl: '2. IRA Contribution', val: gsFmtModeStep(sol.iraMode, 'ira'), hi: sol.iraMode !== '0' },
            { lbl: '3. Taxable Brokerage', val: sol.brokeragePct > 0 ? `${(sol.brokeragePct * 100).toFixed(1)}% of Pay` : '0% (None needed)', hi: sol.brokeragePct > 0 }
          ];

      let sy = y + 70;
      steps.forEach(st => {
        rrPath(ctx, spec.x + 16, sy, rW - 32, 34, 8);
        ctx.fillStyle = pal.subtle;
        ctx.fill();
        ctx.strokeStyle = pal.border;
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.fillStyle = pal.text1;
        ctx.font = `500 12.5px ${FONT}`;
        ctx.fillText(st.lbl, spec.x + 28, sy + 17);

        ctx.textAlign = 'right';
        ctx.fillStyle = st.hi ? pal.accent : pal.text1;
        ctx.font = `700 12.5px ${FONT}`;
        ctx.fillText(st.val, spec.x + rW - 28, sy + 17);
        sy += 41;
      });

      // 3 Meta Rows
      const spLbl = m.spouse401kEnabled ? ' + Spouse 401(k)' : '';
      const otherLbl = (m.hasPensions && m.hasInvestmentProperty)
        ? ' + Pension + Rental'
        : (m.hasPensions ? ' + Pension' : (m.hasInvestmentProperty ? ' + Rental' : ''));
      const metaRows = [
        [`Company ${bcLbl}${spLbl} + Current Bal.${otherLbl || ' Alone'}`, passed ? '—' : `${fmtDollarDash(sol.compOnlyMo)}/mo`],
        ['Avg Employee Savings Rate (to Target Age)', passed ? '—' : `${(sol.avgEmpPct * 100).toFixed(1)}%`],
        ['Year 1 Monthly Out-of-Pocket', passed ? '—' : `${fmtDollarDash(sol.yr1PersonalMo)}/mo`]
      ];
      let my = y + 198;
      metaRows.forEach(mr => {
        ctx.save();
        ctx.strokeStyle = pal.border;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(spec.x + 16, my);
        ctx.lineTo(spec.x + rW - 16, my);
        ctx.stroke();
        ctx.restore();

        ctx.textAlign = 'left';
        ctx.fillStyle = pal.text2;
        ctx.font = `500 12px ${FONT}`;
        ctx.fillText(mr[0], spec.x + 16, my + 14);

        ctx.textAlign = 'right';
        ctx.fillStyle = pal.text1;
        ctx.font = `700 12px ${FONT}`;
        ctx.fillText(mr[1], spec.x + rW - 16, my + 14);
        my += 26;
      });

      // Recipe Footer
      ctx.strokeStyle = pal.border;
      ctx.beginPath();
      ctx.moveTo(spec.x, y + hRecipes - 34);
      ctx.lineTo(spec.x + rW, y + hRecipes - 34);
      ctx.stroke();

      const footTxt = passed
        ? ''
        : (sol.stage === 'unreachable'
          ? `Max possible at Age ${goalRes.targetAge}: ${fmtDollarDash(sol.achievedRealMo)}/mo`
          : `Delivers ${fmtDollarDash(sol.achievedRealMo)}/mo (${fmtCompactCard(sol.achievedRealNW)} Today's $) at Age ${goalRes.targetAge}`);
      ctx.textAlign = 'left';
      ctx.fillStyle = pal.text2;
      ctx.font = `600 12px ${FONT}`;
      ctx.fillText(footTxt, spec.x + 16, y + hRecipes - 17);
    });

    y += hRecipes + gap;

    // 5. Savings Needed by Retirement Age Matrix
    drawCardShell(padX, y, CW, hMatrix);
    ctx.textAlign = 'left';
    ctx.fillStyle = pal.text1;
    ctx.font = `700 15px ${FONT}`;
    ctx.fillText('Savings Needed by Retirement Age', padX + 18, y + 21);
    ctx.fillStyle = pal.muted;
    ctx.font = `500 12px ${FONT}`;
    ctx.fillText(
      `Minimum savings waterfall needed to generate ${fmtDollarDash(goalRes.targetMonthlyReal)}/mo (${fmtCompactCard(goalRes.requiredRealNW)} Today's $ at ${fmtPctLabel(goalRes.swr)} SWR) at each age`,
      padX + 18, y + 40
    );

    const spHdrLbl = m.spouse401kEnabled ? ' + SPOUSE' : '';
    const mCols = [
      { label: 'TARGET AGE', hx: padX + 82 },
      { label: `COMPANY ${bcLbl}${spHdrLbl} ALONE`, hx: padX + 275 },
      { label: 'BASE RETURN RECIPE', hx: padX + 545 },
      { label: 'AVG EMP %', hx: padX + 755 },
      { label: `CONSERVATIVE (-${bandLbl}) RECIPE`, hx: padX + CW - 165 }
    ];

    let ty = y + 56;
    ctx.fillStyle = pal.subtle;
    ctx.fillRect(padX + 1, ty, CW - 2, 32);
    ctx.strokeStyle = pal.border;
    ctx.beginPath();
    ctx.moveTo(padX, ty); ctx.lineTo(padX + CW, ty);
    ctx.moveTo(padX, ty + 32); ctx.lineTo(padX + CW, ty + 32);
    ctx.stroke();

    ctx.fillStyle = pal.muted;
    ctx.font = `700 11px ${FONT}`;
    ctx.textAlign = 'center';
    mCols.forEach(c => { ctx.fillText(c.label, c.hx, ty + 16); });
    ty += 32;

    if (!matrix.length) {
      ctx.fillStyle = pal.muted;
      ctx.font = `500 12.5px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('No future benchmark ages in projection range', padX + CW / 2, ty + 17);
    } else {
      matrix.forEach((row, idx) => {
        const isSel = row.age === goalRes.targetAge;
        const rbg = isSel ? pal.row60 : (row.age === 65 ? pal.row65 : null);
        if (rbg) {
          ctx.fillStyle = rbg;
          ctx.fillRect(padX + 1, ty, CW - 2, 34);
        }
        if (idx > 0) {
          ctx.strokeStyle = pal.border;
          ctx.beginPath();
          ctx.moveTo(padX + 1, ty); ctx.lineTo(padX + CW - 1, ty);
          ctx.stroke();
        }
        const vals = [
          isSel ? `Age ${row.age} (Selected)` : `Age ${row.age}`,
          `${fmtDollarDash(row.base.compOnlyMo)}/mo`,
          gsFmtCompactRecipe(row.base, bcLbl),
          `${(row.base.avgEmpPct * 100).toFixed(1)}%`,
          gsFmtCompactRecipe(row.low, bcLbl)
        ];
        ctx.textAlign = 'center';
        mCols.forEach((c, ci) => {
          ctx.fillStyle = pal.text1;
          ctx.font = `${(ci === 0 || ci === 2) ? '700' : '500'} 13px ${FONT}`;
          ctx.fillText(vals[ci], c.hx, ty + 17);
        });
        ty += 34;
      });
    }

    y += hMatrix;

    // 6. Footer
    ctx.fillStyle = pal.muted;
    ctx.font = `500 11px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText('Airline Pilot Earnings & Retirement Model v27.2 · 100% Private · Generated Locally', padX, y + 22);
    ctx.textAlign = 'right';
    ctx.fillText('For planning & illustration only — not financial advice', W - padX, y + 22);

    return { width: W, height: totalH };
  }

  function exportGoalSolverPNG(goalRes, opts, onDone) {
    if (typeof document === 'undefined' || !goalRes) return;
    const canvas = document.createElement('canvas');
    const info = renderGoalSolverCanvas(canvas, goalRes, opts);
    if (!info) return;
    downloadCanvasPNG(canvas, 'Airline_Pilot_Earnings_Retirement_Goal_Solver', onDone);
  }

  /* ---- High-DPI (2x Retina) Year-by-Year PNG Screenshot Renderer ---- */
  function renderLedgerCanvas(canvas, model, opts) {
    if (!canvas || !model || !model.rows || !model.rows.length) return null;
    const isDark = !!(opts && opts.isDark);
    const mode = (opts && opts.ledgerMode) || 'balances';
    const inp = (opts && opts.inputs) || {};
    const m = model.meta;

    const pal = isDark ? {
      bg: '#081221', card: '#0F1E34', subtle: '#142742', border: '#1E3454',
      navy: '#071426', navy2: '#0F2747', accent: '#4C8BF5',
      text1: '#F1F5F9', text2: '#B8C7DC', muted: '#8298B8',
      amber: '#FBBF24', amberBg: 'rgba(245,158,11,0.18)',
      row60: 'rgba(16,185,129,0.14)', row65: 'rgba(245,158,11,0.16)', row67: 'rgba(239,68,68,0.14)'
    } : {
      bg: '#F3F6FA', card: '#FFFFFF', subtle: '#F8FAFC', border: '#E2E8F0',
      navy: '#0B2545', navy2: '#133C6D', accent: '#1D63DC',
      text1: '#0F172A', text2: '#475569', muted: '#64748B',
      amber: '#D97706', amberBg: '#FFFBEB',
      row60: 'rgba(16,185,129,0.11)', row65: 'rgba(245,158,11,0.14)', row67: 'rgba(239,68,68,0.11)'
    };

    const FONT = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
    const W = 1240;
    const padX = 32;
    const CW = W - padX * 2;
    const gap = 18;

    const displayRows = model.rows.filter(r => r.age <= 67);
    const modeTitles = {
      balances: 'Balances',
      contributions: 'Contributions',
      income: 'Income & Seats',
      limits: 'IRS Limits'
    };
    const modeLabel = modeTitles[mode] || 'Balances';

    const rowH = 28;
    const hHeader = 96;
    const hTable = 54 + 32 + Math.max(1, displayRows.length) * rowH + 10;
    const hFooter = 42;
    const totalH = hHeader + gap + hTable + hFooter;

    const DPR = 2;
    canvas.width = W * DPR;
    canvas.height = totalH * DPR;

    const ctx = canvas.getContext('2d');
    ctx.scale(DPR, DPR);
    ctx.textBaseline = 'middle';

    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, totalH);

    // 1. Header Banner
    const hdrGrad = ctx.createLinearGradient(0, 0, W, hHeader);
    hdrGrad.addColorStop(0, pal.navy);
    hdrGrad.addColorStop(1, pal.navy2);
    ctx.fillStyle = hdrGrad;
    ctx.fillRect(0, 0, W, hHeader);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 20px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText('Airline Pilot Earnings & Retirement Model', padX, 30);

    const titleW = ctx.measureText('Airline Pilot Earnings & Retirement Model').width;
    rrPath(ctx, padX + titleW + 10, 19, 48, 22, 11);
    ctx.fillStyle = 'rgba(76,139,245,0.28)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(147,197,253,0.4)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#DBEAFE';
    ctx.font = `700 11px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('v27.2', padX + titleW + 34, 30);

    ctx.fillStyle = 'rgba(226,232,240,0.84)';
    ctx.font = `500 12px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(`Year-by-Year Schedule · ${modeLabel} (Through Age 67)`, padX, 50);

    const todayStr = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    ctx.fillStyle = 'rgba(226,232,240,0.88)';
    ctx.font = `600 12px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(`${modeLabel} Snapshot · ${todayStr}`, W - padX, 30);

    const sortedSeats = (inp.seatMilestones || []).slice().sort((a, b) => a.year - b.year);
    const seatPath = sortedSeats.length >= 2
      ? sortedSeats.map(s => fmtSeatLbl(s.seat, m.pct764)).join(' → ')
      : (sortedSeats[0] ? fmtSeatLbl(sortedSeats[0].seat, m.pct764) : 'Narrowbody FO');
    const summaryStr = [
      `Age ${m.startAge}`,
      `Current Bal: ${fmtCompactCard(model.currently.nw)}`,
      `${inp.hoursPerMonth || 75} hrs/mo`,
      `${m.bcSteppedTo18 ? '17%→18%' : fmtPctLabel(m.bcRate)} Co. 401(k)`,
      `${fmtPctLabel(m.nomReturnBase)} Return / ${fmtPctLabel(m.infl)} Infl / ${fmtPctLabel(m.swr)} SWR`,
      `Seats: ${seatPath}`
    ].join('  ·  ');

    ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
    ctx.fillRect(0, 66, W, 30);
    ctx.fillStyle = '#CBD5E1';
    ctx.font = `500 11.5px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(summaryStr, padX, 81);

    let y = hHeader + gap;

    // 2. Table Card
    rrPath(ctx, padX, y, CW, hTable, 12);
    ctx.fillStyle = pal.card;
    ctx.fill();
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 1;
    ctx.stroke();

    const balOv = inp.balanceOverrides || {};
    const contribOv = inp.contribOverrides || {};
    const seatOv = inp.seatOverrides || {};
    const hasAnyOv = (mode === 'balances' && Object.keys(balOv).length > 0)
      || (mode === 'contributions' && Object.keys(contribOv).length > 0)
      || (mode === 'income' && Object.keys(seatOv).length > 0);

    ctx.textAlign = 'left';
    ctx.fillStyle = pal.text1;
    ctx.font = `700 15px ${FONT}`;
    ctx.fillText(`Year-by-Year — ${modeLabel}`, padX + 18, y + 20);

    const ageSpan = displayRows.length
      ? `Ages ${displayRows[0].age}–${displayRows[displayRows.length - 1].age} (${displayRows[0].year}–${displayRows[displayRows.length - 1].year})`
      : 'No rows at or below Age 67';
    ctx.fillStyle = pal.muted;
    ctx.font = `500 12px ${FONT}`;
    ctx.fillText(
      `${ageSpan} · ${fmtPctLabel(m.realReturnBase)} Real Return${hasAnyOv ? ' · Amber highlights indicate manual overrides' : ''}`,
      padX + 18, y + 38
    );

    function buildSpreadCols(defs, xStart, xEnd) {
      const totW = defs.reduce((a, d) => a + (d.w || 1), 0);
      let cur = xStart;
      return defs.map(d => {
        const span = ((d.w || 1) / totW) * (xEnd - xStart);
        const hx = Math.round(cur + span / 2);
        cur += span;
        return Object.assign({}, d, { hx });
      });
    }

    const balDefs = [
      { label: 'AGE', w: 0.48 },
      { label: 'YEAR', w: 0.58 },
      { label: (m.hasHSA || m.hasRHA || m.hasHYSA || m.hasRealEstate) ? 'TOTAL NW' : 'TOTAL NET WORTH', w: 1.15, bold: true },
      { label: "TODAY'S $", w: 1.05 },
      { label: 'TRAD 401(K)', w: 1.05, ovKey: 'trad401k' },
      { label: 'ROTH 401(K)', w: 1.05, ovKey: 'roth401k' },
      { label: 'IRA', w: 0.95, ovKey: 'ira' },
      { label: 'BROKERAGE', w: 1.0, ovKey: 'brokerage' },
      { label: 'MBCBP', w: 0.95, ovKey: 'mbcbp' },
      ...(m.hasRHA ? [{ label: 'HRA/RHA', w: 0.95, ovKey: 'rha' }] : []),
      ...(m.hasHSA ? [{ label: 'HSA', w: 0.9, ovKey: 'hsa' }] : []),
      ...(m.hasHYSA ? [{ label: (m.hasHSA || m.hasRHA || m.hasRealEstate) ? 'HYSA' : 'HYSA / CASH', w: 0.95, ovKey: 'hysa' }] : []),
      ...(m.hasRealEstate ? [{ label: (m.hasHSA || m.hasRHA || m.hasHYSA) ? 'REAL EST.' : 'REAL ESTATE', w: 1.05 }] : []),
      { label: 'CUM. SAVED', w: 1.05 }
    ];
    const contribDefs = [
      { label: 'AGE', w: 0.48 },
      { label: 'YEAR', w: 0.58 },
      { label: (m.hasHSA || m.hasRHA || m.hasHYSA || m.spouse401kEnabled) ? 'CO. TRAD' : 'COMPANY TRAD', w: 1.02, ovKey: 'coTrad' },
      { label: (m.hasHSA || m.hasRHA || m.hasHYSA || m.spouse401kEnabled) ? 'CO. ROTH' : 'COMPANY ROTH', w: 1.02, ovKey: 'coRoth' },
      { label: (m.hasHSA || m.hasRHA || m.hasHYSA || m.spouse401kEnabled) ? 'EMP 401(K)' : 'EMPLOYEE 401(K)', w: 1.02, ovKey: 'emp401k' },
      ...(m.spouse401kEnabled ? [{ label: (m.hasHSA || m.hasRHA || m.hasHYSA) ? 'SPOUSE' : 'SPOUSE 401(K)', w: 0.95, ovKey: 'spouse401k' }] : []),
      { label: 'IRA', w: 0.85, ovKey: 'ira' },
      { label: 'BROKERAGE', w: 1.0, ovKey: 'brokerage' },
      { label: (m.hasHSA || m.hasRHA || m.hasHYSA || m.spouse401kEnabled) ? 'MBCBP' : 'MBCBP SPILL', w: 0.95, ovKey: 'mbcbp' },
      ...(m.hasRHA ? [{ label: 'HRA/RHA', w: 0.95, ovKey: 'rha' }] : []),
      ...(m.hasHSA ? [{ label: 'HSA', w: 0.85, ovKey: 'hsa' }] : []),
      ...(m.hasHYSA ? [{ label: (m.hasHSA || m.hasRHA || m.spouse401kEnabled) ? 'HYSA' : 'HYSA / CASH', w: 0.95, ovKey: 'hysa' }] : []),
      { label: 'TOTAL SAVED', w: 1.08, bold: true },
      { label: 'EMP %', w: 0.72 }
    ];

    const colSpecs = {
      balances: buildSpreadCols(balDefs, padX + 8, padX + CW - 8),
      contributions: buildSpreadCols(contribDefs, padX + 8, padX + CW - 8),
      income: (m.hasInvestmentProperty && m.hasPensions) ? [
        { label: 'AGE', hx: 52 },
        { label: 'YEAR', hx: 96 },
        { label: 'LONGEV.', hx: 152 },
        { label: 'POSITION', hx: 248, ovSeat: true },
        { label: 'RATE', hx: 356 },
        { label: 'MONTHLY', hx: 454 },
        { label: 'ANNUAL PAY', hx: 576, bold: true },
        { label: "TODAY'S $", hx: 702 },
        { label: 'RENTAL CF', hx: 830 },
        { label: 'PENSION/YR', hx: 956 },
        { label: 'CUM. EARN', hx: 1110 }
      ] : (m.hasInvestmentProperty ? [
        { label: 'AGE', hx: 54 },
        { label: 'YEAR', hx: 100 },
        { label: 'LONGEVITY', hx: 162 },
        { label: 'POSITION', hx: 268, ovSeat: true },
        { label: 'PAY RATE', hx: 386 },
        { label: 'MONTHLY PAY', hx: 498 },
        { label: 'ANNUAL PAY', hx: 636, bold: true },
        { label: "TODAY'S $", hx: 778 },
        { label: 'RENTAL CF/YR', hx: 924 },
        { label: 'CUM. EARNINGS', hx: 1094 }
      ] : (m.hasPensions ? [
        { label: 'AGE', hx: 54 },
        { label: 'YEAR', hx: 100 },
        { label: 'LONGEVITY', hx: 162 },
        { label: 'POSITION', hx: 268, ovSeat: true },
        { label: 'PAY RATE', hx: 386 },
        { label: 'MONTHLY PAY', hx: 498 },
        { label: 'ANNUAL PAY', hx: 636, bold: true },
        { label: "TODAY'S $", hx: 778 },
        { label: 'PENSION/YR', hx: 924 },
        { label: 'CUM. EARNINGS', hx: 1094 }
      ] : [
        { label: 'AGE', hx: 58 },
        { label: 'YEAR', hx: 108 },
        { label: 'LONGEVITY', hx: 174 },
        { label: 'POSITION', hx: 290, ovSeat: true },
        { label: 'PAY RATE', hx: 420 },
        { label: 'MONTHLY PAY', hx: 544 },
        { label: 'ANNUAL PAY (W/ PS)', hx: 706, bold: true },
        { label: "ANNUAL (TODAY'S $)", hx: 896 },
        { label: 'CUM. EARNINGS', hx: 1104 }
      ])),
      limits: m.hasHSA ? buildSpreadCols([
        { label: 'AGE', w: 0.48 },
        { label: 'YEAR', w: 0.58 },
        { label: 'IRA LIMIT', w: 0.9 },
        { label: 'HSA LIMIT', w: 0.9 },
        { label: '415(C)', w: 0.95 },
        { label: '402(G)', w: 0.95 },
        { label: '50+ CU', w: 0.9 },
        { label: '60–63 EXTRA', w: 0.95 },
        { label: 'IRA 50+', w: 0.85 },
        { label: '401(A)(17)', w: 1.05 },
        { label: 'CO. ROTH CAP', w: 1.1 }
      ], padX + 8, padX + CW - 8) : [
        { label: 'AGE', hx: 58 },
        { label: 'YEAR', hx: 108 },
        { label: 'IRA LIMIT', hx: 188 },
        { label: '415(C)', hx: 300 },
        { label: '402(G)', hx: 414 },
        { label: '50+ CU', hx: 530 },
        { label: '60–63 EXTRA', hx: 654 },
        { label: 'IRA 50+', hx: 780 },
        { label: '401(A)(17)', hx: 922 },
        { label: 'CO. ROTH CAP', hx: 1102 }
      ]
    };
    const cols = colSpecs[mode] || colSpecs.balances;

    let ty = y + 54;
    ctx.fillStyle = pal.subtle;
    ctx.fillRect(padX + 1, ty, CW - 2, 32);
    ctx.strokeStyle = pal.border;
    ctx.beginPath();
    ctx.moveTo(padX, ty); ctx.lineTo(padX + CW, ty);
    ctx.moveTo(padX, ty + 32); ctx.lineTo(padX + CW, ty + 32);
    ctx.stroke();

    ctx.fillStyle = pal.muted;
    ctx.font = `700 10.5px ${FONT}`;
    ctx.textAlign = 'center';
    cols.forEach(c => { ctx.fillText(c.label, c.hx, ty + 16); });
    ty += 32;

    if (!displayRows.length) {
      ctx.fillStyle = pal.muted;
      ctx.font = `500 12.5px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('Current age is already above Age 67.', padX + CW / 2, ty + rowH / 2);
    } else {
      displayRows.forEach((r, rIdx) => {
        const rbg = r.age === 60 ? pal.row60 : (r.age === 65 ? pal.row65 : (r.age === 67 ? pal.row67 : null));
        if (rbg) {
          ctx.fillStyle = rbg;
          ctx.fillRect(padX + 1, ty, CW - 2, rowH);
        }
        if (rIdx > 0) {
          ctx.strokeStyle = pal.border;
          ctx.beginPath();
          ctx.moveTo(padX + 1, ty); ctx.lineTo(padX + CW - 1, ty);
          ctx.stroke();
        }

        const yrKey = String(r.year);
        let vals;
        if (mode === 'balances') {
          vals = [
            String(r.age), String(r.year),
            fmtDollarDash(r.bal.totalNW), fmtDollarDash(r.bal.realNW),
            fmtDollarDash(r.bal.trad401k), fmtDollarDash(r.bal.roth401k),
            fmtDollarDash(r.bal.ira),
            fmtDollarDash(r.bal.brokerage),
            fmtDollarDash(r.bal.mbcbp),
            ...(m.hasRHA ? [fmtDollarDash(r.bal.rha || 0)] : []),
            ...(m.hasHSA ? [fmtDollarDash(r.bal.hsa || 0)] : []),
            ...(m.hasHYSA ? [fmtDollarDash(r.bal.hysa || 0)] : []),
            ...(m.hasRealEstate ? [fmtDollarDash(r.bal.realEstate || 0)] : []),
            fmtDollarDash(r.bal.cumSaved)
          ];
        } else if (mode === 'contributions') {
          vals = [
            String(r.age), String(r.year),
            fmtDollarDash(r.contrib.coTrad), fmtDollarDash(r.contrib.coRoth),
            fmtDollarDash(r.contrib.emp401k),
            ...(m.spouse401kEnabled ? [fmtDollarDash(r.contrib.spouse401k || 0)] : []),
            fmtDollarDash(r.contrib.ira),
            fmtDollarDash(r.contrib.brokerage),
            fmtDollarDash(r.contrib.mbcbp),
            ...(m.hasRHA ? [fmtDollarDash(r.contrib.rha || 0)] : []),
            ...(m.hasHSA ? [fmtDollarDash(r.contrib.hsa || 0)] : []),
            ...(m.hasHYSA ? [fmtDollarDash(r.contrib.hysa || 0)] : []),
            fmtDollarDash(r.contrib.total), `${(r.contrib.empPct * 100).toFixed(1)}%`
          ];
        } else if (mode === 'income') {
          vals = [
            String(r.age), String(r.year), `Yr ${r.longevity}`, r.seat,
            `$${r.payRate.toFixed(2)}`, fmtDollarDash(r.monthlyPay),
            fmtDollarDash(r.annualPay), fmtDollarDash(r.annualPayReal),
            ...(m.hasInvestmentProperty ? [fmtDollarDash(r.re ? r.re.cashFlowAnnual : 0)] : []),
            ...(m.hasPensions ? [fmtDollarDash(r.pension ? r.pension.annual : 0)] : []),
            fmtDollarDash(r.cumEarnings)
          ];
        } else {
          const rothCapTxt = m.coRothMode === 'never'
            ? 'Never ($0)'
            : (m.coRothMode === 'always' || r.limits.rothCap >= 5e8 ? 'Always (All)' : fmtDollarDash(r.limits.rothCap));
          vals = [
            String(r.age), String(r.year),
            fmtDollarDash(r.limits.ira),
            ...(m.hasHSA ? [fmtDollarDash(r.limits.hsa || 0)] : []),
            fmtDollarDash(r.limits.c415),
            fmtDollarDash(r.limits.c402g), fmtDollarDash(r.limits.c50),
            fmtDollarDash(r.limits.c6063), fmtDollarDash(r.limits.ira50),
            fmtDollarDash(r.limits.c401a17), rothCapTxt
          ];
        }

        const isAgeBold = r.age === 65;
        cols.forEach((c, ci) => {
          const isBalCellOv = mode === 'balances' && r.idx > 0 && c.ovKey && balOv[yrKey] && balOv[yrKey][c.ovKey] !== undefined && balOv[yrKey][c.ovKey] !== '';
          const isContribCellOv = mode === 'contributions' && c.ovKey && contribOv[yrKey] && contribOv[yrKey][c.ovKey] !== undefined && contribOv[yrKey][c.ovKey] !== '';
          const isSeatCellOv = mode === 'income' && c.ovSeat && !!seatOv[yrKey];
          const isOv = isBalCellOv || isContribCellOv || isSeatCellOv;

          ctx.font = `${(c.bold || isAgeBold || isOv) ? '700' : '500'} 12px ${FONT}`;
          if (isOv) {
            const tw = ctx.measureText(vals[ci]).width + 10;
            const bx = c.hx - tw / 2;
            rrPath(ctx, bx, ty + 4, tw, rowH - 8, 5);
            ctx.fillStyle = pal.amberBg;
            ctx.fill();
            ctx.fillStyle = pal.amber;
          } else {
            ctx.fillStyle = pal.text1;
          }
          ctx.textAlign = 'center';
          ctx.fillText(vals[ci], c.hx, ty + rowH / 2);
        });

        ty += rowH;
      });
    }

    y += hTable;

    // 3. Footer
    ctx.fillStyle = pal.muted;
    ctx.font = `500 11px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText('Airline Pilot Earnings & Retirement Model v27.2 · 100% Private · Generated Locally', padX, y + 22);
    ctx.textAlign = 'right';
    ctx.fillText('For planning & illustration only — not financial advice', W - padX, y + 22);

    return { width: W, height: totalH };
  }

  function exportLedgerPNG(model, opts, onDone) {
    if (typeof document === 'undefined' || !model) return;
    const canvas = document.createElement('canvas');
    const info = renderLedgerCanvas(canvas, model, opts);
    if (!info) return;
    const mode = (opts && opts.ledgerMode) || 'balances';
    const slugMap = { balances: 'Balances', contributions: 'Contributions', income: 'Income_Seats', limits: 'IRS_Limits' };
    downloadCanvasPNG(canvas, `Airline_Pilot_Earnings_Retirement_YearByYear_${slugMap[mode] || 'Balances'}`, onDone);
  }

  /* ---- Interactive SVG Stress Test Chart (Stressed vs. Linear Base + 1928-2025 Percentile Band) ---- */
  function renderStressChart(svgEl, tooltipEl, suite, opts) {
    if (!svgEl || !suite || !suite.selected || !suite.selected.sim) return;
    const showBand = !opts || opts.showBand !== false;
    const sim = suite.selected.sim;
    const baseModel = suite.baseModel;
    const backtest = suite.backtest;
    const targetAge = suite.targetAge || 65;

    const maxPlotAge = Math.min(67, Math.max(targetAge, baseModel.meta.startAge + 2));
    const simRows = sim.rows.filter(r => r.age <= maxPlotAge);
    if (simRows.length < 2) return;

    const envByAge = {};
    if (backtest && backtest.envelope) {
      for (const e of backtest.envelope) envByAge[e.age] = e;
    }

    const data = simRows.map(r => {
      const baseRow = baseModel.byAge[r.age];
      const env = envByAge[r.age] || null;
      return {
        age: r.age,
        year: r.year,
        histYear: r.histYear,
        inShock: r.inShock,
        shockFlags: r.shockFlags,
        mktRet: r.mktRet,
        cpi: r.cpi,
        contribMbc: r.contribMbc || 0,
        stressReal: r.bal.realNW,
        baseReal: baseRow ? baseRow.bal.realNW : r.bal.realNW,
        p10: env ? env.p10 : null,
        p50: env ? env.p50 : null,
        p90: env ? env.p90 : null
      };
    });

    const measuredW = (svgEl.clientWidth && svgEl.clientWidth > 100)
      ? svgEl.clientWidth
      : (svgEl.parentElement && svgEl.parentElement.clientWidth > 136 ? svgEl.parentElement.clientWidth - 36 : 820);
    const W = Math.max(520, Math.round(measuredW));
    const H = 310;
    const pad = { top: 20, right: 24, bottom: 34, left: 66 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const maxYRaw = Math.max(
      100000,
      ...data.map(d => Math.max(d.stressReal, d.baseReal, showBand && d.p90 ? d.p90 : 0))
    );
    const mag = Math.pow(10, Math.floor(Math.log10(maxYRaw)));
    const maxY = Math.ceil((maxYRaw * 1.06) / (mag / 2)) * (mag / 2);

    const xAt = idx => pad.left + (data.length > 1 ? (idx / (data.length - 1)) * plotW : 0);
    const yAt = val => pad.top + plotH - (Math.max(0, val) / maxY) * plotH;

    const parts = [];

    // Gridlines & Y labels
    for (let t = 0; t <= 5; t++) {
      const val = (maxY / 5) * t;
      const y = yAt(val);
      parts.push(`<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-width="1" />`);
      parts.push(`<text x="${pad.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--text-muted)" font-size="11" font-weight="600">${fmtCompact(val)}</text>`);
    }

    // Shaded Shock Window band (if bounded crisis window, not full 50-yr cohort)
    if (suite.activeId !== 'custom_cohort') {
      const sIdx0 = data.findIndex(d => d.inShock);
      let sIdx1 = -1;
      for (let k = data.length - 1; k >= 0; k--) {
        if (data[k].inShock) { sIdx1 = k; break; }
      }
      if (sIdx0 >= 0 && sIdx1 >= sIdx0) {
        const sx0 = xAt(sIdx0);
        const sx1 = Math.min(W - pad.right, xAt(Math.min(data.length - 1, sIdx1 + 1)));
        const sw = Math.max(8, sx1 - sx0);
        parts.push(`<rect x="${sx0.toFixed(1)}" y="${pad.top}" width="${sw.toFixed(1)}" height="${plotH}" fill="#EF4444" fill-opacity="0.09" />`);
        parts.push(`<line x1="${sx0.toFixed(1)}" y1="${pad.top}" x2="${sx0.toFixed(1)}" y2="${pad.top + plotH}" stroke="#EF4444" stroke-opacity="0.35" stroke-dasharray="3 3" stroke-width="1" />`);
        const lblX = Math.min(W - pad.right - 36, Math.max(pad.left + 36, sx0 + sw / 2));
        parts.push(`<text x="${lblX.toFixed(1)}" y="${pad.top + 11}" text-anchor="middle" fill="#EF4444" font-size="10" font-weight="700">Shock Window</text>`);
      }
    }

    // X ticks (ages)
    data.forEach((d, idx) => {
      if (idx === 0 || idx === data.length - 1 || d.age % 5 === 0) {
        parts.push(`<text x="${xAt(idx).toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="var(--text-muted)" font-size="11" font-weight="600">${d.age}</text>`);
      }
    });

    // Target age vertical marker
    const tIdx = data.findIndex(d => d.age === targetAge);
    if (tIdx > 0) {
      const tx = xAt(tIdx);
      parts.push(`<line x1="${tx.toFixed(1)}" y1="${pad.top}" x2="${tx.toFixed(1)}" y2="${pad.top + plotH}" stroke="#10B981" stroke-opacity="0.5" stroke-dasharray="3 3" stroke-width="1.3" />`);
      parts.push(`<text x="${tx.toFixed(1)}" y="${pad.top + plotH - 6}" text-anchor="end" dx="-5" fill="#10B981" font-size="10" font-weight="700">Target Age ${targetAge}</text>`);
    }

    // Optional 10th-90th Historical Cohort Percentile Band + 50th Median
    const envData = data.map((d, i) => ({ i, p10: d.p10, p50: d.p50, p90: d.p90 })).filter(x => x.p10 !== null && x.p90 !== null);
    if (showBand && envData.length >= 2) {
      const topPts = envData.map(e => `${xAt(e.i).toFixed(1)},${yAt(e.p90).toFixed(1)}`);
      const botPts = envData.map(e => `${xAt(e.i).toFixed(1)},${yAt(e.p10).toFixed(1)}`).reverse();
      parts.push(`<polygon points="${topPts.concat(botPts).join(' ')}" fill="var(--accent)" fill-opacity="0.10" />`);
      const medPath = envData.map((e, k) => `${k === 0 ? 'M' : 'L'}${xAt(e.i).toFixed(1)},${yAt(e.p50).toFixed(1)}`).join(' ');
      parts.push(`<path d="${medPath}" fill="none" stroke="var(--accent)" stroke-opacity="0.6" stroke-width="1.6" stroke-dasharray="2 3" />`);
    }

    // Linear Base Plan dashed curve
    const basePath = data.map((d, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(d.baseReal).toFixed(1)}`).join(' ');
    parts.push(`<path d="${basePath}" fill="none" stroke="var(--text-secondary)" stroke-width="2" stroke-dasharray="6 4" />`);

    // Selected Stress Scenario solid bold curve
    const stressCol = suite.selected.diffPct < -0.05 ? '#EF4444' : (suite.selected.diffPct > 0.05 ? '#10B981' : '#F59E0B');
    const stressPath = data.map((d, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(d.stressReal).toFixed(1)}`).join(' ');
    parts.push(`<path d="${stressPath}" fill="none" stroke="${stressCol}" stroke-width="2.6" />`);

    // Interactive crosshair + dots + exact plot-box hit area
    parts.push(`<line id="stress-crosshair" x1="0" y1="${pad.top}" x2="0" y2="${pad.top + plotH}" stroke="var(--text-primary)" stroke-opacity="0.4" stroke-width="1.2" visibility="hidden" />`);
    parts.push(`<circle id="stress-dot-base" cx="0" cy="0" r="3.8" fill="var(--text-secondary)" stroke="#FFFFFF" stroke-width="1.6" visibility="hidden" />`);
    parts.push(`<circle id="stress-dot-main" cx="0" cy="0" r="4.8" fill="${stressCol}" stroke="#FFFFFF" stroke-width="2" visibility="hidden" />`);
    parts.push(`<rect id="stress-plot-box" x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="transparent" pointer-events="none" />`);
    parts.push(`<rect id="stress-hit" x="${pad.left - 14}" y="${pad.top - 8}" width="${plotW + 28}" height="${plotH + 16}" fill="transparent" style="cursor:crosshair" />`);

    svgEl.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svgEl.innerHTML = parts.join('');

    const hit = svgEl.querySelector('#stress-hit');
    const plotBox = svgEl.querySelector('#stress-plot-box');
    const crosshair = svgEl.querySelector('#stress-crosshair');
    const dotMain = svgEl.querySelector('#stress-dot-main');
    const dotBase = svgEl.querySelector('#stress-dot-base');

    function handleMove(clientX) {
      const plotRect = (plotBox && typeof plotBox.getBoundingClientRect === 'function')
        ? plotBox.getBoundingClientRect()
        : svgEl.getBoundingClientRect();
      if (!plotRect || plotRect.width <= 0) return;

      const frac = Math.min(1, Math.max(0, (clientX - plotRect.left) / plotRect.width));
      const idx = Math.round(frac * (data.length - 1));
      const d = data[Math.min(data.length - 1, Math.max(0, idx))];
      const cx = xAt(idx);

      crosshair.setAttribute('x1', cx.toFixed(1));
      crosshair.setAttribute('x2', cx.toFixed(1));
      crosshair.setAttribute('visibility', 'visible');
      dotMain.setAttribute('cx', cx.toFixed(1));
      dotMain.setAttribute('cy', yAt(d.stressReal).toFixed(1));
      dotMain.setAttribute('visibility', 'visible');
      dotBase.setAttribute('cx', cx.toFixed(1));
      dotBase.setAttribute('cy', yAt(d.baseReal).toFixed(1));
      dotBase.setAttribute('visibility', 'visible');

      const diff = d.stressReal - d.baseReal;
      const diffPct = d.baseReal > 0 ? (diff / d.baseReal) * 100 : 0;
      const sign = diff >= 0 ? '+' : '-';
      const diffCol = diff >= 0 ? '#6EE7B7' : '#FCA5A5';
      const histTag = d.histYear ? `Replaying ${d.histYear}` : 'Base Assumptions';
      const shockTag = d.shockFlags && d.shockFlags.furlough ? ' · FURLOUGH'
        : (d.shockFlags && d.shockFlags.stagnate ? ' · PAY FREEZE'
        : (d.shockFlags && d.shockFlags.bankruptcy ? ` · BANKRUPTCY (-${Math.round((d.shockFlags.bankruptcyCutPct || 0.35) * 100)}%)`
        : (d.shockFlags && d.shockFlags.medicalLtd ? ' · LOSS OF MEDICAL (LTD)'
        : (d.shockFlags && d.shockFlags.medicalRetired ? ' · RETIRED (AGE 65+)' : ''))));
      const retCol = d.mktRet < 0 ? '#FCA5A5' : '#6EE7B7';

      let ltdHtml = '';
      if (d.shockFlags && d.shockFlags.medicalLtd && d.contribMbc > 0) {
        ltdHtml = `
          <div class="tt-row" style="color:#93C5FD">
            <span>LTD MBCBP Credit (2× DC)</span><span class="tnum">${fmtDollar(d.contribMbc)}</span>
          </div>`;
      }

      let envHtml = '';
      if (showBand && d.p10 !== null && d.p90 !== null) {
        envHtml = `
          <div class="tt-row" style="color:#93C5FD;margin-top:4px">
            <span>Hist. Median (50th)</span><span class="tnum">${fmtDollar(d.p50)}</span>
          </div>
          <div class="tt-row" style="color:#CBD5E1">
            <span>Hist. 10th–90th</span><span class="tnum">${fmtCompact(d.p10)} – ${fmtCompact(d.p90)}</span>
          </div>`;
      }

      tooltipEl.innerHTML = `
        <div class="tt-head">
          <span>Age ${d.age} (${d.year})</span>
          <span style="color:${d.histYear ? '#FCD34D' : '#93C5FD'}">${histTag}${shockTag}</span>
        </div>
        <div class="tt-row">
          <span>Market Return / CPI</span>
          <span class="tnum"><strong style="color:${retCol}">${d.mktRet >= 0 ? '+' : ''}${(d.mktRet * 100).toFixed(1)}%</strong> / ${(d.cpi * 100).toFixed(1)}%</span>
        </div>
        ${ltdHtml}
        <div class="tt-row">
          <span>Stressed (Today's $)</span>
          <span class="tnum"><strong>${fmtDollar(d.stressReal)}</strong></span>
        </div>
        <div class="tt-row">
          <span>Linear Base Plan</span>
          <span class="tnum">${fmtDollar(d.baseReal)}</span>
        </div>
        <div class="tt-row" style="color:${diffCol}">
          <span>vs. Base Plan</span>
          <span class="tnum">${sign}${fmtDollar(Math.abs(diff))} (${diff >= 0 ? '+' : ''}${diffPct.toFixed(1)}%)</span>
        </div>
        ${envHtml}`;

      const wrapRect = svgEl.parentElement.getBoundingClientRect();
      const idxFrac = data.length > 1 ? idx / (data.length - 1) : 0;
      const px = (plotRect.left - wrapRect.left) + idxFrac * plotRect.width;
      const ttW = tooltipEl.offsetWidth || 245;
      const leftPos = (px + ttW + 20 > wrapRect.width) ? Math.max(8, px - ttW - 14) : px + 14;
      tooltipEl.style.left = leftPos + 'px';
      tooltipEl.style.top = '42px';
      tooltipEl.classList.add('visible');
    }

    function handleLeave() {
      crosshair.setAttribute('visibility', 'hidden');
      dotMain.setAttribute('visibility', 'hidden');
      dotBase.setAttribute('visibility', 'hidden');
      tooltipEl.classList.remove('visible');
    }

    hit.addEventListener('mousemove', e => handleMove(e.clientX));
    hit.addEventListener('mouseleave', handleLeave);
    hit.addEventListener('touchmove', e => {
      if (e.touches && e.touches[0]) handleMove(e.touches[0].clientX);
    }, { passive: true });
    hit.addEventListener('touchend', handleLeave);
  }

  /* ---- High-DPI (2x Retina) Stress Test PNG Screenshot Renderer ---- */
  function renderStressCanvas(canvas, suite, opts) {
    if (!canvas || !suite || !suite.selected || !suite.selected.sim) return null;
    const isDark = !!(opts && opts.isDark);
    const showBand = !opts || opts.showBand !== false;
    const inp = (opts && opts.inputs) || {};
    const m = suite.baseModel.meta;
    const sel = suite.selected;
    const sim = sel.sim;
    const bt = suite.backtest;

    const pal = isDark ? {
      bg: '#081221', card: '#0F1E34', subtle: '#142742', border: '#1E3454',
      navy: '#071426', navy2: '#0F2747', accent: '#4C8BF5',
      text1: '#F1F5F9', text2: '#B8C7DC', muted: '#8298B8',
      emerald: '#34D399', emeraldBg: 'rgba(16,185,129,0.16)',
      amber: '#FBBF24', amberBg: 'rgba(245,158,11,0.16)',
      rose: '#F87171', roseBg: 'rgba(239,68,68,0.16)',
      rowHi: 'rgba(76,139,245,0.15)'
    } : {
      bg: '#F3F6FA', card: '#FFFFFF', subtle: '#F8FAFC', border: '#E2E8F0',
      navy: '#0B2545', navy2: '#133C6D', accent: '#1D63DC',
      text1: '#0F172A', text2: '#475569', muted: '#64748B',
      emerald: '#059669', emeraldBg: '#ECFDF5',
      amber: '#D97706', amberBg: '#FFFBEB',
      rose: '#DC2626', roseBg: '#FEF2F2',
      rowHi: 'rgba(29,99,220,0.08)'
    };

    const FONT = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
    const W = 1240;
    const padX = 32;
    const CW = W - padX * 2;
    const gap = 18;

    const hHeader = 96;
    const hKpi = 104;
    const hChart = 376;
    const hBandCard = 114;
    const hTable = 56 + 32 + (1 + suite.comparisons.length) * 34 + 10;
    const hFooter = 42;
    const totalH = hHeader + gap + hKpi + gap + hChart + gap + hBandCard + gap + hTable + hFooter;

    const DPR = 2;
    canvas.width = W * DPR;
    canvas.height = totalH * DPR;
    const ctx = canvas.getContext('2d');
    ctx.scale(DPR, DPR);
    ctx.textBaseline = 'middle';

    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, totalH);

    // 1. Header Banner
    const hdrGrad = ctx.createLinearGradient(0, 0, W, hHeader);
    hdrGrad.addColorStop(0, pal.navy);
    hdrGrad.addColorStop(1, pal.navy2);
    ctx.fillStyle = hdrGrad;
    ctx.fillRect(0, 0, W, hHeader);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 20px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText('Airline Pilot Earnings & Retirement Model', padX, 30);

    const titleW = ctx.measureText('Airline Pilot Earnings & Retirement Model').width;
    rrPath(ctx, padX + titleW + 10, 19, 48, 22, 11);
    ctx.fillStyle = 'rgba(76,139,245,0.28)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(147,197,253,0.4)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#DBEAFE';
    ctx.font = `700 11px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('v27.2', padX + titleW + 34, 30);

    ctx.fillStyle = 'rgba(226,232,240,0.84)';
    ctx.font = `500 12px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(`Historical Market & Career Stress Test · 1928–2025 US S&P 500, 10-Yr Bonds & CPI`, padX, 50);

    const todayStr = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    ctx.fillStyle = 'rgba(226,232,240,0.88)';
    ctx.font = `600 12px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(`Stress Test Snapshot · ${todayStr}`, W - padX, 30);

    const isLinearOnly = suite.activeId === 'linear_only';
    const allocLbl = isLinearOnly
      ? 'Steady Base Plan Returns'
      : `${Math.round(suite.equityWeight * 100)}/${Math.round((1 - suite.equityWeight) * 100)} Stocks/Bonds`;
    const isMedShock = suite.aviationShock === 'medical' || suite.aviationShock === 'medical60';
    const timingLbl = suite.activeId === 'custom_cohort'
      ? `Full Replay from ${suite.customStartYear}`
      : (isLinearOnly && isMedShock
        ? (suite.medEndAge ? `Ages ${suite.medStartAge}–${suite.medEndAge - 1}` : `Age ${suite.medStartAge}–65`)
        : (isLinearOnly && suite.aviationShock === 'bankruptcy'
          ? `Starts ${suite.bankruptcyYear || (m.startYear + 5)}`
          : (isLinearOnly && suite.shockCustomAge
            ? `Starts Age ${suite.shockCustomAge}`
            : (suite.timing === 'start' ? 'At Career Start' : (suite.timing === 'mid' ? 'Mid-Career' : `Before Age ${suite.targetAge}`)))));
    const avLabel = suite.aviationShock === 'furlough2'
      ? `${suite.furloughYears || 2}-Yr Furlough${suite.shockCustomAge ? ` (Age ${suite.shockCustomAge})` : ''}`
      : (suite.aviationShock === 'stagnate5'
        ? `${suite.stagnateYears || 5}-Yr Stagnation${suite.shockCustomAge ? ` (Age ${suite.shockCustomAge})` : ''}`
        : (suite.aviationShock === 'bankruptcy'
          ? `-${Math.round((suite.bankruptcyCutPct || 0.35) * 100)}% Bankruptcy (${suite.bankruptcyYear || (m.startYear + 5)})${suite.bankruptcyFreezeYrs > 0 ? ` + ${suite.bankruptcyFreezeYrs}-Yr Freeze` : ''}, ${fmtPctLabel(suite.bankruptcyEmpPct || 0)} Emp`
          : (isMedShock
            ? (suite.medEndAge ? `Loss of Medical (Age ${suite.medStartAge}–${suite.medEndAge})` : `Loss of Medical (Age ${suite.medStartAge}–65)`)
            : 'Market Only')));
    const summaryStr = [
      `Scenario: ${sel.label}`,
      `Timing: ${timingLbl}`,
      `Mix: ${allocLbl}`,
      `Career Shock: ${avLabel}`,
      `Target: Age ${suite.targetAge}`,
      `Base Plan: ${fmtPctLabel(m.nomReturnBase)} Nom / ${fmtPctLabel(m.infl)} Infl / ${fmtPctLabel(m.swr)} SWR`
    ].join('  ·  ');

    ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
    ctx.fillRect(0, 66, W, 30);
    ctx.fillStyle = '#CBD5E1';
    ctx.font = `500 11.5px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(summaryStr, padX, 81);

    let y = hHeader + gap;
    function drawCardShell(x, cy, w, h) {
      rrPath(ctx, x, cy, w, h, 12);
      ctx.fillStyle = pal.card;
      ctx.fill();
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // 2. Four Hero KPI Cards
    const stAt = sim.atTarget;
    const baseAt = suite.baseAtTarget;
    const diffPct = sel.diffPct * 100;
    const kpis = [
      {
        accent: sel.diffPct < -0.05 ? '#EF4444' : '#10B981',
        label: `STRESSED AGE ${suite.targetAge} NW (TODAY'S $)`,
        val: stAt ? fmtCompactCard(stAt.realNW) : '—',
        sub: baseAt ? `vs. Base ${fmtCompactCard(baseAt.realNW)} (${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(1)}%)` : ''
      },
      {
        accent: pal.accent,
        label: `STRESSED MONTHLY SPEND (TODAY'S $)`,
        val: stAt ? `${fmtDollarDash(stAt.realMo)}/mo` : '—',
        sub: baseAt ? `Base Plan: ${fmtDollarDash(baseAt.realMo)}/mo at ${fmtPctLabel(m.swr)} SWR` : ''
      },
      {
        accent: '#F59E0B',
        label: 'PEAK-TO-TROUGH REAL DRAWDOWN',
        val: `${(sim.maxRealDrawdown * 100).toFixed(1)}%`,
        sub: sim.worstYearHist ? `Worst Mkt Yr: ${(sim.worstYearRet * 100).toFixed(1)}% (${sim.worstYearHist})` : `Worst Yr: ${(sim.worstYearRet * 100).toFixed(1)}%`
      },
      {
        accent: pal.navy2,
        label: `HISTORICAL MEDIAN (${bt.cohortCount} COHORTS)`,
        val: bt.cohortCount ? fmtCompactCard(bt.p50RealNW) : '—',
        sub: bt.cohortCount ? `${fmtDollarDash(bt.p50RealMo)}/mo · 10th: ${fmtCompactCard(bt.p10RealNW)}` : ''
      }
    ];

    const kpiGap = 14;
    const kpiW = (CW - kpiGap * 3) / 4;
    kpis.forEach((k, idx) => {
      const kx = padX + idx * (kpiW + kpiGap);
      ctx.save();
      drawCardShell(kx, y, kpiW, hKpi);
      rrPath(ctx, kx, y, kpiW, hKpi, 12);
      ctx.clip();
      ctx.fillStyle = k.accent;
      ctx.fillRect(kx, y, kpiW, 3.5);
      ctx.restore();

      ctx.textAlign = 'left';
      ctx.fillStyle = pal.muted;
      ctx.font = `700 10.5px ${FONT}`;
      ctx.fillText(k.label, kx + 16, y + 24);
      ctx.fillStyle = pal.text1;
      ctx.font = `800 25px ${FONT}`;
      ctx.fillText(k.val, kx + 16, y + 55);
      ctx.fillStyle = pal.text2;
      ctx.font = `500 12px ${FONT}`;
      ctx.fillText(k.sub, kx + 16, y + 83);
    });

    y += hKpi + gap;

    // 3. Stress Trajectory Chart Card
    drawCardShell(padX, y, CW, hChart);
    ctx.strokeStyle = pal.border;
    ctx.beginPath();
    ctx.moveTo(padX, y + 54);
    ctx.lineTo(padX + CW, y + 54);
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = pal.text1;
    ctx.font = `700 15px ${FONT}`;
    ctx.fillText(`Real Net Worth Stress Trajectory (Today's $) — ${sel.label}`, padX + 18, y + 21);
    ctx.fillStyle = pal.muted;
    ctx.font = `500 12px ${FONT}`;
    ctx.fillText(`Compares selected historical market/career stress vs. Linear Base Plan & ${bt.cohortCount} rolling 1928–2025 careers`, padX + 18, y + 40);

    const stressCol = sel.diffPct < -0.05 ? '#EF4444' : (sel.diffPct > 0.05 ? '#10B981' : '#F59E0B');
    let lx = padX + 18;
    const ly = y + 72;
    ctx.font = `600 11.5px ${FONT}`;
    [
      { lbl: sel.label, col: stressCol, dash: null },
      { lbl: 'Linear Base Plan', col: pal.text2, dash: [5, 3] },
      ...(showBand ? [
        { lbl: 'Historical Median (50th)', col: pal.accent, dash: [2, 3] },
        { lbl: '10th–90th Historical Band', col: pal.accent, box: true }
      ] : [])
    ].forEach(it => {
      if (it.box) {
        ctx.save();
        ctx.fillStyle = pal.accent;
        ctx.globalAlpha = 0.16;
        ctx.fillRect(lx, ly - 5.5, 14, 11);
        ctx.restore();
        ctx.fillStyle = pal.text2;
        ctx.fillText(it.lbl, lx + 19, ly);
        lx += 19 + ctx.measureText(it.lbl).width + 18;
      } else {
        ctx.save();
        ctx.strokeStyle = it.col;
        ctx.lineWidth = 2.2;
        if (it.dash) ctx.setLineDash(it.dash);
        ctx.beginPath();
        ctx.moveTo(lx, ly); ctx.lineTo(lx + 16, ly);
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = pal.text2;
        ctx.fillText(it.lbl, lx + 21, ly);
        lx += 21 + ctx.measureText(it.lbl).width + 18;
      }
    });

    const maxPlotAge = Math.min(67, Math.max(suite.targetAge, m.startAge + 2));
    const sRows = sim.rows.filter(r => r.age <= maxPlotAge);
    const envByAge = {};
    for (const e of (bt.envelope || [])) envByAge[e.age] = e;
    const cData = sRows.map(r => {
      const br = suite.baseModel.byAge[r.age];
      const ev = envByAge[r.age];
      return {
        age: r.age,
        inShock: r.inShock,
        stressReal: r.bal.realNW,
        baseReal: br ? br.bal.realNW : r.bal.realNW,
        p10: ev ? ev.p10 : null,
        p50: ev ? ev.p50 : null,
        p90: ev ? ev.p90 : null
      };
    });

    const maxYRaw = Math.max(100000, ...cData.map(d => Math.max(d.stressReal, d.baseReal, showBand && d.p90 ? d.p90 : 0)));
    const mag = Math.pow(10, Math.floor(Math.log10(maxYRaw)));
    const maxY = Math.ceil((maxYRaw * 1.06) / (mag / 2)) * (mag / 2);

    const plotL = padX + 74;
    const plotR = padX + CW - 26;
    const plotT = y + 96;
    const plotB = y + hChart - 32;
    const plotW = plotR - plotL;
    const plotH = plotB - plotT;
    const xAt = idx => plotL + (cData.length > 1 ? (idx / (cData.length - 1)) * plotW : 0);
    const yAt = val => plotT + plotH - (Math.max(0, val) / maxY) * plotH;

    for (let t = 0; t <= 5; t++) {
      const val = (maxY / 5) * t;
      const gy = yAt(val);
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(plotL, gy); ctx.lineTo(plotR, gy);
      ctx.stroke();
      ctx.fillStyle = pal.muted;
      ctx.font = `600 11px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(fmtCompact(val), plotL - 10, gy);
    }

    if (suite.activeId !== 'custom_cohort') {
      const sIdx0 = cData.findIndex(d => d.inShock);
      let sIdx1 = -1;
      for (let k = cData.length - 1; k >= 0; k--) if (cData[k].inShock) { sIdx1 = k; break; }
      if (sIdx0 >= 0 && sIdx1 >= sIdx0) {
        const sx0 = xAt(sIdx0);
        const sx1 = Math.min(plotR, xAt(Math.min(cData.length - 1, sIdx1 + 1)));
        ctx.save();
        ctx.fillStyle = '#EF4444';
        ctx.globalAlpha = 0.09;
        ctx.fillRect(sx0, plotT, Math.max(8, sx1 - sx0), plotH);
        ctx.restore();
      }
    }

    ctx.fillStyle = pal.muted;
    ctx.font = `600 11px ${FONT}`;
    ctx.textAlign = 'center';
    cData.forEach((d, idx) => {
      if (idx === 0 || idx === cData.length - 1 || d.age % 5 === 0) {
        ctx.fillText(String(d.age), xAt(idx), plotB + 16);
      }
    });

    const envPts = cData.map((d, i) => ({ i, p10: d.p10, p50: d.p50, p90: d.p90 })).filter(e => e.p10 !== null && e.p90 !== null);
    if (showBand && envPts.length >= 2) {
      ctx.save();
      ctx.beginPath();
      envPts.forEach((e, k) => { const px = xAt(e.i), py = yAt(e.p90); if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); });
      for (let k = envPts.length - 1; k >= 0; k--) ctx.lineTo(xAt(envPts[k].i), yAt(envPts[k].p10));
      ctx.closePath();
      ctx.fillStyle = pal.accent;
      ctx.globalAlpha = 0.10;
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = pal.accent;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      envPts.forEach((e, k) => { const px = xAt(e.i), py = yAt(e.p50); if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); });
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.strokeStyle = pal.text2;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    cData.forEach((d, i) => { const px = xAt(i), py = yAt(d.baseReal); if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); });
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = stressCol;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    cData.forEach((d, i) => { const px = xAt(i), py = yAt(d.stressReal); if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); });
    ctx.stroke();
    ctx.restore();

    y += hChart + gap;

    // 4. Rolling Historical Cohort Summary Strip
    drawCardShell(padX, y, CW, hBandCard);
    ctx.textAlign = 'left';
    ctx.fillStyle = pal.text1;
    ctx.font = `700 14.5px ${FONT}`;
    ctx.fillText(`Rolling Historical Career Backtest (${bt.cohortCount} Full Historical Careers, ${bt.minHistYear}–${bt.lastFullStart} Starts)`, padX + 18, y + 22);
    ctx.fillStyle = pal.muted;
    ctx.font = `500 12px ${FONT}`;
    ctx.fillText(`All values in Today's $ at Age ${suite.targetAge} · ${(bt.pctBeatBase * 100).toFixed(0)}% of historical cohorts matched or beat your Linear Base Plan`, padX + 18, y + 40);

    const bandCols = [
      { lbl: 'WORST HISTORICAL', val: bt.worst ? fmtCompactCard(bt.worst.realNW) : '—', sub: bt.worst ? `${bt.worst.startHistYear} start · ${fmtDollarDash(bt.worst.realMo)}/mo` : '', col: pal.rose },
      { lbl: '10TH PERCENTILE', val: fmtCompactCard(bt.p10RealNW), sub: `${fmtDollarDash(bt.p10RealMo)}/mo`, col: pal.amber },
      { lbl: 'MEDIAN (50TH)', val: fmtCompactCard(bt.p50RealNW), sub: `${fmtDollarDash(bt.p50RealMo)}/mo`, col: pal.accent },
      { lbl: '90TH PERCENTILE', val: fmtCompactCard(bt.p90RealNW), sub: `${fmtDollarDash(bt.p90RealMo)}/mo`, col: pal.emerald },
      { lbl: 'BEST HISTORICAL', val: bt.best ? fmtCompactCard(bt.best.realNW) : '—', sub: bt.best ? `${bt.best.startHistYear} start · ${fmtDollarDash(bt.best.realMo)}/mo` : '', col: pal.emerald }
    ];
    const bcW = (CW - 36) / bandCols.length;
    bandCols.forEach((bc, bi) => {
      const bx = padX + 18 + bi * bcW;
      ctx.textAlign = 'left';
      ctx.fillStyle = pal.muted;
      ctx.font = `700 10px ${FONT}`;
      ctx.fillText(bc.lbl, bx, y + 65);
      ctx.fillStyle = bc.col;
      ctx.font = `800 17px ${FONT}`;
      ctx.fillText(bc.val, bx, y + 84);
      ctx.fillStyle = pal.text2;
      ctx.font = `500 11px ${FONT}`;
      ctx.fillText(bc.sub, bx, y + 101);
    });

    y += hBandCard + gap;

    // 5. Scenario Comparison Table
    drawCardShell(padX, y, CW, hTable);
    ctx.textAlign = 'left';
    ctx.fillStyle = pal.text1;
    ctx.font = `700 15px ${FONT}`;
    ctx.fillText('Scenario Comparison Matrix (Today\'s $)', padX + 18, y + 21);
    ctx.fillStyle = pal.muted;
    ctx.font = `500 12px ${FONT}`;
    ctx.fillText(`All preset regimes tested with ${allocLbl}, ${timingLbl}, and ${avLabel}`, padX + 18, y + 40);

    const tCols = [
      { label: 'SCENARIO', hx: padX + 165 },
      { label: `AGE ${suite.targetAge} NW (TODAY'S $)`, hx: padX + 462 },
      { label: `MONTHLY SPEND`, hx: padX + 668 },
      { label: 'VS. BASE PLAN', hx: padX + 834 },
      { label: 'MAX REAL DROP', hx: padX + 986 },
      { label: 'WORST MKT YR', hx: padX + CW - 66 }
    ];

    let ty = y + 56;
    ctx.fillStyle = pal.subtle;
    ctx.fillRect(padX + 1, ty, CW - 2, 32);
    ctx.strokeStyle = pal.border;
    ctx.beginPath();
    ctx.moveTo(padX, ty); ctx.lineTo(padX + CW, ty);
    ctx.moveTo(padX, ty + 32); ctx.lineTo(padX + CW, ty + 32);
    ctx.stroke();
    ctx.fillStyle = pal.muted;
    ctx.font = `700 10.5px ${FONT}`;
    ctx.textAlign = 'center';
    tCols.forEach(c => { ctx.fillText(c.label, c.hx, ty + 16); });
    ty += 32;

    const tblRows = [
      {
        label: `Linear Base Plan (${fmtPctLabel(m.nomReturnBase)} Nom / ${fmtPctLabel(m.infl)} Infl)`,
        nw: baseAt ? fmtDollarDash(baseAt.realNW) : '—',
        mo: baseAt ? `${fmtDollarDash(baseAt.realMo)}/mo` : '—',
        vs: 'Baseline',
        dd: '0.0%',
        worst: `${fmtPctLabel(m.nomReturnBase)}`,
        bg: pal.subtle,
        bold: true
      },
      ...suite.comparisons.map(c => ({
        label: c.label,
        nw: c.sim.atTarget ? fmtDollarDash(c.sim.atTarget.realNW) : '—',
        mo: c.sim.atTarget ? `${fmtDollarDash(c.sim.atTarget.realMo)}/mo` : '—',
        vs: `${c.diffPct >= 0 ? '+' : ''}${(c.diffPct * 100).toFixed(1)}%`,
        dd: `${(c.sim.maxRealDrawdown * 100).toFixed(1)}%`,
        worst: c.sim.worstYearHist ? `${(c.sim.worstYearRet * 100).toFixed(1)}% (${c.sim.worstYearHist})` : `${(c.sim.worstYearRet * 100).toFixed(1)}%`,
        bg: c.scenario.id === suite.activeId ? pal.rowHi : null,
        bold: c.scenario.id === suite.activeId
      }))
    ];

    tblRows.forEach((tr, rIdx) => {
      if (tr.bg) {
        ctx.fillStyle = tr.bg;
        ctx.fillRect(padX + 1, ty, CW - 2, 34);
      }
      if (rIdx > 0) {
        ctx.strokeStyle = pal.border;
        ctx.beginPath();
        ctx.moveTo(padX + 1, ty); ctx.lineTo(padX + CW - 1, ty);
        ctx.stroke();
      }
      const vals = [tr.label, tr.nw, tr.mo, tr.vs, tr.dd, tr.worst];
      ctx.textAlign = 'center';
      tCols.forEach((c, ci) => {
        ctx.fillStyle = pal.text1;
        ctx.font = `${(tr.bold || ci === 0) ? '700' : '500'} 12.5px ${FONT}`;
        ctx.fillText(vals[ci], c.hx, ty + 17);
      });
      ty += 34;
    });

    y += hTable;

    // 6. Footer
    ctx.fillStyle = pal.muted;
    ctx.font = `500 11px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText('Airline Pilot Earnings & Retirement Model v27.2 · 100% Private · Generated Locally', padX, y + 22);
    ctx.textAlign = 'right';
    ctx.fillText('Historical returns (1928–2025) are illustrative only — not financial advice', W - padX, y + 22);

    return { width: W, height: totalH };
  }

  function exportStressPNG(suite, opts, onDone) {
    if (typeof document === 'undefined' || !suite) return;
    const canvas = document.createElement('canvas');
    const info = renderStressCanvas(canvas, suite, opts);
    if (!info) return;
    downloadCanvasPNG(canvas, 'Airline_Pilot_Earnings_Retirement_Stress_Test', onDone);
  }

  /* ---- Interactive SVG AGR / Mil-Leave Timing 3-Way Combined Wealth Chart ---- */
  function renderAgrTimingChart(svgEl, tooltipEl, agrSuite, opts) {
    if (!svgEl || !agrSuite || !agrSuite.pathA || !agrSuite.pathB || !agrSuite.pathC) return;
    const useReal = !opts || opts.useReal !== false;
    const m = agrSuite.meta;
    const sA = agrSuite.pathA.series || [];
    const sB = agrSuite.pathB.series || [];
    const sC = agrSuite.pathC.series || [];
    const len = Math.min(sA.length, sB.length, sC.length);
    if (len < 2) return;

    const data = [];
    for (let i = 0; i < len; i++) {
      data.push({
        age: sA[i].age,
        year: sA[i].year,
        aComb: useReal ? sA[i].combinedReal : sA[i].combinedNom,
        bComb: useReal ? sB[i].combinedReal : sB[i].combinedNom,
        cComb: useReal ? sC[i].combinedReal : sC[i].combinedNom,
        aInv: useReal ? sA[i].investableReal : sA[i].investableNom,
        bInv: useReal ? sB[i].investableReal : sB[i].investableNom,
        cInv: useReal ? sC[i].investableReal : sC[i].investableNom,
        aPen: useReal ? sA[i].penEquivReal : sA[i].penEquivNom,
        bPen: useReal ? sB[i].penEquivReal : sB[i].penEquivNom,
        cPen: useReal ? sC[i].penEquivReal : sC[i].penEquivNom,
        aSeat: sA[i].seat,
        bSeat: sB[i].seat,
        cSeat: sC[i].seat,
        onAgr: sA[i].onAgr
      });
    }

    const measuredW = (svgEl.clientWidth && svgEl.clientWidth > 100)
      ? svgEl.clientWidth
      : (svgEl.parentElement && svgEl.parentElement.clientWidth > 136 ? svgEl.parentElement.clientWidth - 36 : 820);
    const W = Math.max(520, Math.round(measuredW));
    const H = 320;
    const pad = { top: 28, right: 24, bottom: 34, left: 68 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const maxYRaw = Math.max(
      100000,
      ...data.map(d => Math.max(d.aComb, d.bComb, d.cComb))
    );
    const mag = Math.pow(10, Math.floor(Math.log10(maxYRaw)));
    const maxY = Math.ceil((maxYRaw * 1.06) / (mag / 2)) * (mag / 2);

    const xAt = idx => pad.left + (data.length > 1 ? (idx / (data.length - 1)) * plotW : 0);
    const yAt = val => pad.top + plotH - (Math.max(0, val) / maxY) * plotH;

    const parts = [];

    // Gridlines & Y labels
    for (let t = 0; t <= 5; t++) {
      const val = (maxY / 5) * t;
      const y = yAt(val);
      parts.push(`<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-width="1" />`);
      parts.push(`<text x="${pad.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--text-muted)" font-size="11" font-weight="600">${fmtCompact(val)}</text>`);
    }

    // Subtle shaded AGR service window (startAge -> 20-Yr AGR retirement)
    if (m.agrYears > 0) {
      const agrEndIdx = Math.min(data.length - 1, Math.round(m.agrYears));
      if (agrEndIdx > 0) {
        const ax0 = xAt(0);
        const ax1 = xAt(agrEndIdx);
        parts.push(`<rect x="${ax0.toFixed(1)}" y="${pad.top}" width="${Math.max(6, ax1 - ax0).toFixed(1)}" height="${plotH}" fill="#F59E0B" fill-opacity="0.07" />`);
      }
    }

    // Vertical milestone markers (20-Yr AGR Retirement & Airline Return / Hire, plus Top Seat Upgrade)
    const seatShort = m.highestSeat === 'Widebody CA' ? 'WB CA' : (m.highestSeat === 'Narrowbody CA' ? 'NB CA' : 'WB FO');
    const markers = [];
    if (m.agrYears > 0 && m.agrRetireAge > data[0].age && m.agrRetireAge <= data[data.length - 1].age) {
      markers.push({
        age: m.agrRetireAge,
        label: `20-Yr AGR / Hire (${m.agrRetireAge})`,
        color: '#F59E0B',
        yOff: 12
      });
    }
    if (m.acUpgradeAge && m.acUpgradeAge > data[0].age && m.acUpgradeAge <= data[data.length - 1].age) {
      const closeToAgr = markers.some(mk => Math.abs(mk.age - m.acUpgradeAge) <= 3);
      markers.push({
        age: m.acUpgradeAge,
        label: `A/C ${seatShort} (${m.acUpgradeAge})`,
        color: '#10B981',
        yOff: closeToAgr ? 25 : 12
      });
    }
    if (m.bUpgradeAge && m.bUpgradeAge !== m.acUpgradeAge && m.bUpgradeAge > data[0].age && m.bUpgradeAge <= data[data.length - 1].age) {
      const closeToPrev = markers.some(mk => Math.abs(mk.age - m.bUpgradeAge) <= 4);
      markers.push({
        age: m.bUpgradeAge,
        label: `B ${seatShort} (${m.bUpgradeAge})`,
        color: '#D97706',
        yOff: closeToPrev ? 25 : 12
      });
    }
    if (m.pathCHasReservePension && m.reserveRetireAge) {
      const rraInt = Math.ceil(m.reserveRetireAge);
      if (rraInt > data[0].age && rraInt <= data[data.length - 1].age) {
        const closeToPrev = markers.some(mk => Math.abs(mk.age - rraInt) <= 4);
        const rraStr = m.reserveRetireAge % 1 === 0 ? String(m.reserveRetireAge) : m.reserveRetireAge.toFixed(2).replace(/0$/, '');
        markers.push({
          age: rraInt,
          label: `C Res. Pen (${rraStr})`,
          color: '#3B82F6',
          yOff: closeToPrev ? 25 : 12
        });
      }
    }

    for (const mk of markers) {
      const idx = data.findIndex(d => d.age === mk.age);
      if (idx > 0) {
        const mx = xAt(idx);
        const anchor = mx > W - pad.right - 72 ? 'end' : (mx < pad.left + 72 ? 'start' : 'middle');
        const dx = anchor === 'end' ? -4 : (anchor === 'start' ? 4 : 0);
        parts.push(`<line x1="${mx.toFixed(1)}" y1="${pad.top}" x2="${mx.toFixed(1)}" y2="${pad.top + plotH}" stroke="${mk.color}" stroke-opacity="0.55" stroke-dasharray="3 3" stroke-width="1.3" />`);
        parts.push(`<text x="${(mx + dx).toFixed(1)}" y="${(pad.top - 16 + mk.yOff).toFixed(1)}" text-anchor="${anchor}" fill="${mk.color}" font-size="10" font-weight="700">${mk.label}</text>`);
      }
    }

    // X axis ticks (ages)
    data.forEach((d, idx) => {
      if (idx === 0 || idx === data.length - 1 || d.age % 5 === 0) {
        parts.push(`<text x="${xAt(idx).toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="var(--text-muted)" font-size="11" font-weight="600">${d.age}</text>`);
      }
    });

    // Three Combined Wealth curves: Path B (amber dashed), Path C (blue solid), Path A (emerald bold solid)
    const pathBStr = data.map((d, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(d.bComb).toFixed(1)}`).join(' ');
    const pathCStr = data.map((d, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(d.cComb).toFixed(1)}`).join(' ');
    const pathAStr = data.map((d, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(d.aComb).toFixed(1)}`).join(' ');
    parts.push(`<path d="${pathBStr}" fill="none" stroke="#F59E0B" stroke-width="2.2" stroke-dasharray="6 3" />`);
    parts.push(`<path d="${pathCStr}" fill="none" stroke="#3B82F6" stroke-width="2.4" />`);
    parts.push(`<path d="${pathAStr}" fill="none" stroke="#10B981" stroke-width="2.8" />`);

    // Interactive crosshair + 3 dots + hit area
    parts.push(`<line id="agr-crosshair" x1="0" y1="${pad.top}" x2="0" y2="${pad.top + plotH}" stroke="var(--text-primary)" stroke-opacity="0.4" stroke-width="1.2" visibility="hidden" />`);
    parts.push(`<circle id="agr-dot-b" cx="0" cy="0" r="4.0" fill="#F59E0B" stroke="#FFFFFF" stroke-width="1.8" visibility="hidden" />`);
    parts.push(`<circle id="agr-dot-c" cx="0" cy="0" r="4.2" fill="#3B82F6" stroke="#FFFFFF" stroke-width="1.8" visibility="hidden" />`);
    parts.push(`<circle id="agr-dot-a" cx="0" cy="0" r="4.6" fill="#10B981" stroke="#FFFFFF" stroke-width="2" visibility="hidden" />`);
    parts.push(`<rect id="agr-plot-box" x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="transparent" pointer-events="none" />`);
    parts.push(`<rect id="agr-hit" x="${pad.left - 14}" y="${pad.top - 8}" width="${plotW + 28}" height="${plotH + 16}" fill="transparent" style="cursor:crosshair" />`);

    svgEl.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svgEl.innerHTML = parts.join('');

    const hit = svgEl.querySelector('#agr-hit');
    const plotBox = svgEl.querySelector('#agr-plot-box');
    const crosshair = svgEl.querySelector('#agr-crosshair');
    const dotA = svgEl.querySelector('#agr-dot-a');
    const dotB = svgEl.querySelector('#agr-dot-b');
    const dotC = svgEl.querySelector('#agr-dot-c');
    const unitLbl = useReal ? "Today's $" : 'Future $';

    function handleMove(clientX) {
      const plotRect = (plotBox && typeof plotBox.getBoundingClientRect === 'function')
        ? plotBox.getBoundingClientRect()
        : svgEl.getBoundingClientRect();
      if (!plotRect || plotRect.width <= 0) return;

      const frac = Math.min(1, Math.max(0, (clientX - plotRect.left) / plotRect.width));
      const idx = Math.round(frac * (data.length - 1));
      const d = data[Math.min(data.length - 1, Math.max(0, idx))];
      const cx = xAt(idx);

      crosshair.setAttribute('x1', cx.toFixed(1));
      crosshair.setAttribute('x2', cx.toFixed(1));
      crosshair.setAttribute('visibility', 'visible');
      dotA.setAttribute('cx', cx.toFixed(1)); dotA.setAttribute('cy', yAt(d.aComb).toFixed(1)); dotA.setAttribute('visibility', 'visible');
      dotB.setAttribute('cx', cx.toFixed(1)); dotB.setAttribute('cy', yAt(d.bComb).toFixed(1)); dotB.setAttribute('visibility', 'visible');
      dotC.setAttribute('cx', cx.toFixed(1)); dotC.setAttribute('cy', yAt(d.cComb).toFixed(1)); dotC.setAttribute('visibility', 'visible');

      const diffAB = d.aComb - d.bComb;
      const diffAC = d.aComb - d.cComb;
      const phaseTag = d.onAgr ? 'AGR Orders Window' : (d.aPen > 0 ? 'AGR Pension Vested' : d.cSeat);

      tooltipEl.innerHTML = `
        <div class="tt-head">
          <span>Age ${d.age} (${d.year})</span>
          <span style="color:${d.onAgr ? '#FCD34D' : '#6EE7B7'}">${phaseTag}</span>
        </div>
        <div class="tt-row">
          <span><span class="legend-swatch" style="background:#10B981;margin-right:5px"></span>Path A (Hire + USERRA)</span>
          <span class="tnum"><strong>${fmtCompact(d.aComb)}</strong></span>
        </div>
        <div class="tt-row" style="font-size:11px;color:#CBD5E1;margin-top:-2px">
          <span>&nbsp;&nbsp;&nbsp;NW ${fmtCompact(d.aInv)}${d.aPen > 0 ? ` + Pen Eq ${fmtCompact(d.aPen)}` : ''}</span>
          <span>${d.onAgr ? 'Mil Leave' : d.aSeat}</span>
        </div>
        <div class="tt-row" style="margin-top:3px">
          <span><span class="legend-swatch" style="background:#F59E0B;margin-right:5px"></span>Path B (20 AGR First)</span>
          <span class="tnum"><strong>${fmtCompact(d.bComb)}</strong></span>
        </div>
        <div class="tt-row" style="font-size:11px;color:#CBD5E1;margin-top:-2px">
          <span>&nbsp;&nbsp;&nbsp;NW ${fmtCompact(d.bInv)}${d.bPen > 0 ? ` + Pen Eq ${fmtCompact(d.bPen)}` : ''}</span>
          <span>${d.onAgr ? 'Active AGR' : d.bSeat}</span>
        </div>
        <div class="tt-row" style="margin-top:3px">
          <span><span class="legend-swatch" style="background:#3B82F6;margin-right:5px"></span>${agrSuite.pathC.shortLabel}</span>
          <span class="tnum"><strong>${fmtCompact(d.cComb)}</strong></span>
        </div>
        ${d.cPen > 0 ? `<div class="tt-row" style="font-size:11px;color:#CBD5E1;margin-top:-2px">
          <span>&nbsp;&nbsp;&nbsp;NW ${fmtCompact(d.cInv)} + Pen Eq ${fmtCompact(d.cPen)}</span>
          <span>${d.cSeat}</span>
        </div>` : ''}
        <div class="tt-row tt-row-total">
          <span>Path A vs B (${unitLbl})</span>
          <span class="tnum" style="color:${diffAB >= 0 ? '#6EE7B7' : '#FCA5A5'}">${diffAB >= 0 ? '+' : '-'}${fmtCompact(Math.abs(diffAB))}</span>
        </div>
        <div class="tt-row" style="font-size:11.5px">
          <span>Path A vs C</span>
          <span class="tnum" style="color:${diffAC >= 0 ? '#6EE7B7' : '#FCA5A5'}">${diffAC >= 0 ? '+' : '-'}${fmtCompact(Math.abs(diffAC))}</span>
        </div>`;

      const wrapRect = svgEl.parentElement.getBoundingClientRect();
      const idxFrac = data.length > 1 ? idx / (data.length - 1) : 0;
      const px = (plotRect.left - wrapRect.left) + idxFrac * plotRect.width;
      const ttW = tooltipEl.offsetWidth || 250;
      const leftPos = (px + ttW + 20 > wrapRect.width) ? Math.max(8, px - ttW - 14) : px + 14;
      tooltipEl.style.left = leftPos + 'px';
      tooltipEl.style.top = '36px';
      tooltipEl.classList.add('visible');
    }

    function handleLeave() {
      crosshair.setAttribute('visibility', 'hidden');
      dotA.setAttribute('visibility', 'hidden');
      dotB.setAttribute('visibility', 'hidden');
      dotC.setAttribute('visibility', 'hidden');
      tooltipEl.classList.remove('visible');
    }

    hit.addEventListener('mousemove', e => handleMove(e.clientX));
    hit.addEventListener('mouseleave', handleLeave);
    hit.addEventListener('touchmove', e => {
      if (e.touches && e.touches[0]) handleMove(e.touches[0].clientX);
    }, { passive: true });
    hit.addEventListener('touchend', handleLeave);
  }

  /* ---- High-Resolution PNG Export: AGR / Mil-Leave Timing (3-Way) ---- */
  function renderAgrCanvas(canvas, agrSuite, opts) {
    if (!canvas || !agrSuite || !agrSuite.pathA || !agrSuite.pathB || !agrSuite.pathC) return null;
    const isDark = !!(opts && opts.isDark);
    const useReal = !opts || opts.useReal !== false;
    const m = agrSuite.meta;
    const paths = agrSuite.paths || [agrSuite.pathA, agrSuite.pathB, agrSuite.pathC];

    const pal = isDark ? {
      bg: '#081221', card: '#0F1E34', subtle: '#142742', border: '#1E3454',
      navy: '#071426', navy2: '#0F2747', accent: '#4C8BF5',
      text1: '#F1F5F9', text2: '#B8C7DC', muted: '#8298B8',
      emerald: '#34D399', emeraldBg: 'rgba(16,185,129,0.16)',
      amber: '#FBBF24', amberBg: 'rgba(245,158,11,0.16)',
      blue: '#60A5FA', blueBg: 'rgba(59,130,246,0.16)',
      red: '#F87171', redBg: 'rgba(239,68,68,0.16)'
    } : {
      bg: '#F3F6FA', card: '#FFFFFF', subtle: '#F8FAFC', border: '#E2E8F0',
      navy: '#0B2545', navy2: '#133C6D', accent: '#1D63DC',
      text1: '#0F172A', text2: '#475569', muted: '#64748B',
      emerald: '#059669', emeraldBg: '#ECFDF5',
      amber: '#D97706', amberBg: '#FFFBEB',
      blue: '#2563EB', blueBg: 'rgba(59,130,246,0.12)',
      red: '#DC2626', redBg: 'rgba(220,38,38,0.10)'
    };

    const FONT = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
    const W = 1240;
    const padX = 32;
    const CW = W - padX * 2;
    const gap = 18;
    const hHeader = 96;
    const hCards = 408;
    const hChart = 382;
    const hFooter = 42;
    const totalH = hHeader + gap + hCards + gap + hChart + hFooter;

    const DPR = 2;
    canvas.width = W * DPR;
    canvas.height = totalH * DPR;
    const ctx = canvas.getContext('2d');
    ctx.scale(DPR, DPR);
    ctx.textBaseline = 'middle';

    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, totalH);

    function drawCardShell(x, y, w, h, strokeCol) {
      rrPath(ctx, x, y, w, h, 12);
      ctx.fillStyle = pal.card;
      ctx.fill();
      ctx.strokeStyle = strokeCol || pal.border;
      ctx.lineWidth = strokeCol ? 1.6 : 1;
      ctx.stroke();
      ctx.lineWidth = 1;
    }

    function truncText(txt, maxW) {
      const s = String(txt == null ? '' : txt);
      if (ctx.measureText(s).width <= maxW) return s;
      let lo = 0, hi = s.length;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (ctx.measureText(s.slice(0, mid) + '…').width <= maxW) lo = mid;
        else hi = mid - 1;
      }
      return s.slice(0, Math.max(1, lo)) + '…';
    }

    // 1. Header Banner
    const hdrGrad = ctx.createLinearGradient(0, 0, W, hHeader);
    hdrGrad.addColorStop(0, pal.navy);
    hdrGrad.addColorStop(1, pal.navy2);
    ctx.fillStyle = hdrGrad;
    ctx.fillRect(0, 0, W, hHeader);

    const rankLbl = m.promoted ? `${m.rank} → ${m.retireRank}` : m.rank;
    const sysLbl = m.milSystem === 'brs' ? 'BRS (2.0%/yr + 5% TSP)' : 'Legacy High-3 (2.5%/yr)';
    const unitLbl = useReal ? "Today's $" : 'Future $';
    const rraStr = m.reserveRetireAge % 1 === 0 ? String(m.reserveRetireAge) : m.reserveRetireAge.toFixed(2).replace(/0$/, '');
    const payYosStr = m.retirePayYOS % 1 === 0 ? String(m.retirePayYOS) : m.retirePayYOS.toFixed(1);
    const todayStr = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 20px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText('Military Transition Planner — 3-Way Career Path Comparison', padX, 34);

    ctx.fillStyle = 'rgba(255,255,255,0.78)';
    ctx.font = `500 12.5px ${FONT}`;
    ctx.fillText(
      `${m.currentTAFMS.toFixed(1)} TAFMS (${m.agrYears.toFixed(1)} yrs to 20) · ${rankLbl} · ${sysLbl} · Cap: ${m.highestSeat} · Target Age ${m.targetAge} (${unitLbl})`,
      padX, 64
    );

    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.70)';
    ctx.font = `600 11.5px ${FONT}`;
    ctx.fillText(`Generated ${todayStr}`, W - padX, 34);
    ctx.fillText(`Base Return ${fmtPctLabel(m.invRet)} · Infl ${fmtPctLabel(m.infl)} · SWR ${fmtPctLabel(m.swr)}`, W - padX, 64);

    // 2. Three Side-by-Side Path Comparison Cards
    let y = hHeader + gap;
    const cardGap = 16;
    const cardW = (CW - cardGap * 2) / 3;
    const maxComb = Math.max(...paths.map(p => useReal ? p.combinedWealthReal : p.combinedWealthNom));

    paths.forEach((p, idx) => {
      const cx = padX + idx * (cardW + cardGap);
      const isA = p.id === 'pathA';
      const isB = p.id === 'pathB';
      const accentCol = isA ? '#10B981' : (isB ? '#F59E0B' : '#3B82F6');
      const cash = useReal ? p.cashReal : p.cashNom;
      const inv = useReal ? p.investableReal : p.investableNom;
      const penAnn = useReal ? p.agrPenAnnualReal : p.agrPenAnnualNom;
      const penEquiv = useReal ? p.penEquivReal : p.penEquivNom;
      const comb = useReal ? p.combinedWealthReal : p.combinedWealthNom;
      const combMo = useReal ? p.combinedMoReal : p.combinedMoNom;
      const delta = useReal ? p.deltaVsBReal : p.deltaVsBNom;
      const isWinner = comb >= maxComb - 1;
      const isPendingC = !!(m.pathCPointsPending && !isA && !isB);

      ctx.save();
      drawCardShell(cx, y, cardW, hCards, isWinner ? accentCol : null);
      rrPath(ctx, cx, y, cardW, hCards, 12);
      ctx.clip();
      ctx.fillStyle = accentCol;
      ctx.fillRect(cx, y, cardW, 4);
      ctx.restore();

      const innerX = cx + 18;
      const innerW = cardW - 36;

      ctx.textAlign = 'left';
      ctx.fillStyle = pal.text1;
      ctx.font = `800 15px ${FONT}`;
      ctx.fillText(truncText(p.shortLabel, innerW - (isWinner ? 78 : 0)), innerX, y + 26);

      if (isWinner) {
        rrPath(ctx, cx + cardW - 86, y + 16, 68, 20, 10);
        ctx.fillStyle = pal.emeraldBg;
        ctx.fill();
        ctx.fillStyle = pal.emerald;
        ctx.font = `700 10px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText('TOP PATH', cx + cardW - 52, y + 26);
      }

      const pathSub = isA
        ? `Hire now → ${m.agrYears.toFixed(1)}-yr USERRA leave → 20 AGR → banked seniority`
        : (isB
          ? `Finish ${m.agrYears.toFixed(1)} yrs AGR first → start airline Yr 1 @ Age ${m.agrRetireAge}`
          : (p.isReservePension
            ? (m.pathCAlready20Yos
              ? `Retired Reserve → full-time airline Day 1 + Res. Pen @ Age ${rraStr}`
              : `Drop to DSG (${m.dsgYearsNeeded.toFixed(0)} yrs) → airline Day 1 + Res. Pen @ Age ${rraStr}`)
            : `Separate now → full-time airline from Day 1 ($0 mil pension)`));

      ctx.textAlign = 'left';
      ctx.fillStyle = pal.muted;
      ctx.font = `500 11px ${FONT}`;
      ctx.fillText(truncText(pathSub, innerW), innerX, y + 46);

      ctx.strokeStyle = pal.border;
      ctx.beginPath();
      ctx.moveTo(cx + 1, y + 62);
      ctx.lineTo(cx + cardW - 1, y + 62);
      ctx.stroke();

      const cashSub = p.hasAgrPension
        ? (p.isReservePension
          ? `Airline ${fmtCompactCard(cash.airline)}${cash.pensionPreTarget > 0 ? ` · Pre-${m.targetAge} Res. ${fmtCompactCard(cash.pensionPreTarget)}` : ''}`
          : `Airline ${fmtCompactCard(cash.airline)} · Mil ${fmtCompactCard(cash.military)} · Pen ${fmtCompactCard(cash.pensionPreTarget)}`)
        : `Airline ${fmtCompactCard(cash.airline)} (uninterrupted career)`;

      const invSub = isA
        ? `USERRA DC: ${fmtCompactCard(p.userraMakeupTotal)}${p.dodTspMatchTotal > 0 ? ` · BRS: ${fmtCompactCard(p.dodTspMatchTotal)}` : ''}`
        : (isB
          ? `${p.dodTspMatchTotal > 0 ? `BRS: ${fmtCompactCard(p.dodTspMatchTotal)} · ` : ''}$0 USERRA (${fmtCompactCard(p.airlineDcMissedTotal)} DC forgone)`
          : `Uninterrupted ${fmtPctLabel(m.bcRate)} airline DC from Day 1`);

      const penVal = p.hasAgrPension
        ? (p.pensionActiveAtTarget ? `${fmtDollarDash(penAnn)}/yr` : `$0/yr @ Age ${m.targetAge}`)
        : (isPendingC ? 'Enter pts' : '$0/yr');
      const defPen = useReal ? p.deferredPenAnnualReal : p.deferredPenAnnualNom;
      const penSub = p.hasAgrPension
        ? (p.isReservePension
          ? (p.pensionActiveAtTarget
            ? `${(m.pathCMultiplier * 100).toFixed(1)}% Res. (${Math.round(m.pathCPoints).toLocaleString()} pts) · Equiv: ${fmtCompactCard(penEquiv)}`
            : `Starts Age ${rraStr}: ${fmtDollarDash(defPen)}/yr (${(m.pathCMultiplier * 100).toFixed(1)}% Res.)`)
          : `${(m.finalMultiplier * 100).toFixed(1)}% (${m.retireRank} @ ${payYosStr} YOS) · Equiv: ${fmtCompactCard(penEquiv)}`)
        : (isPendingC ? '20+ YOS eligible — points not entered' : 'Equiv. Portfolio: $0 (<20 good yrs)');

      const metrics = [
        { lbl: `CUMULATIVE CAREER CASH (${unitLbl.toUpperCase()})`, val: fmtCompactCard(cash.total), sub: cashSub },
        { lbl: `INVESTABLE NET WORTH @ AGE ${m.targetAge}`, val: fmtCompactCard(inv), sub: invSub },
        { lbl: `${isA || isB ? 'ANNUAL AGR PENSION' : (m.pathCReserveEligible ? 'ANNUAL RESERVE PENSION' : 'ANNUAL MIL PENSION')} & EQUIV.`, val: penVal, sub: penSub },
        { lbl: 'COMBINED TOTAL WEALTH & MONTHLY SPEND', val: fmtCompactCard(comb), sub: `Combined Monthly Spend: ${fmtDollarDash(combMo)}/mo (${unitLbl})`, accent: true }
      ];

      let my = y + 80;
      metrics.forEach((mt, mi) => {
        if (mi > 0) {
          ctx.strokeStyle = pal.border;
          ctx.beginPath();
          ctx.moveTo(innerX, my - 10);
          ctx.lineTo(cx + cardW - 18, my - 10);
          ctx.stroke();
        }
        ctx.textAlign = 'left';
        ctx.fillStyle = pal.muted;
        ctx.font = `700 10px ${FONT}`;
        ctx.fillText(mt.lbl, innerX, my);

        ctx.fillStyle = mt.accent ? accentCol : pal.text1;
        ctx.font = `800 ${mt.accent ? 22 : 19}px ${FONT}`;
        ctx.fillText(mt.val, innerX, my + 22);

        ctx.fillStyle = pal.text2;
        ctx.font = `500 11px ${FONT}`;
        ctx.fillText(truncText(mt.sub, innerW), innerX, my + 43);
        my += 69;
      });

      // Delta footer band
      const footY = y + hCards - 44;
      rrPath(ctx, innerX, footY, innerW, 30, 8);
      ctx.fillStyle = (isB || isPendingC) ? pal.subtle : (delta >= 0 ? pal.emeraldBg : pal.redBg);
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.fillStyle = pal.text2;
      ctx.font = `600 11px ${FONT}`;
      ctx.fillText('Delta vs. Path B (20 AGR First)', innerX + 10, footY + 15);

      const deltaTxt = isB ? 'Baseline' : (isPendingC ? '???' : `${delta >= 0 ? '+' : '−'}${fmtCompactCard(Math.abs(delta))}`);
      ctx.textAlign = 'right';
      ctx.fillStyle = (isB || isPendingC) ? pal.text2 : (delta >= 0 ? pal.emerald : pal.red);
      ctx.font = `800 12.5px ${FONT}`;
      ctx.fillText(deltaTxt, innerX + innerW - 10, footY + 15);
    });

    y += hCards + gap;

    // 3. Combined Wealth Trajectory Chart Card
    drawCardShell(padX, y, CW, hChart);
    ctx.strokeStyle = pal.border;
    ctx.beginPath();
    ctx.moveTo(padX, y + 54);
    ctx.lineTo(padX + CW, y + 54);
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = pal.text1;
    ctx.font = `700 15px ${FONT}`;
    ctx.fillText(`Combined Wealth Trajectory (${unitLbl}) — Investable NW + Pension Equivalent`, padX + 18, y + 21);
    ctx.fillStyle = pal.muted;
    ctx.font = `500 12px ${FONT}`;
    ctx.fillText(`Overlays Paths A, B, and C from Age ${m.startAge} to Age ${m.targetAge} · Pension valued at 1 / ${fmtPctLabel(m.swr)} SWR`, padX + 18, y + 39);

    // Legend row
    const legItems = [
      { col: '#10B981', lbl: 'Path A: Hire First + USERRA', dash: false },
      { col: '#F59E0B', lbl: 'Path B: Finish 20 AGR First', dash: true },
      { col: '#3B82F6', lbl: m.pathCHasReservePension ? 'Path C: Reserve Pension + Airline' : 'Path C: Separate Now (Airline Only)', dash: false }
    ];
    let lx = padX + 18;
    const ly = y + 72;
    ctx.font = `600 11.5px ${FONT}`;
    legItems.forEach(item => {
      ctx.save();
      ctx.strokeStyle = item.col;
      ctx.lineWidth = 2.6;
      if (item.dash) ctx.setLineDash([6, 3]);
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + 18, ly);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = pal.text2;
      ctx.textAlign = 'left';
      ctx.fillText(item.lbl, lx + 24, ly);
      lx += 24 + ctx.measureText(item.lbl).width + 22;
    });

    const sA = agrSuite.pathA.series || [];
    const sB = agrSuite.pathB.series || [];
    const sC = agrSuite.pathC.series || [];
    const len = Math.min(sA.length, sB.length, sC.length);
    if (len >= 2) {
      const cData = [];
      for (let i = 0; i < len; i++) {
        cData.push({
          age: sA[i].age,
          aComb: useReal ? sA[i].combinedReal : sA[i].combinedNom,
          bComb: useReal ? sB[i].combinedReal : sB[i].combinedNom,
          cComb: useReal ? sC[i].combinedReal : sC[i].combinedNom
        });
      }
      const maxYRaw = Math.max(250000, ...cData.map(d => Math.max(d.aComb, d.bComb, d.cComb)));
      const mag = Math.pow(10, Math.floor(Math.log10(maxYRaw)));
      const maxY = Math.ceil((maxYRaw * 1.08) / (mag / 2)) * (mag / 2);

      const plotL = padX + 74;
      const plotR = padX + CW - 26;
      const plotT = y + 96;
      const plotB = y + hChart - 32;
      const plotW = plotR - plotL;
      const plotH = plotB - plotT;
      const xAt = idx => plotL + (idx / (cData.length - 1)) * plotW;
      const yAt = val => plotT + plotH - (Math.max(0, val) / maxY) * plotH;

      for (let t = 0; t <= 5; t++) {
        const val = (maxY / 5) * t;
        const gy = yAt(val);
        ctx.strokeStyle = pal.border;
        ctx.beginPath();
        ctx.moveTo(plotL, gy);
        ctx.lineTo(plotR, gy);
        ctx.stroke();
        ctx.fillStyle = pal.muted;
        ctx.font = `600 11px ${FONT}`;
        ctx.textAlign = 'right';
        ctx.fillText(fmtCompact(val), plotL - 10, gy);
      }
      cData.forEach((d, idx) => {
        if (idx === 0 || idx === cData.length - 1 || d.age % 5 === 0) {
          ctx.fillStyle = pal.muted;
          ctx.font = `600 11px ${FONT}`;
          ctx.textAlign = 'center';
          ctx.fillText(String(d.age), xAt(idx), plotB + 16);
        }
      });

      const drawCurve = (getter, color, width, dash) => {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        if (dash) ctx.setLineDash(dash);
        ctx.beginPath();
        cData.forEach((d, i) => {
          const px = xAt(i);
          const py = yAt(getter(d));
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
        ctx.restore();
      };
      drawCurve(d => d.bComb, '#F59E0B', 2.4, [6, 3]);
      drawCurve(d => d.cComb, '#3B82F6', 2.6, null);
      drawCurve(d => d.aComb, '#10B981', 3.0, null);
    }

    y += hChart;

    // 4. Footer
    ctx.fillStyle = pal.muted;
    ctx.font = `500 11px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText('Airline Pilot Earnings & Retirement Model v27.2 · 100% Private · Generated Locally', padX, y + 22);
    ctx.textAlign = 'right';
    ctx.fillText('For planning & illustration only — not financial advice', W - padX, y + 22);

    return { width: W, height: totalH };
  }

  function exportAgrPNG(agrSuite, opts, onDone) {
    if (typeof document === 'undefined' || !agrSuite) return;
    const canvas = document.createElement('canvas');
    const info = renderAgrCanvas(canvas, agrSuite, opts);
    if (!info) return;
    downloadCanvasPNG(canvas, 'Airline_Pilot_Military_Transition_Planner', onDone);
  }

  root.PilotCharts = {
    SERIES,
    getActiveSeries,
    renderWealthChart,
    renderBucketBar,
    renderStressChart,
    renderAgrTimingChart,
    renderOverviewCanvas,
    exportOverviewPNG,
    renderGoalSolverCanvas,
    exportGoalSolverPNG,
    renderLedgerCanvas,
    exportLedgerPNG,
    renderStressCanvas,
    exportStressPNG,
    renderAgrCanvas,
    exportAgrPNG,
    fmtCompact,
    fmtDollar
  };
})(typeof window !== 'undefined' ? window : globalThis);
