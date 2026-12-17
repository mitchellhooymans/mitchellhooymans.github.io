/* GLASS Lab - View 1: Composite SED Mixer & AGN Flux Fraction */
(function (G) {
    'use strict';
    if (!G || !G.ready) return;
    const {
        WL, NWL, GALS, AGNS, FILTERS, NORM_WINDOWS, state,
        UVJ_LABELS, UVJ_COLORS,
        $, num, clamp, fmt, fmtPow10, fmtUm, haloText,
        getGalFlux, getActiveAgnFlux, getActiveAgnLabel,
        createComposite, calcColours, classifyUVJ, inLacy, inDonley, inDonleyStrict, convertUnit,
        buildPythonSnippet, isDark, cssVar, setup, scaler, atCanvas,
        showTip, hideTip, attachWheelZoom, openExportMenu, parseCsvOverlay
    } = G;

    const FEATURES = [
        [0.1216, 'Lyα'],
        [0.400, '4000 Å'],
        [0.6563, 'Hα'],
        [1.6, '1.6 μm'],
        [3.3, 'PAH 3.3'],
        [6.2, 'PAH 6.2'],
        [7.7, 'PAH 7.7'],
        [9.7, 'Si 9.7'],
        [11.3, 'PAH 11.3'],
        [18.0, 'Si 18'],
    ];

    let xZoom = null; // [minUm, maxUm]
    let yZoom = null; // [minLogY, maxLogY]
    let drag = null;
    let hoverIdx = -1;
    let view = null;

    function defaultYBounds(unit) {
        if (unit === 'fl') return [-6.8, 0.35];
        return [-3.8, 0.35];
    }

    function drawSed(skipStats = false) {
        const cv = $('mixSedCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv);
        const dark = isDark();
        const m = { l: 58, r: 18, t: 24, b: 36 };
        const plotW = W - m.l - m.r, plotH = H - m.t - m.b;

        const galF = getGalFlux(state.galIdx);
        const agnF = getActiveAgnFlux();
        const { comp, agnScaled, frac, S, lamLo, lamHi } = createComposite(galF, agnF, state.alpha, state.norm);

        const zp1 = state.frame === 'obs' ? (1 + state.z) : 1;
        const unit = state.unit;

        const x0 = xZoom ? xZoom[0] : (0.10 * Math.min(zp1, 2.5));
        const x1 = xZoom ? xZoom[1] : (48 * Math.min(zp1, 2.5));
        const [dy0, dy1] = defaultYBounds(unit);
        const ly0 = yZoom ? yZoom[0] : dy0;
        const ly1 = yZoom ? yZoom[1] : dy1;

        const wlUm = new Float64Array(NWL);
        const yComp = new Float64Array(NWL);
        const yGal = new Float64Array(NWL);
        const yAgn = new Float64Array(NWL);
        let yMaxView = -1e9, yMaxAll = -1e9;
        for (let i = 0; i < NWL; i++) {
            const lamA = WL[i] * zp1;
            const lum = lamA / 1e4;
            wlUm[i] = lum;
            const vc = convertUnit(lamA, comp[i] / zp1, unit);
            const vg = convertUnit(lamA, galF[i] / zp1, unit);
            const va = convertUnit(lamA, agnScaled[i] / zp1, unit);
            yComp[i] = vc; yGal[i] = vg; yAgn[i] = va;
            if (num(vc) && vc > 0) {
                const lv = Math.log10(vc);
                if (lv > yMaxAll) yMaxAll = lv;
                if (lum >= x0 && lum <= x1 && lv > yMaxView) yMaxView = lv;
            }
        }
        const yMax = yMaxView > -1e8 ? yMaxView : yMaxAll;
        if (!isFinite(yMax) || yMax <= -1e8) return;
        const ref = Math.pow(10, yMax);

        const sx = scaler(x0, x1, m.l, m.l + plotW, true);
        const sy = scaler(ly0, ly1, m.t + plotH, m.t, false);
        view = { sx, sy, m, plotW, plotH, x0, x1, ly0, ly1, ref, wlUm, yComp, yGal, yAgn, frac };

        // Plot backdrop
        g.fillStyle = dark ? 'rgba(4, 7, 16, 0.78)' : '#f8fafc';
        g.fillRect(m.l, m.t, plotW, plotH);

        // Shaded normalisation window Λ using actual integrated overlap [lamLo, lamHi]
        const win = NORM_WINDOWS[state.norm];
        if ($('mixNormLeg')) $('mixNormLeg').style.display = win ? 'inline-flex' : 'none';
        if (win && isFinite(lamLo) && isFinite(lamHi)) {
            const wx0 = Math.max(m.l, sx((lamLo * zp1) / 1e4));
            const wx1 = Math.min(m.l + plotW, sx((lamHi * zp1) / 1e4));
            if (wx1 > wx0) {
                g.fillStyle = dark ? 'rgba(56, 189, 248, 0.065)' : 'rgba(2, 132, 199, 0.06)';
                g.fillRect(wx0, m.t, wx1 - wx0, plotH);
                g.strokeStyle = dark ? 'rgba(56, 189, 248, 0.25)' : 'rgba(2, 132, 199, 0.25)';
                g.setLineDash([4, 4]);
                g.beginPath(); g.moveTo(wx0, m.t); g.lineTo(wx0, m.t + plotH); g.moveTo(wx1, m.t); g.lineTo(wx1, m.t + plotH); g.stroke();
                g.setLineDash([]);
            }
        }

        // Grid & ticks with collision spacing
        g.strokeStyle = cssVar('--grid');
        g.lineWidth = 1;
        g.fillStyle = cssVar('--text-muted');
        g.font = '10.5px "Fira Code", monospace';
        g.textAlign = 'center';
        const xTicks = [0.05, 0.1, 0.15, 0.2, 0.3, 0.5, 0.7, 1, 1.5, 2, 3, 5, 7, 10, 15, 20, 30, 50, 70, 100, 150, 200, 300, 500, 1000];
        let lastTx = -1e9;
        for (const tv of xTicks) {
            if (tv < x0 * 1.01 || tv > x1 * 0.99) continue;
            const px = sx(tv);
            if (px - lastTx < 34) continue;
            lastTx = px;
            g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
            g.fillText(fmtUm(tv), px, m.t + plotH + 15);
        }
        g.textAlign = 'right';
        let lastTy = 1e9;
        for (let lv = Math.ceil(ly0); lv <= Math.floor(ly1); lv++) {
            const py = sy(lv);
            if (lastTy - py < 22) continue;
            lastTy = py;
            g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke();
            g.fillText(fmtPow10(lv), m.l - 7, py + 3.5);
        }

        g.save();
        g.beginPath(); g.rect(m.l, m.t, plotW, plotH); g.clip();

        // Filter overlays (UVJ is always rest-frame; ugr & IRAC are observed-frame and shift in rest view)
        const showFilters = [];
        if ($('mixShowUVJ')?.checked) showFilters.push(['U', true], ['V', true], ['J', true]);
        if ($('mixShowUGR')?.checked) showFilters.push(['u', false], ['g', false], ['r', false]);
        if ($('mixShowIRAC')?.checked) showFilters.push(['3.6', false], ['4.5', false], ['5.8', false], ['8.0', false]);
        const zFac = 1 + state.z;
        let lastFx = -1e9, fRow = 0;
        for (const [fk, isRestBand] of showFilters) {
            const pb = FILTERS[fk]; if (!pb) continue;
            // Convert filter wavelength to the currently plotted frame
            const fScale = isRestBand
                ? (state.frame === 'obs' ? zFac : 1)
                : (state.frame === 'rest' ? 1 / zFac : 1);
            const px0 = sx((pb.w[0] * fScale) / 1e4), px1 = sx((pb.w[pb.w.length - 1] * fScale) / 1e4);
            if (px1 < m.l || px0 > m.l + plotW) continue;
            g.beginPath();
            for (let i = 0; i < pb.w.length; i++) {
                const px = sx((pb.w[i] * fScale) / 1e4);
                const py = m.t + plotH - pb.t[i] * plotH * 0.17;
                i ? g.lineTo(px, py) : g.moveTo(px, py);
            }
            g.lineTo(px1, m.t + plotH); g.lineTo(px0, m.t + plotH); g.closePath();
            g.fillStyle = pb.color; g.globalAlpha = dark ? 0.15 : 0.13; g.fill();
            g.globalAlpha = 0.65; g.strokeStyle = pb.color; g.lineWidth = 1; g.stroke();
            g.globalAlpha = 1;

            const cx = sx((pb.lamEff * fScale) / 1e4);
            if (cx - lastFx < 20) fRow = (fRow + 1) % 2; else fRow = 0;
            lastFx = cx;
            g.font = '600 9.5px "Fira Code", monospace';
            g.textAlign = 'center';
            haloText(g, fk, cx, m.t + plotH - 5 - fRow * 12, pb.color, 2.8);
        }

        // Spectral feature vertical guides with collision-staggered halo labels
        if ($('mixShowLines')?.checked) {
            g.font = '500 10px Inter, sans-serif';
            g.textAlign = 'center';
            const rowLastX = [-1e9, -1e9, -1e9];
            for (const [fUm, lbl] of FEATURES) {
                const lum = fUm * zp1;
                if (lum < x0 * 1.03 || lum > x1 * 0.97) continue;
                const px = sx(lum);
                g.strokeStyle = dark ? 'rgba(148,163,184,0.2)' : 'rgba(15,23,42,0.14)';
                g.setLineDash([2, 3]);
                g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
                g.setLineDash([]);
                const tw = g.measureText(lbl).width + 8;
                let chosen = -1;
                for (let r = 0; r < 3; r++) {
                    if (px - tw / 2 > rowLastX[r]) { chosen = r; rowLastX[r] = px + tw / 2; break; }
                }
                if (chosen >= 0) {
                    haloText(g, lbl, px, m.t + 12 + chosen * 13, cssVar('--text-muted'), 3);
                }
            }
        }

        const drawCurve = (arr, col, lw, dash, alpha = 1) => {
            g.save();
            g.strokeStyle = col; g.lineWidth = lw; g.globalAlpha = alpha;
            if (dash) g.setLineDash(dash);
            g.beginPath();
            let started = false;
            for (let i = 0; i < NWL; i++) {
                const v = arr[i];
                if (!num(v) || v <= 0) { started = false; continue; }
                const px = sx(wlUm[i]), py = sy(Math.log10(v / ref));
                if (!started) { g.moveTo(px, py); started = true; } else g.lineTo(px, py);
            }
            g.stroke();
            g.restore();
        };

        drawCurve(yGal, '#34d399', 1.6, null, 0.88);
        if (state.alpha > 0.001) drawCurve(yAgn, '#f59e0b', 1.6, [5, 3], 0.9);
        drawCurve(yComp, dark ? '#38bdf8' : '#0284c7', 2.4, null, 1.0);

        // Optional CSV overlay scaled to composite median in overlapping wavelengths
        if (state.overlay) {
            const ov = state.overlay;
            const ratios = [];
            for (let i = 0; i < ov.wl.length; i++) {
                const u = ov.wl[i] / 1e4;
                const fv = convertUnit(ov.wl[i], ov.fl[i], unit);
                if (!num(fv) || fv <= 0) continue;
                // Find nearest composite point
                if (u < wlUm[0] || u > wlUm[NWL - 1]) continue;
                let lo = 0, hi = NWL - 1;
                while (lo + 1 < hi) { const mid = (lo + hi) >> 1; if (wlUm[mid] <= u) lo = mid; else hi = mid; }
                const cv0 = yComp[lo];
                if (num(cv0) && cv0 > 0) ratios.push(cv0 / fv);
            }
            if (ratios.length) {
                ratios.sort((a, b) => a - b);
                const mult = ratios[ratios.length >> 1];
                g.fillStyle = '#fb7185';
                for (let i = 0; i < ov.wl.length; i++) {
                    const fv = convertUnit(ov.wl[i], ov.fl[i], unit);
                    if (!num(fv) || fv <= 0) continue;
                    const px = sx(ov.wl[i] / 1e4), py = sy(Math.log10((fv * mult) / ref));
                    if (px < m.l || px > m.l + plotW || py < m.t || py > m.t + plotH) continue;
                    g.beginPath(); g.arc(px, py, 2.3, 0, Math.PI * 2); g.fill();
                }
            }
        }

        // Synced hover crosshair
        if (hoverIdx >= 0 && hoverIdx < NWL && num(yComp[hoverIdx]) && yComp[hoverIdx] > 0) {
            const hx = sx(wlUm[hoverIdx]);
            const hy = sy(Math.log10(yComp[hoverIdx] / ref));
            g.strokeStyle = dark ? 'rgba(248,250,252,0.3)' : 'rgba(15,23,42,0.28)';
            g.setLineDash([3, 3]); g.lineWidth = 1;
            g.beginPath(); g.moveTo(hx, m.t); g.lineTo(hx, m.t + plotH); g.stroke();
            g.setLineDash([]);
            g.fillStyle = '#38bdf8'; g.strokeStyle = '#fff'; g.lineWidth = 1.5;
            g.beginPath(); g.arc(hx, hy, 4, 0, Math.PI * 2); g.fill(); g.stroke();
        }

        // Drag-zoom selection rectangle
        if (drag && drag.x2 != null) {
            const rx = Math.min(drag.x, drag.x2), ry = Math.min(drag.y, drag.y2);
            const rw = Math.abs(drag.x2 - drag.x), rh = Math.abs(drag.y2 - drag.y);
            g.fillStyle = 'rgba(56, 189, 248, 0.14)';
            g.strokeStyle = 'rgba(56, 189, 248, 0.78)';
            g.lineWidth = 1.2;
            g.fillRect(rx, ry, rw, rh); g.strokeRect(rx, ry, rw, rh);
        }
        g.restore();

        // Border & axis titles
        g.strokeStyle = cssVar('--border-strong'); g.lineWidth = 1;
        g.strokeRect(m.l, m.t, plotW, plotH);
        g.fillStyle = cssVar('--text-dim'); g.font = '500 11px Inter, sans-serif'; g.textAlign = 'center';
        g.fillText(`${state.frame === 'obs' ? `Observed (z = ${state.z.toFixed(2)})` : 'Rest-frame'} wavelength [μm]`, m.l + plotW / 2, H - 6);
        g.save(); g.translate(14, m.t + plotH / 2); g.rotate(-Math.PI / 2);
        const yLbl = unit === 'lfl' ? 'Normalised λFλ (in-view peak = 1)' : (unit === 'fnu' ? 'Normalised Fν (in-view peak = 1)' : 'Normalised Fλ (in-view peak = 1)');
        g.fillText(yLbl, 0, 0); g.restore();

        if ($('mixResetZoom')) $('mixResetZoom').style.display = (xZoom || yZoom) ? 'inline-flex' : 'none';
        drawFrac(x0, x1, wlUm, frac);
        if (!skipStats) updateStats(comp, S, lamLo, lamHi);
    }

    function drawFrac(x0, x1, wlUm, frac) {
        const cv = $('mixFracCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv);
        const dark = isDark();
        const m = { l: 58, r: 18, t: 10, b: 22 };
        const plotW = W - m.l - m.r, plotH = H - m.t - m.b;
        const sx = scaler(x0, x1, m.l, m.l + plotW, true);
        const sy = scaler(0, 1, m.t + plotH, m.t, false);

        g.fillStyle = dark ? 'rgba(4, 7, 16, 0.72)' : '#f8fafc';
        g.fillRect(m.l, m.t, plotW, plotH);
        g.strokeStyle = cssVar('--grid'); g.fillStyle = cssVar('--text-muted');
        g.font = '10px "Fira Code", monospace'; g.textAlign = 'right';
        for (const tv of [0, 0.5, 1]) {
            const py = sy(tv);
            g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke();
            g.fillText(`${Math.round(tv * 100)}%`, m.l - 7, py + 3);
        }

        g.save(); g.beginPath(); g.rect(m.l, m.t, plotW, plotH); g.clip();
        g.beginPath(); let started = false, lastPx = m.l;
        for (let i = 0; i < NWL; i++) {
            if (!num(frac[i])) continue;
            const px = sx(wlUm[i]), py = sy(frac[i]);
            if (!started) { g.moveTo(px, m.t + plotH); g.lineTo(px, py); started = true; }
            else g.lineTo(px, py);
            lastPx = px;
        }
        if (started) { g.lineTo(lastPx, m.t + plotH); g.closePath(); g.fillStyle = 'rgba(245, 158, 11, 0.24)'; g.fill(); }
        g.beginPath(); started = false;
        for (let i = 0; i < NWL; i++) {
            if (!num(frac[i])) { started = false; continue; }
            const px = sx(wlUm[i]), py = sy(frac[i]);
            if (!started) { g.moveTo(px, py); started = true; } else g.lineTo(px, py);
        }
        g.strokeStyle = '#f59e0b'; g.lineWidth = 1.65; g.stroke();

        if (hoverIdx >= 0 && hoverIdx < NWL && num(frac[hoverIdx])) {
            const hx = sx(wlUm[hoverIdx]), hy = sy(frac[hoverIdx]);
            g.strokeStyle = dark ? 'rgba(248,250,252,0.3)' : 'rgba(15,23,42,0.28)';
            g.setLineDash([3, 3]); g.beginPath(); g.moveTo(hx, m.t); g.lineTo(hx, m.t + plotH); g.stroke(); g.setLineDash([]);
            g.fillStyle = '#f59e0b'; g.strokeStyle = '#fff'; g.lineWidth = 1.4;
            g.beginPath(); g.arc(hx, hy, 3.6, 0, Math.PI * 2); g.fill(); g.stroke();
        }
        g.restore();

        g.strokeStyle = cssVar('--border-strong'); g.strokeRect(m.l, m.t, plotW, plotH);
        g.fillStyle = cssVar('--text-dim'); g.font = '500 10.5px Inter, sans-serif'; g.textAlign = 'center';
        g.fillText('Monochromatic AGN fraction  fAGN(λ) = α·S·FAGN / Fcomp', m.l + plotW / 2, H - 5);
    }

    function updateStats(comp, S, lamLo, lamHi) {
        const dl = $('mixPhotStats'); if (!dl) return;
        const c = calcColours(comp, state.z);
        const cls = classifyUVJ(c.vj, c.uv);
        const lacy = inLacy(c.xIrac, c.yIrac);
        const donleyBox = inDonley(c.xIrac, c.yIrac);
        const donleyStrict = inDonleyStrict(c);
        const donleyHtml = donleyStrict
            ? '<span style="color:#fb7185">Inside wedge</span>'
            : (donleyBox
                ? '<span style="color:#fbbf24" title="Falls inside 2D Donley polygon but fails monotonic flux f4.5 > f3.6, f5.8 > f4.5, f8.0 > f5.8 (Donley+12 Eq. 2)">Box only (non-mono.)</span>'
                : 'Outside');
        const fAgnInt = state.alpha / (1 + state.alpha);
        const winStr = (isFinite(lamLo) && isFinite(lamHi)) ? `${fmtUm(lamLo / 1e4)}–${fmtUm(lamHi / 1e4)} μm` : '–';
        const sStr = S > 0 ? ((S >= 0.01 && S < 1000) ? S.toFixed(2) : S.toExponential(2)) : '–';
        dl.innerHTML = [
            ['Integrated AGN share', `${(fAgnInt * 100).toFixed(1)}%`],
            ['Scale S / Window Λ', `${sStr} · ${winStr}`],
            ['UVJ class (rest)', `<span style="color:${UVJ_COLORS[cls]}">${UVJ_LABELS[cls]}</span>`],
            ['U − V  /  V − J', `${fmt(c.uv, 2)} / ${fmt(c.vj, 2)}`],
            [`u − g  /  g − r`, `${fmt(c.ug, 2)} / ${fmt(c.gr, 2)}`],
            ['IRAC log(5.8/3.6) / (8/4.5)', `${fmt(c.xIrac, 2)} / ${fmt(c.yIrac, 2)}`],
            ['Lacy (2004)', lacy ? '<span style="color:#f59e0b">Inside wedge</span>' : 'Outside'],
            ['Donley (2012)', donleyHtml],
        ].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');

        const code = $('mixCodeBox');
        if (code) code.textContent = buildPythonSnippet();
    }

    function populateSelectors() {
        const gs = $('mixGalSel');
        if (gs && !gs.options.length) {
            const byCls = { 0: [], 1: [], 2: [] };
            GALS.forEach(g => (byCls[g.cls] || byCls[1]).push(g));
            for (const [c, lbl] of [['0', 'Quiescent'], ['1', 'Star-forming'], ['2', 'Dusty']]) {
                const og = document.createElement('optgroup');
                og.label = `${lbl} (${byCls[c].length})`;
                byCls[c].forEach(g => og.appendChild(new Option(g.name, g.idx)));
                gs.appendChild(og);
            }
        }
        syncAgnSelect();
    }

    function syncAgnSelect() {
        const as = $('mixAgnSel'); if (!as) return;
        const mode = state.agnSrc;
        if (mode === 'skirtor') {
            if (as.dataset.mode !== 'skirtor') {
                as.innerHTML = '';
                for (let inc = 0; inc <= 90; inc += 10) {
                    const tag = inc < 90 - state.sk.oa ? 'Type 1' : inc === 90 - state.sk.oa ? 'Grazing' : 'Type 2';
                    as.appendChild(new Option(`i = ${inc}° (${tag})`, inc));
                }
                as.dataset.mode = 'skirtor';
            }
            as.value = String(state.sk.inc);
            if ($('mixIncRow')) $('mixIncRow').style.display = 'flex';
        } else {
            if (as.dataset.mode !== 'brown') {
                as.innerHTML = '';
                AGNS.forEach(a => as.appendChild(new Option(a.name, a.idx)));
                as.dataset.mode = 'brown';
            }
            as.value = String(state.agnIdx);
            if ($('mixIncRow')) $('mixIncRow').style.display = 'none';
        }
    }

    function syncMixerUI() {
        populateSelectors();
        if ($('mixGalSel')) $('mixGalSel').value = state.galIdx;
        if ($('mixAgnSrc')) $('mixAgnSrc').value = state.agnSrc;
        if ($('mixAlpha')) $('mixAlpha').value = state.alpha;
        if ($('mixAlphaVal')) $('mixAlphaVal').textContent = `${state.alpha.toFixed(2)} (${(100 * state.alpha / (1 + state.alpha)).toFixed(0)}%)`;
        if ($('mixZ')) $('mixZ').value = state.z;
        if ($('mixZVal')) $('mixZVal').textContent = state.z.toFixed(2);
        if ($('mixInc')) $('mixInc').value = state.sk.inc;
        if ($('mixIncVal')) {
            const i = state.sk.inc;
            $('mixIncVal').textContent = `${i}° (${i < 90 - state.sk.oa ? 'Type 1' : i === 90 - state.sk.oa ? 'Grazing' : 'Type 2'})`;
        }
        if ($('mixNorm')) $('mixNorm').value = state.norm;
        if ($('mixAgnSel')) $('mixAgnSel').dataset.mode = ''; // refresh Type 1/2 labels if oa changed
        syncAgnSelect();
        document.querySelectorAll('#mixUnitSeg button').forEach(b => b.classList.toggle('active', b.dataset.unit === state.unit));
        document.querySelectorAll('#mixFrameSeg button').forEach(b => b.classList.toggle('active', b.dataset.frame === state.frame));
    }

    function handleHover(cv, e) {
        if (!view || drag) return;
        const [px, py] = atCanvas(cv, e);
        if (px < view.m.l || px > view.m.l + view.plotW || py < 0 || py > cv.clientHeight) {
            if (hoverIdx !== -1) { hoverIdx = -1; drawSed(true); }
            hideTip(); return;
        }
        const targetUm = view.sx.inv(px);
        const lt = Math.log10(targetUm);
        let best = 0, bd = 1e9;
        for (let i = 0; i < NWL; i++) {
            const d = Math.abs(Math.log10(view.wlUm[i]) - lt);
            if (d < bd) { bd = d; best = i; }
        }
        if (best !== hoverIdx) { hoverIdx = best; drawSed(true); }
        const fA = view.frac[best];
        const zp1 = state.frame === 'obs' ? (1 + state.z) : 1;
        const restNote = state.frame === 'obs' && state.z > 0 ? ` (rest ${fmtUm(view.wlUm[best] / zp1)} μm)` : '';
        showTip(e, `λ = ${fmtUm(view.wlUm[best])} μm${restNote}`, [
            ['Composite', num(view.yComp[best]) ? (view.yComp[best] / view.ref).toExponential(2) : '–'],
            ['Host (Fgal)', num(view.yGal[best]) ? (view.yGal[best] / view.ref).toExponential(2) : '–'],
            ['AGN (scaled)', num(view.yAgn[best]) ? (view.yAgn[best] / view.ref).toExponential(2) : '–'],
            ['AGN fraction', num(fA) ? `${(fA * 100).toFixed(1)}%` : '–'],
        ]);
    }

    function bindMixer() {
        populateSelectors();
        $('mixGalSel').onchange = e => { state.galIdx = +e.target.value; G.drawAll(); };
        document.querySelectorAll('#mixGalPresets button').forEach(b => {
            b.onclick = () => {
                const idx = GALS.findIndex(g => g.code === b.dataset.preset);
                if (idx >= 0) { state.galIdx = idx; G.drawAll(); }
            };
        });
        $('mixAgnSrc').onchange = e => { state.agnSrc = e.target.value; $('mixAgnSel').dataset.mode = ''; syncAgnSelect(); G.drawAll(); };
        $('mixAgnSel').onchange = e => {
            if (state.agnSrc === 'skirtor') state.sk.inc = +e.target.value;
            else state.agnIdx = +e.target.value;
            G.drawAll();
        };
        $('mixAlpha').oninput = e => { state.alpha = +e.target.value; G.drawAll(); };
        $('mixZ').oninput = e => { state.z = +e.target.value; G.drawAll(); };
        $('mixInc').oninput = e => { state.sk.inc = +e.target.value; G.drawAll(); };
        $('mixNorm').onchange = e => { state.norm = e.target.value; G.drawAll(); };
        ['mixShowUVJ', 'mixShowUGR', 'mixShowIRAC', 'mixShowLines'].forEach(id => {
            if ($(id)) $(id).onchange = () => drawSed();
        });
        document.querySelectorAll('#mixUnitSeg button').forEach(b => b.onclick = () => { state.unit = b.dataset.unit; yZoom = null; syncMixerUI(); drawSed(); });
        document.querySelectorAll('#mixFrameSeg button').forEach(b => b.onclick = () => { state.frame = b.dataset.frame; xZoom = null; syncMixerUI(); drawSed(); });
        $('mixResetZoom').onclick = () => { xZoom = null; yZoom = null; drawSed(); };
        $('mixExportBtn').onclick = e => {
            e.stopPropagation();
            const prevHover = hoverIdx; hoverIdx = -1;
            const gal = GALS[state.galIdx].name;
            openExportMenu($('mixExportBtn'), 'mixSedCanvas', `glass_${GALS[state.galIdx].code}_a${state.alpha.toFixed(2)}`, drawSed, `GLASS: ${gal} + ${getActiveAgnLabel()} (α = ${state.alpha.toFixed(2)}, z = ${state.z.toFixed(2)})`);
            hoverIdx = prevHover;
        };
        $('mixCsvFile').onchange = e => {
            const f = e.target.files?.[0]; if (!f) return;
            parseCsvOverlay(f, ov => {
                state.overlay = ov;
                $('mixCsvClear').style.display = 'inline-flex';
                $('mixCsvLegend').style.display = 'inline-flex';
                $('mixCsvName').textContent = ov.name;
                drawSed();
            });
        };
        $('mixCsvClear').onclick = () => {
            state.overlay = null;
            $('mixCsvClear').style.display = 'none';
            $('mixCsvLegend').style.display = 'none';
            $('mixCsvFile').value = '';
            drawSed();
        };

        const cv = $('mixSedCanvas'), fcv = $('mixFracCanvas');
        cv.style.cursor = 'crosshair';
        fcv.style.cursor = 'crosshair';
        let raf = null;
        attachWheelZoom(cv, (scale, e) => {
            if (!view) return;
            const [px] = atCanvas(cv, e);
            const fx = clamp((px - view.m.l) / view.plotW, 0, 1);
            const curX = view.sx.inv(px);
            const l0 = Math.log10(view.x0), l1 = Math.log10(view.x1), lc = Math.log10(curX);
            const span = clamp((l1 - l0) * scale, 0.2, 4.2);
            xZoom = [Math.pow(10, lc - fx * span), Math.pow(10, lc + (1 - fx) * span)];
            if (!raf) raf = requestAnimationFrame(() => { raf = null; drawSed(); });
        }, { allow: e => { if (!view) return false; const [px, py] = atCanvas(cv, e); return px >= view.m.l && px <= view.m.l + view.plotW && py >= view.m.t && py <= view.m.t + view.plotH; } });

        cv.onmousedown = e => {
            if (e.button !== 0 || !view) return;
            const [px, py] = atCanvas(cv, e);
            if (px < view.m.l || px > view.m.l + view.plotW || py < view.m.t || py > view.m.t + view.plotH) return;
            drag = { x: px, y: py }; hideTip();
        };
        cv.onmousemove = e => {
            if (drag) { const [px, py] = atCanvas(cv, e); drag.x2 = clamp(px, view.m.l, view.m.l + view.plotW); drag.y2 = clamp(py, view.m.t, view.m.t + view.plotH); drawSed(true); return; }
            handleHover(cv, e);
        };
        cv.onmouseup = e => {
            const d = drag; drag = null;
            if (!d || !view || d.x2 == null) return;
            if (Math.abs(d.x2 - d.x) > 12 && Math.abs(d.y2 - d.y) > 12) {
                const a = view.sx.inv(d.x), b = view.sx.inv(d.x2);
                const c = view.sy.inv(d.y), k = view.sy.inv(d.y2);
                xZoom = a < b ? [a, b] : [b, a];
                yZoom = c < k ? [c, k] : [k, c];
            }
            drawSed();
        };
        cv.onmouseleave = () => { drag = null; if (hoverIdx !== -1) { hoverIdx = -1; drawSed(true); } hideTip(); };
        cv.ondblclick = () => { xZoom = null; yZoom = null; drawSed(true); };

        fcv.onmousemove = e => handleHover(fcv, e);
        fcv.onmouseleave = () => { if (hoverIdx !== -1) { hoverIdx = -1; drawSed(true); } hideTip(); };
    }

    G.clearMixerZoom = () => { xZoom = null; yZoom = null; };
    G.drawMixer = () => { syncMixerUI(); drawSed(); };
    G.bindMixer = bindMixer;
})(window.GL);
