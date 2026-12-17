/* Globular Cluster Lab - Distributions & Small Multiples view */
(function (G) {
    'use strict';
    if (!G || !G.ready) return;
    const {
        DATA, state, VARS, SHORT, SM_KEYS,
        $, num, sorted, quant, fmt, atCanvas,
        cssVar, isDark, activeClusters, exportCanvasPNG, openExportMenu, summaryStats, ksTest, computeKDE,
        selection, setup, limits, scaler, ticks
    } = G;

    let distDrag = null, distView = null, distMode = 'pdf';

    // =========================================================================
    // TAB 3: DISTRIBUTIONS
    // =========================================================================
    function getSplitGroups(rows, splitKey) {
        if (splitKey === 'selection') {
            if (rows.length < DATA.length) return [
                { name: 'Full MW', rows: DATA, color: '#94a3b8', ghost: true },
                { name: 'Selection', rows, color: '#38bdf8', ghost: false }
            ];
            return [{ name: 'All Milky Way GCs', rows: DATA, color: '#38bdf8', ghost: false }];
        }
        if (splitKey === 'feh_bimodal') return [
            { name: 'Metal-Poor (< -1.0)', rows: rows.filter(r => num(r.feh) && r.feh < -1.0), color: '#38bdf8' },
            { name: 'Metal-Rich (≥ -1.0)', rows: rows.filter(r => num(r.feh) && r.feh >= -1.0), color: '#f59e0b' }
        ];
        if (splitKey === 'zone') return [
            { name: 'Bulge / Inner (< 4)', rows: rows.filter(r => num(r.R_mean) && r.R_mean < 4), color: '#f59e0b' },
            { name: 'Disk / Inner Halo', rows: rows.filter(r => num(r.R_mean) && r.R_mean >= 4 && r.R_mean <= 15), color: '#38bdf8' },
            { name: 'Outer Halo (> 15)', rows: rows.filter(r => num(r.R_mean) && r.R_mean > 15), color: '#a78bfa' }
        ];
        if (splitKey === 'ecc_grp') return [
            { name: 'Circular (< 0.35)', rows: rows.filter(r => num(r.ecc) && r.ecc < 0.35), color: '#34d399' },
            { name: 'Moderate (0.35–0.7)', rows: rows.filter(r => num(r.ecc) && r.ecc >= 0.35 && r.ecc <= 0.7), color: '#38bdf8' },
            { name: 'Radial (> 0.7)', rows: rows.filter(r => num(r.ecc) && r.ecc > 0.7), color: '#fb7185' }
        ];
        if (splitKey === 'core_grp') return [
            { name: 'Collapsed (< 0.1)', rows: rows.filter(r => num(r.core) && r.core < 0.1), color: '#fb7185' },
            { name: 'Intermediate', rows: rows.filter(r => num(r.core) && r.core >= 0.1 && r.core <= 0.3), color: '#38bdf8' },
            { name: 'Fluffy / BH (> 0.3)', rows: rows.filter(r => num(r.core) && r.core > 0.3), color: '#a78bfa' }
        ];
        if (splitKey === 'mu_grp') return [
            { name: 'Stripped (< 0.15)', rows: rows.filter(r => num(r.mu) && r.mu < 0.15), color: '#fb7185' },
            { name: 'Moderate', rows: rows.filter(r => num(r.mu) && r.mu >= 0.15 && r.mu <= 0.35), color: '#f59e0b' },
            { name: 'Intact (> 0.35)', rows: rows.filter(r => num(r.mu) && r.mu > 0.35), color: '#34d399' }
        ];
        return [];
    }

    function drawDistStudio(rows) {
        const [g, W, H] = setup($('distCanvas')); g.clearRect(0, 0, W, H);
        const key = $('distVar').value, splitKey = $('distSplit').value, useLog = $('distLog').checked;
        const baseRows = (state.brush && state.brush.key === key) ? selection(true) : rows;
        const groups = getSplitGroups(rows, splitKey).map(gr => {
            const raw = gr.rows.map(r => r[key]).filter(v => num(v) && (!useLog || v > 0));
            const vals = useLog ? raw.map(Math.log10) : raw;
            return { ...gr, raw, vals, stats: summaryStats(raw), tStats: summaryStats(vals) };
        }).filter(gr => gr.vals.length > 0);

        const boundVals = sorted(baseRows.map(r => r[key]).filter(v => num(v) && (!useLog || v > 0)).map(v => useLog ? Math.log10(v) : v));
        distView = null;
        if (!groups.length || !boundVals.length) {
            g.fillStyle = cssVar('--text-muted'); g.fillText('No valid values (uncheck log scale for negative values).', 20, 40);
            $('distStatsBox').innerHTML = ''; return;
        }

        let lo = boundVals[0], hi = boundVals[boundVals.length - 1];
        if (!useLog && VARS[key][1] && boundVals.length > 15) hi = quant(boundVals, 0.96);
        const pad = (hi - lo) * 0.06 || 0.5; lo -= pad; hi += pad;

        const boxStripH = 14 * groups.length + 10;
        const m = { l: 50, r: 18, t: 22, b: 34 + boxStripH }, plotW = W - m.l - m.r, plotH = H - m.t - m.b;
        const sx = scaler(lo, hi, m.l, m.l + plotW, false);
        distView = { sx, m, plotW, plotH, useLog, key };

        g.fillStyle = isDark() ? 'rgba(2,6,23,0.55)' : 'rgba(241,245,249,0.7)'; g.fillRect(m.l, m.t, plotW, plotH);
        g.strokeStyle = cssVar('--grid'); g.fillStyle = cssVar('--text-muted'); g.textAlign = 'center';
        for (const t of ticks(lo, hi, false, 7)) {
            const px = sx(t); g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
            g.fillText(useLog ? fmt(10**t) : fmt(t), px, H - 14);
        }

        if (VARS[key][4] === 'kpc') {
            const rv = useLog ? Math.log10(8.18) : 8.18;
            if (rv > lo && rv < hi) {
                const px = sx(rv);
                g.strokeStyle = 'rgba(245,158,11,0.45)'; g.lineWidth = 1.2; g.setLineDash([4, 4]);
                g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke(); g.setLineDash([]);
                g.fillStyle = cssVar('--warm'); g.font = '10px "Fira Code", ui-monospace, monospace'; g.textAlign = 'left';
                g.fillText('☉ 8.2 kpc', px + 4, m.t + 12);
            }
        } else if (key === 'feh' && !useLog && -1.0 > lo && -1.0 < hi) {
            const px = sx(-1.0);
            g.strokeStyle = 'rgba(148,163,184,0.4)'; g.lineWidth = 1.2; g.setLineDash([4, 4]);
            g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke(); g.setLineDash([]);
            g.fillStyle = cssVar('--text-muted'); g.font = '10px "Fira Code", ui-monospace, monospace'; g.textAlign = 'left';
            g.fillText('[Fe/H] = -1', px + 4, m.t + 12);
        }

        if (distMode === 'pdf') {
            const nBins = 24, w = (hi - lo) / nBins || 1;
            let maxY = 1e-9;
            const prepared = groups.map(gr => {
                const bins = Array(nBins).fill(0); let cnt = 0;
                for (const v of gr.vals) if (v >= lo && v <= hi) { bins[Math.min(nBins - 1, Math.floor((v - lo) / w))]++; cnt++; }
                const dens = bins.map(b => b / (Math.max(1, cnt) * w));
                const kde = computeKDE(gr.vals.filter(v => v >= lo && v <= hi), lo, hi, 130);
                maxY = Math.max(maxY, ...dens, ...kde.map(p => p[1]));
                return { ...gr, dens, kde };
            });
            const sy = scaler(0, maxY * 1.12, m.t + plotH, m.t, false);
            prepared.forEach(gr => {
                if (prepared.length <= 2) {
                    g.fillStyle = gr.color + (gr.ghost ? '22' : '32');
                    gr.dens.forEach((dVal, i) => {
                        const x1 = sx(lo + i * w), x2 = sx(lo + (i + 1) * w), y = sy(dVal);
                        g.fillRect(x1 + 0.5, y, Math.max(1, x2 - x1 - 1.5), m.t + plotH - y);
                    });
                }
                if (gr.kde.length) {
                    g.beginPath();
                    gr.kde.forEach(([vx, vy], i) => { const px = sx(vx), py = sy(vy); if (i === 0) { g.moveTo(px, m.t + plotH); g.lineTo(px, py); } else g.lineTo(px, py); });
                    g.lineTo(sx(hi), m.t + plotH); g.closePath();
                    g.fillStyle = gr.color + (gr.ghost ? '16' : '24'); g.fill();
                    g.strokeStyle = gr.color; g.lineWidth = gr.ghost ? 1.4 : 2.2;
                    if (gr.ghost) g.setLineDash([5, 4]); g.stroke(); g.setLineDash([]);
                }
            });
        } else {
            const sy = scaler(0, 1, m.t + plotH, m.t, false);
            g.strokeStyle = cssVar('--grid'); g.fillStyle = cssVar('--text-muted'); g.textAlign = 'right';
            for (const t of [0, 0.25, 0.5, 0.75, 1]) { const py = sy(t); g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke(); g.fillText(Math.round(t * 100) + '%', m.l - 6, py + 4); }
            groups.forEach(gr => {
                const s = sorted(gr.vals); g.strokeStyle = gr.color; g.lineWidth = gr.ghost ? 1.5 : 2.2;
                if (gr.ghost) g.setLineDash([5, 4]); g.beginPath();
                s.forEach((v, i) => { const px = sx(Math.max(lo, Math.min(hi, v))), py = sy((i + 1) / s.length); i ? g.lineTo(px, py) : g.moveTo(px, py); });
                g.stroke(); g.setLineDash([]);
            });
        }

        if (distDrag && distDrag.x2 != null) {
            const bx1 = Math.max(m.l, Math.min(distDrag.x1, distDrag.x2));
            const bx2 = Math.min(m.l + plotW, Math.max(distDrag.x1, distDrag.x2));
            g.fillStyle = 'rgba(56,189,248,0.16)'; g.fillRect(bx1, m.t, bx2 - bx1, plotH);
            g.strokeStyle = cssVar('--accent'); g.lineWidth = 1.2; g.strokeRect(bx1, m.t, bx2 - bx1, plotH);
        } else if (state.brush && state.brush.key === key) {
            const bLo = useLog ? Math.log10(Math.max(1e-9, state.brush.lo)) : state.brush.lo;
            const bHi = useLog ? Math.log10(Math.max(1e-9, state.brush.hi)) : state.brush.hi;
            const bx1 = Math.max(m.l, sx(bLo)), bx2 = Math.min(m.l + plotW, sx(bHi));
            g.fillStyle = 'rgba(56,189,248,0.12)'; g.fillRect(bx1, m.t, bx2 - bx1, plotH);
            g.strokeStyle = cssVar('--accent'); g.lineWidth = 1.3;
            g.beginPath(); g.moveTo(bx1, m.t); g.lineTo(bx1, m.t + plotH); g.moveTo(bx2, m.t); g.lineTo(bx2, m.t + plotH); g.stroke();
        }

        if (state.overlay && state.overlay.rows.length) {
            const ov = state.overlay;
            g.save();
            g.strokeStyle = ov.color || '#22d3ee'; g.lineWidth = 2;
            ov.rows.forEach(r => {
                const v = r[key];
                if (!num(v) || (useLog && v <= 0)) return;
                const tv = useLog ? Math.log10(v) : v;
                if (tv < lo || tv > hi) return;
                const px = sx(tv);
                g.beginPath(); g.moveTo(px, m.t + plotH - 12); g.lineTo(px, m.t + plotH); g.stroke();
            });
            g.restore();
        }

        activeClusters().forEach(([r, col]) => {
            const v = r[key];
            if (!num(v) || (useLog && v <= 0)) return;
            const tv = useLog ? Math.log10(v) : v;
            if (tv < lo || tv > hi) return;
            const px = sx(tv);
            g.strokeStyle = col; g.lineWidth = 1.8; g.setLineDash([4, 3]);
            g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke(); g.setLineDash([]);
            g.fillStyle = col; g.font = '700 10.5px Inter, system-ui, sans-serif'; g.textAlign = 'center';
            g.fillText(r.Cluster, px, m.t - 6);
        });

        groups.forEach((gr, idx) => {
            const by = m.t + plotH + 10 + idx * 14, st = gr.tStats;
            g.strokeStyle = gr.color; g.lineWidth = 1.2;
            g.beginPath(); g.moveTo(sx(Math.max(lo, st.min)), by); g.lineTo(sx(Math.min(hi, st.max)), by); g.stroke();
            const x25 = sx(Math.max(lo, st.q25)), x75 = sx(Math.min(hi, st.q75));
            g.fillStyle = gr.color + '55'; g.fillRect(x25, by - 4, Math.max(2, x75 - x25), 8); g.strokeRect(x25, by - 4, Math.max(2, x75 - x25), 8);
            g.strokeStyle = '#fff'; g.lineWidth = 2; const xm = sx(Math.max(lo, Math.min(hi, st.med)));
            g.beginPath(); g.moveTo(xm, by - 5); g.lineTo(xm, by + 5); g.stroke();
        });

        g.strokeStyle = cssVar('--border-strong'); g.strokeRect(m.l, m.t, plotW, plotH);
        g.fillStyle = cssVar('--text'); g.textAlign = 'center'; g.font = '600 11.5px Inter, system-ui, sans-serif';
        g.fillText(VARS[key][0] + (useLog ? ' (log spaced)' : ''), m.l + plotW / 2, H - 1);

        let ly = m.t + 16;
        groups.forEach(gr => {
            g.fillStyle = gr.color; g.fillRect(m.l + plotW - 175, ly - 8, 9, 9);
            g.fillStyle = cssVar('--text'); g.textAlign = 'left'; g.font = '11px Inter, system-ui, sans-serif';
            g.fillText(`${gr.name} (${gr.vals.length})`, m.l + plotW - 161, ly); ly += 15;
        });

        $('clearBrush').style.display = state.brush ? 'inline' : 'none';
        $('brushStatus').textContent = state.brush ? `Brushed ${SHORT[state.brush.key]}: ${fmt(state.brush.lo)} to ${fmt(state.brush.hi)}` : '';

        let sh = `<p style="margin:0 0 10px;color:var(--text)"><b>${VARS[key][0]}</b><br><span class="gce-muted">${VARS[key][3]}</span></p>`;
        sh += `<table class="gce-prop-table"><tr><td class="gce-muted">Group</td><td class="val gce-muted">N</td><td class="val gce-muted">Median</td><td class="val gce-muted">IQR</td></tr>`;
        groups.forEach(gr => {
            const s = gr.stats;
            sh += `<tr><td><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${gr.color};margin-right:6px"></span>${gr.name}</td>
                <td class="val">${s.n}</td><td class="val">${fmt(s.med)}</td><td class="val">${fmt(s.q25)}–${fmt(s.q75)}</td></tr>`;
        });
        sh += `</table>`;
        if (groups.length === 2) {
            const ks = ksTest(groups[0].raw, groups[1].raw);
            if (ks) {
                const pTxt = ks.p < 0.001 ? 'p < 0.001' : 'p = ' + ks.p.toFixed(3);
                sh += `<p class="gce-muted" style="margin-top:12px">Two-sample KS test: <b style="color:var(--text);font-family:var(--mono)">D = ${ks.D.toFixed(2)}</b> (${pTxt})</p>`;
            }
        }
        $('distStatsBox').innerHTML = sh;
    }

    function drawSmallMultiples(rows) {
        const grid = $('smGrid'), curKey = $('distVar').value;
        if (!grid.children.length) {
            SM_KEYS.forEach(k => {
                const card = document.createElement('div'); card.className = 'gce-sm-card'; card.dataset.key = k;
                card.innerHTML = `<div class="gce-sm-head"><span class="gce-sm-title">${VARS[k][0]}</span><span class="gce-sm-med" id="sm-med-${k}"></span></div><canvas id="sm-cv-${k}" height="64"></canvas>`;
                card.onclick = () => {
                    $('distVar').value = k; $('distLog').checked = VARS[k][1];
                    drawDistStudio(selection());
                    grid.querySelectorAll('.gce-sm-card').forEach(c => c.classList.toggle('active', c.dataset.key === k));
                };
                grid.append(card);
            });
        }
        grid.querySelectorAll('.gce-sm-card').forEach(c => c.classList.toggle('active', c.dataset.key === curKey));

        SM_KEYS.forEach(k => {
            const isLog = VARS[k][1];
            const allV = DATA.map(r => r[k]).filter(v => num(v) && (!isLog || v > 0)).map(v => isLog ? Math.log10(v) : v);
            const selV = rows.map(r => r[k]).filter(v => num(v) && (!isLog || v > 0)).map(v => isLog ? Math.log10(v) : v);
            const selRaw = rows.map(r => r[k]).filter(num);
            $('sm-med-' + k).textContent = selRaw.length ? fmt(quant(sorted(selRaw), 0.5)) : '–';
            const [g, W, H] = setup($('sm-cv-' + k)); g.clearRect(0, 0, W, H);
            if (allV.length < 3) return;
            const sAll = sorted(allV), lo = sAll[0], hi = sAll[sAll.length - 1];
            const kAll = computeKDE(allV, lo, hi, 55), kSel = selV.length >= 2 ? computeKDE(selV, lo, hi, 55) : [];
            const maxY = Math.max(1e-9, ...kAll.map(p => p[1]), ...kSel.map(p => p[1]));
            const drawC = (kde, fill, stroke) => {
                if (!kde.length) return;
                g.beginPath();
                kde.forEach(([vx, vy], i) => { const px = (vx - lo) / (hi - lo || 1) * (W - 4) + 2, py = H - 14 - (vy / maxY) * (H - 18); if (i === 0) { g.moveTo(px, H - 14); g.lineTo(px, py); } else g.lineTo(px, py); });
                g.lineTo(W - 2, H - 14); g.closePath(); g.fillStyle = fill; g.fill(); g.strokeStyle = stroke; g.lineWidth = 1.3; g.stroke();
            };
            drawC(kAll, 'rgba(148,163,184,0.12)', 'rgba(148,163,184,0.4)');
            drawC(kSel, 'rgba(56,189,248,0.24)', cssVar('--accent'));
            if (state.overlay && state.overlay.rows.length) {
            const ov = state.overlay;
            g.save();
            g.strokeStyle = ov.color || '#22d3ee'; g.lineWidth = 2;
            ov.rows.forEach(r => {
                const v = r[key];
                if (!num(v) || (useLog && v <= 0)) return;
                const tv = useLog ? Math.log10(v) : v;
                if (tv < lo || tv > hi) return;
                const px = sx(tv);
                g.beginPath(); g.moveTo(px, m.t + plotH - 12); g.lineTo(px, m.t + plotH); g.stroke();
            });
            g.restore();
        }

        activeClusters().forEach(([r, col]) => {
                if (num(r[k]) && (!isLog || r[k] > 0)) {
                    const sv = isLog ? Math.log10(r[k]) : r[k], px = (sv - lo) / (hi - lo || 1) * (W - 4) + 2;
                    g.strokeStyle = col; g.lineWidth = 1.5; g.beginPath(); g.moveTo(px, 3); g.lineTo(px, H - 14); g.stroke();
                }
            });
            g.fillStyle = cssVar('--text-muted'); g.font = '10.5px "Fira Code", ui-monospace, monospace';
            g.textAlign = 'left'; g.fillText(fmt(isLog ? 10**lo : lo), 2, H - 2);
            g.textAlign = 'right'; g.fillText(fmt(isLog ? 10**hi : hi), W - 2, H - 2);
        });
    }


    function bindDist() {
        $('saveDist').onclick = e => {
            e.stopPropagation();
            openExportMenu($('saveDist'), 'distCanvas', `gc_dist_${$('distVar').value}`, () => drawDistStudio(selection()));
        };
        $('distVar').onchange = () => { $('distLog').checked = VARS[$('distVar').value][1]; G.syncBHData(); G.drawAll(); };
        ['distSplit', 'distLog'].forEach(id => $(id).onchange = () => G.drawAll());
        $('clearBrush').onclick = () => { state.brush = null; G.drawAll(); };
        $('modePdf').onclick = () => { distMode = 'pdf'; $('modePdf').classList.add('active'); $('modeCdf').classList.remove('active'); G.drawAll(); };
        $('modeCdf').onclick = () => { distMode = 'cdf'; $('modeCdf').classList.add('active'); $('modePdf').classList.remove('active'); G.drawAll(); };

        // Distribution drag-to-brush filtering
        $('distCanvas').onmousedown = e => {
            if (!distView) return;
            const [px] = atCanvas($('distCanvas'), e);
            if (px >= distView.m.l && px <= distView.m.l + distView.plotW) distDrag = { x1: px, x2: px };
        };
        $('distCanvas').onmousemove = e => {
            if (!distDrag || !distView) return;
            const [px] = atCanvas($('distCanvas'), e);
            distDrag.x2 = Math.max(distView.m.l, Math.min(distView.m.l + distView.plotW, px));
            drawDistStudio(selection());
        };
        $('distCanvas').onmouseup = () => {
            if (!distDrag || !distView) { distDrag = null; return; }
            const { x1, x2 } = distDrag; distDrag = null;
            if (Math.abs(x2 - x1) > 8) {
                let v1 = distView.sx.inv(Math.min(x1, x2)), v2 = distView.sx.inv(Math.max(x1, x2));
                if (distView.useLog) { v1 = 10 ** v1; v2 = 10 ** v2; }
                state.brush = { key: distView.key, lo: v1, hi: v2 };
            }
            G.drawAll();
        };
        $('distCanvas').onmouseleave = () => { if (distDrag) { distDrag = null; drawDistStudio(selection()); } };
        $('distCanvas').ondblclick = () => { if (state.brush) { state.brush = null; G.drawAll(); } };
    }

    G.drawDistStudio = drawDistStudio;
    G.drawSmallMultiples = drawSmallMultiples;
    G.bindDist = bindDist;
})(window.GCE);
