/* Globular Cluster Lab — PCA & K-Means Clustering Sandbox */
(function (G) {
    'use strict';
    if (!G || !G.ready) return;
    const {
        DATA, state, VARS, SHORT,
        $, num, sorted, quant, fmt, atCanvas, nearestIn,
        cssVar, isDark, activeClusters, toggleCompare,
        cmapColor, openExportMenu, renderColorbar,
        selection, setup, scaler, ticks, showTip, hideTip, haloText
    } = G;

    const CANDIDATES = ['R_mean', 'ecc', 'm5', 'mini5', 'mu', 'feh', 'age_gyr', 'rh_m', 'rc', 'core', 'conc', 'fill', 'rho_h', 'trh', 'vesc', 'sig0', 'alpha_tot'];
    const PCA_PRESETS = {
        core: ['R_mean', 'ecc', 'm5', 'mu', 'feh', 'rh_m', 'core', 'vesc'],
        orbits: ['R_mean', 'ecc', 'm5', 'mu', 'feh', 'fill'],
        structure: ['m5', 'rh_m', 'rc', 'core', 'conc', 'fill', 'rho_h', 'trh', 'vesc'],
        evolution: ['m5', 'mini5', 'mu', 'core', 'trh', 'vesc', 'alpha_tot', 'age_gyr']
    };
    const KM_COLORS = ['#38bdf8', '#fb7185', '#34d399', '#f59e0b', '#a78bfa', '#22d3ee', '#f472b6'];

    let chosen = new Set(PCA_PRESETS.core);
    let seedOffset = 1;
    let pcaHits = [];

    // Jacobi symmetric eigenvalue solver for small p x p covariance matrix
    function jacobiEigen(A) {
        const n = A.length;
        const M = A.map(row => row.slice());
        const V = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (__, j) => (i === j ? 1 : 0)));
        for (let iter = 0; iter < 120 * n; iter++) {
            let p = 0, q = 1, maxOff = 0;
            for (let i = 0; i < n; i++) {
                for (let j = i + 1; j < n; j++) {
                    const a = Math.abs(M[i][j]);
                    if (a > maxOff) { maxOff = a; p = i; q = j; }
                }
            }
            if (maxOff < 1e-10) break;
            const diff = M[q][q] - M[p][p];
            const t = Math.abs(M[p][q]) < 1e-30 ? 0 : (diff === 0 ? 1 : (Math.sign(diff) / (Math.abs(diff / (2 * M[p][q])) + Math.sqrt(1 + (diff / (2 * M[p][q])) ** 2))));
            const c = 1 / Math.sqrt(1 + t * t), s = t * c;
            const tau = s / (1 + c);
            const mpq = M[p][q];
            M[p][p] -= t * mpq; M[q][q] += t * mpq; M[p][q] = M[q][p] = 0;
            for (let r = 0; r < n; r++) {
                if (r === p || r === q) continue;
                const mrp = M[r][p], mrq = M[r][q];
                M[r][p] = M[p][r] = mrp - s * (mrq + tau * mrp);
                M[r][q] = M[q][r] = mrq + s * (mrp - tau * mrq);
            }
            for (let r = 0; r < n; r++) {
                const vrp = V[r][p], vrq = V[r][q];
                V[r][p] = vrp - s * (vrq + tau * vrp);
                V[r][q] = vrq + s * (vrp - tau * vrq);
            }
        }
        const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => M[b][b] - M[a][b]);
        return {
            vals: order.map(i => Math.max(0, M[i][i])),
            vecs: order.map(i => V.map(row => row[i])) // each is length n (column eigenvector)
        };
    }

    function runKMeans(X, k, seed) {
        const n = X.length, p = X[0].length;
        if (k < 2 || n <= k) return new Int32Array(n);
        let s = (seed * 2654435761) >>> 0;
        const rand = () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
        // K-Means++ init
        const centers = [X[Math.floor(rand() * n)].slice()];
        for (let c = 1; c < k; c++) {
            const d2 = X.map(row => {
                let best = Infinity;
                for (const ctr of centers) {
                    let dd = 0; for (let j = 0; j < p; j++) dd += (row[j] - ctr[j]) ** 2;
                    if (dd < best) best = dd;
                }
                return best;
            });
            const sum = d2.reduce((a, b) => a + b, 0) || 1;
            let r = rand() * sum, idx = 0;
            while (idx < n - 1 && r > d2[idx]) { r -= d2[idx]; idx++; }
            centers.push(X[idx].slice());
        }
        const assign = new Int32Array(n);
        for (let iter = 0; iter < 30; iter++) {
            let changed = 0;
            for (let i = 0; i < n; i++) {
                let best = 0, bd = Infinity;
                for (let c = 0; c < k; c++) {
                    let dd = 0; for (let j = 0; j < p; j++) dd += (X[i][j] - centers[c][j]) ** 2;
                    if (dd < bd) { bd = dd; best = c; }
                }
                if (assign[i] !== best) { assign[i] = best; changed++; }
            }
            if (!changed) break;
            const sums = Array.from({ length: k }, () => new Float64Array(p));
            const cnts = new Int32Array(k);
            for (let i = 0; i < n; i++) { const c = assign[i]; cnts[c]++; for (let j = 0; j < p; j++) sums[c][j] += X[i][j]; }
            for (let c = 0; c < k; c++) {
                if (cnts[c]) for (let j = 0; j < p; j++) centers[c][j] = sums[c][j] / cnts[c];
            }
        }
        return assign;
    }

    function renderFeatureChecks() {
        const box = $('pcaFeatures'); if (!box) return;
        box.innerHTML = CANDIDATES.map(k =>
            `<label class="gce-pca-chk"><input type="checkbox" value="${k}" ${chosen.has(k) ? 'checked' : ''}>${SHORT[k]}</label>`
        ).join('');
        box.querySelectorAll('input').forEach(inp => {
            inp.onchange = () => {
                if (inp.checked) chosen.add(inp.value); else chosen.delete(inp.value);
                drawPCA(selection());
            };
        });
    }

    function drawPCA(rows) {
        const list = rows || selection();
        const feats = CANDIDATES.filter(k => chosen.has(k));
        const scCv = $('pcaScatterCanvas'), srCv = $('pcaScreeCanvas');
        if (!scCv || !srCv) return;
        const [g, W, H] = setup(scCv); g.clearRect(0, 0, W, H);
        pcaHits = [];

        if (feats.length < 2) {
            g.fillStyle = cssVar('--text-muted'); g.font = '12px Inter, system-ui, sans-serif'; g.textAlign = 'center';
            g.fillText('Select at least 2 features above to run PCA.', W / 2, H / 2);
            return;
        }

        const isLog = feats.map(k => VARS[k][1]);
        const valid = list.filter(r => feats.every((k, j) => num(r[k]) && (!isLog[j] || r[k] > 0)));
        if (valid.length < 6) {
            g.fillStyle = cssVar('--text-muted'); g.font = '12px Inter, system-ui, sans-serif'; g.textAlign = 'center';
            g.fillText(`Only ${valid.length} complete clusters for these features (need ≥ 6).`, W / 2, H / 2);
            return;
        }

        const p = feats.length, n = valid.length;
        const raw = valid.map(r => feats.map((k, j) => isLog[j] ? Math.log10(r[k]) : r[k]));
        const means = new Float64Array(p), stds = new Float64Array(p);
        for (let j = 0; j < p; j++) {
            for (let i = 0; i < n; i++) means[j] += raw[i][j];
            means[j] /= n;
            for (let i = 0; i < n; i++) stds[j] += (raw[i][j] - means[j]) ** 2;
            stds[j] = Math.sqrt(stds[j] / Math.max(1, n - 1)) || 1;
        }
        const Z = raw.map(row => row.map((v, j) => (v - means[j]) / stds[j]));
        const cov = Array.from({ length: p }, () => new Float64Array(p));
        for (let a = 0; a < p; a++) {
            for (let b = a; b < p; b++) {
                let s = 0; for (let i = 0; i < n; i++) s += Z[i][a] * Z[i][b];
                cov[a][b] = cov[b][a] = s / Math.max(1, n - 1);
            }
        }
        const { vals, vecs } = jacobiEigen(cov.map(r => Array.from(r)));
        const tot = vals.reduce((a, b) => a + b, 0) || 1;
        const expVar = vals.map(v => v / tot);
        const scores = Z.map(row => vecs.slice(0, Math.min(4, p)).map(v => row.reduce((acc, x, j) => acc + x * v[j], 0)));

        const k = $('pcaK') ? +$('pcaK').value : 4;
        const labels = k >= 2 ? runKMeans(Z, k, seedOffset) : new Int32Array(n);
        const colMode = $('pcaColor') ? $('pcaColor').value : 'kmeans';
        const showBi = !$('pcaBiplot') || $('pcaBiplot').checked;
        const dark = isDark();

        // Colour function
        let colorOf;
        if (colMode === 'kmeans' && k >= 2) {
            renderColorbar($('pcaColorbar'), '');
            colorOf = i => KM_COLORS[labels[i] % KM_COLORS.length];
        } else if (colMode === 'kick') {
            renderColorbar($('pcaColorbar'), '');
            colorOf = i => valid[i].kick_group === 'main' ? '#8fb0f0' : valid[i].kick_group === 'extra' ? '#f0858a' : 'rgba(148,163,184,0.45)';
        } else if (VARS[colMode]) {
            const cv = sorted(DATA.map(r => r[colMode]).filter(num));
            const c0 = quant(cv, 0.05), c1 = quant(cv, 0.95);
            renderColorbar($('pcaColorbar'), colMode, [c0, c1]);
            colorOf = i => num(valid[i][colMode]) ? cmapColor((valid[i][colMode] - c0) / (c1 - c0 || 1), 0.92) : 'rgba(148,163,184,0.45)';
        } else {
            renderColorbar($('pcaColorbar'), '');
            colorOf = () => '#38bdf8';
        }

        // Scatter PC1 vs PC2
        const m = { l: 50, r: 16, t: 16, b: 36 }, plotW = W - m.l - m.r, plotH = H - m.t - m.b;
        const xs = scores.map(s => s[0]), ys = scores.map(s => s[1]);
        const xLim = Math.max(2, ...xs.map(Math.abs)) * 1.12;
        const yLim = Math.max(2, ...ys.map(Math.abs)) * 1.12;
        const sx = scaler(-xLim, xLim, m.l, m.l + plotW, false);
        const sy = scaler(-yLim, yLim, m.t + plotH, m.t, false);

        g.fillStyle = dark ? 'rgba(2,6,23,0.6)' : 'rgba(241,245,249,0.75)'; g.fillRect(m.l, m.t, plotW, plotH);
        g.font = '10px "Fira Code", ui-monospace, monospace'; g.fillStyle = cssVar('--text-muted'); g.textAlign = 'center';
        for (const t of ticks(-xLim, xLim, false, 6)) {
            const px = sx(t);
            g.strokeStyle = Math.abs(t) < 1e-6 ? 'rgba(148,163,184,0.42)' : cssVar('--grid');
            g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
            g.fillText(fmt(t), px, m.t + plotH + 14);
        }
        g.textAlign = 'right';
        for (const t of ticks(-yLim, yLim, false, 6)) {
            const py = sy(t);
            g.strokeStyle = Math.abs(t) < 1e-6 ? 'rgba(148,163,184,0.42)' : cssVar('--grid');
            g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke();
            g.fillText(fmt(t), m.l - 6, py + 3.5);
        }

        g.save(); g.beginPath(); g.rect(m.l, m.t, plotW, plotH); g.clip();
        const dotEdge = dark ? 'rgba(255,255,255,0.34)' : 'rgba(15,23,42,0.28)';
        const activeMap = new Map(activeClusters().map(([r, col]) => [r.Cluster, col]));

        for (let i = 0; i < n; i++) {
            const px = sx(xs[i]), py = sy(ys[i]);
            g.fillStyle = colorOf(i);
            g.beginPath(); g.arc(px, py, 4.2, 0, Math.PI * 2); g.fill();
            g.strokeStyle = dotEdge; g.lineWidth = 0.7; g.stroke();
            pcaHits.push([px, py, { r: valid[i], pc1: xs[i], pc2: ys[i], cl: labels[i] + 1 }]);
        }

        // Biplot loading arrows
        if (showBi) {
            const scale = Math.min(xLim, yLim) * 0.78;
            g.font = '600 10.5px "Fira Code", ui-monospace, monospace';
            for (let j = 0; j < p; j++) {
                const lx = vecs[0][j] * Math.sqrt(vals[0]) * scale * 0.75;
                const ly = vecs[1][j] * Math.sqrt(vals[1]) * scale * 0.75;
                const px = sx(lx), py = sy(ly), ox = sx(0), oy = sy(0);
                g.strokeStyle = dark ? 'rgba(248,250,252,0.48)' : 'rgba(15,23,42,0.48)'; g.lineWidth = 1.25;
                g.beginPath(); g.moveTo(ox, oy); g.lineTo(px, py); g.stroke();
                g.textAlign = lx >= 0 ? 'left' : 'right';
                haloText(g, SHORT[feats[j]], px + (lx >= 0 ? 4 : -4), py + (ly >= 0 ? -3 : 10), dark ? '#f8fafc' : '#0f172a');
            }
        }

        for (let i = 0; i < n; i++) {
            const col = activeMap.get(valid[i].Cluster);
            if (!col) continue;
            const px = sx(xs[i]), py = sy(ys[i]);
            g.strokeStyle = col; g.lineWidth = 2.4; g.beginPath(); g.arc(px, py, 8, 0, Math.PI * 2); g.stroke();
            g.font = '700 10.5px Inter, system-ui, sans-serif'; g.textAlign = 'left';
            haloText(g, valid[i].Cluster, px + 10, py - 4, col);
        }
        g.restore();

        g.strokeStyle = cssVar('--border-strong'); g.lineWidth = 1; g.strokeRect(m.l, m.t, plotW, plotH);
        g.fillStyle = cssVar('--text-dim'); g.font = '600 11px Inter, system-ui, sans-serif'; g.textAlign = 'center';
        g.fillText(`PC1 (${(expVar[0] * 100).toFixed(1)}% variance) · N = ${n}`, m.l + plotW / 2, H - 6);
        g.save(); g.translate(14, m.t + plotH / 2); g.rotate(-Math.PI / 2); g.fillText(`PC2 (${(expVar[1] * 100).toFixed(1)}%)`, 0, 0); g.restore();

        // Scree plot
        const [gs, SW, SH] = setup(srCv); gs.clearRect(0, 0, SW, SH);
        const sm = { l: 48, r: 16, t: 16, b: 36 }, spW = SW - sm.l - sm.r, spH = SH - sm.t - sm.b;
        const nShow = Math.min(10, p);
        const syS = scaler(0, 105, sm.t + spH, sm.t, false);
        gs.fillStyle = dark ? 'rgba(2,6,23,0.6)' : 'rgba(241,245,249,0.75)'; gs.fillRect(sm.l, sm.t, spW, spH);
        gs.font = '10px "Fira Code", ui-monospace, monospace'; gs.fillStyle = cssVar('--text-muted'); gs.textAlign = 'right';
        for (const t of [0, 25, 50, 75, 100]) {
            const py = syS(t); gs.strokeStyle = cssVar('--grid'); gs.beginPath(); gs.moveTo(sm.l, py); gs.lineTo(sm.l + spW, py); gs.stroke();
            gs.fillText(t + '%', sm.l - 6, py + 3.5);
        }
        const bw = (spW / nShow) * 0.62;
        let cum = 0;
        const cumPts = [];
        for (let i = 0; i < nShow; i++) {
            const pct = expVar[i] * 100; cum += pct;
            const cx = sm.l + ((i + 0.5) / nShow) * spW;
            gs.fillStyle = i < 2 ? 'rgba(56,189,248,0.72)' : 'rgba(148,163,184,0.38)';
            gs.fillRect(cx - bw / 2, syS(pct), bw, syS(0) - syS(pct));
            gs.fillStyle = cssVar('--text-muted'); gs.textAlign = 'center';
            gs.fillText('PC' + (i + 1), cx, sm.t + spH + 14);
            cumPts.push([cx, syS(cum)]);
        }
        gs.strokeStyle = '#f59e0b'; gs.lineWidth = 2;
        gs.beginPath(); cumPts.forEach(([px, py], i) => i ? gs.lineTo(px, py) : gs.moveTo(px, py)); gs.stroke();
        cumPts.forEach(([px, py]) => { gs.fillStyle = '#f59e0b'; gs.beginPath(); gs.arc(px, py, 3, 0, Math.PI * 2); gs.fill(); });
        gs.strokeStyle = cssVar('--border-strong'); gs.strokeRect(sm.l, sm.t, spW, spH);
        gs.fillStyle = cssVar('--text-dim'); gs.font = '600 11px Inter, system-ui, sans-serif'; gs.textAlign = 'center';
        gs.fillText('Principal component (bars = individual, line = cumulative)', sm.l + spW / 2, SH - 6);

        // Loadings table
        const tbl = $('pcaLoadingsTable');
        if (tbl) {
            const nPC = Math.min(4, p);
            let html = '<thead><tr><th>Feature</th>' +
                Array.from({ length: nPC }, (_, i) => `<th>PC${i + 1} (${(expVar[i] * 100).toFixed(1)}%)</th>`).join('') + '</tr></thead><tbody>';
            feats.forEach((k, j) => {
                html += `<tr><td><b>${SHORT[k]}</b>${isLog[j] ? ' <span class="gce-muted">(log)</span>' : ''}</td>` +
                    Array.from({ length: nPC }, (_, i) => {
                        const v = vecs[i][j];
                        const col = Math.abs(v) > 0.35 ? (v > 0 ? 'var(--accent)' : 'var(--coral)') : 'var(--text-dim)';
                        return `<td style="color:${col};font-weight:${Math.abs(v) > 0.35 ? 600 : 400}">${v >= 0 ? '+' : ''}${v.toFixed(3)}</td>`;
                    }).join('') + '</tr>';
            });
            html += '</tbody>';
            tbl.innerHTML = html;
        }
    }

    function bindPCA() {
        renderFeatureChecks();
        document.querySelectorAll('#pcaPresetSeg button').forEach(b => {
            b.onclick = () => {
                const p = PCA_PRESETS[b.dataset.pp];
                if (!p) return;
                chosen = new Set(p);
                renderFeatureChecks();
                drawPCA(selection());
            };
        });
        ['pcaK', 'pcaColor', 'pcaBiplot'].forEach(id => {
            if ($(id)) $(id).onchange = () => drawPCA(selection());
        });
        if ($('pcaReseed')) $('pcaReseed').onclick = () => { seedOffset++; drawPCA(selection()); };
        if ($('pcaSaveBtn')) {
            $('pcaSaveBtn').onclick = e => {
                e.stopPropagation();
                const cm = $('pcaColor') ? $('pcaColor').value : '';
                openExportMenu($('pcaSaveBtn'), 'pcaScatterCanvas', 'gc_pca_biplot', () => drawPCA(selection()), () => ({
                    title: 'PCA Biplot (PC1 vs PC2)',
                    colKey: VARS[cm] ? cm : null
                }));
            };
        }
        const cv = $('pcaScatterCanvas');
        if (cv) {
            cv.onmousemove = e => {
                const [px, py] = atCanvas(cv, e), hit = nearestIn(pcaHits, px, py, 12);
                if (hit) {
                    const k = $('pcaK') ? +$('pcaK').value : 0;
                    const rows = [['PC1', hit.pc1.toFixed(2)], ['PC2', hit.pc2.toFixed(2)], ['[Fe/H]', fmt(hit.r.feh)]];
                    if (k >= 2) rows.unshift(['K-Means group', '#' + hit.cl]);
                    showTip(e, hit.r.Cluster, rows);
                } else hideTip();
            };
            cv.onmouseleave = hideTip;
            cv.onclick = e => {
                const [px, py] = atCanvas(cv, e), hit = nearestIn(pcaHits, px, py, 12);
                if (hit) { if (e.shiftKey) toggleCompare(hit.r); else { state.selected = hit.r; G.showDetail(); G.drawAll(); } }
            };
        }
    }

    G.drawPCA = drawPCA;
    G.bindPCA = bindPCA;
})(window.GCE);
