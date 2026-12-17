/* GLASS Lab — View 1: Composite SED Mixer & AGN Flux Fraction */
(function (G) {
    'use strict';
    if (!G || !G.ready) return;
    const {
        WL, NWL, GALS, AGNS, FILTERS, state,
        UVJ_LABELS, UVJ_COLORS,
        $, num, clamp, fmt,
        getGalFlux, getActiveAgnFlux, getActiveAgnLabel,
        createComposite, calcColours, classifyUVJ, inLacy, inDonley, convertUnit,
        buildPythonSnippet, isDark, cssVar, setup, scaler, atCanvas,
        showTip, hideTip, attachWheelZoom, openExportMenu, parseCsvOverlay
    } = G;

    const FEATURES = [
        [0.1216, 'Lyα'],
        [0.400, '4000 Å'],
        [0.6563, 'Hα'],
        [1.6, '1.6 μm bump'],
        [3.3, 'PAH 3.3'],
        [6.2, 'PAH 6.2'],
        [7.7, 'PAH 7.7'],
        [9.7, 'Si 9.7'],
        [11.3, 'PAH 11.3'],
        [18.0, 'Si 18'],
    ];

    let xZoom = null; // [minUm, maxUm]
    let yZoom = null; // [minLogY, maxLogY]
    let view = null;
    let lastComp = null;

    function fmtUm(um) {
        if (um >= 100) return um.toFixed(0);
        if (um >= 10) return um.toFixed(0);
        if (um >= 1) return um.toFixed(1).replace(/\.0$/, '');
        return um.toFixed(2).replace(/0$/, '');
    }

    function drawSed() {
        const cv = $('mixSedCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv);
        const dark = isDark();
        const m = { l: 58, r: 18, t: 20, b: 36 };
        const plotW = W - m.l - m.r, plotH = H - m.t - m.b;

        const galF = getGalFlux(state.galIdx);
        const agnF = getActiveAgnFlux();
        const { comp, agnScaled, frac, S } = createComposite(galF, agnF, state.alpha, state.norm);
        lastComp = { comp, agnScaled, frac, galF, S };

        const zp1 = state.frame === 'obs' ? (1 + state.z) : 1;
        const unit = state.unit;

        // Convert valid points for display (wavelength in microns)
        const wlUm = new Float64Array(NWL);
        const yComp = new Float64Array(NWL);
        const yGal = new Float64Array(NWL);
        const yAgn = new Float64Array(NWL);
        let yMax = -1e9, yMin = 1e9;
        for (let i = 0; i < NWL; i++) {
            const lamA = WL[i] * zp1;
            wlUm[i] = lamA / 1e4;
            const vc = convertUnit(lamA, comp[i] / zp1, unit);
            const vg = convertUnit(lamA, galF[i] / zp1, unit);
            const va = convertUnit(lamA, agnScaled[i] / zp1, unit);
            yComp[i] = vc; yGal[i] = vg; yAgn[i] = va;
            if (num(vc) && vc > 0) {
                const lv = Math.log10(vc);
                if (lv > yMax) yMax = lv;
                if (lv < yMin) yMin = lv;
            }
        }
        if (!isFinite(yMax)) return;
        // Normalise display curves so peak composite = 1 (0 dex)
        const ref = Math.pow(10, yMax);
        const x0 = xZoom ? xZoom[0] : (0.11 * Math.min(zp1, 2.5));
        const x1 = xZoom ? xZoom[1] : (220 * Math.min(zp1, 2.5));
        const ly0 = yZoom ? yZoom[0] : -3.8;
        const ly1 = yZoom ? yZoom[1] : 0.35;

        const sx = scaler(x0, x1, m.l, m.l + plotW, true);
        const sy = scaler(ly0, ly1, m.t + plotH, m.t, false);
        view = { sx, sy, m, plotW, plotH, x0, x1, ly0, ly1, ref, wlUm, yComp, yGal, yAgn, frac };

        // Plot background
        g.fillStyle = dark ? 'rgba(4, 7, 16, 0.72)' : '#f8fafc';
        g.fillRect(m.l, m.t, plotW, plotH);

        // Grid & ticks
        g.strokeStyle = cssVar('--grid');
        g.lineWidth = 1;
        g.fillStyle = cssVar('--text-muted');
        g.font = '10.5px "Fira Code", monospace';
        g.textAlign = 'center';
        const xTicks = [0.1, 0.2, 0.3, 0.5, 1, 2, 3, 5, 10, 20, 30, 50, 100, 200, 500];
        for (const tv of xTicks) {
            if (tv < x0 * 1.02 || tv > x1 * 0.98) continue;
            const px = sx(tv);
            g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
            g.fillText(fmtUm(tv), px, m.t + plotH + 15);
        }
        g.textAlign = 'right';
        for (let lv = Math.ceil(ly0); lv <= Math.floor(ly1); lv++) {
            const py = sy(lv);
            g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke();
            g.fillText(lv === 0 ? '1' : `10^${lv}`, m.l - 7, py + 3.5);
        }

        // Clip inside plot
        g.save();
        g.beginPath(); g.rect(m.l, m.t, plotW, plotH); g.clip();

        // Filter overlays
        const showFilters = [];
        if ($('mixShowUVJ')?.checked) showFilters.push('U', 'V', 'J');
        if ($('mixShowUGR')?.checked) showFilters.push('u', 'g', 'r');
        if ($('mixShowIRAC')?.checked) showFilters.push('3.6', '4.5', '5.8', '8.0');
        for (const fk of showFilters) {
            const pb = FILTERS[fk]; if (!pb) continue;
            g.beginPath();
            for (let i = 0; i < pb.w.length; i++) {
                const px = sx(pb.w[i] / 1e4);
                const py = m.t + plotH - pb.t[i] * plotH * 0.19;
                i ? g.lineTo(px, py) : g.moveTo(px, py);
            }
            g.lineTo(sx(pb.w[pb.w.length - 1] / 1e4), m.t + plotH);
            g.lineTo(sx(pb.w[0] / 1e4), m.t + plotH);
            g.closePath();
            g.fillStyle = pb.color;
            g.globalAlpha = dark ? 0.16 : 0.14;
            g.fill();
            g.globalAlpha = 0.7;
            g.strokeStyle = pb.color;
            g.lineWidth = 1;
            g.stroke();
            g.globalAlpha = 0.9;
            g.font = '600 9.5px "Fira Code", monospace';
            g.textAlign = 'center';
            g.fillText(fk, sx(pb.lamEff / 1e4), m.t + plotH - 5);
        }
        g.globalAlpha = 1;

        // Spectral feature vertical guides
        if ($('mixShowLines')?.checked) {
            g.font = '10px Inter, sans-serif';
            g.textAlign = 'left';
            for (const [fUm, lbl] of FEATURES) {
                const lum = fUm * zp1;
                if (lum < x0 || lum > x1) continue;
                const px = sx(lum);
                g.strokeStyle = dark ? 'rgba(148,163,184,0.22)' : 'rgba(15,23,42,0.16)';
                g.setLineDash([2, 3]);
                g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
                g.setLineDash([]);
                g.save();
                g.translate(px + 3, m.t + 11);
                g.fillStyle = cssVar('--text-muted');
                g.fillText(lbl, 0, 0);
                g.restore();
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
                const lv = Math.log10(v / ref);
                const px = sx(wlUm[i]), py = sy(lv);
                if (!started) { g.moveTo(px, py); started = true; } else g.lineTo(px, py);
            }
            g.stroke();
            g.restore();
        };

        drawCurve(yGal, '#34d399', 1.5, null, 0.85);
        if (state.alpha > 0.001) drawCurve(yAgn, '#f59e0b', 1.5, [5, 3], 0.88);
        drawCurve(yComp, dark ? '#38bdf8' : '#0284c7', 2.4, null, 1.0);

        // Optional CSV overlay (normalised to median composite overlap)
        if (state.overlay) {
            const ov = state.overlay;
            const ratios = [];
            for (let i = 0; i < ov.wl.length; i++) {
                const u = ov.wl[i] / 1e4;
                const fv = convertUnit(ov.wl[i], ov.fl[i], unit);
                if (!num(fv) || fv <= 0) continue;
                // find nearest wlUm
                if (u >= 0.4 && u <= 5.0) ratios.push(fv);
            }
            const ovScale = ratios.length ? ratios.sort((a, b) => a - b)[ratios.length >> 1] : Math.max(...ov.fl.map((f, i) => convertUnit(ov.wl[i], f, unit) || 0));
            if (ovScale > 0) {
                g.fillStyle = '#fb7185';
                for (let i = 0; i < ov.wl.length; i++) {
                    const fv = convertUnit(ov.wl[i], ov.fl[i], unit);
                    if (!num(fv) || fv <= 0) continue;
                    const px = sx(ov.wl[i] / 1e4), py = sy(Math.log10(fv / ovScale) - 0.15);
                    if (px < m.l || px > m.l + plotW || py < m.t || py > m.t + plotH) continue;
                    g.beginPath(); g.arc(px, py, 2.3, 0, Math.PI * 2); g.fill();
                }
            }
        }
        g.restore();

        // Border & axis titles
        g.strokeStyle = cssVar('--border-strong');
        g.lineWidth = 1;
        g.strokeRect(m.l, m.t, plotW, plotH);
        g.fillStyle = cssVar('--text-dim');
        g.font = '500 11px Inter, sans-serif';
        g.textAlign = 'center';
        g.fillText(`${state.frame === 'obs' ? 'Observed' : 'Rest-frame'} wavelength [μm]`, m.l + plotW / 2, H - 5);
        g.save();
        g.translate(15, m.t + plotH / 2);
        g.rotate(-Math.PI / 2);
        const yLbl = unit === 'lfl' ? 'Normalised λF_λ' : (unit === 'fnu' ? 'Normalised F_ν' : 'Normalised F_λ');
        g.fillText(yLbl, 0, 0);
        g.restore();

        if ($('mixResetZoom')) $('mixResetZoom').style.display = (xZoom || yZoom) ? 'inline-flex' : 'none';
        drawFrac(x0, x1, wlUm, frac);
        updateStats(comp);
    }

    function drawFrac(x0, x1, wlUm, frac) {
        const cv = $('mixFracCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv);
        const dark = isDark();
        const m = { l: 58, r: 18, t: 10, b: 22 };
        const plotW = W - m.l - m.r, plotH = H - m.t - m.b;
        const sx = scaler(x0, x1, m.l, m.l + plotW, true);
        const sy = scaler(0, 1, m.t + plotH, m.t, false);

        g.fillStyle = dark ? 'rgba(4, 7, 16, 0.65)' : '#f8fafc';
        g.fillRect(m.l, m.t, plotW, plotH);
        g.strokeStyle = cssVar('--grid');
        g.fillStyle = cssVar('--text-muted');
        g.font = '10px "Fira Code", monospace';
        g.textAlign = 'right';
        for (const tv of [0, 0.5, 1]) {
            const py = sy(tv);
            g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke();
            g.fillText(`${Math.round(tv * 100)}%`, m.l - 7, py + 3);
        }

        g.save();
        g.beginPath(); g.rect(m.l, m.t, plotW, plotH); g.clip();
        g.beginPath();
        let started = false, lastPx = m.l;
        for (let i = 0; i < NWL; i++) {
            if (!num(frac[i])) continue;
            const px = sx(wlUm[i]), py = sy(frac[i]);
            if (!started) { g.moveTo(px, m.t + plotH); g.lineTo(px, py); started = true; }
            else g.lineTo(px, py);
            lastPx = px;
        }
        if (started) {
            g.lineTo(lastPx, m.t + plotH);
            g.closePath();
            g.fillStyle = 'rgba(245, 158, 11, 0.24)';
            g.fill();
        }
        g.beginPath(); started = false;
        for (let i = 0; i < NWL; i++) {
            if (!num(frac[i])) { started = false; continue; }
            const px = sx(wlUm[i]), py = sy(frac[i]);
            if (!started) { g.moveTo(px, py); started = true; } else g.lineTo(px, py);
        }
        g.strokeStyle = '#f59e0b';
        g.lineWidth = 1.6;
        g.stroke();
        g.restore();

        g.strokeStyle = cssVar('--border-strong');
        g.strokeRect(m.l, m.t, plotW, plotH);
        g.fillStyle = cssVar('--text-dim');
        g.font = '500 10px Inter, sans-serif';
        g.textAlign = 'center';
        g.fillText('AGN flux fraction f_AGN(λ) = α·S·F_AGN / F_comp', m.l + plotW / 2, H - 5);
    }

    function updateStats(comp) {
        const dl = $('mixPhotStats'); if (!dl) return;
        const c = calcColours(comp, state.z);
        const cls = classifyUVJ(c.vj, c.uv);
        const lacy = inLacy(c.xIrac, c.yIrac);
        const donley = inDonley(c.xIrac, c.yIrac);
        const fAgnInt = state.alpha / (1 + state.alpha);
        dl.innerHTML = [
            ['Integrated f_AGN', `${(fAgnInt * 100).toFixed(1)}%`],
            ['UVJ class', `<span style="color:${UVJ_COLORS[cls]}">${UVJ_LABELS[cls]}</span>`],
            ['U − V (rest AB)', fmt(c.uv, 2)],
            ['V − J (rest AB)', fmt(c.vj, 2)],
            [`u − g (z=${state.z.toFixed(1)})`, fmt(c.ug, 2)],
            [`g − r (z=${state.z.toFixed(1)})`, fmt(c.gr, 2)],
            ['Lacy (2004)', lacy ? '<span style="color:#f59e0b">AGN wedge</span>' : 'Outside'],
            ['Donley (2012)', donley ? '<span style="color:#fb7185">AGN wedge</span>' : 'Outside'],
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
        as.innerHTML = '';
        if (state.agnSrc === 'skirtor') {
            [0, 30, 60, 90].forEach(inc => {
                const tag = inc === 0 ? 'Type 1 (i=0°)' : inc === 90 ? 'Type 2 (i=90°)' : `Intermediate (i=${inc}°)`;
                as.appendChild(new Option(tag, inc));
            });
            as.value = [0, 30, 60, 90].includes(state.sk.inc) ? state.sk.inc : '';
            if ($('mixIncRow')) $('mixIncRow').style.display = 'flex';
        } else {
            AGNS.forEach(a => as.appendChild(new Option(a.name, a.idx)));
            as.value = state.agnIdx;
            if ($('mixIncRow')) $('mixIncRow').style.display = 'none';
        }
    }

    function syncMixerUI() {
        populateSelectors();
        if ($('mixGalSel')) $('mixGalSel').value = state.galIdx;
        if ($('mixAgnSrc')) $('mixAgnSrc').value = state.agnSrc;
        if ($('mixAlpha')) $('mixAlpha').value = state.alpha;
        if ($('mixAlphaVal')) $('mixAlphaVal').textContent = state.alpha.toFixed(2);
        if ($('mixZ')) $('mixZ').value = state.z;
        if ($('mixZVal')) $('mixZVal').textContent = state.z.toFixed(2);
        if ($('mixInc')) $('mixInc').value = state.sk.inc;
        if ($('mixIncVal')) {
            const i = state.sk.inc;
            $('mixIncVal').textContent = `${i}° (${i < 90 - state.sk.oa ? 'Type 1' : i === 90 - state.sk.oa ? 'Grazing' : 'Type 2'})`;
        }
        if ($('mixNorm')) $('mixNorm').value = state.norm;
        syncAgnSelect();
        document.querySelectorAll('#mixUnitSeg button').forEach(b => b.classList.toggle('active', b.dataset.unit === state.unit));
        document.querySelectorAll('#mixFrameSeg button').forEach(b => b.classList.toggle('active', b.dataset.frame === state.frame));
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
        $('mixAgnSrc').onchange = e => { state.agnSrc = e.target.value; syncAgnSelect(); G.drawAll(); };
        $('mixAgnSel').onchange = e => {
            if (state.agnSrc === 'skirtor') { state.sk.inc = +e.target.value; }
            else { state.agnIdx = +e.target.value; }
            G.drawAll();
        };
        $('mixAlpha').oninput = e => { state.alpha = +e.target.value; G.drawAll(); };
        $('mixZ').oninput = e => { state.z = +e.target.value; G.drawAll(); };
        $('mixInc').oninput = e => { state.sk.inc = +e.target.value; G.drawAll(); };
        $('mixNorm').onchange = e => { state.norm = e.target.value; G.drawAll(); };
        ['mixShowUVJ', 'mixShowUGR', 'mixShowIRAC', 'mixShowLines'].forEach(id => {
            if ($(id)) $(id).onchange = () => drawSed();
        });
        document.querySelectorAll('#mixUnitSeg button').forEach(b => b.onclick = () => { state.unit = b.dataset.unit; syncMixerUI(); drawSed(); });
        document.querySelectorAll('#mixFrameSeg button').forEach(b => b.onclick = () => { state.frame = b.dataset.frame; xZoom = null; syncMixerUI(); drawSed(); });
        $('mixResetZoom').onclick = () => { xZoom = null; yZoom = null; drawSed(); };
        $('mixExportBtn').onclick = e => {
            e.stopPropagation();
            const gal = GALS[state.galIdx].name;
            openExportMenu($('mixExportBtn'), 'mixSedCanvas', `glass_${GALS[state.galIdx].code}_a${state.alpha.toFixed(2)}`, drawSed, `GLASS: ${gal} + ${getActiveAgnLabel()} (α=${state.alpha.toFixed(2)}, z=${state.z.toFixed(2)})`);
        };
        $('mixCsvFile').onchange = e => {
            const f = e.target.files?.[0]; if (!f) return;
            parseCsvOverlay(f, ov => {
                state.overlay = ov;
                $('mixCsvClear').style.display = 'inline-flex';
                $('mixCsvLegend').style.display = 'inline';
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

        const cv = $('mixSedCanvas');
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
        cv.ondblclick = () => { xZoom = null; yZoom = null; drawSed(); };
        cv.onmousemove = e => {
            if (!view) return;
            const [px, py] = atCanvas(cv, e);
            if (px < view.m.l || px > view.m.l + view.plotW || py < view.m.t || py > view.m.t + view.plotH) { hideTip(); return; }
            const targetUm = view.sx.inv(px);
            let best = 0, bd = 1e9;
            for (let i = 0; i < NWL; i++) {
                const d = Math.abs(Math.log10(view.wlUm[i]) - Math.log10(targetUm));
                if (d < bd) { bd = d; best = i; }
            }
            const fA = view.frac[best];
            showTip(e, `λ = ${fmtUm(view.wlUm[best])} μm`, [
                ['Composite', num(view.yComp[best]) ? (view.yComp[best] / view.ref).toExponential(2) : '–'],
                ['Host (F_gal)', num(view.yGal[best]) ? (view.yGal[best] / view.ref).toExponential(2) : '–'],
                ['AGN (scaled)', num(view.yAgn[best]) ? (view.yAgn[best] / view.ref).toExponential(2) : '–'],
                ['f_AGN(λ)', num(fA) ? `${(fA * 100).toFixed(1)}%` : '–'],
            ]);
        };
        cv.onmouseleave = hideTip;
    }

    G.drawMixer = () => { syncMixerUI(); drawSed(); };
    G.bindMixer = bindMixer;
})(window.GL);
