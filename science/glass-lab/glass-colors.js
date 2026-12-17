/* GLASS Lab - View 3: UVJ, IRAC Lacy/Donley & ugr Colour-Colour Wedges + Ensemble Tracks */
(function (G) {
    'use strict';
    if (!G || !G.ready) return;
    const {
        GALS, AGNS, state, UVJ_LABELS, UVJ_COLORS,
        $, num, fmt, haloText,
        getGalFlux, getActiveAgnFlux, getActiveAgnLabel, getSkirtorFlux, createComposite, calcColours,
        classifyUVJ, inLacy, inDonley, inDonleyStrict,
        isDark, cssVar, setup, scaler, linTicks, atCanvas, showTip, hideTip, openExportMenu
    } = G;

    let ensCacheKey = '';
    let ensCache = null;
    const hitMaps = {}; // cvId -> { pts: [{ px, py, gal, c }], alphaPts: [{ px, py, a }] }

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
        const m = { l: 48, r: 14, t: 14, b: 36 };
        const plotW = W - m.l - m.r, plotH = H - m.t - m.b;
        const sx = scaler(cfg.x0, cfg.x1, m.l, m.l + plotW, false);
        const sy = scaler(cfg.y0, cfg.y1, m.t + plotH, m.t, false);

        const hits = { pts: [], alphaPts: [], xLbl: cfg.xLbl, yLbl: cfg.yLbl, getX: cfg.getX, getY: cfg.getY };
        hitMaps[cvId] = hits;

        g.fillStyle = dark ? 'rgba(4,7,16,0.78)' : '#f8fafc';
        g.fillRect(m.l, m.t, plotW, plotH);

        g.strokeStyle = cssVar('--grid'); g.lineWidth = 1;
        g.fillStyle = cssVar('--text-muted'); g.font = '10px "Fira Code", monospace';
        g.textAlign = 'center';
        for (const tv of linTicks(cfg.x0, cfg.x1, 4)) {
            const px = sx(tv);
            if (px < m.l || px > m.l + plotW) continue;
            g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
            g.fillText(tv.toFixed(1).replace(/\.0$/, '').replace('-', '−'), px, m.t + plotH + 14);
        }
        g.textAlign = 'right';
        for (const tv of linTicks(cfg.y0, cfg.y1, 4)) {
            const py = sy(tv);
            if (py < m.t || py > m.t + plotH) continue;
            g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke();
            g.fillText(tv.toFixed(1).replace(/\.0$/, '').replace('-', '−'), m.l - 6, py + 3);
        }

        g.save(); g.beginPath(); g.rect(m.l, m.t, plotW, plotH); g.clip();

        if (cfg.drawRegions) cfg.drawRegions(g, sx, sy, dark);

        let nIn = 0;
        if (cfg.showEns) {
            for (const p of cfg.ens) {
                const x = cfg.getX(p.c), y = cfg.getY(p.c);
                const x0 = cfg.getX(p.c0), y0 = cfg.getY(p.c0);
                if (!num(x) || !num(y)) continue;
                nIn++;
                const px = sx(x), py = sy(y);
                const col = UVJ_COLORS[p.gal.cls] || '#94a3b8';
                if (cfg.showVec && state.alpha > 0.01 && num(x0) && num(y0)) {
                    g.strokeStyle = col; g.globalAlpha = 0.28; g.lineWidth = 1;
                    g.beginPath(); g.moveTo(sx(x0), sy(y0)); g.lineTo(px, py); g.stroke();
                }
                g.fillStyle = col; g.globalAlpha = 0.6;
                g.beginPath(); g.arc(px, py, 2.7, 0, Math.PI * 2); g.fill();
                hits.pts.push({ px, py, gal: p.gal, c: p.c });
            }
            g.globalAlpha = 1;
        }

        // z = 0..4 track with integer redshift markers
        if (cfg.zTrack && cfg.zTrack.length > 1) {
            g.strokeStyle = '#a78bfa'; g.lineWidth = 1.65; g.setLineDash([4, 3]);
            g.beginPath(); let st = false;
            for (const pt of cfg.zTrack) {
                if (!num(pt.x) || !num(pt.y)) { st = false; continue; }
                const px = sx(pt.x), py = sy(pt.y);
                if (!st) { g.moveTo(px, py); st = true; } else g.lineTo(px, py);
            }
            g.stroke(); g.setLineDash([]);
            g.font = '600 9px "Fira Code", monospace'; g.textAlign = 'left';
            for (let i = 0; i < cfg.zTrack.length; i += 5) {
                const pt = cfg.zTrack[i];
                if (!num(pt.x) || !num(pt.y)) continue;
                const px = sx(pt.x), py = sy(pt.y);
                g.fillStyle = '#a78bfa';
                g.beginPath(); g.arc(px, py, 2.4, 0, Math.PI * 2); g.fill();
                haloText(g, `z=${Math.round(i * 0.2)}`, px + 4, py - 3, '#c4b5fd', 2.6);
            }
        }

        // alpha = 0..1 track with clickable dots and endpoint labels
        if (cfg.aTrack && cfg.aTrack.length > 1) {
            g.strokeStyle = '#f59e0b'; g.lineWidth = 2.1;
            g.beginPath(); let st = false;
            for (const pt of cfg.aTrack) {
                if (!num(pt.x) || !num(pt.y)) { st = false; continue; }
                const px = sx(pt.x), py = sy(pt.y);
                if (!st) { g.moveTo(px, py); st = true; } else g.lineTo(px, py);
            }
            g.stroke();
            g.font = '600 9.5px "Fira Code", monospace'; g.textAlign = 'left';
            for (let i = 0; i < cfg.aTrack.length; i++) {
                const pt = cfg.aTrack[i];
                if (!num(pt.x) || !num(pt.y)) continue;
                const px = sx(pt.x), py = sy(pt.y);
                const isEnd = i === 0 || i === cfg.aTrack.length - 1;
                g.fillStyle = i === 0 ? '#34d399' : (i === cfg.aTrack.length - 1 ? '#fb7185' : '#f59e0b');
                g.beginPath(); g.arc(px, py, isEnd ? 3.5 : 2.3, 0, Math.PI * 2); g.fill();
                hits.alphaPts.push({ px, py, a: +(i * 0.1).toFixed(1) });
                if (i === 0) haloText(g, 'α=0', px + 5, py + 3, '#34d399', 2.8);
                if (i === cfg.aTrack.length - 1) haloText(g, 'α=1', px + 5, py - 3, '#fb7185', 2.8);
            }
        }

        // Type 1 (i = 0) vs Type 2 (i = 90) alpha tracks for the selected host
        if (cfg.tracks12) {
            for (const tr of cfg.tracks12) {
                g.strokeStyle = tr.color; g.lineWidth = 1.9; g.setLineDash([6, 3]);
                g.beginPath(); let st2 = false;
                for (const pt of tr.pts) {
                    if (!num(pt.x) || !num(pt.y)) { st2 = false; continue; }
                    const px = sx(pt.x), py = sy(pt.y);
                    if (!st2) { g.moveTo(px, py); st2 = true; } else g.lineTo(px, py);
                }
                g.stroke(); g.setLineDash([]);
                const last = tr.pts[tr.pts.length - 1];
                if (num(last.x) && num(last.y)) {
                    g.fillStyle = tr.color;
                    g.beginPath(); g.arc(sx(last.x), sy(last.y), 3.4, 0, Math.PI * 2); g.fill();
                    g.font = '600 9.5px Inter, sans-serif'; g.textAlign = 'left';
                    haloText(g, tr.label, sx(last.x) + 6, sy(last.y) + 3, tr.color, 2.8);
                }
            }
        }

        // Active host+AGN marker
        const ax = cfg.getX(cfg.activeC), ay = cfg.getY(cfg.activeC);
        if (num(ax) && num(ay)) {
            const px = sx(ax), py = sy(ay);
            g.strokeStyle = '#38bdf8'; g.lineWidth = 2.2;
            g.beginPath(); g.arc(px, py, 7.2, 0, Math.PI * 2); g.stroke();
            g.fillStyle = '#ffffff';
            g.beginPath(); g.arc(px, py, 3.5, 0, Math.PI * 2); g.fill();
        }
        g.restore();

        g.strokeStyle = cssVar('--border-strong'); g.strokeRect(m.l, m.t, plotW, plotH);
        g.fillStyle = cssVar('--text-dim'); g.font = '500 10.5px Inter, sans-serif';
        g.textAlign = 'center'; g.fillText(cfg.xLbl, m.l + plotW / 2, H - 6);
        g.save(); g.translate(13, m.t + plotH / 2); g.rotate(-Math.PI / 2);
        g.fillText(cfg.yLbl, 0, 0); g.restore();
        return nIn;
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

        const aTrackC = showAT ? Array.from({ length: 11 }, (_, i) =>
            calcColours(createComposite(gf, agnF, i * 0.1, state.norm).comp, state.z)
        ) : [];
        const zTrackC = showZT ? Array.from({ length: 21 }, (_, i) =>
            calcColours(createComposite(gf, agnF, state.alpha, state.norm).comp, i * 0.2)
        ) : [];

        // Type 1 (i = 0) vs Type 2 (i = 90) alpha tracks (SKIRTOR only)
        const showT12 = !!$('colShowT12')?.checked && state.agnSrc === 'skirtor';
        if ($('colT12Leg')) $('colT12Leg').style.display = showT12 ? 'inline-flex' : 'none';
        const t12 = showT12 ? [[0, '#22d3ee', 'Type 1'], [90, '#f472b6', 'Type 2']].map(([inc, color, label]) => {
            const { t, p, q, oa } = state.sk;
            const f = getSkirtorFlux(t, p, q, oa, inc) || getSkirtorFlux(t, 0.5, 0, oa, inc) || getSkirtorFlux(7, 0.5, 0, 40, inc);
            const cols = Array.from({ length: 11 }, (_, i) => calcColours(createComposite(gf, f, i * 0.1, state.norm).comp, state.z));
            return { color, label: `${label} α=1`, cols };
        }) : [];
        const tracks12For = fx => t12.map(tr => ({ color: tr.color, label: tr.label, pts: tr.cols.map(c => ({ x: fx.x(c), y: fx.y(c) })) }));

        let nQ0 = 0, nQOut = 0, nValidIrac = 0, nLacy = 0, nDonley = 0;
        for (const p of ens) {
            if (p.gal.cls === 0) {
                nQ0++;
                if (classifyUVJ(p.c.vj, p.c.uv) !== 0) nQOut++;
            }
            if (num(p.c.xIrac) && num(p.c.yIrac)) {
                nValidIrac++;
                if (inLacy(p.c.xIrac, p.c.yIrac)) nLacy++;
                if (inDonleyStrict(p.c)) nDonley++;
            }
        }
        if ($('metQOut')) $('metQOut').textContent = nQ0 ? `${nQOut}/${nQ0} (${Math.round(100 * nQOut / nQ0)}%)` : '–';
        if ($('metLacy')) $('metLacy').textContent = nValidIrac ? `${nLacy}/${nValidIrac} (${Math.round(100 * nLacy / nValidIrac)}%)` : '–';
        if ($('metDonley')) $('metDonley').textContent = nValidIrac ? `${nDonley}/${nValidIrac} (${Math.round(100 * nDonley / nValidIrac)}%)` : '–';
        if ($('metActive')) {
            const cls = classifyUVJ(activeC.vj, activeC.uv);
            const iracTag = inDonleyStrict(activeC) ? 'Donley'
                : (inDonley(activeC.xIrac, activeC.yIrac) ? 'Donley box'
                : (inLacy(activeC.xIrac, activeC.yIrac) ? 'Lacy' : null));
            const flags = [UVJ_LABELS[cls], iracTag].filter(Boolean);
            $('metActive').textContent = flags.join(' · ');
        }
        if ($('metActiveSub')) $('metActiveSub').textContent = `${GALS[state.galIdx].name} at α = ${state.alpha.toFixed(2)}, z = ${state.z.toFixed(2)}`;

        // 1. UVJ (matches GLASS visualization.py bounds: V-J in [-0.5, 2.5], U-V in [0, 2.5])
        drawPlane('colUvjCanvas', {
            x0: -0.5, x1: 2.5, y0: 0.0, y1: 2.5,
            xLbl: 'V − J (rest AB)', yLbl: 'U − V (rest AB)',
            ens, showEns, showVec, activeC,
            getX: c => c.vj, getY: c => c.uv,
            aTrack: aTrackC.map(c => ({ x: c.vj, y: c.uv })),
            tracks12: tracks12For({ x: c => c.vj, y: c => c.uv }),
            drawRegions: (g, sx, sy) => {
                const verts = [[-0.5, 1.3], [0.85, 1.3], [1.6, 1.95], [1.6, 2.5], [-0.5, 2.5]];
                g.beginPath(); verts.forEach(([x, y], i) => i ? g.lineTo(sx(x), sy(y)) : g.moveTo(sx(x), sy(y))); g.closePath();
                g.fillStyle = 'rgba(251, 113, 133, 0.12)'; g.fill();
                g.strokeStyle = 'rgba(251, 113, 133, 0.72)'; g.lineWidth = 1.4; g.stroke();
                g.strokeStyle = 'rgba(245, 158, 11, 0.5)'; g.setLineDash([4, 3]);
                g.beginPath(); g.moveTo(sx(1.2), sy(-0.2)); g.lineTo(sx(1.2), sy(1.3 + (0.65 / 0.75) * 0.35)); g.stroke();
                g.setLineDash([]);
                g.font = '600 9.5px Inter, sans-serif'; g.textAlign = 'left';
                haloText(g, 'Quiescent', sx(-0.35), sy(2.26), 'rgba(251,113,133,0.9)', 2.6);
                haloText(g, 'Star-forming', sx(-0.35), sy(0.16), 'rgba(56,189,248,0.85)', 2.6);
                haloText(g, 'Dusty', sx(1.85), sy(2.26), 'rgba(245,158,11,0.9)', 2.6);
            }
        });

        // 2. IRAC Lacy + Donley (matches GLASS visualization.py bounds: [-0.6, 0.8] x [-0.8, 1.2])
        drawPlane('colIracCanvas', {
            x0: -0.6, x1: 0.8, y0: -0.8, y1: 1.2,
            xLbl: 'log₁₀(f₅.₈ / f₃.₆)', yLbl: 'log₁₀(f₈.₀ / f₄.₅)',
            ens, showEns, showVec, activeC,
            getX: c => c.xIrac, getY: c => c.yIrac,
            aTrack: aTrackC.map(c => ({ x: c.xIrac, y: c.yIrac })),
            tracks12: tracks12For({ x: c => c.xIrac, y: c => c.yIrac }),
            zTrack: zTrackC.map(c => ({ x: c.xIrac, y: c.yIrac })),
            drawRegions: (g, sx, sy) => {
                const lacy = [[-0.1, -0.2], [1.2, -0.2], [1.2, 1.46], [-0.1, 0.42]];
                g.beginPath(); lacy.forEach(([x, y], i) => i ? g.lineTo(sx(x), sy(y)) : g.moveTo(sx(x), sy(y))); g.closePath();
                g.fillStyle = 'rgba(245, 158, 11, 0.10)'; g.fill();
                g.strokeStyle = 'rgba(245, 158, 11, 0.68)'; g.lineWidth = 1.3; g.stroke();
                const don = [[0.08, 0.15], [0.347, 0.15], [1.2, 1.182], [1.2, 1.722], [0.08, 0.367]];
                g.beginPath(); don.forEach(([x, y], i) => i ? g.lineTo(sx(x), sy(y)) : g.moveTo(sx(x), sy(y))); g.closePath();
                g.fillStyle = 'rgba(251, 113, 133, 0.14)'; g.fill();
                g.strokeStyle = 'rgba(251, 113, 133, 0.78)'; g.lineWidth = 1.3; g.setLineDash([3, 2]); g.stroke();
                g.setLineDash([]);
                g.font = '600 9.5px Inter, sans-serif'; g.textAlign = 'left';
                haloText(g, 'Lacy+04', sx(0.50), sy(-0.08), 'rgba(245,158,11,0.9)', 2.6);
                haloText(g, 'Donley+12', sx(0.14), sy(0.28), 'rgba(251,113,133,0.95)', 2.6);
            }
        });

        // 3. Optical ugr with Giavalisco U-dropout wedge (2.6 < z < 3.6, matching GLASS visualization.py)
        const nUgr = drawPlane('colUgrCanvas', {
            x0: -0.6, x1: 3.0, y0: -0.6, y1: 6.5,
            xLbl: 'g − r (observed AB)', yLbl: 'u − g (observed AB)',
            ens, showEns, showVec, activeC,
            getX: c => c.gr, getY: c => c.ug,
            aTrack: aTrackC.map(c => ({ x: c.gr, y: c.ug })),
            tracks12: tracks12For({ x: c => c.gr, y: c => c.ug }),
            zTrack: zTrackC.map(c => ({ x: c.gr, y: c.ug })),
            drawRegions: (g, sx, sy) => {
                const uRule = [[1.2, 9], [1.2, 2.2], [0.6, 1.6], [-3, 1.6], [-3, 9]];
                g.beginPath(); uRule.forEach(([x, y], i) => i ? g.lineTo(sx(x), sy(y)) : g.moveTo(sx(x), sy(y))); g.closePath();
                g.fillStyle = 'rgba(167, 139, 250, 0.11)'; g.fill();
                g.strokeStyle = 'rgba(167, 139, 250, 0.72)'; g.lineWidth = 1.3; g.stroke();
                g.font = '600 9.5px Inter, sans-serif'; g.textAlign = 'left';
                haloText(g, 'U-dropout', sx(-0.46), sy(6.05), 'rgba(196,181,253,0.92)', 2.6);
                haloText(g, '(2.6 < z < 3.6)', sx(-0.46), sy(5.62), 'rgba(196,181,253,0.78)', 2.6);
            }
        });
        if ($('colUgrSub')) {
            const cov = showEns ? ` · ${nUgr}/${GALS.length} · no IGM abs.` : ' · no IGM abs.';
            $('colUgrSub').textContent = `u − g vs g − r (z = ${state.z.toFixed(2)})${cov}`;
        }
    }

    function bindPlaneInteraction(cvId) {
        const cv = $(cvId); if (!cv) return;
        const findHit = (px, py) => {
            const h = hitMaps[cvId]; if (!h) return null;
            for (const ap of h.alphaPts) {
                if (Math.hypot(ap.px - px, ap.py - py) <= 8) return { kind: 'a', ap };
            }
            let best = null, bd = 9;
            for (const p of h.pts) {
                const d = Math.hypot(p.px - px, p.py - py);
                if (d < bd) { bd = d; best = { kind: 'g', p, h }; }
            }
            return best;
        };
        cv.onmousemove = e => {
            const [px, py] = atCanvas(cv, e);
            const hit = findHit(px, py);
            cv.style.cursor = hit ? 'pointer' : 'default';
            if (!hit) { hideTip(); return; }
            if (hit.kind === 'a') {
                showTip(e, `Click to set α = ${hit.ap.a.toFixed(1)}`, [['AGN share', `${(100 * hit.ap.a / (1 + hit.ap.a)).toFixed(1)}%`]]);
            } else {
                const { gal, c } = hit.p;
                showTip(e, gal.name, [
                    ['Intrinsic UVJ', UVJ_LABELS[gal.cls]],
                    [hit.h.xLbl.split(' (')[0], fmt(hit.h.getX(c), 2)],
                    [hit.h.yLbl.split(' (')[0], fmt(hit.h.getY(c), 2)],
                ]);
            }
        };
        cv.onmouseleave = () => { cv.style.cursor = 'default'; hideTip(); };
        cv.onclick = e => {
            const [px, py] = atCanvas(cv, e);
            const hit = findHit(px, py);
            if (!hit) return;
            if (hit.kind === 'a') { state.alpha = hit.ap.a; G.drawAll(); }
            else { state.galIdx = hit.p.gal.idx; G.drawAll(); }
        };
    }

    function agnTypeLabel(inc) {
        const oa = state.sk.oa;
        return inc < 90 - oa ? 'Type 1' : (inc === 90 - oa ? 'Grazing' : 'Type 2');
    }

    function syncColorsUI() {
        const gs = $('colGalSel');
        if (gs) {
            if (!gs.options.length) {
                GALS.forEach(g => gs.appendChild(new Option(g.name, g.idx)));
            }
            gs.value = String(state.galIdx);
        }
        if ($('colAlpha')) $('colAlpha').value = state.alpha;
        if ($('colAlphaVal')) $('colAlphaVal').textContent = state.alpha.toFixed(2);
        if ($('colZ')) $('colZ').value = state.z;
        if ($('colZVal')) $('colZVal').textContent = state.z.toFixed(2);
        const sk = state.agnSrc === 'skirtor';
        if ($('colAgnSrc')) $('colAgnSrc').value = state.agnSrc;
        if ($('colBrownWrap')) $('colBrownWrap').style.display = sk ? 'none' : 'inline-flex';
        const as = $('colAgnSel');
        if (as) {
            if (!as.options.length) AGNS.forEach(a => as.appendChild(new Option(a.name, a.idx)));
            as.value = String(state.agnIdx);
        }
        if ($('colIncWrap')) $('colIncWrap').style.display = sk ? 'inline-flex' : 'none';
        if ($('colT12Wrap')) $('colT12Wrap').style.display = sk ? 'inline-flex' : 'none';
        if ($('colInc')) $('colInc').value = state.sk.inc;
        if ($('colIncVal')) $('colIncVal').textContent = `${state.sk.inc}° ${agnTypeLabel(state.sk.inc)}`;
        document.querySelectorAll('#colTypeSeg button').forEach(b => b.classList.toggle('active', +b.dataset.inc === state.sk.inc));
        if ($('colNorm')) $('colNorm').value = state.norm;
        if ($('colAgnNote')) {
            $('colAgnNote').textContent = sk
                ? `AGN: SKIRTOR τ₉.₇ = ${state.sk.t}, oa = ${state.sk.oa}°, i = ${state.sk.inc}° (${agnTypeLabel(state.sk.inc)}). The same model drives the SED Mixer.`
                : `AGN: ${getActiveAgnLabel()} (Brown+19 empirical template). The same model drives the SED Mixer.`;
        }
    }

    function bindColors() {
        if ($('colGalSel')) $('colGalSel').onchange = e => { state.galIdx = +e.target.value; G.drawAll(); };
        $('colAlpha').oninput = e => { state.alpha = +e.target.value; G.drawAll(); };
        $('colZ').oninput = e => { state.z = +e.target.value; G.drawAll(); };
        if ($('colInc')) $('colInc').oninput = e => { state.sk.inc = +e.target.value; G.drawAll(); };
        if ($('colAgnSrc')) $('colAgnSrc').onchange = e => { state.agnSrc = e.target.value; G.drawAll(); };
        if ($('colAgnSel')) $('colAgnSel').onchange = e => { state.agnIdx = +e.target.value; G.drawAll(); };
        if ($('colNorm')) $('colNorm').onchange = e => { state.norm = e.target.value; G.drawAll(); };
        document.querySelectorAll('#colTypeSeg button').forEach(b => {
            b.onclick = () => { state.agnSrc = 'skirtor'; state.sk.inc = +b.dataset.inc; G.drawAll(); };
        });
        ['colShowEns', 'colShowVec', 'colShowAlphaTrack', 'colShowZTrack', 'colShowT12'].forEach(id => {
            if ($(id)) $(id).onchange = drawColors;
        });
        $('colExpUVJ').onclick = e => { e.stopPropagation(); openExportMenu($('colExpUVJ'), 'colUvjCanvas', 'glass_uvj', drawColors, `GLASS UVJ (α = ${state.alpha.toFixed(2)})`); };
        $('colExpIRAC').onclick = e => { e.stopPropagation(); openExportMenu($('colExpIRAC'), 'colIracCanvas', 'glass_irac_lacy', drawColors, `GLASS IRAC Lacy/Donley (α = ${state.alpha.toFixed(2)}, z = ${state.z.toFixed(2)})`); };
        $('colExpUGR').onclick = e => { e.stopPropagation(); openExportMenu($('colExpUGR'), 'colUgrCanvas', 'glass_ugr', drawColors, `GLASS ugr (α = ${state.alpha.toFixed(2)}, z = ${state.z.toFixed(2)})`); };
        bindPlaneInteraction('colUvjCanvas');
        bindPlaneInteraction('colIracCanvas');
        bindPlaneInteraction('colUgrCanvas');
    }

    G.drawColors = () => { syncColorsUI(); drawColors(); };
    G.bindColors = bindColors;
})(window.GL);
