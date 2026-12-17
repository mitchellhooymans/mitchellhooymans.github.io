/* Globular Cluster Lab — Age–Metallicity & Progenitor Tagger */
(function (G) {
    'use strict';
    if (!G || !G.ready) return;
    const {
        DATA, state, VARS, PROGENITOR_META, getProgenitorInfo,
        $, num, sorted, quant, fmt, atCanvas, nearestIn,
        cssVar, isDark, activeClusters, toggleCompare,
        cmapColor, openExportMenu, renderColorbar,
        selection, setup, scaler, ticks, showTip, hideTip, haloText
    } = G;

    const GRP_KEYS = ['Bulge', 'Disk', 'GSE', 'Kraken', 'Helmi', 'Sgr', 'Sequoia', 'Other'];
    let activeGroup = 'ALL';
    let kinMode = 'elz';
    let method = 'callingham22';
    let amrHits = [], kinHits = [];

    function activePot() {
        const pots = G.MW_POTENTIALS || {};
        return pots.irrgang1 || null;
    }

    function computeRowKin(r, pot) {
        const info = getProgenitorInfo(r, pot, method);
        const grp = info.grp;
        let lz = null, lp = null, E = null;
        if (num(r.X) && num(r.Y) && num(r.Z) && num(r.U) && num(r.V) && num(r.W)) {
            const x = -r.X, y = r.Y, z = r.Z, vx = -r.U, vy = r.V, vz = r.W;
            const lx = (y * vz - z * vy) / 1000, ly = (z * vx - x * vz) / 1000;
            lz = (x * vy - y * vx) / 1000;
            lp = Math.hypot(lx, ly);
            if (pot && pot.phi) E = (0.5 * (vx * vx + vy * vy + vz * vz) + pot.phi(x, y, z, 0)) / 1e5;
        }
        return { r, grp, p: info.p, source: info.source, lz, lp, E };
    }

    function getColorFn(items) {
        const mode = $('progColor') ? $('progColor').value : 'group';
        const cb = $('progColorbar');
        if (mode === 'group') {
            renderColorbar(cb, '');
            return item => (PROGENITOR_META[item.grp] || PROGENITOR_META.Other).color;
        }
        const vals = sorted(DATA.map(r => r[mode]).filter(num));
        const c0 = vals.length ? quant(vals, 0.05) : 0;
        const c1 = vals.length ? quant(vals, 0.95) : 1;
        renderColorbar(cb, mode, [c0, c1]);
        return item => num(item.r[mode]) ? cmapColor((item.r[mode] - c0) / (c1 - c0 || 1), 0.92) : 'rgba(148,163,184,0.45)';
    }

    function drawPills(items) {
        const wrap = $('progFilterPills'); if (!wrap) return;
        const counts = {};
        GRP_KEYS.forEach(k => counts[k] = 0);
        items.forEach(it => { counts[it.grp] = (counts[it.grp] || 0) + 1; });
        let html = `<button type="button" class="gce-pill-btn${activeGroup === 'ALL' ? ' active' : ''}" data-pg="ALL">All <span>${items.length}</span></button>`;
        GRP_KEYS.forEach(k => {
            const meta = PROGENITOR_META[k];
            html += `<button type="button" class="gce-pill-btn${activeGroup === k ? ' active' : ''}" data-pg="${k}" title="${meta.desc}">` +
                `<span class="gce-pill-dot" style="background:${meta.color}"></span>${meta.label} <span>${counts[k]}</span></button>`;
        });
        wrap.innerHTML = html;
        wrap.querySelectorAll('[data-pg]').forEach(b => {
            b.onclick = () => { activeGroup = b.dataset.pg; drawProgenitors(selection()); };
        });
    }

    function drawAmr(items, colorOf) {
        const cv = $('progAmrCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv); g.clearRect(0, 0, W, H);
        const dark = isDark();
        amrHits = [];
        const d = items.filter(it => num(it.r.age_gyr) && num(it.r.feh));
        const m = { l: 54, r: 16, t: 16, b: 38 }, plotW = W - m.l - m.r, plotH = H - m.t - m.b;
        const sx = scaler(-2.55, 0.15, m.l, m.l + plotW, false);
        const sy = scaler(9.5, 14.3, m.t + plotH, m.t, false);

        g.fillStyle = dark ? 'rgba(2,6,23,0.6)' : 'rgba(241,245,249,0.75)'; g.fillRect(m.l, m.t, plotW, plotH);
        g.font = '10px "Fira Code", ui-monospace, monospace'; g.fillStyle = cssVar('--text-muted'); g.textAlign = 'center';
        for (const t of [-2.5, -2.0, -1.5, -1.0, -0.5, 0.0]) {
            const px = sx(t);
            g.strokeStyle = cssVar('--grid'); g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
            g.fillText(t.toFixed(1), px, m.t + plotH + 15);
        }
        g.textAlign = 'right';
        for (const t of [10, 11, 12, 13, 14]) {
            const py = sy(t);
            g.strokeStyle = cssVar('--grid'); g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke();
            g.fillText(t, m.l - 6, py + 3.5);
        }

        g.save(); g.beginPath(); g.rect(m.l, m.t, plotW, plotH); g.clip();

        // Approximate in-situ vs accreted AMR guide tracks (Forbes & Bridges 2010 / Leaman+13)
        if ($('progBranches') && $('progBranches').checked) {
            const drawTrack = (pts, col, lbl, lx, ly) => {
                g.strokeStyle = col; g.lineWidth = 1.8; g.setLineDash([5, 4]);
                g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(sx(x), sy(y)) : g.moveTo(sx(x), sy(y))); g.stroke();
                g.setLineDash([]);
                g.font = '600 10.5px Inter, system-ui, sans-serif'; g.fillStyle = col; g.textAlign = 'left';
                g.fillText(lbl, sx(lx), sy(ly));
            };
            drawTrack([[-1.8, 13.0], [-1.2, 12.8], [-0.7, 12.5], [-0.2, 12.0]], 'rgba(52,211,153,0.65)', 'In-situ branch', -0.95, 13.1);
            drawTrack([[-2.3, 13.1], [-1.7, 12.5], [-1.2, 11.4], [-0.8, 10.6], [-0.5, 10.2]], 'rgba(56,189,248,0.65)', 'Accreted branch', -1.25, 10.45);
        }

        const dotEdge = dark ? 'rgba(255,255,255,0.34)' : 'rgba(15,23,42,0.28)';
        const activeMap = new Map(activeClusters().map(([r, col]) => [r.Cluster, col]));

        for (const it of d) {
            const match = activeGroup === 'ALL' || it.grp === activeGroup;
            const px = sx(it.r.feh), py = sy(it.r.age_gyr);
            g.globalAlpha = match ? 0.92 : 0.14;
            g.fillStyle = colorOf(it);
            g.beginPath(); g.arc(px, py, match ? 4.4 : 3.0, 0, Math.PI * 2); g.fill();
            if (match) { g.strokeStyle = dotEdge; g.lineWidth = 0.7; g.stroke(); amrHits.push([px, py, it]); }
        }
        g.globalAlpha = 1;
        for (const it of d) {
            const col = activeMap.get(it.r.Cluster);
            if (!col) continue;
            const px = sx(it.r.feh), py = sy(it.r.age_gyr);
            g.strokeStyle = col; g.lineWidth = 2.4;
            g.beginPath(); g.arc(px, py, 8, 0, Math.PI * 2); g.stroke();
            g.font = '700 10.5px Inter, system-ui, sans-serif'; g.textAlign = 'left';
            haloText(g, it.r.Cluster, px + 10, py - 5, col);
        }
        g.restore();

        g.strokeStyle = cssVar('--border-strong'); g.lineWidth = 1; g.strokeRect(m.l, m.t, plotW, plotH);
        g.fillStyle = cssVar('--text-dim'); g.font = '600 11px Inter, system-ui, sans-serif'; g.textAlign = 'center';
        g.fillText('Metallicity [Fe/H]', m.l + plotW / 2, H - 6);
        g.save(); g.translate(14, m.t + plotH / 2); g.rotate(-Math.PI / 2); g.fillText('Age [Gyr]', 0, 0); g.restore();
    }

    function drawKin(items, colorOf) {
        const cv = $('progKinCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv); g.clearRect(0, 0, W, H);
        const dark = isDark();
        kinHits = [];
        const d = items.filter(it => it.lz != null && (kinMode === 'elz' ? it.E != null : kinMode === 'lperp' ? it.lp != null : num(it.r.ecc)));
        if (!d.length) return;

        const m = { l: 54, r: 16, t: 16, b: 38 }, plotW = W - m.l - m.r, plotH = H - m.t - m.b;
        const xVal = it => it.lz;
        const yVal = it => kinMode === 'elz' ? it.E : kinMode === 'lperp' ? it.lp : it.r.ecc;
        const yLbl = kinMode === 'elz' ? 'E [10⁵ km²/s²]' : kinMode === 'lperp' ? 'L_⊥ [10³ kpc km/s]' : 'Eccentricity e';

        const lzLim = 5.8;
        const ys = sorted(d.map(yVal));
        const y0 = kinMode === 'ecc' ? 0 : kinMode === 'lperp' ? 0 : ys[0] - 0.15;
        const y1 = kinMode === 'ecc' ? 1.02 : kinMode === 'lperp' ? Math.min(10, quant(ys, 0.97) * 1.15) : ys[ys.length - 1] + 0.15;
        const sx = scaler(-lzLim, lzLim, m.l, m.l + plotW, false);
        const sy = scaler(y0, y1, m.t + plotH, m.t, false);

        g.fillStyle = dark ? 'rgba(2,6,23,0.6)' : 'rgba(241,245,249,0.75)'; g.fillRect(m.l, m.t, plotW, plotH);
        g.font = '10px "Fira Code", ui-monospace, monospace'; g.fillStyle = cssVar('--text-muted'); g.textAlign = 'center';
        for (const t of ticks(-lzLim, lzLim, false, 6)) {
            const px = sx(t);
            g.strokeStyle = Math.abs(t) < 1e-6 ? 'rgba(148,163,184,0.45)' : cssVar('--grid');
            g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
            g.fillText(Math.abs(t) < 1e-6 ? '0' : fmt(t), px, m.t + plotH + 15);
        }
        g.textAlign = 'right';
        for (const t of ticks(y0, y1, false, 5)) {
            const py = sy(t);
            g.strokeStyle = cssVar('--grid'); g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke();
            g.fillText(fmt(t), m.l - 6, py + 3.5);
        }

        g.save(); g.beginPath(); g.rect(m.l, m.t, plotW, plotH); g.clip();
        const dotEdge = dark ? 'rgba(255,255,255,0.34)' : 'rgba(15,23,42,0.28)';
        const activeMap = new Map(activeClusters().map(([r, col]) => [r.Cluster, col]));

        for (const it of d) {
            const match = activeGroup === 'ALL' || it.grp === activeGroup;
            const px = sx(Math.max(-lzLim, Math.min(lzLim, xVal(it))));
            const py = sy(Math.max(y0, Math.min(y1, yVal(it))));
            g.globalAlpha = match ? 0.92 : 0.14;
            g.fillStyle = colorOf(it);
            g.beginPath(); g.arc(px, py, match ? 4.4 : 3.0, 0, Math.PI * 2); g.fill();
            if (match) { g.strokeStyle = dotEdge; g.lineWidth = 0.7; g.stroke(); kinHits.push([px, py, it]); }
        }
        g.globalAlpha = 1;
        for (const it of d) {
            const col = activeMap.get(it.r.Cluster);
            if (!col) continue;
            const px = sx(Math.max(-lzLim, Math.min(lzLim, xVal(it))));
            const py = sy(Math.max(y0, Math.min(y1, yVal(it))));
            g.strokeStyle = col; g.lineWidth = 2.4;
            g.beginPath(); g.arc(px, py, 8, 0, Math.PI * 2); g.stroke();
            g.font = '700 10.5px Inter, system-ui, sans-serif'; g.textAlign = 'left';
            haloText(g, it.r.Cluster, px + 10, py - 5, col);
        }
        g.restore();

        g.strokeStyle = cssVar('--border-strong'); g.lineWidth = 1; g.strokeRect(m.l, m.t, plotW, plotH);
        g.fillStyle = cssVar('--text-dim'); g.font = '600 11px Inter, system-ui, sans-serif'; g.textAlign = 'center';
        g.fillText('L_z [10³ kpc km/s]  (← prograde | retrograde →)', m.l + plotW / 2, H - 6);
        g.save(); g.translate(14, m.t + plotH / 2); g.rotate(-Math.PI / 2); g.fillText(yLbl, 0, 0); g.restore();
    }

    function drawTable(items) {
        const tbl = $('progSummaryTable'); if (!tbl) return;
        const med = arr => arr.length ? fmt(quant(sorted(arr), 0.5)) : '–';
        let html = '<thead><tr><th>Progenitor</th><th>N</th><th>med [Fe/H]</th><th>med Age [Gyr]</th><th>med ecc</th><th>med R_circ [kpc]</th><th>Description</th></tr></thead><tbody>';
        GRP_KEYS.forEach(k => {
            const sub = items.filter(it => it.grp === k);
            const meta = PROGENITOR_META[k];
            html += `<tr class="${activeGroup === k ? 'is-sel' : ''}" data-pg-row="${k}">` +
                `<td><span class="gce-pill-dot" style="background:${meta.color};margin-right:6px"></span><b>${meta.label}</b></td>` +
                `<td>${sub.length}</td>` +
                `<td>${med(sub.map(i => i.r.feh).filter(num))}</td>` +
                `<td>${med(sub.map(i => i.r.age_gyr).filter(num))}</td>` +
                `<td>${med(sub.map(i => i.r.ecc).filter(num))}</td>` +
                `<td>${med(sub.map(i => i.r.R_mean).filter(num))}</td>` +
                `<td style="font-family:var(--sans);text-align:left;color:var(--text-muted)">${meta.desc}</td></tr>`;
        });
        html += '</tbody>';
        tbl.innerHTML = html;
        tbl.querySelectorAll('[data-pg-row]').forEach(tr => {
            tr.onclick = () => {
                activeGroup = activeGroup === tr.dataset.pgRow ? 'ALL' : tr.dataset.pgRow;
                drawProgenitors(selection());
            };
        });
    }

    function drawProgenitors(rows) {
        const pot = activePot();
        const items = (rows || selection()).map(r => computeRowKin(r, pot));
        drawPills(items);
        const colorOf = getColorFn(items);
        drawAmr(items, colorOf);
        drawKin(items, colorOf);
        drawTable(items);
    }

    function bindProgenitors() {
        if ($('progColor')) $('progColor').onchange = () => drawProgenitors(selection());
        if ($('progBranches')) $('progBranches').onchange = () => drawProgenitors(selection());
        document.querySelectorAll('#progKinSeg button').forEach(b => {
            b.onclick = () => {
                kinMode = b.dataset.pk;
                document.querySelectorAll('#progKinSeg button').forEach(x => x.classList.toggle('active', x === b));
                drawProgenitors(selection());
            };
        });
        if ($('progMethod')) {
            $('progMethod').onchange = () => { method = $('progMethod').value; drawProgenitors(selection()); };
        }
        if ($('progSaveAmr')) {
            $('progSaveAmr').onclick = e => {
                e.stopPropagation();
                const cm = $('progColor') ? $('progColor').value : 'group';
                openExportMenu($('progSaveAmr'), 'progAmrCanvas', 'gc_age_metallicity', () => drawProgenitors(selection()), () => ({
                    title: `Age–Metallicity Relation (${method === 'callingham22' ? 'Callingham+22' : 'Kinematic Heuristic'})`,
                    colKey: cm !== 'group' ? cm : null
                }));
            };
        }
        const wireCanvas = (id, getHits) => {
            const cv = $(id); if (!cv) return;
            cv.onmousemove = e => {
                const [px, py] = atCanvas(cv, e), it = nearestIn(getHits(), px, py, 12);
                if (it) {
                    const meta = PROGENITOR_META[it.grp] || PROGENITOR_META.Other;
                    const pStr = it.p != null ? ` (p=${it.p.toFixed(2)}, C22)` : '';
                    showTip(e, it.r.Cluster, [
                        ['Progenitor', meta.label + pStr],
                        ['[Fe/H]', fmt(it.r.feh)],
                        ['Age', fmt(it.r.age_gyr) + ' Gyr'],
                        ['L_z', it.lz != null ? it.lz.toFixed(2) + '×10³' : '–'],
                        ['ecc', fmt(it.r.ecc)]
                    ]);
                } else hideTip();
            };
            cv.onmouseleave = hideTip;
            cv.onclick = e => {
                const [px, py] = atCanvas(cv, e), it = nearestIn(getHits(), px, py, 12);
                if (it) { if (e.shiftKey) toggleCompare(it.r); else { state.selected = it.r; G.showDetail(); G.drawAll(); } }
            };
        };
        wireCanvas('progAmrCanvas', () => amrHits);
        wireCanvas('progKinCanvas', () => kinHits);
    }

    G.drawProgenitors = drawProgenitors;
    G.bindProgenitors = bindProgenitors;
})(window.GCE);
