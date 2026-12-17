/* Globular Cluster Lab - Spearman Correlations, Automated Insights & Cluster Table */
(function (G) {
    'use strict';
    if (!G || !G.ready) return;
    const {
        DATA, state, VARS, SHORT, KEYS, CORR_KEYS, TABLE_COLS,
        $, num, fmt, atCanvas,
        cssVar, isDark, hasAnnotation, openExportMenu,
        spearman, selection, setup, showTip, hideTip
    } = G;

    let tableSort = { key: 'm5', dir: -1 };
    let corrCells = null;
    let hoverCell = null; // { i, j }
    let fullMWCache = null;

    // Physical category groups for the "Grouped" matrix ordering
    const CAT_ORDER = ['Orbit', 'Mass & Evolution', 'Structure', 'Dynamics', 'Kinematics', 'Chemistry & BHs'];

    // Short domain notes for classic GC relations (order-independent key pair)
    const PAIR_NOTES = {
        'bh_weath|core': 'BH heating puffs up cluster cores',
        'bh_dick|core': 'Retained BHs suppress core collapse',
        'bhl|core': 'Fluffier cores favour BH retention',
        'alpha_tot|mu': 'Tidal stripping removes low-mass stars, flattening α',
        'm5|vesc': 'More massive clusters have deeper potential wells',
        'm5|mini5': 'Initial mass strongly governs present-day mass',
        'R_mean|rh_m': 'Weaker Galactic tides let outer-halo clusters expand',
        'R_mean|rJ_mean': 'Jacobi radius grows with Galactocentric distance',
        'R_mean|feh': 'Metal-rich clusters reside in the inner bulge/disk',
        'conc|core': 'Core-collapsed clusters show high King c and tiny r_c/r_h',
        'core|trh': 'Long relaxation times delay core collapse',
        'rho_h|trh': 'Denser clusters relax faster',
        'rc|rh_m': 'Core and half-mass radii scale together',
        'fill|mu': 'Tide-filling clusters experience stronger mass loss',
        'ecc|fill': 'Radial orbits experience strong pericentre tides',
        'm5|trh': 'Massive clusters have longer relaxation times',
        'm5|rho_h': 'Higher-mass clusters tend to be denser'
    };
    function pairNote(a, b) {
        return PAIR_NOTES[a < b ? `${a}|${b}` : `${b}|${a}`] || '';
    }

    // Two-sided p-value approximation for Spearman r_s via Student-t -> normal (Abramowitz & Stegun erfc)
    function erfcApprox(x) {
        const z = Math.abs(x);
        const t = 1 / (1 + 0.5 * z);
        const ans = t * Math.exp(
            -z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 +
            t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 +
            t * (-0.82215223 + t * 0.17087277))))))))
        );
        return x >= 0 ? ans : 2 - ans;
    }
    function corrPValue(r, n) {
        if (r == null || n < 4) return null;
        if (Math.abs(r) >= 0.999999) return 0;
        const df = n - 2;
        const t = Math.abs(r) * Math.sqrt(df / (1 - r * r));
        // Wallace approximation of Student-t to standard normal z
        const z = (1 - 1 / (4 * df)) * Math.sqrt(df * Math.log(1 + (t * t) / df));
        return Math.max(0, Math.min(1, erfcApprox(z / Math.SQRT2)));
    }
    function fmtP(p) {
        if (p == null) return '–';
        if (p < 1e-4) return '< 10⁻⁴';
        if (p < 0.001) return '< 0.001';
        if (p < 0.01) return p.toFixed(3);
        return p.toFixed(2);
    }
    function sigStars(p) {
        if (p == null) return '';
        if (p < 0.001) return '***';
        if (p < 0.01) return '**';
        if (p < 0.05) return '*';
        return '';
    }
    function strengthLabel(r) {
        if (r == null) return 'insufficient data';
        const a = Math.abs(r), dir = r >= 0 ? 'positive' : 'negative';
        if (a >= 0.7) return 'very strong ' + dir;
        if (a >= 0.5) return 'strong ' + dir;
        if (a >= 0.3) return 'moderate ' + dir;
        if (a >= 0.15) return 'weak ' + dir;
        return 'negligible';
    }

    function computeMatrix(rows, keys) {
        const nK = keys.length;
        const mat = Array.from({ length: nK }, () => new Array(nK));
        for (let i = 0; i < nK; i++) {
            mat[i][i] = [1, rows.length, 0];
            for (let j = i + 1; j < nK; j++) {
                const [r, n] = spearman(rows, keys[i], keys[j]);
                const p = corrPValue(r, n);
                mat[i][j] = [r, n, p];
                mat[j][i] = [r, n, p];
            }
        }
        return mat;
    }

    function getFullMWMap() {
        if (fullMWCache) return fullMWCache;
        const map = new Map();
        for (let i = 0; i < CORR_KEYS.length; i++) {
            for (let j = i + 1; j < CORR_KEYS.length; j++) {
                const a = CORR_KEYS[i], b = CORR_KEYS[j];
                const [r, n] = spearman(DATA, a, b);
                map.set(a < b ? `${a}|${b}` : `${b}|${a}`, [r, n]);
            }
        }
        fullMWCache = map;
        return map;
    }

    // Greedy seriation ordering by |r_s| so correlated blocks cluster along the diagonal
    function orderClustered(rows) {
        const base = CORR_KEYS.slice();
        const mat = computeMatrix(rows, base);
        const n = base.length;
        const avg = base.map((_, i) => {
            let s = 0, c = 0;
            for (let j = 0; j < n; j++) if (i !== j && mat[i][j][0] != null) { s += Math.abs(mat[i][j][0]); c++; }
            return c ? s / c : 0;
        });
        const used = new Set();
        const first = avg.indexOf(Math.max(...avg));
        const order = [first];
        used.add(first);
        while (order.length < n) {
            const last = order[order.length - 1];
            let best = -1, bv = -1;
            for (let j = 0; j < n; j++) {
                if (used.has(j)) continue;
                const v = mat[last][j][0] != null ? Math.abs(mat[last][j][0]) : 0;
                if (v > bv) { bv = v; best = j; }
            }
            order.push(best);
            used.add(best);
        }
        return order.map(i => base[i]);
    }

    function orderGrouped() {
        return CORR_KEYS.slice().sort((a, b) => {
            const ca = CAT_ORDER.indexOf((VARS[a] && VARS[a][2]) || '');
            const cb = CAT_ORDER.indexOf((VARS[b] && VARS[b][2]) || '');
            return ca - cb;
        });
    }

    function openPairInExplore(a, b, r, n, p) {
        G.switchTab('explore');
        const note = `Spearman r_s = ${r.toFixed(2)} (N = ${n}, p ${fmtP(p)})${pairNote(a, b) ? ' · ' + pairNote(a, b) : ''}`;
        G.setAxes(a, b, $('c').value, VARS[a][1], VARS[b][1], note);
    }

    function drawInsights(rows, keys, mat) {
        const box = $('corrInsights');
        if (!box) return;
        const nK = keys.length;
        const pairs = [];
        const meanAbs = new Array(nK).fill(0);
        const cntAbs = new Array(nK).fill(0);
        for (let i = 0; i < nK; i++) {
            for (let j = i + 1; j < nK; j++) {
                const [r, n, p] = mat[i][j];
                if (r == null || n < 10) continue;
                pairs.push({ a: keys[i], b: keys[j], r, n, p });
                meanAbs[i] += Math.abs(r); cntAbs[i]++;
                meanAbs[j] += Math.abs(r); cntAbs[j]++;
            }
        }
        if (!pairs.length) {
            box.innerHTML = '';
            return;
        }
        const pos = pairs.filter(p => p.r > 0).sort((a, b) => b.r - a.r)[0];
        const neg = pairs.filter(p => p.r < 0).sort((a, b) => a.r - b.r)[0];
        const scores = keys.map((k, i) => ({ k, v: cntAbs[i] ? meanAbs[i] / cntAbs[i] : 0 })).filter(x => x.v > 0);
        scores.sort((a, b) => b.v - a.v);
        const hub = scores[0];
        const indep = scores[scores.length - 1];

        const cards = [];
        if (pos) {
            const pn = pairNote(pos.a, pos.b);
            cards.push({
                kicker: 'Strongest positive',
                val: `${SHORT[pos.a]} ↔ ${SHORT[pos.b]}`,
                stat: `+${pos.r.toFixed(2)}${sigStars(pos.p)}`,
                sub: pn || `N = ${pos.n} · p ${fmtP(pos.p)}`,
                col: 'var(--accent)',
                click: () => openPairInExplore(pos.a, pos.b, pos.r, pos.n, pos.p)
            });
        }
        if (neg) {
            const pn = pairNote(neg.a, neg.b);
            cards.push({
                kicker: 'Strongest negative',
                val: `${SHORT[neg.a]} ↔ ${SHORT[neg.b]}`,
                stat: `${neg.r.toFixed(2)}${sigStars(neg.p)}`,
                sub: pn || `N = ${neg.n} · p ${fmtP(neg.p)}`,
                col: 'var(--coral)',
                click: () => openPairInExplore(neg.a, neg.b, neg.r, neg.n, neg.p)
            });
        }
        if (hub) {
            cards.push({
                kicker: 'Most connected hub',
                val: SHORT[hub.k],
                stat: `⟨|r_s|⟩ ${hub.v.toFixed(2)}`,
                sub: VARS[hub.k][0],
                col: 'var(--green)',
                click: () => { $('corrFocus').value = hub.k; drawTopCorrelations(selection()); }
            });
        }
        if (indep) {
            cards.push({
                kicker: 'Most independent',
                val: SHORT[indep.k],
                stat: `⟨|r_s|⟩ ${indep.v.toFixed(2)}`,
                sub: VARS[indep.k][0],
                col: 'var(--text-dim)',
                click: () => { $('corrFocus').value = indep.k; drawTopCorrelations(selection()); }
            });
        }
        if (rows.length < DATA.length && rows.length >= 12) {
            const mw = getFullMWMap();
            let bestShift = null;
            for (const pr of pairs) {
                const key = pr.a < pr.b ? `${pr.a}|${pr.b}` : `${pr.b}|${pr.a}`;
                const base = mw.get(key);
                if (!base || base[0] == null) continue;
                const diff = pr.r - base[0];
                if (!bestShift || Math.abs(diff) > Math.abs(bestShift.diff)) {
                    bestShift = { ...pr, baseR: base[0], diff };
                }
            }
            if (bestShift && Math.abs(bestShift.diff) >= 0.12) {
                cards.push({
                    kicker: 'Biggest shift vs full MW',
                    val: `${SHORT[bestShift.a]} ↔ ${SHORT[bestShift.b]}`,
                    stat: `Δ ${bestShift.diff >= 0 ? '+' : ''}${bestShift.diff.toFixed(2)}`,
                    sub: `${bestShift.baseR.toFixed(2)} → ${bestShift.r.toFixed(2)} in subset`,
                    col: 'var(--warm)',
                    click: () => openPairInExplore(bestShift.a, bestShift.b, bestShift.r, bestShift.n, bestShift.p)
                });
            }
        }

        box.innerHTML = cards.map((c, idx) =>
            `<button type="button" class="gce-ins-card" data-ins="${idx}">` +
            `<div class="gce-ins-top"><span class="gce-ins-k">${c.kicker}</span><span class="gce-ins-stat" style="color:${c.col}">${c.stat}</span></div>` +
            `<div class="gce-ins-val">${c.val}</div>` +
            `<div class="gce-ins-sub">${c.sub}</div>` +
            `</button>`
        ).join('');
        box.querySelectorAll('[data-ins]').forEach(b => {
            b.onclick = cards[+b.dataset.ins].click;
        });
    }

    function drawCorrMatrix(rows) {
        const cv = $('corrCanvas');
        if (!cv) return;
        const [g, W, H] = setup(cv);
        g.clearRect(0, 0, W, H);

        const orderMode = $('corrOrder') ? $('corrOrder').value : 'grouped';
        const lowerOnly = !$('corrTri') || $('corrTri').checked;
        const sigMode = $('corrSig') ? $('corrSig').value : 'all';

        const keys = orderMode === 'clustered' ? orderClustered(rows) : orderGrouped();
        const mat = computeMatrix(rows, keys);
        drawInsights(rows, keys, mat);

        const nK = keys.length;
        const baseFs = W < 460 ? 8.5 : W < 620 ? 9.5 : 10.5;
        g.font = `500 ${baseFs}px Inter, system-ui, sans-serif`;
        const maxLbl = Math.max(...keys.map(k => g.measureText(SHORT[k] || k).width));
        const padL = Math.ceil(maxLbl + 10);
        const padR = 12;
        const padT = 10;
        const padB = Math.ceil(maxLbl + 14);

        const s = Math.max(8, Math.floor(Math.min((W - padL - padR) / nK, (H - padT - padB) / nK)));
        const gridSz = s * nK;
        const left = padL + Math.max(0, Math.floor((W - padL - padR - gridSz) / 2));
        const top = padT + Math.max(0, Math.floor((H - padT - padB - gridSz) / 2));
        corrCells = { left, top, s, keys, mat, lowerOnly };

        const lblFs = Math.max(7.5, Math.min(baseFs, s * 0.48));
        const valFs = Math.max(7.5, Math.min(9.2, s * 0.33));
        const gap = s >= 18 ? 1 : 0.5;
        const dark = isDark();

        keys.forEach((a, i) => {
            const lbl = SHORT[a] || a;
            const isRowHov = hoverCell && hoverCell.i === i;
            const isColHov = hoverCell && hoverCell.j === i;

            // Left row label
            g.font = `${isRowHov ? '700' : '500'} ${lblFs}px Inter, system-ui, sans-serif`;
            g.fillStyle = isRowHov ? cssVar('--text') : cssVar('--text-dim');
            g.textAlign = 'right';
            g.textBaseline = 'middle';
            g.fillText(lbl, left - 6, top + i * s + s / 2);

            // Bottom rotated column label
            g.save();
            g.translate(left + i * s + s / 2, top + gridSz + 6);
            g.rotate(-Math.PI / 2);
            g.font = `${isColHov ? '700' : '500'} ${lblFs}px Inter, system-ui, sans-serif`;
            g.fillStyle = isColHov ? cssVar('--text') : cssVar('--text-dim');
            g.textAlign = 'right';
            g.textBaseline = 'middle';
            g.fillText(lbl, 0, 0);
            g.restore();

            keys.forEach((b, j) => {
                if (lowerOnly && j > i) return;
                const [r, n, p] = mat[i][j];
                const t = r == null ? 0 : Math.abs(r);
                const passes = i === j || r == null || sigMode === 'all' ||
                    (sigMode === '0.3' && t >= 0.3) ||
                    (sigMode === 'p01' && p != null && p < 0.01 && n >= 8);

                const base = dark ? [15, 23, 42] : [241, 245, 249];
                const end = r > 0 ? [56, 189, 248] : [251, 113, 133];
                const cx = left + j * s + gap, cy = top + i * s + gap, cw = Math.max(1, s - gap * 2);

                g.save();
                if (!passes) g.globalAlpha = 0.14;
                g.fillStyle = r == null
                    ? cssVar('--bg-input')
                    : (i === j
                        ? (dark ? 'rgba(255,255,255,0.08)' : '#dfe6f0')
                        : `rgb(${base.map((c, k) => Math.round(c + (end[k] - c) * Math.pow(t, 0.85))).join(',')})`);
                g.fillRect(cx, cy, cw, cw);

                if (r != null && s >= 26 && i !== j && passes) {
                    g.fillStyle = t > 0.55 ? '#06101f' : cssVar('--text');
                    g.textAlign = 'center';
                    g.textBaseline = 'middle';
                    g.font = `600 ${valFs}px "Fira Code", ui-monospace, monospace`;
                    g.fillText(r.toFixed(1), left + j * s + s / 2, top + i * s + s / 2 + 0.5);
                }
                g.restore();
            });
        });

        // Category block divider lines when in "Grouped" mode
        if (orderMode === 'grouped') {
            g.strokeStyle = dark ? 'rgba(226,232,240,0.22)' : 'rgba(15,23,42,0.22)';
            g.lineWidth = 1;
            for (let i = 1; i < nK; i++) {
                const cPrev = VARS[keys[i - 1]] && VARS[keys[i - 1]][2];
                const cCur = VARS[keys[i]] && VARS[keys[i]][2];
                if (cPrev !== cCur) {
                    const pos = i * s;
                    g.beginPath();
                    g.moveTo(left, top + pos);
                    g.lineTo(left + (lowerOnly ? pos : gridSz), top + pos);
                    g.moveTo(left + pos, top + (lowerOnly ? pos : 0));
                    g.lineTo(left + pos, top + gridSz);
                    g.stroke();
                }
            }
        }

        // Hover crosshair highlight
        if (hoverCell) {
            const { i, j } = hoverCell;
            if (!lowerOnly || j <= i) {
                g.strokeStyle = dark ? '#ffffff' : '#0f172a';
                g.lineWidth = 1.8;
                g.strokeRect(left + j * s + 0.5, top + i * s + 0.5, s - 1, s - 1);
            }
        }

        // Subtle label in upper-right empty space when lowerOnly is active
        if (lowerOnly && gridSz > 260) {
            g.fillStyle = cssVar('--text-muted');
            g.font = '500 10px Inter, system-ui, sans-serif';
            g.textAlign = 'right';
            g.textBaseline = 'top';
            g.fillText('Click any cell to plot in Explore', left + gridSz, top + 6);
            if (orderMode === 'grouped') {
                g.font = 'italic 10.5px Inter, system-ui, sans-serif';
                g.fillText('Grouped by physical category', left + gridSz, top + 20);
            } else {
                g.font = 'italic 10.5px Inter, system-ui, sans-serif';
                g.fillText('Ordered by |r_s| similarity', left + gridSz, top + 20);
            }
        }

        g.textBaseline = 'alphabetic';
    }

    function drawTopCorrelations(rows) {
        const focus = $('corrFocus').value, pairs = [];
        if (focus === 'ALL') {
            for (let i = 0; i < CORR_KEYS.length; i++) for (let j = i + 1; j < CORR_KEYS.length; j++) {
                const [r, n] = spearman(rows, CORR_KEYS[i], CORR_KEYS[j]);
                if (r != null && n >= 10) pairs.push({ a: CORR_KEYS[i], b: CORR_KEYS[j], r, n, p: corrPValue(r, n) });
            }
        } else {
            for (const k of KEYS) if (k !== focus) {
                const [r, n] = spearman(rows, focus, k);
                if (r != null && n >= 8) pairs.push({ a: focus, b: k, r, n, p: corrPValue(r, n) });
            }
        }
        pairs.sort((p, q) => Math.abs(q.r) - Math.abs(p.r));
        const box = $('topCorrList'); box.innerHTML = '';
        pairs.slice(0, 22).forEach(p => {
            const el = document.createElement('div'); el.className = 'gce-rank-item';
            const pct = Math.abs(p.r) * 50, isPos = p.r >= 0;
            const barStyle = isPos ? `left:50%;width:${pct}%;background:var(--accent)` : `right:50%;width:${pct}%;background:var(--coral)`;
            const pn = pairNote(p.a, p.b);
            el.title = pn ? `${pn} (N = ${p.n}, p ${fmtP(p.p)})` : `N = ${p.n}, p ${fmtP(p.p)}`;
            el.innerHTML =
                `<div class="gce-rank-lbl"><span>${focus === 'ALL' ? SHORT[p.a] + ' ↔ ' + SHORT[p.b] : SHORT[p.b]}</span>${pn ? `<small>${pn}</small>` : ''}</div>` +
                `<div class="gce-rank-bar-wrap"><div style="position:absolute;left:50%;top:0;bottom:0;width:1px;background:var(--border-strong)"></div><div class="gce-rank-bar" style="${barStyle}"></div></div>` +
                `<span style="font-family:var(--mono);text-align:right;color:${isPos ? 'var(--accent)' : 'var(--coral)'}">${p.r >= 0 ? '+' : ''}${p.r.toFixed(2)}<sup style="font-size:0.6em;opacity:0.75">${sigStars(p.p)}</sup></span>`;
            el.onclick = () => openPairInExplore(p.a, p.b, p.r, p.n, p.p);
            box.append(el);
        });
    }

    function drawDataTable(rows) {
        const q = $('tblFilter').value.trim().toLowerCase();
        let list = q ? rows.filter(r => r.Cluster.toLowerCase().includes(q)) : rows.slice();
        const { key, dir } = tableSort;
        list.sort((a, b) => key === 'Cluster' ? a.Cluster.localeCompare(b.Cluster) * dir : ((num(a[key]) ? a[key] : -1e18) - (num(b[key]) ? b[key] : -1e18)) * dir);

        const thead = $('dataTable').querySelector('thead');
        thead.innerHTML = '<tr>' + TABLE_COLS.map(c => `<th data-col="${c}">${c === 'Cluster' ? 'Cluster' : SHORT[c]}${key === c ? (dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('') + '<th>Cat.</th></tr>';
        thead.querySelectorAll('th[data-col]').forEach(th => {
            th.onclick = () => { const c = th.dataset.col; tableSort = { key: c, dir: tableSort.key === c ? -tableSort.dir : -1 }; drawDataTable(selection()); };
        });

        const tbody = $('dataTable').querySelector('tbody');
        tbody.innerHTML = list.map(r => `<tr class="${state.selected && r.Cluster === state.selected.Cluster ? 'is-sel' : ''}" data-cl="${r.Cluster}">` +
            TABLE_COLS.map(c => `<td>${c === 'Cluster' ? '<b>' + r.Cluster + '</b>' + (hasAnnotation(r.Cluster) ? ' <i class="fas fa-bookmark" style="color:var(--warm);font-size:0.65rem" title="Has saved note/tag"></i>' : '') : fmt(r[c])}</td>`).join('') +
            `<td>${r.url ? `<a class="gce-tbl-link" href="${r.url}" target="_blank" rel="noopener noreferrer" title="Open ${r.Cluster} on Holger Baumgardt's catalogue" onclick="event.stopPropagation()"><i class="fas fa-external-link-alt"></i></a>` : '–'}</td></tr>`).join('');
        tbody.querySelectorAll('tr').forEach(tr => {
            tr.onclick = () => { const r = DATA.find(x => x.Cluster === tr.dataset.cl); if (r) { state.selected = r; G.showDetail(); G.drawAll(); } };
        });
    }

    function bindCorr() {
        $('corrFocus').onchange = () => { G.syncBHData(); G.drawAll(); };
        $('tblFilter').oninput = () => drawDataTable(selection());
        ['corrOrder', 'corrTri', 'corrSig'].forEach(id => {
            if ($(id)) $(id).onchange = () => { hoverCell = null; drawCorrMatrix(selection()); };
        });
        if ($('corrSaveBtn')) {
            $('corrSaveBtn').onclick = e => {
                e.stopPropagation();
                openExportMenu($('corrSaveBtn'), 'corrCanvas', 'gc_correlations', () => drawCorrMatrix(selection()), () => ({
                    title: 'Spearman Rank Correlation Matrix'
                }));
            };
        }

        const cv = $('corrCanvas');
        cv.onmousemove = e => {
            if (!corrCells) return;
            const [px, py] = atCanvas(cv, e);
            const j = Math.floor((px - corrCells.left) / corrCells.s);
            const i = Math.floor((py - corrCells.top) / corrCells.s);
            const valid = i >= 0 && j >= 0 && i < corrCells.keys.length && j < corrCells.keys.length && (!corrCells.lowerOnly || j <= i);
            if (valid) {
                if (!hoverCell || hoverCell.i !== i || hoverCell.j !== j) {
                    hoverCell = { i, j };
                    drawCorrMatrix(selection());
                }
                const a = corrCells.keys[j], b = corrCells.keys[i];
                const [r, n, p] = corrCells.mat[i][j];
                const rowsTip = i === j
                    ? [['Variable', VARS[a][0]]]
                    : [
                        ['Spearman r_s', r == null ? '–' : `${r >= 0 ? '+' : ''}${r.toFixed(3)} (${strengthLabel(r)})`],
                        ['p-value', fmtP(p) + (sigStars(p) ? ' ' + sigStars(p) : '')],
                        ['N', n]
                    ];
                const pn = i !== j ? pairNote(a, b) : '';
                if (pn) rowsTip.push(['Note', pn]);
                showTip(e, `${SHORT[a]} vs ${SHORT[b]}`, rowsTip);
                cv.style.cursor = i === j ? 'default' : 'pointer';
            } else {
                if (hoverCell) { hoverCell = null; drawCorrMatrix(selection()); }
                hideTip();
                cv.style.cursor = 'default';
            }
        };
        cv.onmouseleave = () => {
            if (hoverCell) { hoverCell = null; drawCorrMatrix(selection()); }
            hideTip();
        };
        cv.onclick = e => {
            if (!corrCells) return;
            const [px, py] = atCanvas(cv, e);
            const j = Math.floor((px - corrCells.left) / corrCells.s);
            const i = Math.floor((py - corrCells.top) / corrCells.s);
            if (i >= 0 && j >= 0 && i < corrCells.keys.length && j < corrCells.keys.length && i !== j && (!corrCells.lowerOnly || j <= i)) {
                const a = corrCells.keys[j], b = corrCells.keys[i];
                const [r, n, p] = corrCells.mat[i][j];
                if (r != null) openPairInExplore(a, b, r, n, p);
            }
        };
    }

    G.drawCorrMatrix = drawCorrMatrix;
    G.drawTopCorrelations = drawTopCorrelations;
    G.drawDataTable = drawDataTable;
    G.bindCorr = bindCorr;
})(window.GCE);
