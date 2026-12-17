/* Globular Cluster Lab - Cluster Comparison Studio (up to 7 clusters) */
(function (G) {
    'use strict';
    if (!G || !G.ready) return;
    const {
        DATA, state, VARS, SHORT,
        $, num, sorted, quant, fmt, normCluster,
        cssVar, isDark, activeClusters, toggleCompare,
        openExportMenu, setup
    } = G;

    const RADAR_KEYS = ['m5', 'R_mean', 'ecc', 'feh', 'rh_m', 'core', 'vesc', 'mu', 'age_gyr'];
    const PAR_KEYS = ['m5', 'mini5', 'mu', 'R_mean', 'ecc', 'feh', 'rh_m', 'core', 'trh', 'vesc'];
    const TBL_KEYS = ['m5', 'mini5', 'mu', 'R_mean', 'R_Per', 'R_Apo', 'ecc', 'feh', 'age_gyr', 'rh_m', 'rc', 'core', 'conc', 'fill', 'trh', 'vesc', 'alpha_tot', 'bh_weath', 'bhl'];

    function pctOf(key, val) {
        if (!num(val)) return null;
        const arr = DATA.map(r => r[key]).filter(num);
        if (!arr.length) return null;
        return arr.filter(v => v <= val).length / arr.length;
    }

    function drawChips(actives) {
        const box = $('cmpStudioChips'); if (!box) return;
        if (!actives.length) {
            box.innerHTML = '<span class="gce-muted">No clusters selected yet. Add clusters above or click any cluster in another app.</span>';
            return;
        }
        box.innerHTML = actives.map(([r, col, isMain]) =>
            `<span class="gce-cmp-pill" style="border-color:${col}">` +
            `<span class="gce-cmp-dot" style="background:${col}"></span>` +
            `<b>${r.Cluster}</b>${isMain ? ' <span class="gce-muted">(primary)</span>' : ''}` +
            `<button type="button" data-cmp-rm="${r.Cluster}" data-cmp-main="${isMain ? '1' : '0'}" title="Remove">×</button>` +
            `</span>`
        ).join('');
        box.querySelectorAll('[data-cmp-rm]').forEach(b => {
            b.onclick = () => {
                if (b.dataset.cmpMain === '1') {
                    state.selected = state.compared.shift() || null;
                } else {
                    state.compared = state.compared.filter(c => c.Cluster !== b.dataset.cmpRm);
                }
                G.showDetail(); G.drawAll();
            };
        });
    }

    function drawRadar(actives) {
        const cv = $('cmpRadarCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv); g.clearRect(0, 0, W, H);
        const cx = W / 2, cy = H / 2 + 4, R = Math.min(W, H) / 2 - 48;
        const n = RADAR_KEYS.length;

        // Concentric percentile polygons
        for (const frac of [0.25, 0.5, 0.75, 1.0]) {
            g.strokeStyle = frac === 0.5 ? cssVar('--border-strong') : cssVar('--grid');
            g.lineWidth = frac === 1 ? 1.2 : 1;
            g.beginPath();
            for (let i = 0; i < n; i++) {
                const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
                const px = cx + Math.cos(a) * R * frac, py = cy + Math.sin(a) * R * frac;
                i ? g.lineTo(px, py) : g.moveTo(px, py);
            }
            g.closePath(); g.stroke();
        }
        // Spokes & labels
        g.font = '600 10.5px Inter, system-ui, sans-serif';
        for (let i = 0; i < n; i++) {
            const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
            const px = cx + Math.cos(a) * R, py = cy + Math.sin(a) * R;
            g.strokeStyle = cssVar('--grid'); g.beginPath(); g.moveTo(cx, cy); g.lineTo(px, py); g.stroke();
            const lx = cx + Math.cos(a) * (R + 22), ly = cy + Math.sin(a) * (R + 22);
            g.fillStyle = cssVar('--text-dim'); g.textAlign = 'center'; g.textBaseline = 'middle';
            g.fillText(SHORT[RADAR_KEYS[i]], lx, ly);
        }
        g.textBaseline = 'alphabetic';

        if (!actives.length) {
            g.fillStyle = cssVar('--text-muted'); g.font = '12px Inter, system-ui, sans-serif'; g.textAlign = 'center';
            g.fillText('Add clusters to compare MW percentiles', cx, cy);
            return;
        }

        actives.slice().reverse().forEach(([r, col, isMain]) => {
            const pts = RADAR_KEYS.map((k, i) => {
                const p = pctOf(k, r[k]);
                const rad = (p == null ? 0.05 : p) * R;
                const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
                return [cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, p != null];
            });
            g.save();
            g.beginPath(); pts.forEach(([px, py], i) => i ? g.lineTo(px, py) : g.moveTo(px, py)); g.closePath();
            g.fillStyle = col; g.globalAlpha = isMain ? 0.2 : 0.12; g.fill();
            g.globalAlpha = 0.95; g.strokeStyle = col; g.lineWidth = isMain ? 2.4 : 1.7; g.stroke();
            pts.forEach(([px, py, ok]) => {
                if (!ok) return;
                g.fillStyle = col; g.beginPath(); g.arc(px, py, isMain ? 3.5 : 2.6, 0, Math.PI * 2); g.fill();
            });
            g.restore();
        });
    }

    function drawOrbitOverlay(actives) {
        const cv = $('cmpOrbitCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv); g.clearRect(0, 0, W, H);
        const dark = isDark();
        const cx = W / 2, cy = H / 2, maxPx = Math.min(W, H) / 2 - 28;
        g.fillStyle = dark ? 'rgba(2,6,23,0.6)' : 'rgba(241,245,249,0.75)';
        g.beginPath(); g.arc(cx, cy, maxPx + 14, 0, Math.PI * 2); g.fill();

        let maxR = 14;
        const orbs = actives.map(([r, col, isMain]) => {
            const o = (G.integrateOrbit3D && G.has6D && G.has6D(r)) ? G.integrateOrbit3D(r, '1.0', 'irrgang1') : null;
            if (o) maxR = Math.max(maxR, o.rMax * 1.08);
            else if (num(r.R_Apo)) maxR = Math.max(maxR, r.R_Apo * 1.1);
            return { r, col, isMain, o };
        });
        maxR = Math.min(350, maxR);
        const sc = maxPx / maxR;

        // Reference rings
        for (const rr of [5, 8.18, 15, 30, 60, 120]) {
            if (rr > maxR * 0.98) continue;
            g.strokeStyle = Math.abs(rr - 8.18) < 0.1 ? 'rgba(245,158,11,0.4)' : cssVar('--grid');
            g.setLineDash(Math.abs(rr - 8.18) < 0.1 ? [4, 3] : []);
            g.beginPath(); g.arc(cx, cy, rr * sc, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
            g.fillStyle = cssVar('--text-muted'); g.font = '10px "Fira Code", ui-monospace, monospace'; g.textAlign = 'left';
            g.fillText(Math.abs(rr - 8.18) < 0.1 ? '☉' : rr + ' kpc', cx + rr * sc + 3, cy - 3);
        }
        g.fillStyle = '#fcd34d'; g.beginPath(); g.arc(cx, cy, 3.2, 0, Math.PI * 2); g.fill();

        if (!orbs.length) {
            g.fillStyle = cssVar('--text-muted'); g.font = '12px Inter, system-ui, sans-serif'; g.textAlign = 'center';
            g.fillText('Select clusters to overlay 3D X–Y orbits', cx, cy + 28);
            return;
        }

        orbs.slice().reverse().forEach(({ r, col, isMain, o }) => {
            g.save();
            g.strokeStyle = col; g.lineWidth = isMain ? 2.1 : 1.4; g.globalAlpha = isMain ? 0.95 : 0.72;
            if (o) {
                g.beginPath();
                o.pts.forEach(([x, y], i) => { const px = cx + x * sc, py = cy - y * sc; i ? g.lineTo(px, py) : g.moveTo(px, py); });
                g.stroke();
                const [nx, ny] = o.pts[o.iNow];
                g.globalAlpha = 1; g.fillStyle = col; g.beginPath(); g.arc(cx + nx * sc, cy - ny * sc, isMain ? 4.8 : 3.8, 0, Math.PI * 2); g.fill();
                g.strokeStyle = '#fff'; g.lineWidth = 1.4; g.stroke();
            } else if (num(r.R_Per) && num(r.R_Apo)) {
                const a = (r.R_Per + r.R_Apo) / 2, e = (r.R_Apo - r.R_Per) / (r.R_Apo + r.R_Per || 1);
                g.beginPath(); g.ellipse(cx - a * e * sc, cy, a * sc, a * Math.sqrt(Math.max(0.01, 1 - e * e)) * sc, 0, 0, Math.PI * 2); g.stroke();
            }
            g.restore();
        });
        g.fillStyle = cssVar('--text-muted'); g.font = '10.5px "Fira Code", ui-monospace, monospace'; g.textAlign = 'right';
        g.fillText(`X–Y (±${fmt(maxR)} kpc, ±0.5 Gyr)`, W - 12, H - 10);
    }

    function drawParallel(actives) {
        const cv = $('cmpParCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv); g.clearRect(0, 0, W, H);
        const dark = isDark();
        const m = { l: 38, r: 38, t: 28, b: 26 }, plotW = W - m.l - m.r, plotH = H - m.t - m.b;
        const n = PAR_KEYS.length;
        const ranges = PAR_KEYS.map(k => {
            const isLog = VARS[k][1];
            const vals = sorted(DATA.map(r => r[k]).filter(v => num(v) && (!isLog || v > 0)).map(v => isLog ? Math.log10(v) : v));
            return { k, isLog, lo: quant(vals, 0.02), hi: quant(vals, 0.98) };
        });
        const yOf = (ri, r) => {
            const v = r[ri.k];
            if (!num(v) || (ri.isLog && v <= 0)) return null;
            const tv = ri.isLog ? Math.log10(v) : v;
            const t = Math.max(0, Math.min(1, (tv - ri.lo) / (ri.hi - ri.lo || 1)));
            return m.t + plotH - t * plotH;
        };

        // Background MW sample
        g.strokeStyle = dark ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.07)'; g.lineWidth = 1;
        DATA.forEach(r => {
            g.beginPath(); let started = false;
            ranges.forEach((ri, i) => {
                const py = yOf(ri, r); if (py == null) { started = false; return; }
                const px = m.l + (i / (n - 1)) * plotW;
                started ? g.lineTo(px, py) : g.moveTo(px, py); started = true;
            });
            g.stroke();
        });

        // Axes
        g.font = '600 10px Inter, system-ui, sans-serif'; g.textAlign = 'center';
        ranges.forEach((ri, i) => {
            const px = m.l + (i / (n - 1)) * plotW;
            g.strokeStyle = cssVar('--border-strong'); g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
            g.fillStyle = cssVar('--text-dim'); g.fillText(SHORT[ri.k], px, m.t - 10);
            g.fillStyle = cssVar('--text-muted'); g.font = '10px "Fira Code", ui-monospace, monospace';
            g.fillText(fmt(ri.isLog ? 10 ** ri.lo : ri.lo), px, m.t + plotH + 14);
            g.font = '600 10px Inter, system-ui, sans-serif';
        });

        // Active clusters
        actives.slice().reverse().forEach(([r, col, isMain]) => {
            g.save(); g.strokeStyle = col; g.lineWidth = isMain ? 2.6 : 1.9;
            g.beginPath(); let started = false;
            ranges.forEach((ri, i) => {
                const py = yOf(ri, r); if (py == null) { started = false; return; }
                const px = m.l + (i / (n - 1)) * plotW;
                started ? g.lineTo(px, py) : g.moveTo(px, py); started = true;
            });
            g.stroke();
            ranges.forEach((ri, i) => {
                const py = yOf(ri, r); if (py == null) return;
                const px = m.l + (i / (n - 1)) * plotW;
                g.fillStyle = col; g.beginPath(); g.arc(px, py, isMain ? 3.5 : 2.6, 0, Math.PI * 2); g.fill();
            });
            g.restore();
        });
    }

    function drawTable(actives) {
        const tbl = $('cmpStudioTable'); if (!tbl) return;
        if (!actives.length) { tbl.innerHTML = ''; return; }
        let html = '<thead><tr><th>Property</th>' +
            actives.map(([r, col]) => `<th style="color:${col}">${r.Cluster}</th>`).join('') + '</tr></thead><tbody>';
        TBL_KEYS.forEach(k => {
            if (!VARS[k]) return;
            html += `<tr><td title="${VARS[k][3]}">${VARS[k][0]}</td>` +
                actives.map(([r]) => `<td>${fmt(r[k])}</td>`).join('') + '</tr>';
        });
        html += '</tbody>';
        tbl.innerHTML = html;
    }

    function drawCompare() {
        const actives = activeClusters();
        drawChips(actives);
        drawRadar(actives);
        drawOrbitOverlay(actives);
        drawParallel(actives);
        drawTable(actives);
    }

    function bindCompare() {
        const addByName = () => {
            const inp = $('cmpStudioInput'); if (!inp) return;
            const q = inp.value.trim(); if (!q) return;
            const r = DATA.find(x => x.Cluster.toLowerCase() === q.toLowerCase() || normCluster(x.Cluster) === normCluster(q));
            if (r) {
                inp.value = '';
                if (!state.selected) { state.selected = r; G.showDetail(); G.drawAll(); }
                else toggleCompare(r);
            }
        };
        if ($('cmpStudioAdd')) $('cmpStudioAdd').onclick = addByName;
        if ($('cmpStudioInput')) $('cmpStudioInput').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addByName(); } };
        if ($('cmpAddTwins')) {
            $('cmpAddTwins').onclick = () => {
                if (!state.selected || !G.findTwins) return;
                G.findTwins(state.selected, 3).forEach(([, r]) => {
                    if (!state.compared.some(c => c.Cluster === r.Cluster) && state.compared.length < 6) state.compared.push(r);
                });
                G.showDetail(); G.drawAll();
            };
        }
        if ($('cmpStudioClear')) {
            $('cmpStudioClear').onclick = () => { state.compared = []; G.showDetail(); G.drawAll(); };
        }
        if ($('cmpSaveRadar')) {
            $('cmpSaveRadar').onclick = e => {
                e.stopPropagation();
                openExportMenu($('cmpSaveRadar'), 'cmpRadarCanvas', 'gc_compare_radar', () => drawCompare(), () => ({
                    title: 'Cluster Percentile Comparison'
                }));
            };
        }
    }

    G.drawCompare = drawCompare;
    G.bindCompare = bindCompare;
})(window.GCE);
