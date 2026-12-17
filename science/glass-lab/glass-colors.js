/* GLASS Lab — View 3: UVJ, IRAC Lacy/Donley & ugr Colour-Colour Wedges + Ensemble Tracks */
(function (G) {
    'use strict';
    if (!G || !G.ready) return;
    const {
        GALS, state, UVJ_LABELS, UVJ_COLORS,
        $, num, fmt,
        getGalFlux, getActiveAgnFlux, createComposite, calcColours,
        classifyUVJ, inLacy, inDonley,
        isDark, cssVar, setup, scaler, linTicks, openExportMenu
    } = G;

    // Cache ensemble colours keyed by (agnKey | alpha | z | norm) for snappy dragging
    let ensCacheKey = '';
    let ensCache = null;

    function getEnsemble() {
        const agnKey = state.agnSrc === 'brown'
            ? 'b' + state.agnIdx
            : `s${state.sk.t}_${state.sk.p}_${state.sk.q}_${state.sk.oa}_${state.sk.inc}`;
        const key = `${agnKey}|${state.alpha.toFixed(2)}|${state.z.toFixed(2)}|${state.norm}`;
        if (key === ensCacheKey && ensCache) return ensCache;
        const agnF = getActiveAgnFlux();
        const pts = [];
        for (const gal of GALS) {
            const gf = getGalFlux(gal.idx);
            const c0 = calcColours(gf, state.z);
            const c = state.alpha > 0.001
                ? calcColours(createComposite(gf, agnF, state.alpha, state.norm).comp, state.z)
                : c0;
            pts.push({ gal, c0, c });
        }
        ensCacheKey = key;
        ensCache = pts;
        return pts;
    }

    function drawPlane(cvId, cfg) {
        const cv = $(cvId); if (!cv) return;
        const [g, W, H] = setup(cv);
        const dark = isDark();
        const m = { l: 46, r: 14, t: 14, b: 36 };
        const plotW = W - m.l - m.r, plotH = H - m.t - m.b;
        const sx = scaler(cfg.x0, cfg.x1, m.l, m.l + plotW, false);
        const sy = scaler(cfg.y0, cfg.y1, m.t + plotH, m.t, false);

        g.fillStyle = dark ? 'rgba(4,7,16,0.72)' : '#f8fafc';
        g.fillRect(m.l, m.t, plotW, plotH);

        g.strokeStyle = cssVar('--grid'); g.lineWidth = 1;
        g.fillStyle = cssVar('--text-muted'); g.font = '10px "Fira Code", monospace';
        g.textAlign = 'center';
        for (const tv of linTicks(cfg.x0, cfg.x1, 4)) {
            const px = sx(tv);
            g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
            g.fillText(tv.toFixed(1).replace(/\.0$/, ''), px, m.t + plotH + 14);
        }
        g.textAlign = 'right';
        for (const tv of linTicks(cfg.y0, cfg.y1, 4)) {
            const py = sy(tv);
            g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke();
            g.fillText(tv.toFixed(1).replace(/\.0$/, ''), m.l - 6, py + 3);
        }

        g.save(); g.beginPath(); g.rect(m.l, m.t, plotW, plotH); g.clip();

        // Selection regions
        if (cfg.drawRegions) cfg.drawRegions(g, sx, sy, dark);

        // Ensemble
        if (cfg.showEns) {
            for (const p of cfg.ens) {
                const x = cfg.getX(p.c), y = cfg.getY(p.c);
                const x0 = cfg.getX(p.c0), y0 = cfg.getY(p.c0);
                if (!num(x) || !num(y)) continue;
                const col = UVJ_COLORS[p.gal.cls] || '#94a3b8';
                if (cfg.showVec && state.alpha > 0.01 && num(x0) && num(y0)) {
                    g.strokeStyle = col; g.globalAlpha = 0.28; g.lineWidth = 1;
                    g.beginPath(); g.moveTo(sx(x0), sy(y0)); g.lineTo(sx(x), sy(y)); g.stroke();
                }
                g.fillStyle = col; g.globalAlpha = 0.55;
                g.beginPath(); g.arc(sx(x), sy(y), 2.5, 0, Math.PI * 2); g.fill();
            }
            g.globalAlpha = 1;
        }

        // z = 0..4 track
        if (cfg.zTrack && cfg.zTrack.length > 1) {
            g.strokeStyle = '#a78bfa'; g.lineWidth = 1.6; g.setLineDash([4, 3]);
            g.beginPath(); let st = false;
            for (const pt of cfg.zTrack) {
                if (!num(pt.x) || !num(pt.y)) { st = false; continue; }
                const px = sx(pt.x), py = sy(pt.y);
                if (!st) { g.moveTo(px, py); st = true; } else g.lineTo(px, py);
            }
            g.stroke(); g.setLineDash([]);
        }

        // alpha = 0..1 track
        if (cfg.aTrack && cfg.aTrack.length > 1) {
            g.strokeStyle = '#f59e0b'; g.lineWidth = 2;
            g.beginPath(); let st = false;
            for (const pt of cfg.aTrack) {
                if (!num(pt.x) || !num(pt.y)) { st = false; continue; }
                const px = sx(pt.x), py = sy(pt.y);
                if (!st) { g.moveTo(px, py); st = true; } else g.lineTo(px, py);
            }
            g.stroke();
            for (let i = 0; i < cfg.aTrack.length; i++) {
                const pt = cfg.aTrack[i];
                if (!num(pt.x) || !num(pt.y)) continue;
                g.fillStyle = i === 0 ? '#34d399' : (i === cfg.aTrack.length - 1 ? '#fb7185' : '#f59e0b');
                g.beginPath(); g.arc(sx(pt.x), sy(pt.y), i === 0 || i === cfg.aTrack.length - 1 ? 3.2 : 2.1, 0, Math.PI * 2); g.fill();
            }
        }

        // Current active host+AGN marker
        const ax = cfg.getX(cfg.activeC), ay = cfg.getY(cfg.activeC);
        if (num(ax) && num(ay)) {
            const px = sx(ax), py = sy(ay);
            g.strokeStyle = '#38bdf8'; g.lineWidth = 2;
            g.beginPath(); g.arc(px, py, 7, 0, Math.PI * 2); g.stroke();
            g.fillStyle = '#ffffff';
            g.beginPath(); g.arc(px, py, 3.4, 0, Math.PI * 2); g.fill();
        }
        g.restore();

        g.strokeStyle = cssVar('--border-strong'); g.strokeRect(m.l, m.t, plotW, plotH);
        g.fillStyle = cssVar('--text-dim'); g.font = '500 10.5px Inter, sans-serif';
        g.textAlign = 'center'; g.fillText(cfg.xLbl, m.l + plotW / 2, H - 6);
        g.save(); g.translate(13, m.t + plotH / 2); g.rotate(-Math.PI / 2);
        g.fillText(cfg.yLbl, 0, 0); g.restore();
    }

    function drawColors() {
        const showEns = $('colShowEns')?.checked;
        const showVec = $('colShowVec')?.checked;
        const showAT = $('colShowAlphaTrack')?.checked;
        const showZT = $('colShowZTrack')?.checked;

        const ens = getEnsemble();
        const gf = getGalFlux(state.galIdx);
        const agnF = getActiveAgnFlux();
        const activeC = calcColours(createComposite(gf, agnF, state.alpha, state.norm).comp, state.z);

        // Compute tracks for active galaxy
        const aTrackC = showAT ? Array.from({ length: 11 }, (_, i) => {
            const a = i * 0.1;
            return calcColours(createComposite(gf, agnF, a, state.norm).comp, state.z);
        }) : [];
        const zTrackC = showZT ? Array.from({ length: 21 }, (_, i) => {
            const z = i * 0.2;
            return calcColours(createComposite(gf, agnF, state.alpha, state.norm).comp, z);
        }) : [];

        // Live completeness & contamination stats
        let nQ0 = 0, nQOut = 0, nValidIrac = 0, nLacy = 0, nDonley = 0;
        for (const p of ens) {
            if (p.gal.cls === 0) {
                nQ0++;
                if (classifyUVJ(p.c.vj, p.c.uv) !== 0) nQOut++;
            }
            if (num(p.c.xIrac) && num(p.c.yIrac)) {
                nValidIrac++;
                if (inLacy(p.c.xIrac, p.c.yIrac)) nLacy++;
                if (inDonley(p.c.xIrac, p.c.yIrac)) nDonley++;
            }
        }
        if ($('metQOut')) $('metQOut').textContent = nQ0 ? `${nQOut}/${nQ0} (${Math.round(100 * nQOut / nQ0)}%)` : '–';
        if ($('metLacy')) $('metLacy').textContent = nValidIrac ? `${nLacy}/${nValidIrac} (${Math.round(100 * nLacy / nValidIrac)}%)` : '–';
        if ($('metDonley')) $('metDonley').textContent = nValidIrac ? `${nDonley}/${nValidIrac} (${Math.round(100 * nDonley / nValidIrac)}%)` : '–';
        if ($('metActive')) {
            const cls = classifyUVJ(activeC.vj, activeC.uv);
            const flags = [UVJ_LABELS[cls], inDonley(activeC.xIrac, activeC.yIrac) ? 'Donley' : inLacy(activeC.xIrac, activeC.yIrac) ? 'Lacy' : null].filter(Boolean);
            $('metActive').textContent = flags.join(' · ');
        }

        // 1. UVJ
        drawPlane('colUvjCanvas', {
            x0: -0.4, x1: 2.3, y0: -0.2, y1: 2.5,
            xLbl: 'V − J (rest AB)', yLbl: 'U − V (rest AB)',
            ens, showEns, showVec, activeC,
            getX: c => c.vj, getY: c => c.uv,
            aTrack: aTrackC.map(c => ({ x: c.vj, y: c.uv })),
            drawRegions: (g, sx, sy) => {
                // Quiescent box
                const verts = [[-0.5, 1.3], [0.85, 1.3], [1.6, 1.95], [1.6, 2.5], [-0.5, 2.5]];
                g.beginPath();
                verts.forEach(([x, y], i) => i ? g.lineTo(sx(x), sy(y)) : g.moveTo(sx(x), sy(y)));
                g.closePath();
                g.fillStyle = 'rgba(251, 113, 133, 0.12)'; g.fill();
                g.strokeStyle = 'rgba(251, 113, 133, 0.72)'; g.lineWidth = 1.4; g.stroke();
                // Dusty split V-J = 1.2
                g.strokeStyle = 'rgba(245, 158, 11, 0.5)'; g.setLineDash([4, 3]);
                g.beginPath(); g.moveTo(sx(1.2), sy(-0.2)); g.lineTo(sx(1.2), sy(1.3 + (0.65 / 0.75) * 0.35)); g.stroke();
                g.setLineDash([]);
                g.font = '600 9.5px Inter, sans-serif'; g.fillStyle = 'rgba(251,113,133,0.85)'; g.textAlign = 'left';
                g.fillText('Quiescent', sx(-0.28), sy(2.28));
                g.fillStyle = 'rgba(56,189,248,0.8)'; g.fillText('Star-forming', sx(-0.28), sy(0.05));
                g.fillStyle = 'rgba(245,158,11,0.85)'; g.fillText('Dusty', sx(1.32), sy(0.05));
            }
        });

        // 2. IRAC Lacy + Donley
        drawPlane('colIracCanvas', {
            x0: -0.7, x1: 1.0, y0: -0.7, y1: 1.1,
            xLbl: 'log₁₀(f₅.₈ / f₃.₆)', yLbl: 'log₁₀(f₈.₀ / f₄.₅)',
            ens, showEns, showVec, activeC,
            getX: c => c.xIrac, getY: c => c.yIrac,
            aTrack: aTrackC.map(c => ({ x: c.xIrac, y: c.yIrac })),
            zTrack: zTrackC.map(c => ({ x: c.xIrac, y: c.yIrac })),
            drawRegions: (g, sx, sy) => {
                // Lacy (2004): x > -0.1, y > -0.2, y <= 0.8x + 0.5
                const lacy = [[-0.1, -0.2], [1.2, -0.2], [1.2, 1.46], [-0.1, 0.42]];
                g.beginPath(); lacy.forEach(([x, y], i) => i ? g.lineTo(sx(x), sy(y)) : g.moveTo(sx(x), sy(y))); g.closePath();
                g.fillStyle = 'rgba(245, 158, 11, 0.10)'; g.fill();
                g.strokeStyle = 'rgba(245, 158, 11, 0.68)'; g.lineWidth = 1.3; g.stroke();
                // Donley (2012): x >= 0.08, y >= 0.15, 1.21x - 0.27 <= y <= 1.21x + 0.27
                const don = [[0.08, 0.15], [0.347, 0.15], [1.2, 1.182], [1.2, 1.722], [0.08, 0.367]];
                g.beginPath(); don.forEach(([x, y], i) => i ? g.lineTo(sx(x), sy(y)) : g.moveTo(sx(x), sy(y))); g.closePath();
                g.fillStyle = 'rgba(251, 113, 133, 0.14)'; g.fill();
                g.strokeStyle = 'rgba(251, 113, 133, 0.78)'; g.lineWidth = 1.3; g.setLineDash([3, 2]); g.stroke();
                g.setLineDash([]);
                g.font = '600 9.5px Inter, sans-serif'; g.textAlign = 'left';
                g.fillStyle = 'rgba(245,158,11,0.85)'; g.fillText('Lacy', sx(0.55), sy(-0.08));
                g.fillStyle = 'rgba(251,113,133,0.9)'; g.fillText('Donley', sx(0.14), sy(0.28));
            }
        });

        // 3. Optical ugr
        drawPlane('colUgrCanvas', {
            x0: -0.5, x1: 2.8, y0: -0.4, y1: 1.8,
            xLbl: 'g − r (obs AB)', yLbl: 'u − g (obs AB)',
            ens, showEns, showVec, activeC,
            getX: c => c.gr, getY: c => c.ug,
            aTrack: aTrackC.map(c => ({ x: c.gr, y: c.ug })),
            zTrack: zTrackC.map(c => ({ x: c.gr, y: c.ug })),
        });
    }

    function syncColorsUI() {
        if ($('colAlpha')) $('colAlpha').value = state.alpha;
        if ($('colAlphaVal')) $('colAlphaVal').textContent = state.alpha.toFixed(2);
        if ($('colZ')) $('colZ').value = state.z;
        if ($('colZVal')) $('colZVal').textContent = state.z.toFixed(2);
    }

    function bindColors() {
        $('colAlpha').oninput = e => { state.alpha = +e.target.value; G.drawAll(); };
        $('colZ').oninput = e => { state.z = +e.target.value; G.drawAll(); };
        ['colShowEns', 'colShowVec', 'colShowAlphaTrack', 'colShowZTrack'].forEach(id => {
            if ($(id)) $(id).onchange = drawColors;
        });
        $('colExpUVJ').onclick = e => { e.stopPropagation(); openExportMenu($('colExpUVJ'), 'colUvjCanvas', 'glass_uvj', drawColors, `GLASS UVJ (α=${state.alpha.toFixed(2)})`); };
        $('colExpIRAC').onclick = e => { e.stopPropagation(); openExportMenu($('colExpIRAC'), 'colIracCanvas', 'glass_irac_lacy', drawColors, `GLASS IRAC Lacy/Donley (α=${state.alpha.toFixed(2)}, z=${state.z.toFixed(2)})`); };
        $('colExpUGR').onclick = e => { e.stopPropagation(); openExportMenu($('colExpUGR'), 'colUgrCanvas', 'glass_ugr', drawColors, `GLASS ugr (α=${state.alpha.toFixed(2)}, z=${state.z.toFixed(2)})`); };
    }

    G.drawColors = () => { syncColorsUI(); drawColors(); };
    G.bindColors = bindColors;
})(window.GL);
