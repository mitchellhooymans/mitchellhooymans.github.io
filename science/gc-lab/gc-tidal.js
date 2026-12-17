/* Globular Cluster Lab — Tidal & Dissolution Lab */
(function (G) {
    'use strict';
    if (!G || !G.ready) return;
    const {
        state,
        $, num, fmt, atCanvas, nearestIn,
        cssVar, isDark, activeClusters, toggleCompare,
        cmapColor, openExportMenu, renderColorbar,
        selection, setup, scaler, ticks, showTip, hideTip, haloText
    } = G;

    let dtGyr = 0;
    let planeMode = 'fill_tdiss';
    let tidalModel = 'linear';
    let mainHits = [];

    function evolve(r, dt) {
        if (!num(r.T_Diss) || r.T_Diss <= 0 || !num(r.m5)) return { alive: true, frac: 1, m: r.m5, rJ: r.rJ_mean, rh: r.rh_m, fill: r.fill, rem: r.T_Diss };
        const lin = Math.max(0, 1 - dt / r.T_Diss);
        const frac = tidalModel === 'powerlaw' ? Math.pow(lin, 1 / 0.7) : lin;
        const alive = frac > 0.005;
        const m = r.m5 * frac;
        const rJ = num(r.rJ_mean) ? r.rJ_mean * Math.cbrt(Math.max(0.005, frac)) : null;
        let rh = r.rh_m;
        if (tidalModel === 'powerlaw' && num(r.rh_m)) {
            const trh = num(r.trh) && r.trh > 0.05 ? r.trh : 2.0;
            rh = r.rh_m * Math.min(1.6, 1 + 0.08 * (dt / trh));
            if (rJ) rh = Math.min(rh, 0.25 * rJ);
        }
        const fill = (num(rh) && rJ) ? rh / rJ : r.fill;
        return { alive, frac, m, rJ, rh, fill, rem: Math.max(0, r.T_Diss - dt) };
    }

    function drawMainTidal(rows) {
        const cv = $('tidalMainCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv); g.clearRect(0, 0, W, H);
        const dark = isDark();
        mainHits = [];

        const m = { l: 58, r: 16, t: 16, b: 38 }, plotW = W - m.l - m.r, plotH = H - m.t - m.b;
        let x0, x1, y0, y1, lx, ly, xLbl, yLbl, getXY;
        if (planeMode === 'fill_tdiss') {
            x0 = 0.015; x1 = 0.85; y0 = 0.2; y1 = 1500; lx = true; ly = true;
            xLbl = 'Tidal filling factor r_h,m / r_J (log)'; yLbl = 'Remaining T_diss [Gyr] (log)';
            getXY = (r, ev) => [ev.fill, Math.max(0.25, ev.rem)];
        } else if (planeMode === 'mass_evo') {
            x0 = 0.05; x1 = 120; y0 = 0.005; y1 = 60; lx = true; ly = true;
            xLbl = 'Initial mass M_ini [10⁵ M☉] (log)'; yLbl = 'Cluster mass M(t) [10⁵ M☉] (log)';
            getXY = (r, ev) => [r.mini5, Math.max(0.006, ev.m)];
        } else {
            x0 = 0; x1 = 1.05; y0 = -2.2; y1 = 1.2; lx = false; ly = false;
            xLbl = 'Surviving mass fraction M / M_ini'; yLbl = 'Mass-function slope α';
            getXY = (r) => [r.mu, r.alpha_tot];
        }
        const sx = scaler(x0, x1, m.l, m.l + plotW, lx);
        const sy = scaler(y0, y1, m.t + plotH, m.t, ly);

        g.fillStyle = dark ? 'rgba(2,6,23,0.6)' : 'rgba(241,245,249,0.75)'; g.fillRect(m.l, m.t, plotW, plotH);
        g.font = '10px "Fira Code", ui-monospace, monospace'; g.fillStyle = cssVar('--text-muted'); g.textAlign = 'center';
        for (const t of ticks(x0, x1, lx, 6)) {
            const px = sx(t);
            g.strokeStyle = cssVar('--grid'); g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
            g.fillText(fmt(t), px, m.t + plotH + 15);
        }
        g.textAlign = 'right';
        for (const t of ticks(y0, y1, ly, 6)) {
            const py = sy(t);
            g.strokeStyle = cssVar('--grid'); g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke();
            g.fillText(fmt(t), m.l - 6, py + 3.5);
        }

        g.save(); g.beginPath(); g.rect(m.l, m.t, plotW, plotH); g.clip();

        if (planeMode === 'fill_tdiss') {
            const px = sx(0.2);
            g.strokeStyle = 'rgba(251,113,133,0.55)'; g.setLineDash([5, 4]); g.lineWidth = 1.4;
            g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke(); g.setLineDash([]);
            g.fillStyle = 'rgba(251,113,133,0.85)'; g.font = '600 10.5px "Fira Code", ui-monospace, monospace'; g.textAlign = 'left';
            g.fillText('Tidal-filling (~0.2)', px + 5, m.t + 14);
        } else if (planeMode === 'mass_evo') {
            g.strokeStyle = 'rgba(148,163,184,0.45)'; g.setLineDash([4, 4]); g.lineWidth = 1.3;
            g.beginPath(); g.moveTo(sx(0.05), sy(0.05)); g.lineTo(sx(60), sy(60)); g.stroke(); g.setLineDash([]);
            g.fillStyle = cssVar('--text-muted'); g.font = '600 10.5px "Fira Code", ui-monospace, monospace';
            g.fillText('1:1 (no loss)', sx(12), sy(15));
        }

        renderColorbar($('tidalColorbar'), 'mu', [0, 1]);
        const dotEdge = dark ? 'rgba(255,255,255,0.34)' : 'rgba(15,23,42,0.28)';
        const activeMap = new Map(activeClusters().map(([r, col]) => [r.Cluster, col]));

        for (const r of rows) {
            const ev = evolve(r, dtGyr);
            const [xv, yv] = getXY(r, ev);
            if (!num(xv) || !num(yv) || (lx && xv <= 0) || (ly && yv <= 0)) continue;
            const px = sx(xv), py = sy(yv);
            if (!ev.alive) {
                g.strokeStyle = 'rgba(251,113,133,0.42)'; g.lineWidth = 1;
                g.beginPath(); g.moveTo(px - 3, py - 3); g.lineTo(px + 3, py + 3); g.moveTo(px + 3, py - 3); g.lineTo(px - 3, py + 3); g.stroke();
            } else {
                const col = num(r.mu) ? cmapColor(r.mu, 0.92) : 'rgba(56,189,248,0.88)';
                const rad = Math.max(2.6, Math.min(6.5, 2.5 + 1.4 * Math.log10(Math.max(0.05, ev.m || 1) + 1)));
                g.fillStyle = col; g.beginPath(); g.arc(px, py, rad, 0, Math.PI * 2); g.fill();
                g.strokeStyle = dotEdge; g.lineWidth = 0.7; g.stroke();
            }
            mainHits.push([px, py, { r, ev }]);
            const actCol = activeMap.get(r.Cluster);
            if (actCol) {
                g.strokeStyle = actCol; g.lineWidth = 2.4; g.beginPath(); g.arc(px, py, 8, 0, Math.PI * 2); g.stroke();
                g.font = '700 10.5px Inter, system-ui, sans-serif'; g.textAlign = 'left';
                haloText(g, r.Cluster, px + 10, py - 4, actCol);
            }
        }
        g.restore();

        g.strokeStyle = cssVar('--border-strong'); g.lineWidth = 1; g.strokeRect(m.l, m.t, plotW, plotH);
        g.fillStyle = cssVar('--text-dim'); g.font = '600 11px Inter, system-ui, sans-serif'; g.textAlign = 'center';
        g.fillText(xLbl, m.l + plotW / 2, H - 6);
        g.save(); g.translate(14, m.t + plotH / 2); g.rotate(-Math.PI / 2); g.fillText(yLbl, 0, 0); g.restore();
    }

    function drawSurvival(rows) {
        const cv = $('tidalSurvCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv); g.clearRect(0, 0, W, H);
        const dark = isDark();
        const valid = rows.filter(r => num(r.T_Diss) && r.T_Diss > 0);
        const m = { l: 52, r: 16, t: 16, b: 38 }, plotW = W - m.l - m.r, plotH = H - m.t - m.b;
        const sx = scaler(0, 25, m.l, m.l + plotW, false);
        const sy = scaler(0, 102, m.t + plotH, m.t, false);

        g.fillStyle = dark ? 'rgba(2,6,23,0.6)' : 'rgba(241,245,249,0.75)'; g.fillRect(m.l, m.t, plotW, plotH);
        g.font = '10px "Fira Code", ui-monospace, monospace'; g.fillStyle = cssVar('--text-muted'); g.textAlign = 'center';
        for (const t of [0, 5, 10, 15, 20, 25]) {
            const px = sx(t);
            g.strokeStyle = cssVar('--grid'); g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
            g.fillText('+' + t, px, m.t + plotH + 15);
        }
        g.textAlign = 'right';
        for (const t of [0, 20, 40, 60, 80, 100]) {
            const py = sy(t);
            g.strokeStyle = cssVar('--grid'); g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke();
            g.fillText(t + '%', m.l - 6, py + 3.5);
        }

        const subsets = [
            { lbl: 'All', col: '#38bdf8', lw: 2.3, list: valid },
            { lbl: 'Inner (<4 kpc)', col: '#fb7185', lw: 1.7, list: valid.filter(r => num(r.R_mean) && r.R_mean < 4) },
            { lbl: 'Mid (4–15)', col: '#f59e0b', lw: 1.7, list: valid.filter(r => num(r.R_mean) && r.R_mean >= 4 && r.R_mean <= 15) },
            { lbl: 'Halo (>15)', col: '#34d399', lw: 1.7, list: valid.filter(r => num(r.R_mean) && r.R_mean > 15) }
        ];
        g.save(); g.beginPath(); g.rect(m.l, m.t, plotW, plotH); g.clip();
        subsets.forEach(s => {
            if (!s.list.length) return;
            g.strokeStyle = s.col; g.lineWidth = s.lw;
            g.beginPath();
            for (let t = 0; t <= 25; t += 0.25) {
                const pct = 100 * s.list.filter(r => r.T_Diss > t).length / s.list.length;
                t === 0 ? g.moveTo(sx(t), sy(pct)) : g.lineTo(sx(t), sy(pct));
            }
            g.stroke();
        });
        // Current dtGyr marker
        const pxNow = sx(dtGyr);
        g.strokeStyle = dark ? 'rgba(248,250,252,0.8)' : 'rgba(15,23,42,0.7)'; g.setLineDash([4, 3]); g.lineWidth = 1.4;
        g.beginPath(); g.moveTo(pxNow, m.t); g.lineTo(pxNow, m.t + plotH); g.stroke(); g.setLineDash([]);
        g.restore();

        // Legend
        let lx = m.l + 10, ly = m.t + plotH - 12;
        g.font = '600 10.5px Inter, system-ui, sans-serif'; g.textAlign = 'left';
        subsets.forEach(s => {
            g.fillStyle = s.col; g.fillRect(lx, ly - 5, 10, 3);
            g.fillStyle = cssVar('--text-dim'); g.fillText(`${s.lbl} (${s.list.length})`, lx + 14, ly);
            lx += g.measureText(`${s.lbl} (${s.list.length})`).width + 26;
        });

        g.strokeStyle = cssVar('--border-strong'); g.lineWidth = 1; g.strokeRect(m.l, m.t, plotW, plotH);
        g.fillStyle = cssVar('--text-dim'); g.font = '600 11px Inter, system-ui, sans-serif'; g.textAlign = 'center';
        g.fillText('Future time Δt [Gyr]', m.l + plotW / 2, H - 6);
        g.save(); g.translate(14, m.t + plotH / 2); g.rotate(-Math.PI / 2); g.fillText('Surviving clusters [%]', 0, 0); g.restore();
    }

    function drawTable(rows) {
        const tbl = $('tidalTable'); if (!tbl) return;
        const list = rows.filter(r => num(r.T_Diss) && r.T_Diss > 0)
            .sort((a, b) => a.T_Diss - b.T_Diss).slice(0, 20);
        let html = '<thead><tr><th>Cluster</th><th>T_diss [Gyr]</th><th>Status @ Δt</th><th>r_h/r_J</th><th>M / M_ini</th><th>M [10⁵ M☉]</th><th>R_p [kpc]</th><th>MF α</th></tr></thead><tbody>';
        list.forEach(r => {
            const ev = evolve(r, dtGyr);
            const st = ev.alive ? `<span style="color:#34d399">${Math.round(ev.frac * 100)}% left</span>` : `<span style="color:#fb7185">Dissolved</span>`;
            html += `<tr class="${state.selected && r.Cluster === state.selected.Cluster ? 'is-sel' : ''}" data-tcl="${r.Cluster}">` +
                `<td><b>${r.Cluster}</b></td><td>${fmt(r.T_Diss)}</td><td>${st}</td><td>${fmt(r.fill)}</td><td>${fmt(r.mu)}</td><td>${fmt(r.m5)}</td><td>${fmt(r.R_Per)}</td><td>${fmt(r.alpha_tot)}</td></tr>`;
        });
        html += '</tbody>';
        tbl.innerHTML = html;
        tbl.querySelectorAll('[data-tcl]').forEach(tr => {
            tr.onclick = () => {
                const r = rows.find(x => x.Cluster === tr.dataset.tcl);
                if (r) { state.selected = r; G.showDetail(); G.drawAll(); }
            };
        });
    }

    function drawTidal(rows) {
        const list = rows || selection();
        const valid = list.filter(r => num(r.T_Diss) && r.T_Diss > 0);
        const alive = valid.filter(r => evolve(r, dtGyr).alive).length;
        const dissolved = valid.length - alive;
        if ($('tidalSurvStats')) {
            $('tidalSurvStats').innerHTML = `At <b>+${dtGyr.toFixed(1)} Gyr</b>: <b style="color:#34d399">${alive}</b> surviving · <b style="color:#fb7185">${dissolved}</b> dissolved`;
        }
        drawMainTidal(list);
        drawSurvival(list);
        drawTable(list);
    }

    function bindTidal() {
        if ($('tidalTimeSlider')) {
            $('tidalTimeSlider').oninput = () => {
                dtGyr = +$('tidalTimeSlider').value;
                if ($('tidalTimeVal')) $('tidalTimeVal').textContent = '+' + dtGyr.toFixed(1) + ' Gyr';
                drawTidal(selection());
            };
        }
        document.querySelectorAll('#tidalPlaneSeg button').forEach(b => {
            b.onclick = () => {
                planeMode = b.dataset.tp;
                document.querySelectorAll('#tidalPlaneSeg button').forEach(x => x.classList.toggle('active', x === b));
                drawTidal(selection());
            };
        });
        document.querySelectorAll('#tidalModelSeg button').forEach(b => {
            b.onclick = () => {
                tidalModel = b.dataset.tm;
                document.querySelectorAll('#tidalModelSeg button').forEach(x => x.classList.toggle('active', x === b));
                drawTidal(selection());
            };
        });
        if ($('tidalSaveBtn')) {
            $('tidalSaveBtn').onclick = e => {
                e.stopPropagation();
                openExportMenu($('tidalSaveBtn'), 'tidalMainCanvas', `gc_tidal_${planeMode}`, () => drawTidal(selection()), () => ({
                    title: `Tidal Evolution (${tidalModel === 'powerlaw' ? 'Power-law γ=0.7' : 'Linear'}, Δt = +${dtGyr.toFixed(1)} Gyr)`,
                    colKey: 'mu'
                }));
            };
        }
        const cv = $('tidalMainCanvas');
        if (cv) {
            cv.onmousemove = e => {
                const [px, py] = atCanvas(cv, e), hit = nearestIn(mainHits, px, py, 12);
                if (hit) {
                    const { r, ev } = hit;
                    showTip(e, r.Cluster, [
                        ['T_diss', fmt(r.T_Diss) + ' Gyr'],
                        ['Remaining', ev.alive ? fmt(ev.rem) + ' Gyr' : 'Dissolved'],
                        ['r_h / r_J', fmt(ev.fill)],
                        ['M / M_ini', fmt(r.mu)],
                        ['MF slope α', fmt(r.alpha_tot)]
                    ]);
                } else hideTip();
            };
            cv.onmouseleave = hideTip;
            cv.onclick = e => {
                const [px, py] = atCanvas(cv, e), hit = nearestIn(mainHits, px, py, 12);
                if (hit) { if (e.shiftKey) toggleCompare(hit.r); else { state.selected = hit.r; G.showDetail(); G.drawAll(); } }
            };
        }
    }

    G.drawTidal = drawTidal;
    G.bindTidal = bindTidal;
})(window.GCE);
