/* Globular Cluster Lab - Shared core data, constants, helpers, state, and lazy loaders */
(function () {
    'use strict';

    window.onerror = (m, s, l) => {
        const e = document.getElementById('err');
        if (e) e.textContent = 'Error: ' + m + ' (L' + l + ')';
    };

    const DATA = window.GC_EXPLORER_DATA || [];
    if (!DATA.length) {
        const e = document.getElementById('err');
        if (e) e.textContent = 'Dataset failed to load.';
        window.GCE = { ready: false };
        return;
    }

    const $ = id => document.getElementById(id);
    const num = v => v != null && isFinite(v);
    const sorted = a => a.slice().sort((p, q) => p - q);
    const quant = (a, q) => { if (!a.length) return NaN; const i = (a.length - 1) * q, l = Math.floor(i); return a[l] + (a[Math.ceil(i)] - a[l]) * (i - l); };
    const fmt = v => {
        if (v == null || !isFinite(v)) return '–';
        if (v === 0) return '0';
        const a = Math.abs(v);
        if (a >= 10000 || a < 0.005) return v.toExponential(2);
        if (a >= 100) return v.toFixed(1);
        return +v.toPrecision(3) + '';
    };
    const normCluster = s => String(s || '').replace(/[\s_-]+/g, '').toLowerCase();
    const atCanvas = (cv, e) => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    const nearestIn = (arr, px, py, tol = 12) => {
        let best = null, bd = tol;
        for (const p of arr) { const d = Math.hypot(p[0] - px, p[1] - py); if (d < bd) { bd = d; best = p[2]; } }
        return best;
    };

    // Shared mutable state across all sub-apps
    const state = {
        activeTab: 'home',
        selected: null,
        compared: [],
        hovered: null,
        brush: null,
        assumedAge: 12,
        bhScoresMerged: false,
        overlay: null,
        customAxes: { _fx: null, _fy: null },
        exportDpr: 0
    };

    // Merge Baumgardt catalogue URLs, King concentration c, and kick-study sample flags
    const dynRaw = window.GC_DYNAMICAL_AGE || {};
    const dynByNorm = new Map();
    Object.keys(dynRaw).forEach(k => dynByNorm.set(normCluster(k), dynRaw[k]));

    function mergeBHScores() {
        if (state.bhScoresMerged) return false;
        if (!window.BHDiagnostics || !window.BHDiagnostics.extractScores) return false;
        const bhScoresRaw = window.BHDiagnostics.extractScores() || {};
        if (!Object.keys(bhScoresRaw).length) return false;
        const bhByNorm = new Map();
        Object.keys(bhScoresRaw).forEach(k => bhByNorm.set(normCluster(k), bhScoresRaw[k]));
        DATA.forEach(r => {
            const bh = bhByNorm.get(normCluster(r.Cluster));
            r.bhl = bh && bh.bhl != null ? bh.bhl : null;
            r.bhc = bh && bh.bhc != null ? bh.bhc : null;
        });
        state.bhScoresMerged = true;
        return true;
    }

    DATA.forEach(r => {
        const d = dynByNorm.get(normCluster(r.Cluster));
        r.conc = d && d.conc != null ? d.conc : null;
        r.url = d && d.url ? d.url : '';
        r.kick_group = d && d.g ? d.g : 'other';
        r.bhl = null;
        r.bhc = null;
        r.t_over_trh = (r.trh != null && isFinite(r.trh) && r.trh > 0) ? (state.assumedAge / r.trh) : null;
    });
    mergeBHScores();

    function updateAssumedAge(age) {
        state.assumedAge = age;
        const el = $('ageVal');
        if (el) el.textContent = age + ' Gyr';
        DATA.forEach(r => {
            r.t_over_trh = (r.trh != null && isFinite(r.trh) && r.trh > 0) ? (state.assumedAge / r.trh) : null;
        });
    }

    // Lazy script loader (deduplicated)
    const scriptPromises = new Map();
    function loadScript(src) {
        if (scriptPromises.has(src)) return scriptPromises.get(src);
        const p = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = src;
            s.async = false;
            s.charset = 'utf-8';
            s.onload = () => resolve();
            s.onerror = () => {
                scriptPromises.delete(src);
                reject(new Error('Failed to load ' + src));
            };
            document.head.appendChild(s);
        });
        scriptPromises.set(src, p);
        return p;
    }

    let bhScriptsPromise = null;
    function ensureBHScripts() {
        if (state.bhScoresMerged && window.BHDiagnostics) return Promise.resolve();
        if (!bhScriptsPromise) {
            bhScriptsPromise = Promise.all([
                window.BH_LIKELIHOOD_FIGURE ? Promise.resolve() : loadScript('bh-likelihood-data.js'),
                window.BH_LIKELIHOOD_STRUCTURE_FIGURE ? Promise.resolve() : loadScript('bh-likelihood-structure-data.js')
            ])
                .then(() => window.BHDiagnostics ? Promise.resolve() : loadScript('bh-diagnostics.js'))
                .then(() => { mergeBHScores(); })
                .catch(err => {
                    bhScriptsPromise = null;
                    throw err;
                });
        }
        return bhScriptsPromise;
    }

    let plotlyPromise = null;
    function ensurePlotly() {
        if (typeof window.Plotly !== 'undefined') return Promise.resolve();
        if (!plotlyPromise) {
            plotlyPromise = loadScript('https://cdn.plot.ly/plotly-3.7.0.min.js').catch(err => {
                plotlyPromise = null;
                throw err;
            });
        }
        return plotlyPromise;
    }

    const shell = $('gceShell');

    const VARS = {
        R_mean:    ['R_circ [kpc]', true, 'Orbit', 'Mean orbital radius (R_p + R_a)/2', 'kpc'],
        R_Per:     ['R_p [kpc]', true, 'Orbit', 'Pericentric distance', 'kpc'],
        R_Apo:     ['R_a [kpc]', true, 'Orbit', 'Apocentric distance', 'kpc'],
        R_GC:      ['R_GC [kpc]', true, 'Orbit', 'Current Galactocentric radius', 'kpc'],
        ecc:       ['eccentricity', false, 'Orbit', 'Orbital eccentricity (R_a - R_p)/(R_a + R_p)', 'dim'],
        m5:        ['M [10⁵ M☉]', true, 'Mass & Evolution', 'Present-day cluster mass', 'mass'],
        mini5:     ['M_ini [10⁵ M☉]', true, 'Mass & Evolution', 'Inferred initial cluster mass', 'mass'],
        mu:        ['M / M_ini', false, 'Mass & Evolution', 'Surviving mass fraction', 'dim'],
        M_L_V:     ['M/L_V [M☉/L☉]', true, 'Mass & Evolution', 'V-band mass-to-light ratio', 'ml'],
        T_Diss:    ['T_diss [Gyr]', true, 'Mass & Evolution', 'Remaining dissolution time', 'gyr'],
        rc:        ['r_c [pc]', true, 'Structure', 'Core radius', 'pc'],
        rh_m:      ['r_h,m [pc]', true, 'Structure', '3D half-mass radius', 'pc'],
        rJ_mean:   ['r_J [pc]', true, 'Structure', 'Jacobi (tidal) radius at R_circ', 'pc'],
        fill:      ['r_h,m / r_J', true, 'Structure', 'Tidal filling factor', 'dim'],
        core:      ['r_c / r_h,m', false, 'Structure', 'Core-to-half-mass radius ratio', 'dim'],
        conc:      ['c [log(r_t/r_c)]', false, 'Structure', 'King concentration parameter (c > 2.5 core-collapsed)', 'dim'],
        rho_h:     ['ρ_h,m [M☉ pc⁻³]', true, 'Structure', 'Mean density within half-mass radius', 'rho'],
        trh:       ['t_rh [Gyr]', true, 'Dynamics', 'Half-mass relaxation time', 'gyr'],
        t_over_trh:['t / t_rh (assumed age)', true, 'Dynamics', 'Dynamical age using adjustable assumed cluster age', 'dim'],
        n_relax:   ['age / t_rh (measured)', true, 'Dynamics', 'Elapsed relaxation times using measured cluster ages', 'dim'],
        sig0:      ['σ_0 [km/s]', false, 'Kinematics', 'Central velocity dispersion', 'vel'],
        vesc:      ['v_esc [km/s]', false, 'Kinematics', 'Central escape velocity', 'vel'],
        feh:       ['[Fe/H]', false, 'Chemistry & BHs', 'Metallicity', 'feh'],
        age_gyr:   ['age [Gyr]', false, 'Chemistry & BHs', 'Cluster age', 'gyr'],
        alpha_tot: ['MF slope α', false, 'Chemistry & BHs', 'Global stellar mass function slope', 'dim'],
        bh_dick:   ['M_BH/M [%] (D24)', true, 'Chemistry & BHs', 'Black hole mass fraction (Dickson+24)', 'bh'],
        bh_weath:  ['M_BH/M [%] (W20)', true, 'Chemistry & BHs', 'Black hole mass fraction (Weatherford+20)', 'bh'],
        bhl:       ['BH likelihood score', false, 'Chemistry & BHs', 'Model BH-retention likelihood score', 'dim'],
        bhc:       ['BH candidate score', false, 'Chemistry & BHs', 'Rank-like BH-host candidate score (binned)', 'dim']
    };
    const SHORT = {
        R_mean:'R_circ', R_Per:'R_p', R_Apo:'R_a', R_GC:'R_GC', ecc:'ecc',
        m5:'M', mini5:'M_ini', mu:'M/M_ini', M_L_V:'M/L_V', T_Diss:'T_diss',
        rc:'r_c', rh_m:'r_h', rJ_mean:'r_J', fill:'r_h/r_J', core:'r_c/r_h', conc:'conc c',
        rho_h:'ρ_h', trh:'t_rh', t_over_trh:'t/t_rh', n_relax:'age/t_rh', sig0:'σ_0', vesc:'v_esc',
        feh:'[Fe/H]', age_gyr:'age', alpha_tot:'MF α', bh_dick:'BH (D24)', bh_weath:'BH (W20)', bhl:'BH lik.', bhc:'BH cand.'
    };
    const KEYS = Object.keys(VARS);
    const CORR_KEYS = ['R_mean','ecc','m5','mini5','mu','feh','rh_m','rc','rJ_mean','fill','core','conc','rho_h','trh','vesc','alpha_tot','bh_dick','bh_weath','bhl'];
    const SM_KEYS = ['feh','R_mean','ecc','m5','mini5','mu','rh_m','rc','core','conc','fill','rho_h','trh','vesc','sig0','age_gyr','alpha_tot'];
    const TABLE_COLS = ['Cluster','R_mean','R_Per','R_Apo','R_GC','ecc','m5','mu','feh','rh_m','core','conc','fill','trh','vesc','age_gyr','alpha_tot'];

    const PRESETS = [
        ['Orbit & Size', 'R_mean', 'rh_m', 'feh', true, true, 'Outer halo clusters expand in weaker Galactic tides; metal-poor clusters dominate large R_circ and r_h.'],
        ['Dynamical Age (t/t_rh vs r_c/r_h)', 't_over_trh', 'core', 'm5', true, true, 'Dynamical age (assumed age ÷ t_rh) vs core puffiness (r_c/r_h). Adjust the age slider or toggle kick-grid tags above.'],
        ['Core Puffiness vs Concentration', 'conc', 'core', 'm5', false, true, 'King concentration c vs core puffiness. Dashed line at c = 2.5 marks the conventional core-collapse threshold.'],
        ['Mass Loss & MF Slope', 'mu', 'alpha_tot', 'R_mean', false, false, 'Clusters that lost most of their initial mass preferentially lose low-mass stars, flattening α.'],
        ['Initial vs Present Mass', 'mini5', 'm5', 'R_mean', true, true, 'Dashed 1:1 line shows zero mass loss; inner-Galaxy clusters drop farthest below the line.'],
        ['Core Evolution (measured age)', 'n_relax', 'core', 'm5', true, false, 'Dynamically older clusters (high measured age/t_rh) trend toward core collapse unless heated by BHs.'],
        ['Black Hole Heating', 'core', 'bh_weath', 'm5', false, true, 'Fluffy cores (high r_c/r_h) correlate strongly with larger retained black hole mass fractions.'],
        ['Escape & Retention', 'm5', 'vesc', 'rh_m', true, false, 'Massive, compact clusters have deeper potential wells (high v_esc).'],
        ['Metallicity & Orbit', 'R_mean', 'feh', 'ecc', true, false, 'Metal-rich clusters ([Fe/H] ≥ -1) concentrate in the inner bulge/disk on lower-eccentricity orbits.'],
        ['Tidal Filling', 'R_Per', 'fill', 'mu', true, true, 'Inner-orbit clusters near tidal overflow (high r_h/r_J) experience stronger mass loss.']
    ];

    const FILTERS = [['feh', '[Fe/H]'], ['R_mean', 'R_circ [kpc]'], ['m5', 'M [10⁵ M☉]']];
    const POP_FNS = {
        all: () => true,
        mp: r => num(r.feh) && r.feh < -1.0,
        mr: r => num(r.feh) && r.feh >= -1.0,
        bulge: r => num(r.R_mean) && r.R_mean < 4,
        halo: r => num(r.R_mean) && r.R_mean > 15,
        radial: r => num(r.ecc) && r.ecc > 0.7,
        cc: r => num(r.core) && r.core < 0.1,
        kick: r => r.kick_group === 'main' || r.kick_group === 'extra'
    };

    const COMPARE_COLORS = ['#f59e0b', '#34d399', '#a78bfa', '#38bdf8', '#22d3ee', '#f472b6'];

    const ORBIT_ANGLES = new Map();
    DATA.forEach(r => {
        let h = 2166136261;
        for (let k = 0; k < r.Cluster.length; k++) { h ^= r.Cluster.charCodeAt(k); h = Math.imul(h, 16777619); }
        ORBIT_ANGLES.set(r.Cluster, ((h >>> 0) % 3600) / 3600 * Math.PI * 2);
    });

    const cssVar = name => getComputedStyle(shell).getPropertyValue(name).trim();
    const isDark = () => shell.getAttribute('data-plot-theme') !== 'light';

    function activeClusters() {
        const out = [];
        if (state.selected) out.push([state.selected, cssVar('--coral'), true]);
        state.compared.forEach((r, i) => {
            if (!state.selected || r.Cluster !== state.selected.Cluster) out.push([r, COMPARE_COLORS[i % COMPARE_COLORS.length], false]);
        });
        return out;
    }

    function toggleCompare(r) {
        if (!r || (state.selected && r.Cluster === state.selected.Cluster)) return;
        const idx = state.compared.findIndex(c => c.Cluster === r.Cluster);
        if (idx >= 0) state.compared.splice(idx, 1);
        else {
            if (state.compared.length >= 6) state.compared.shift();
            state.compared.push(r);
        }
        window.GCE.showDetail();
        window.GCE.drawAll();
    }

    // Perceptual colormap (Viridis)
    const VIRIDIS = [[68,1,84],[59,82,139],[33,145,140],[94,201,98],[253,231,37]];
    function cmapColor(t, alpha = 1) {
        const x = Math.max(0, Math.min(1, t)) * (VIRIDIS.length - 1);
        const i = Math.min(VIRIDIS.length - 2, Math.floor(x)), f = x - i;
        const r = Math.round(VIRIDIS[i][0] + (VIRIDIS[i+1][0] - VIRIDIS[i][0]) * f);
        const g = Math.round(VIRIDIS[i][1] + (VIRIDIS[i+1][1] - VIRIDIS[i][1]) * f);
        const b = Math.round(VIRIDIS[i][2] + (VIRIDIS[i+1][2] - VIRIDIS[i][2]) * f);
        return alpha < 1 ? `rgba(${r},${g},${b},${alpha})` : `rgb(${r},${g},${b})`;
    }

    // Saved Research Notes & Tags (persisted in localStorage)
    const NOTES_KEY = 'gce_lab_notes_v1';
    let notesStore = {};
    try {
        const raw = localStorage.getItem(NOTES_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') notesStore = parsed;
        }
    } catch (_) {}
    function persistNotes() {
        try { localStorage.setItem(NOTES_KEY, JSON.stringify(notesStore)); } catch (_) {}
    }
    function getNote(cluster) { return (notesStore[cluster] && notesStore[cluster].note) || ''; }
    function setNote(cluster, text) {
        if (!cluster) return;
        const cur = notesStore[cluster] || { note: '', tags: [] };
        cur.note = String(text || '');
        if (!cur.note.trim() && (!cur.tags || !cur.tags.length)) delete notesStore[cluster];
        else notesStore[cluster] = cur;
        persistNotes();
    }
    function getTags(cluster) { return (notesStore[cluster] && Array.isArray(notesStore[cluster].tags)) ? notesStore[cluster].tags.slice() : []; }
    function addTag(cluster, tag) {
        const t = String(tag || '').trim().slice(0, 32);
        if (!cluster || !t) return false;
        const cur = notesStore[cluster] || { note: '', tags: [] };
        if (!cur.tags.includes(t)) {
            cur.tags.push(t);
            notesStore[cluster] = cur;
            persistNotes();
            return true;
        }
        return false;
    }
    function removeTag(cluster, tag) {
        const cur = notesStore[cluster];
        if (!cur || !cur.tags) return;
        cur.tags = cur.tags.filter(x => x !== tag);
        if (!cur.note.trim() && !cur.tags.length) delete notesStore[cluster];
        persistNotes();
    }
    function allTags() {
        const set = new Set();
        Object.values(notesStore).forEach(v => (v.tags || []).forEach(t => set.add(t)));
        return Array.from(set).sort((a, b) => a.localeCompare(b));
    }
    function hasAnnotation(cluster) {
        const cur = notesStore[cluster];
        return !!(cur && ((cur.note && cur.note.trim()) || (cur.tags && cur.tags.length)));
    }
    function exportNotesJSON() {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(notesStore, null, 2)], { type: 'application/json' }));
        a.download = 'gc_lab_notes.json';
        a.click();
    }
    function importNotesJSON(text) {
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object') throw new Error('Invalid JSON');
        notesStore = Object.assign({}, notesStore, parsed);
        persistNotes();
    }

    // Drop-in CSV / Model Overlay
    function parseCSVLine(line) {
        const out = []; let cur = '', inQ = false;
        for (let i = 0; i < line.length; i++) {
            const c = line[i];
            if (c === '"') {
                if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
                else inQ = !inQ;
            } else if (c === ',' && !inQ) {
                out.push(cur.trim()); cur = '';
            } else {
                cur += c;
            }
        }
        out.push(cur.trim());
        return out;
    }
    function setOverlay(name, text) {
        const lines = String(text || '').split(/\r?\n/).filter(l => l.trim() && !l.trim().startsWith('#'));
        if (lines.length < 2) throw new Error('CSV needs a header row and at least 1 data row.');
        const headers = parseCSVLine(lines[0]).map(h => h.replace(/^\uFEFF/, '').trim());
        const rows = [];
        for (let i = 1; i < lines.length; i++) {
            const parts = parseCSVLine(lines[i]);
            const obj = {};
            let hasAny = false;
            headers.forEach((h, idx) => {
                const raw = parts[idx] ?? '';
                if (raw === '') { obj[h] = null; return; }
                const n = Number(raw);
                if (h !== 'Cluster' && h !== 'label' && h !== 'name' && isFinite(n) && raw !== '') {
                    obj[h] = n; hasAny = true;
                } else {
                    obj[h] = raw;
                }
            });
            if (!obj.Cluster && (obj.label || obj.name)) obj.Cluster = obj.label || obj.name;
            if (!obj.Cluster) obj.Cluster = 'Row ' + i;
            if (hasAny) rows.push(obj);
        }
        if (!rows.length) throw new Error('No numeric rows found in CSV.');
        state.overlay = { name: name || 'model.csv', rows, headers, connect: true, color: '#22d3ee' };
        return state.overlay;
    }
    function clearOverlay() { state.overlay = null; }
    function downloadOverlayTemplate() {
        const cols = ['Cluster', 'R_mean', 'rh_m', 'm5', 'feh', 'ecc', 'core', 'trh', 't_over_trh', 'R_Per', 'R_Apo', 'X', 'Y', 'Z'];
        const sample = [
            cols.join(','),
            'Model_t0,8.0,2.5,5.0,-1.5,0.2,0.18,1.2,0.5,6.4,9.6,8.0,0.0,0.5',
            'Model_t4,8.0,3.8,3.6,-1.5,0.2,0.28,2.1,2.0,6.4,9.6,5.2,6.1,1.1',
            'Model_t12,8.0,5.2,2.1,-1.5,0.2,0.34,3.4,3.5,6.4,9.6,-4.0,-6.9,-0.8'
        ].join('\n');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([sample], { type: 'text/csv' }));
        a.download = 'gc_overlay_template.csv';
        a.click();
    }

    // Custom formula axis helper (for Explore)
    function applyCustomAxis(slot, expr) {
        const clean = String(expr || '').trim();
        if (!clean) {
            state.customAxes[slot] = null;
            return null;
        }
        const varNames = KEYS.concat(['X', 'Y', 'Z', 'U', 'V', 'W']);
        const fnBody = `const {log10, log: ln, log, sqrt, abs, pow, exp, min, max, PI} = Math; return (${clean});`;
        const fn = new Function(...varNames, fnBody);
        let validCount = 0;
        DATA.forEach(r => {
            try {
                const v = fn(...varNames.map(k => (r[k] != null && isFinite(r[k])) ? r[k] : NaN));
                r[slot] = (typeof v === 'number' && isFinite(v)) ? v : null;
                if (r[slot] != null) validCount++;
            } catch (_) {
                r[slot] = null;
            }
        });
        if (!validCount) throw new Error('Formula produced no finite values.');
        VARS[slot] = [clean, false, 'Custom', 'Custom formula: ' + clean, 'dim'];
        SHORT[slot] = clean.length > 14 ? clean.slice(0, 12) + '…' : clean;
        state.customAxes[slot] = clean;
        return validCount;
    }

    // Reusable horizontal Viridis colourbar helper
    function renderColorbar(el, colKey, customRange) {
        if (!el) return;
        if (!colKey || !VARS[colKey]) {
            el.classList.remove('visible'); el.innerHTML = ''; return;
        }
        let c0, c1;
        if (customRange && num(customRange[0]) && num(customRange[1])) {
            [c0, c1] = customRange;
        } else {
            const vals = sorted(DATA.map(r => r[colKey]).filter(num));
            if (!vals.length) { el.classList.remove('visible'); el.innerHTML = ''; return; }
            c0 = quant(vals, 0.05); c1 = quant(vals, 0.95);
        }
        const cm = (c0 + c1) / 2;
        const lbl = VARS[colKey][0];
        el.innerHTML =
            `<span class="gce-cbar-label">${lbl}</span>` +
            `<span class="gce-cbar-tick">${fmt(c0)}</span>` +
            `<span class="gce-cbar-bar" title="${lbl}: ${fmt(c0)} (low) · ${fmt(cm)} (mid) · ${fmt(c1)} (high)"></span>` +
            `<span class="gce-cbar-tick">${fmt(c1)}</span>`;
        el.classList.add('visible');
    }

    // Heuristic progenitor classification (Massari+19-style regions in E, L_z, L_perp, R_Apo)
    const PROGENITOR_META = {
        Bulge:  { label: 'Main Bulge',  color: '#f59e0b', desc: 'Deeply bound inner bulge population' },
        Disk:   { label: 'Main Disk',   color: '#34d399', desc: 'Prograde, low-|Z| in-situ disk rotation' },
        GSE:    { label: 'Gaia-Sausage-Enceladus', color: '#38bdf8', desc: 'Radial, near-zero L_z halo accretion' },
        Kraken: { label: 'Kraken / Low-E', color: '#f472b6', desc: 'Ancient low-energy accreted core (Kruijssen+20 / Callingham+22)' },
        Helmi:  { label: 'Helmi Streams', color: '#a78bfa', desc: 'Prograde with high perpendicular L_perp' },
        Sgr:    { label: 'Sagittarius', color: '#fb923c', desc: 'High-energy prograde, large L_perp' },
        Sequoia:{ label: 'Sequoia',     color: '#fb7185', desc: 'Strongly retrograde halo clusters' },
        Other:  { label: 'Ungrouped / High-E', color: '#94a3b8', desc: 'Outer halo, ungrouped, or missing data' }
    };
    const C22_MAP = { Bulge: 'Bulge', Disc: 'Disk', GEn: 'GSE', Kraken: 'Kraken', Helmi: 'Helmi', Sag: 'Sgr', Seq: 'Sequoia', Ungrouped: 'Other' };
    function getProgenitorInfo(r, pot, method) {
        const useC22 = method !== 'heuristic' && window.GC_CALLINGHAM22 && window.GC_CALLINGHAM22[r.Cluster];
        if (useC22) {
            const e = window.GC_CALLINGHAM22[r.Cluster];
            return { grp: C22_MAP[e.g] || 'Other', p: e.p, source: 'Callingham+22' };
        }
        return { grp: classifyProgenitorHeuristic(r, pot), p: null, source: 'heuristic' };
    }
    function classifyProgenitorHeuristic(r, pot) {
        if (!num(r.X) || !num(r.Y) || !num(r.Z) || !num(r.U) || !num(r.V) || !num(r.W)) return 'Other';
        if (num(r.R_Apo) && r.R_Apo < 3.5) return 'Bulge';
        const x = -r.X, y = r.Y, z = r.Z, vx = -r.U, vy = r.V, vz = r.W;
        const lx = (y * vz - z * vy) / 1000;
        const ly = (z * vx - x * vz) / 1000;
        const lz = (x * vy - y * vx) / 1000;
        const lperp = Math.hypot(lx, ly);
        let dE = 0;
        if (pot && pot.phi) {
            const E = (0.5 * (vx * vx + vy * vy + vz * vz) + pot.phi(x, y, z, 0)) / 1e5;
            const phiRef = pot.phi(-8.18, 0, 0, 0) / 1e5;
            dE = E - phiRef;
        }
        // Disk: prograde, modest L_perp, low inclination / metallicity typically higher
        if (lz < -0.4 && lperp < 0.75 && (!num(r.ecc) || r.ecc < 0.55) && dE < 0.45) return 'Disk';
        // Sagittarius
        if (lperp > 1.8 && lz < -0.3 && lz > -4.8 && dE > 0.6) return 'Sgr';
        // Helmi streams
        if (lz < -0.5 && lz > -2.5 && lperp >= 0.75 && lperp <= 3.0 && dE >= 0.3 && dE <= 0.95) return 'Helmi';
        // Sequoia (retrograde)
        if (lz > 0.9 && dE > 0.45) return 'Sequoia';
        // GSE (radial, near-zero L_z)
        if (Math.abs(lz) <= 0.95 && (!num(r.ecc) || r.ecc >= 0.6)) return 'GSE';
        return 'Other';
    }
    function classifyProgenitor(r, pot, method) {
        return getProgenitorInfo(r, pot, method).grp;
    }

    // Publication-Ready PNG Export helper
    function exportCanvasPNG(canvasId, filename, opts) {
        opts = opts || {};
        const src = $(canvasId);
        if (!src) return;
        const scale = opts.scale || 1;
        const white = !!opts.white;
        const redrawFn = opts.redraw;
        const prevTheme = shell.getAttribute('data-plot-theme');
        const prevDpr = state.exportDpr;

        if ((scale > 1 || white) && typeof redrawFn === 'function') {
            if (white) shell.setAttribute('data-plot-theme', 'light');
            if (scale > 1) state.exportDpr = scale;
            try { redrawFn(); } catch (_) {}
        }

        const dpr = state.exportDpr || window.devicePixelRatio || 1;
        const pad = white ? Math.round(20 * dpr) : 0;
        const titleH = (white && opts.title) ? Math.round(30 * dpr) : 0;
        const hasCb = !!(white && opts.colKey && VARS[opts.colKey]);
        const cbH = hasCb ? Math.round(28 * dpr) : 0;
        const tmp = document.createElement('canvas');
        tmp.width = src.width + pad * 2;
        tmp.height = src.height + pad * 2 + titleH + cbH;
        const g = tmp.getContext('2d');
        g.fillStyle = white ? '#ffffff' : cssVar('--bg-card-solid');
        g.fillRect(0, 0, tmp.width, tmp.height);
        if (titleH) {
            g.fillStyle = '#0f172a';
            g.font = `700 ${Math.round(15 * dpr)}px Inter, system-ui, sans-serif`;
            g.textAlign = 'left';
            g.fillText(opts.title, pad, pad + Math.round(17 * dpr));
            g.fillStyle = '#64748b';
            g.font = `500 ${Math.round(10 * dpr)}px "Fira Code", ui-monospace, monospace`;
            g.textAlign = 'right';
            g.fillText('MW Globular Cluster Lab', tmp.width - pad, pad + Math.round(16 * dpr));
        }
        g.drawImage(src, pad, pad + titleH);
        if (hasCb) {
            const vals = sorted(DATA.map(r => r[opts.colKey]).filter(num));
            if (vals.length) {
                const c0 = quant(vals, 0.05), c1 = quant(vals, 0.95);
                const cy = pad + titleH + src.height + Math.round(16 * dpr);
                const bw = Math.round(180 * dpr), bh = Math.round(9 * dpr);
                const bx = Math.round((tmp.width - bw) / 2);
                const grad = g.createLinearGradient(bx, 0, bx + bw, 0);
                grad.addColorStop(0, '#440154'); grad.addColorStop(0.25, '#3b528b');
                grad.addColorStop(0.5, '#21918c'); grad.addColorStop(0.75, '#5ec962'); grad.addColorStop(1, '#fde725');
                g.fillStyle = grad; g.fillRect(bx, cy - bh / 2, bw, bh);
                g.strokeStyle = '#94a3b8'; g.lineWidth = Math.max(1, 0.8 * dpr); g.strokeRect(bx, cy - bh / 2, bw, bh);
                g.fillStyle = '#334155'; g.font = `600 ${Math.round(10 * dpr)}px "Fira Code", ui-monospace, monospace`;
                g.textAlign = 'right'; g.fillText(`${VARS[opts.colKey][0]}: ${fmt(c0)}`, bx - Math.round(8 * dpr), cy + Math.round(3.5 * dpr));
                g.textAlign = 'left'; g.fillText(fmt(c1), bx + bw + Math.round(8 * dpr), cy + Math.round(3.5 * dpr));
            }
        }
        const a = document.createElement('a');
        a.href = tmp.toDataURL('image/png');
        a.download = filename;
        a.click();

        if ((scale > 1 || white) && typeof redrawFn === 'function') {
            state.exportDpr = prevDpr;
            shell.setAttribute('data-plot-theme', prevTheme || 'dark');
            try { redrawFn(); } catch (_) {}
        }
    }

    let activeExportMenu = null;
    function closeExportMenu() {
        if (activeExportMenu) { activeExportMenu.remove(); activeExportMenu = null; }
    }
    document.addEventListener('click', e => {
        if (activeExportMenu && !activeExportMenu.contains(e.target)) closeExportMenu();
    });
    function openExportMenu(btn, canvasId, baseFilename, redrawFn, metaFn) {
        closeExportMenu();
        const menu = document.createElement('div');
        menu.className = 'gce-export-menu';
        const stem = baseFilename.replace(/\.png$/i, '');
        const meta = typeof metaFn === 'function' ? (metaFn() || {}) : {};
        const items = [
            ['PNG (current theme)', () => exportCanvasPNG(canvasId, stem + '.png')],
            ['PNG 3× Hi-Res (current)', () => exportCanvasPNG(canvasId, stem + '_3x.png', { scale: 3, redraw: redrawFn })],
            ['PNG 3× White (publication)', () => exportCanvasPNG(canvasId, stem + '_pub.png', Object.assign({ scale: 3, white: true, redraw: redrawFn }, meta))]
        ];
        items.forEach(([label, fn]) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = label;
            b.onclick = ev => { ev.stopPropagation(); closeExportMenu(); fn(); };
            menu.appendChild(b);
        });
        document.body.appendChild(menu);
        const r = btn.getBoundingClientRect();
        const mw = menu.offsetWidth || 210;
        menu.style.top = (r.bottom + 6) + 'px';
        menu.style.left = Math.max(8, Math.min(window.innerWidth - mw - 8, r.right - mw)) + 'px';
        activeExportMenu = menu;
    }

    // Statistics
    function ranks(a) {
        const o = a.map((v, i) => [v, i]).sort((p, q) => p[0] - q[0]), r = [];
        for (let i = 0; i < o.length;) {
            let j = i; while (j < o.length && o[j][0] === o[i][0]) j++;
            for (let k = i; k < j; k++) r[o[k][1]] = (i + j - 1) / 2;
            i = j;
        }
        return r;
    }
    function spearman(rows, a, b) {
        const d = rows.filter(r => num(r[a]) && num(r[b]));
        if (d.length < 3) return [null, d.length];
        const x = ranks(d.map(r => r[a])), y = ranks(d.map(r => r[b])), n = d.length, m = (n - 1) / 2;
        let s = 0, sx = 0, sy = 0;
        for (let i = 0; i < n; i++) { s += (x[i]-m)*(y[i]-m); sx += (x[i]-m)**2; sy += (y[i]-m)**2; }
        return [sx && sy ? s / Math.sqrt(sx * sy) : null, n];
    }
    function summaryStats(vals) {
        if (!vals.length) return null;
        const s = sorted(vals), n = s.length;
        const mean = s.reduce((a, b) => a + b, 0) / n;
        const std = Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, n - 1));
        const skew = std > 0 ? s.reduce((a, b) => a + ((b - mean) / std) ** 3, 0) / n : 0;
        return { n, min: s[0], q25: quant(s, 0.25), med: quant(s, 0.5), q75: quant(s, 0.75), max: s[n-1], mean, std, skew };
    }
    function ksTest(a, b) {
        if (a.length < 3 || b.length < 3) return null;
        const sa = sorted(a), sb = sorted(b);
        let i = 0, j = 0, d = 0;
        while (i < sa.length && j < sb.length) {
            if (sa[i] <= sb[j]) i++; else j++;
            d = Math.max(d, Math.abs(i / sa.length - j / sb.length));
        }
        const en = Math.sqrt(sa.length * sb.length / (sa.length + sb.length));
        const lam = (en + 0.12 + 0.11 / en) * d;
        let p = 0;
        for (let k = 1; k <= 8; k++) p += 2 * ((-1) ** (k - 1)) * Math.exp(-2 * k * k * lam * lam);
        return { D: d, p: Math.max(0, Math.min(1, p)) };
    }
    function computeKDE(vals, lo, hi, nPts = 110) {
        if (vals.length < 2) return [];
        const st = summaryStats(vals), iqr = st.q75 - st.q25;
        const sigma = Math.min(st.std, iqr > 0 ? iqr / 1.34 : st.std) || (hi - lo) * 0.08 || 1;
        const bw = Math.max((hi - lo) * 0.018, 0.9 * sigma * Math.pow(vals.length, -0.2));
        const inv = 1 / (vals.length * bw * Math.sqrt(2 * Math.PI));
        const out = [];
        for (let i = 0; i < nPts; i++) {
            const x = lo + (hi - lo) * i / (nPts - 1);
            let sum = 0;
            for (let j = 0; j < vals.length; j++) { const z = (x - vals[j]) / bw; if (Math.abs(z) < 4.5) sum += Math.exp(-0.5 * z * z); }
            out.push([x, sum * inv]);
        }
        return out;
    }

    function selection(ignoreBrush = false) {
        const popFn = POP_FNS[$('popSelect').value] || POP_FNS.all;
        const tagEl = $('tagSelect');
        const tagVal = tagEl ? tagEl.value : 'all';
        return DATA.filter(r => {
            if (!popFn(r)) return false;
            if (tagVal !== 'all') {
                if (tagVal === '__note__' && !getNote(r.Cluster).trim()) return false;
                else if (tagVal === '__tagged__' && !getTags(r.Cluster).length) return false;
                else if (tagVal !== '__note__' && tagVal !== '__tagged__' && !getTags(r.Cluster).includes(tagVal)) return false;
            }
            if (!ignoreBrush && state.brush) {
                const v = r[state.brush.key];
                if (!num(v) || v < state.brush.lo || v > state.brush.hi) return false;
            }
            return FILTERS.every(([k]) => {
                const loEl = $(k + '_lo'), hiEl = $(k + '_hi');
                const lo = loEl ? loEl.value : '', hi = hiEl ? hiEl.value : '';
                if (lo === '' && hi === '') return true;
                return num(r[k]) && (lo === '' || r[k] >= +lo) && (hi === '' || r[k] <= +hi);
            });
        });
    }

    function setup(cv) {
        const d = state.exportDpr || window.devicePixelRatio || 1;
        const w = Math.max(100, cv.clientWidth || 300);
        const h = +(cv.dataset.h || (cv.dataset.h = cv.height));
        const pw = Math.round(w * d), ph = Math.round(h * d);
        if (cv.width !== pw) cv.width = pw;
        if (cv.height !== ph) cv.height = ph;
        const sh = h + 'px';
        if (cv.style.height !== sh) cv.style.height = sh;
        const g = cv.getContext('2d');
        g.setTransform(d, 0, 0, d, 0, 0);
        g.clearRect(0, 0, w, h);
        g.font = '11.5px Inter, system-ui, sans-serif';
        return [g, w, h];
    }
    function limits(vals, key, log) {
        const a = sorted(vals);
        let lo = a[0], hi = a[a.length - 1];
        if (VARS[key][1] && !log && a.length > 15) hi = quant(a, 0.96);
        if (lo === hi) { lo = log ? lo * 0.5 : lo - 1; hi = log ? hi * 2 : hi + 1; }
        if (log) { const p = (Math.log10(hi) - Math.log10(lo)) * 0.06 || 0.15; return [lo / 10**p, hi * 10**p]; }
        const p = (hi - lo) * 0.06 || 1; return [lo - p, hi + p];
    }
    function scaler(lo, hi, a, b, log) {
        const f = log ? Math.log10 : (v => v);
        const f0 = f(lo), f1 = f(hi), span = (f1 - f0) || 1;
        const s = v => a + (f(v) - f0) / span * (b - a);
        s.inv = p => { const t = f0 + (p - a) / (b - a) * span; return log ? 10**t : t; };
        return s;
    }
    function ticks(lo, hi, log, maxTicks = 6) {
        if (log) {
            const out = [];
            for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++)
                for (const m of [1, 2, 5]) { const v = m * 10**e; if (v >= lo * 0.999 && v <= hi * 1.001) out.push(v); }
            if (out.length >= 3) return out;
        }
        const raw = (hi - lo) / maxTicks;
        if (raw <= 0 || !isFinite(raw)) return [lo, hi];
        const mag = 10**Math.floor(Math.log10(raw));
        const step = mag * ([1, 2, 2.5, 5, 10].find(m => m * mag >= raw) || 10);
        const out = [];
        for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(+v.toPrecision(10));
        return out;
    }

    function haloText(g, text, x, y, fill, width = 3.2) {
        g.save();
        g.lineJoin = 'round';
        g.lineWidth = width;
        g.strokeStyle = isDark() ? 'rgba(4, 7, 17, 0.88)' : 'rgba(255, 255, 255, 0.92)';
        g.strokeText(text, x, y);
        g.fillStyle = fill;
        g.fillText(text, x, y);
        g.restore();
    }

    function showTip(e, title, rows) {
        const t = $('tip');
        t.innerHTML = `<div class="t-title">${title}</div>` + rows.map(([k, v]) => `<div class="t-row"><span>${k}</span><span>${v}</span></div>`).join('');
        t.style.display = 'block';
        t.style.left = Math.max(8, Math.min(window.innerWidth - 280, e.clientX + 14)) + 'px';
        t.style.top = Math.max(8, Math.min(window.innerHeight - 170, e.clientY + 12)) + 'px';
    }
    const hideTip = () => { $('tip').style.display = 'none'; };

    // Cooperative, normalized wheel-zoom helper: prevents scroll-hijacking when
    // scrolling the page, and normalizes mouse notches vs trackpads & pinch-zoom.
    let activeWheelEl = null;
    let zoomHintEl = null;
    let zoomHintTimer = null;
    let lastHintTs = 0;

    function clearActiveWheel() {
        if (activeWheelEl) {
            activeWheelEl.classList.remove('gce-zoom-active');
            activeWheelEl = null;
        }
    }
    document.addEventListener('pointerdown', e => {
        if (activeWheelEl && !activeWheelEl.contains(e.target)) clearActiveWheel();
    }, true);
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') clearActiveWheel();
    });

    function showZoomHint(e) {
        const now = performance.now();
        if (now - lastHintTs < 2400) return;
        lastHintTs = now;
        if (!zoomHintEl) {
            zoomHintEl = document.createElement('div');
            zoomHintEl.className = 'gce-zoom-hint';
            zoomHintEl.textContent = 'Click plot or hold Ctrl + scroll to zoom';
            document.body.appendChild(zoomHintEl);
        }
        zoomHintEl.style.left = Math.min(window.innerWidth - 260, Math.max(12, e.clientX - 110)) + 'px';
        zoomHintEl.style.top = Math.min(window.innerHeight - 44, Math.max(12, e.clientY + 18)) + 'px';
        zoomHintEl.classList.add('is-visible');
        clearTimeout(zoomHintTimer);
        zoomHintTimer = setTimeout(() => { if (zoomHintEl) zoomHintEl.classList.remove('is-visible'); }, 1350);
    }

    function attachWheelZoom(el, onZoom, opts) {
        if (!el) return;
        const speed = (opts && opts.speed) || 0.00155;
        const passthrough = !!(opts && opts.passthrough);
        const allow = (opts && opts.allow) || null;

        el.addEventListener('pointerdown', () => {
            if (activeWheelEl !== el) {
                clearActiveWheel();
                activeWheelEl = el;
                el.classList.add('gce-zoom-active');
            }
        }, true);
        el.addEventListener('pointerleave', () => {
            if (activeWheelEl === el) clearActiveWheel();
        });

        el.addEventListener('wheel', e => {
            if (allow && !allow(e)) return;
            const armed = activeWheelEl === el || e.ctrlKey || e.metaKey;
            if (!armed) {
                if (passthrough) e.stopImmediatePropagation();
                if (Math.abs(e.deltaY) >= 4) showZoomHint(e);
                return;
            }
            if (passthrough) return;
            e.preventDefault();
            let dy = e.deltaY;
            if (e.deltaMode === 1) dy *= 32;
            else if (e.deltaMode === 2) dy *= 400;
            if (e.ctrlKey) dy *= 2.0;
            dy = Math.max(-240, Math.min(240, dy));
            if (Math.abs(dy) < 0.01) return;
            const scale = Math.exp(dy * speed); // >1 zooms out, <1 zooms in
            if (onZoom) onZoom(scale, e);
        }, { passive: false, capture: passthrough });
    }

    window.GCE = {
        ready: true,
        shell,
        DATA,
        state,
        VARS, SHORT, KEYS, CORR_KEYS, SM_KEYS, TABLE_COLS, PRESETS, FILTERS, POP_FNS, COMPARE_COLORS, ORBIT_ANGLES,
        $, num, sorted, quant, fmt, normCluster, atCanvas, nearestIn, attachWheelZoom,
        cssVar, isDark, activeClusters, toggleCompare,
        cmapColor, exportCanvasPNG, openExportMenu, renderColorbar,
        getNote, setNote, getTags, addTag, removeTag, allTags, hasAnnotation, exportNotesJSON, importNotesJSON,
        setOverlay, clearOverlay, downloadOverlayTemplate,
        applyCustomAxis, PROGENITOR_META, classifyProgenitor, getProgenitorInfo,
        ranks, spearman, summaryStats, ksTest, computeKDE,
        selection, setup, limits, scaler, ticks, showTip, hideTip, haloText,
        updateAssumedAge, mergeBHScores, loadScript, ensureBHScripts, ensurePlotly,
        // Registered by view modules & app router:
        drawAll() {},
        showDetail() {},
        switchTab() {},
        setAxes() {},
        drawOrbits() {},
        toggleOrbitAnim() {},
        updateContextStrip() {},
        clearZoom() {},
        ensureMWImages() {},
        syncBHData() {}
    };
})();
