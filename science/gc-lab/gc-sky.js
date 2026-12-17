/* Globular Cluster Lab — All-Sky Galactic Map (Mollweide / Aitoff) */
(function (G) {
    'use strict';
    if (!G || !G.ready) return;
    const {
        DATA, state, VARS,
        $, num, sorted, quant, fmt, atCanvas, nearestIn,
        cssVar, isDark, activeClusters, toggleCompare,
        cmapColor, openExportMenu, renderColorbar,
        selection, setup, showTip, hideTip, haloText
    } = G;

    let projMode = 'mollweide';
    let skyHits = [];

    function toGalactic(r) {
        if (!num(r.X) || !num(r.Y) || !num(r.Z)) return null;
        // Baumgardt X_sun = +8.18 -> right-handed x = -X, Sun at (-8.18, 0, 0)
        const dx = -r.X + 8.18, dy = r.Y, dz = r.Z;
        const dsun = Math.hypot(dx, dy, dz);
        if (dsun < 1e-6) return null;
        const lRad = Math.atan2(dy, dx); // [-pi, pi], 0 = GC, +pi/2 = rotation direction
        const bRad = Math.asin(Math.max(-1, Math.min(1, dz / dsun)));
        return { lRad, bRad, lDeg: lRad * 180 / Math.PI, bDeg: bRad * 180 / Math.PI, dsun };
    }

    function project(lRad, bRad, cx, cy, rx, ry) {
        // Astronomical convention: Galactic longitude increases to the LEFT
        const lam = -lRad;
        if (projMode === 'aitoff') {
            const c = Math.cos(bRad) * Math.cos(lam / 2);
            const alpha = Math.acos(Math.max(-1, Math.min(1, c)));
            const sinc = alpha < 1e-6 ? 1 : Math.sin(alpha) / alpha;
            const x = (2 * Math.cos(bRad) * Math.sin(lam / 2)) / sinc; // [-pi, pi]
            const y = Math.sin(bRad) / sinc; // [-pi/2, pi/2]
            return [cx + (x / Math.PI) * rx, cy - (y / (Math.PI / 2)) * ry];
        }
        // Mollweide (Newton solve 2*theta + sin(2*theta) = pi * sin(b))
        const target = Math.PI * Math.sin(bRad);
        let th = bRad;
        for (let k = 0; k < 8; k++) {
            const f = 2 * th + Math.sin(2 * th) - target;
            const fp = 2 + 2 * Math.cos(2 * th);
            if (Math.abs(fp) < 1e-8) break;
            th -= f / fp;
        }
        const x = (lam / Math.PI) * Math.cos(th);
        const y = Math.sin(th);
        return [cx + x * rx, cy - y * ry];
    }

    function drawSky(rows) {
        const cv = $('skyCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv); g.clearRect(0, 0, W, H);
        const dark = isDark();
        const colKey = $('skyColor') ? $('skyColor').value : 'feh';
        const sizeMode = $('skySize') ? $('skySize').value : 'm5';
        const showLbl = $('skyLabels') && $('skyLabels').checked;
        skyHits = [];

        const padX = 28, padY = 26;
        const ry = Math.min((H - padY * 2) / 2, (W - padX * 2) / 4);
        const rx = ry * 2;
        const cx = W / 2, cy = H / 2;

        // Outer sky oval
        g.save();
        g.beginPath();
        for (let i = 0; i <= 120; i++) {
            const b = -Math.PI / 2 + (i / 120) * Math.PI;
            const [px, py] = project(Math.PI, b, cx, cy, rx, ry);
            i ? g.lineTo(px, py) : g.moveTo(px, py);
        }
        for (let i = 120; i >= 0; i--) {
            const b = -Math.PI / 2 + (i / 120) * Math.PI;
            const [px, py] = project(-Math.PI, b, cx, cy, rx, ry);
            g.lineTo(px, py);
        }
        g.closePath();
        g.fillStyle = dark ? 'rgba(2,6,23,0.72)' : 'rgba(241,245,249,0.85)';
        g.fill();
        g.save(); g.clip();

        // Subtle Galactic disk band
        g.fillStyle = dark ? 'rgba(56,189,248,0.06)' : 'rgba(2,132,199,0.07)';
        const [, byTop] = project(0, 12 * Math.PI / 180, cx, cy, rx, ry);
        const [, byBot] = project(0, -12 * Math.PI / 180, cx, cy, rx, ry);
        g.fillRect(cx - rx - 4, byTop, rx * 2 + 8, byBot - byTop);

        // Graticule: latitudes
        g.lineWidth = 1;
        for (const bd of [-60, -30, 0, 30, 60]) {
            const br = bd * Math.PI / 180;
            g.strokeStyle = bd === 0 ? 'rgba(148,163,184,0.45)' : cssVar('--grid');
            g.beginPath();
            for (let i = 0; i <= 90; i++) {
                const lr = -Math.PI + (i / 90) * Math.PI * 2;
                const [px, py] = project(lr, br, cx, cy, rx, ry);
                i ? g.lineTo(px, py) : g.moveTo(px, py);
            }
            g.stroke();
        }
        // Graticule: longitudes
        for (const ld of [-150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150]) {
            const lr = ld * Math.PI / 180;
            g.strokeStyle = ld === 0 ? 'rgba(148,163,184,0.42)' : cssVar('--grid');
            g.beginPath();
            for (let i = 0; i <= 72; i++) {
                const br = -Math.PI / 2 + (i / 72) * Math.PI;
                const [px, py] = project(lr, br, cx, cy, rx, ry);
                i ? g.lineTo(px, py) : g.moveTo(px, py);
            }
            g.stroke();
        }

        // Landmarks: GC, LMC, SMC
        const marks = [
            { lbl: 'GC', l: 0, b: 0, col: '#fcd34d' },
            { lbl: 'LMC', l: 280.5 - 360, b: -32.9, col: '#22d3ee' },
            { lbl: 'SMC', l: 302.8 - 360, b: -44.3, col: '#67e8f9' }
        ];
        if (showLbl) {
            marks.forEach(mk => {
                const [px, py] = project(mk.l * Math.PI / 180, mk.b * Math.PI / 180, cx, cy, rx, ry);
                g.strokeStyle = mk.col; g.lineWidth = 1.4;
                g.beginPath(); g.arc(px, py, mk.lbl === 'GC' ? 5.5 : 4.5, 0, Math.PI * 2); g.stroke();
                g.font = '700 10.5px "Fira Code", ui-monospace, monospace'; g.textAlign = 'left';
                haloText(g, mk.lbl, px + 7, py + 3, mk.col);
            });
        }

        // Colour scale
        renderColorbar($('skyColorbar'), colKey);
        const cvVals = colKey ? sorted(DATA.map(r => r[colKey]).filter(num)) : [];
        const c0 = cvVals.length ? quant(cvVals, 0.05) : 0, c1 = cvVals.length ? quant(cvVals, 0.95) : 1;
        const dotEdge = dark ? 'rgba(255,255,255,0.38)' : 'rgba(15,23,42,0.32)';
        const activeMap = new Map(activeClusters().map(([r, col]) => [r.Cluster, col]));
        const notable = new Set(['NGC_5139', 'NGC_104', 'NGC_6715', 'NGC_2419', 'NGC_6205', 'NGC_5272']);

        const list = rows || selection();
        const topList = [];
        for (const r of list) {
            const gal = toGalactic(r);
            if (!gal) continue;
            const [px, py] = project(gal.lRad, gal.bRad, cx, cy, rx, ry);
            let rad = 3.8;
            if (sizeMode === 'm5' && num(r.m5)) rad = Math.max(2.4, Math.min(7.5, 2.3 + 2.2 * Math.log10(r.m5 + 1)));
            else if (sizeMode === 'rh_m' && num(r.rh_m)) rad = Math.max(2.4, Math.min(7.5, 2.0 + 2.8 * Math.log10(r.rh_m + 1)));
            else if (sizeMode === 'dsun') rad = Math.max(2.4, Math.min(7.5, 8.2 - 3.0 * Math.log10(gal.dsun + 1)));

            const actCol = activeMap.get(r.Cluster);
            if (actCol) {
                topList.push({ r, gal, px, py, col: actCol });
            } else {
                const col = colKey && num(r[colKey]) ? cmapColor((r[colKey] - c0) / (c1 - c0 || 1), 0.92) : 'rgba(56,189,248,0.9)';
                g.fillStyle = col; g.beginPath(); g.arc(px, py, rad, 0, Math.PI * 2); g.fill();
                g.strokeStyle = dotEdge; g.lineWidth = 0.7; g.stroke();
                if (showLbl && notable.has(r.Cluster)) {
                    g.font = '600 10px Inter, system-ui, sans-serif'; g.textAlign = 'left';
                    haloText(g, r.Cluster.replace('_', ' '), px + rad + 3, py + 3, cssVar('--text-dim'));
                }
            }
            skyHits.push([px, py, { r, gal }]);
        }
        topList.forEach(({ r, px, py, col }) => {
            g.fillStyle = col; g.beginPath(); g.arc(px, py, 6, 0, Math.PI * 2); g.fill();
            g.strokeStyle = '#fff'; g.lineWidth = 1.6; g.stroke();
            g.font = '700 10.5px Inter, system-ui, sans-serif'; g.textAlign = 'left';
            haloText(g, r.Cluster, px + 9, py - 4, col);
        });
        g.restore(); // unclip

        g.strokeStyle = cssVar('--border-strong'); g.lineWidth = 1.4; g.stroke();
        g.restore();

        // Longitude labels along equator
        g.font = '10.5px "Fira Code", ui-monospace, monospace'; g.fillStyle = cssVar('--text-muted'); g.textAlign = 'center';
        for (const ld of [120, 60, 0, -60, -120]) {
            const [px, py] = project(ld * Math.PI / 180, 0, cx, cy, rx, ry);
            const txt = ld === 0 ? '0°' : (ld > 0 ? `+${ld}°` : `${ld}°`);
            g.fillText(txt, px, py + 13);
        }
        g.textAlign = 'left';
        g.fillText('b = +90° (NGP)', cx - 38, cy - ry - 8);
        g.fillText('b = −90° (SGP)', cx - 38, cy + ry + 16);
    }

    function bindSky() {
        document.querySelectorAll('#skyProjSeg button').forEach(b => {
            b.onclick = () => {
                projMode = b.dataset.sp;
                document.querySelectorAll('#skyProjSeg button').forEach(x => x.classList.toggle('active', x === b));
                drawSky(selection());
            };
        });
        if ($('skyColor')) $('skyColor').onchange = () => { G.syncBHData(); drawSky(selection()); };
        if ($('skySize')) $('skySize').onchange = () => drawSky(selection());
        if ($('skyLabels')) $('skyLabels').onchange = () => drawSky(selection());
        if ($('skySaveBtn')) {
            $('skySaveBtn').onclick = e => {
                e.stopPropagation();
                openExportMenu($('skySaveBtn'), 'skyCanvas', `gc_skymap_${projMode}`, () => drawSky(selection()), () => ({
                    title: `Milky Way Globular Clusters — All-Sky Galactic Map (${projMode})`,
                    colKey: $('skyColor') ? $('skyColor').value || null : null
                }));
            };
        }
        const cv = $('skyCanvas');
        if (cv) {
            cv.onmousemove = e => {
                const [px, py] = atCanvas(cv, e), hit = nearestIn(skyHits, px, py, 12);
                if (hit) {
                    const { r, gal } = hit;
                    const l360 = (gal.lDeg + 360) % 360;
                    showTip(e, r.Cluster, [
                        ['Galactic l', l360.toFixed(1) + '°'],
                        ['Galactic b', (gal.bDeg >= 0 ? '+' : '') + gal.bDeg.toFixed(1) + '°'],
                        ['d_☉', gal.dsun.toFixed(1) + ' kpc'],
                        ['R_GC', fmt(r.R_GC) + ' kpc'],
                        ['[Fe/H]', fmt(r.feh)]
                    ]);
                } else hideTip();
            };
            cv.onmouseleave = hideTip;
            cv.onclick = e => {
                const [px, py] = atCanvas(cv, e), hit = nearestIn(skyHits, px, py, 12);
                if (hit) { if (e.shiftKey) toggleCompare(hit.r); else { state.selected = hit.r; G.showDetail(); G.drawAll(); } }
            };
        }
    }

    G.drawSky = drawSky;
    G.bindSky = bindSky;
})(window.GCE);
