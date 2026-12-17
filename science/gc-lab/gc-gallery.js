/* Globular Cluster Lab - Visual Cluster Gallery (indexed local DSS2 + live HiPS2FITS) & Aladin Lite v3 */
(function (G) {
    'use strict';
    if (!G || !G.ready) return;
    const {
        DATA, state, VARS, KEYS,
        $, num, fmt,
        selection, toggleCompare, loadScript,
        getNote, getTags, hasAnnotation
    } = G;

    const ALADIN_CSS = 'https://aladin.cds.unistra.fr/AladinLite/api/v3/latest/aladin.min.css';
    const ALADIN_JS = 'https://aladin.cds.unistra.fr/AladinLite/api/v3/latest/aladin.js';
    const HIPS2FITS = 'https://alasky.cds.unistra.fr/hips-image-services/hips2fits';

    let currentList = [];
    let activeCluster = null;
    let dossierOpen = false;
    let aladinPromise = null;
    let aladinInst = null;
    let aladinOverlay = null;
    let aladinReady = false;
    let lastCoords = null; // [ra, dec]

    const NAME_ALIASES = {
        Crater: 'Crater cluster',
        Eridanus: 'Eridanus cluster',
        Pyxis: 'Pyxis cluster',
        Mer_5: 'Mercer 5'
    };

    function sesameName(input) {
        const cluster = typeof input === 'string' ? input : (input && input.Cluster) || '';
        if (NAME_ALIASES[cluster]) return NAME_ALIASES[cluster];
        if (cluster.startsWith('Ter_')) return 'Terzan ' + cluster.slice(4);
        if (cluster.startsWith('Djor_')) return 'Djorg ' + cluster.slice(5);
        if (cluster.startsWith('Rup_')) return 'Ruprecht ' + cluster.slice(4);
        if (cluster.startsWith('Ton_')) return 'Tonantzintla ' + cluster.slice(4);
        return cluster.replace(/_/g, ' ');
    }

    function getCoordInfo(r) {
        if (!r || !window.GC_COORDS) return null;
        return window.GC_COORDS[r.Cluster] || null;
    }

    function dSunKpc(r) {
        if (!num(r.X) || !num(r.Y) || !num(r.Z)) return null;
        return Math.hypot(-r.X + 8.18, r.Y, r.Z);
    }

    function angularRadiiDeg(r) {
        const d = dSunKpc(r);
        if (!d || d <= 0.05) return { rc: null, rh: null, rj: null, d: null };
        const toDeg = pc => (pc / (d * 1000)) * (180 / Math.PI);
        return {
            d,
            rc: num(r.rc) && r.rc > 0 ? toDeg(r.rc) : null,
            rh: num(r.rh_m) && r.rh_m > 0 ? toDeg(r.rh_m) : null,
            rj: num(r.rJ_mean) && r.rJ_mean > 0 ? toDeg(r.rJ_mean) : null
        };
    }

    function defaultFovDeg(r) {
        const info = getCoordInfo(r);
        if (info && num(info.fov)) return info.fov;
        const ang = angularRadiiDeg(r);
        if (ang.rh) return Math.max(0.08, Math.min(0.85, ang.rh * 7.5));
        return 0.18;
    }

    function hipsCutoutUrl(r, survey, w = 360, h = 240, fovOverride = null) {
        const fov = (fovOverride || defaultFovDeg(r)).toFixed(4);
        const info = getCoordInfo(r);
        const hipsId = survey.startsWith('CDS/') ? survey : 'CDS/' + survey;
        if (info && num(info.ra) && num(info.dec)) {
            return `${HIPS2FITS}?hips=${encodeURIComponent(hipsId)}&ra=${info.ra.toFixed(6)}&dec=${info.dec.toFixed(6)}&fov=${fov}&width=${w}&height=${h}&projection=TAN&format=jpg`;
        }
        const obj = encodeURIComponent(sesameName(r.Cluster));
        return `${HIPS2FITS}?hips=${encodeURIComponent(hipsId)}&object=${obj}&fov=${fov}&width=${w}&height=${h}&projection=TAN&format=jpg`;
    }

    function thumbUrl(r, survey) {
        const info = getCoordInfo(r);
        if (survey === 'CDS/P/DSS2/color' && info && info.thumb) {
            return 'images/gc_thumbs/' + info.thumb;
        }
        return hipsCutoutUrl(r, survey, 300, 200);
    }

    function ensureAladin() {
        if (aladinPromise) return aladinPromise;
        aladinPromise = new Promise((resolve, reject) => {
            if (!document.querySelector(`link[href="${ALADIN_CSS}"]`)) {
                const link = document.createElement('link');
                link.rel = 'stylesheet';
                link.href = ALADIN_CSS;
                document.head.appendChild(link);
            }
            const finish = () => {
                if (window.A && window.A.init) {
                    window.A.init.then(() => resolve(window.A)).catch(reject);
                } else {
                    reject(new Error('Aladin Lite failed to initialize.'));
                }
            };
            if (window.A) { finish(); return; }
            loadScript(ALADIN_JS).then(finish).catch(err => {
                aladinPromise = null;
                reject(err);
            });
        });
        return aladinPromise;
    }

    const ASC_DEFAULT_KEYS = new Set(['name', 'dsun', 'T_Diss', 'mu', 'R_GC', 'R_mean', 'R_Per', 'rc', 'rh_m', 'trh', 'core', 'ra']);

    // Combined rank-average presets: each entry is [key, dir] where dir = 1 (higher is better) or -1 (lower is better)
    const SORT_PRESETS = {
        showpieces: {
            label: 'Showpieces (massive & near)',
            terms: [['m5', 1], ['dsun', -1], ['ang_rh', 1]],
            statKey: 'ang_rh'
        },
        bh_hosts: {
            label: 'BH candidates (fluffy & massive)',
            terms: [['m5', 1], ['core', 1], ['vesc', 1], ['bhl', 1]],
            statKey: 'core',
            needsBH: true
        },
        dissolving: {
            label: 'Most stripped / dissolving',
            terms: [['T_Diss', -1], ['fill', 1], ['mu', -1]],
            statKey: 'T_Diss'
        },
        core_collapsed: {
            label: 'Core-collapsed & dense',
            terms: [['conc', 1], ['rho_h', 1], ['core', -1], ['n_relax', 1]],
            statKey: 'conc'
        },
        ancient_halo: {
            label: 'Ancient metal-poor halo',
            terms: [['age_gyr', 1], ['feh', -1], ['R_GC', 1]],
            statKey: 'age_gyr'
        },
        outer_fluffy: {
            label: 'Extended outer-halo',
            terms: [['rh_m', 1], ['R_GC', 1], ['R_Apo', 1]],
            statKey: 'R_GC'
        }
    };

    const G_PC = 4.30091e-3; // pc (km/s)^2 / M_sun
    function fmtSci(v) {
        if (!num(v) || v <= 0) return '–';
        if (v >= 1000 || v < 0.05) {
            const exp = Math.floor(Math.log10(v));
            const man = v / Math.pow(10, exp);
            const sup = String(exp).replace(/-/g, '−').replace(/\d/g, d => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]);
            return `${man.toFixed(1)}×10${sup}`;
        }
        return v >= 100 ? v.toFixed(0) : (v >= 10 ? v.toFixed(1) : v.toFixed(2));
    }
    function centralDensity(r) {
        // King (1966) central density estimate: rho_0 = 9 * sigma_0^2 / (4 * pi * G * r_c^2)
        if (!num(r.sig0) || !num(r.rc) || r.rc <= 0 || r.sig0 <= 0) return null;
        return (9 * r.sig0 * r.sig0) / (4 * Math.PI * G_PC * r.rc * r.rc);
    }
    function surfaceDensityH(r) {
        // Mean surface mass density within r_h,m: Sigma_h = 0.5 * M / (pi * r_h,m^2)
        if (!num(r.m5) || !num(r.rh_m) || r.rh_m <= 0 || r.m5 <= 0) return null;
        return (0.5 * r.m5 * 1e5) / (Math.PI * r.rh_m * r.rh_m);
    }

    const EXTRA_SORT_KEYS = {
        name:    { label: 'Name', fmt: r => r.Cluster.replace(/_/g, ' ') },
        dsun:    { label: 'd<sub>☉</sub>', fmt: r => { const d = dSunKpc(r); return d != null ? d.toFixed(1) + ' kpc' : '–'; } },
        ang_rh:  { label: 'θ<sub>h</sub>', fmt: r => { const a = angularRadiiDeg(r); return a && num(a.rh) ? (a.rh * 60).toFixed(1) + '′' : '–'; } },
        rho_c:   { label: 'ρ<sub>0</sub> (M<sub>☉</sub>/pc³)', fmt: r => fmtSci(centralDensity(r)) },
        sigma_h: { label: 'Σ<sub>h</sub> (M<sub>☉</sub>/pc²)', fmt: r => fmtSci(surfaceDensityH(r)) },
        glat:    { label: '|b|', fmt: r => { const v = galAbsLat(r); return v != null ? v.toFixed(1) + '°' : '–'; } },
        ra:      { label: 'RA', fmt: r => { const c = getCoordInfo(r); return c && num(c.ra) ? c.ra.toFixed(1) + '°' : '–'; } },
        dec:     { label: 'Dec', fmt: r => { const c = getCoordInfo(r); return c && num(c.dec) ? c.dec.toFixed(1) + '°' : '–'; } }
    };

    let sortDir1 = -1; // -1 = desc (↓), +1 = asc (↑)
    let sortDir2 = 1;  // +1 = asc (↑)

    function galAbsLat(r) {
        if (!num(r.X) || !num(r.Y) || !num(r.Z)) return null;
        // Sun is at (+8.18, 0, 0) in Baumgardt coords
        const dx = r.X - 8.18, dy = r.Y, dz = r.Z;
        const dist = Math.hypot(dx, dy, dz);
        return dist > 1e-6 ? Math.abs(Math.asin(Math.max(-1, Math.min(1, dz / dist))) * 180 / Math.PI) : null;
    }

    function rawSortVal(r, key) {
        if (key === 'name') return r.Cluster.toLowerCase();
        if (key === 'dsun') return dSunKpc(r);
        if (key === 'ang_rh') { const a = angularRadiiDeg(r); return a && num(a.rh) ? a.rh * 60 : null; }
        if (key === 'rho_c') return centralDensity(r);
        if (key === 'sigma_h') return surfaceDensityH(r);
        if (key === 'glat') return galAbsLat(r);
        if (key === 'ra') { const c = getCoordInfo(r); return c && num(c.ra) ? c.ra : null; }
        if (key === 'dec') { const c = getCoordInfo(r); return c && num(c.dec) ? c.dec : null; }
        return num(r[key]) ? r[key] : null;
    }

    // Build normalized percentile rank map (0..1, 1 = best according to `higherBetter`)
    function buildRankMap(list, key, higherBetter) {
        const vals = [];
        for (const r of list) {
            const v = rawSortVal(r, key);
            if (v != null && (typeof v === 'string' || isFinite(v))) vals.push([r.Cluster, v]);
        }
        vals.sort((a, b) => {
            const cmp = typeof a[1] === 'string' ? a[1].localeCompare(b[1]) : a[1] - b[1];
            return higherBetter ? cmp : -cmp;
        });
        const map = new Map();
        const denom = Math.max(1, vals.length - 1);
        for (let i = 0; i < vals.length; ) {
            let j = i + 1;
            while (j < vals.length && vals[j][1] === vals[i][1]) j++;
            const rank = ((i + j - 1) * 0.5) / denom;
            for (let k = i; k < j; k++) map.set(vals[k][0], rank);
            i = j;
        }
        return map;
    }

    function scoreMapForKey(list, key, dir) {
        const higherBetter = dir === -1; // -1 = desc (highest first)
        if (SORT_PRESETS[key]) {
            const terms = SORT_PRESETS[key].terms;
            const maps = terms.map(([tk, td]) => buildRankMap(list, tk, higherBetter ? td === 1 : td === -1));
            const out = new Map();
            for (const r of list) {
                let sum = 0, cnt = 0;
                for (const m of maps) {
                    if (m.has(r.Cluster)) { sum += m.get(r.Cluster); cnt++; }
                }
                if (cnt > 0) out.set(r.Cluster, sum / cnt);
            }
            return out;
        }
        return buildRankMap(list, key, higherBetter);
    }

    function populateSortSelects() {
        const s1 = $('galSort'), s2 = $('galSort2');
        if (!s1 || s1.options.length > 0) return;

        const addGroup = (sel, label, items) => {
            const og = document.createElement('optgroup');
            og.label = label;
            for (const [val, txt] of items) og.appendChild(new Option(txt, val));
            sel.appendChild(og);
        };

        const presetItems = Object.entries(SORT_PRESETS).map(([k, p]) => [k, p.label]);
        const densityItems = [
            ['rho_h', 'Half-mass density ρ_h [M☉ pc⁻³]'],
            ['rho_c', 'Central density ρ_0 (King) [M☉ pc⁻³]'],
            ['sigma_h', 'Surface density Σ_h [M☉ pc⁻²]']
        ];
        const skyItems = [
            ['dsun', 'Distance d_☉ [kpc]'],
            ['ang_rh', 'Apparent size θ_h [′]'],
            ['name', 'Name (A–Z)'],
            ['glat', 'Galactic |b| [deg]'],
            ['ra', 'RA [deg]'],
            ['dec', 'Dec [deg]']
        ];
        const byCat = {};
        for (const k of KEYS) {
            if (k === 'rho_h') continue; // shown prominently in Density group
            const cat = VARS[k][2] || 'Other';
            if (!byCat[cat]) byCat[cat] = [];
            byCat[cat].push([k, VARS[k][0]]);
        }

        const fill = (sel, includeNone) => {
            sel.innerHTML = '';
            if (includeNone) sel.appendChild(new Option('+ Combine…', ''));
            addGroup(sel, 'Combined presets', presetItems);
            addGroup(sel, 'Density', densityItems);
            addGroup(sel, 'Sky & apparent', skyItems);
            for (const [cat, items] of Object.entries(byCat)) addGroup(sel, cat, items);
        };

        fill(s1, false);
        s1.value = 'm5';
        if (s2) { fill(s2, true); s2.value = ''; }
        syncSortDirUI();
    }

    function syncSortDirUI() {
        const d1 = $('galSortDir'), d2 = $('galSortDir2'), s2 = $('galSort2'), mode = $('galSortMode');
        if (d1) {
            d1.textContent = sortDir1 === -1 ? '↓' : '↑';
            d1.title = sortDir1 === -1 ? 'Highest first (click for lowest first)' : 'Lowest first (click for highest first)';
        }
        const has2 = !!(s2 && s2.value);
        if (d2) {
            d2.style.display = has2 ? 'inline-flex' : 'none';
            d2.textContent = sortDir2 === -1 ? '↓' : '↑';
            d2.title = sortDir2 === -1 ? 'Secondary: highest first' : 'Secondary: lowest first';
        }
        if (mode) mode.style.display = has2 ? 'inline-block' : 'none';
    }

    function maybeLoadBHForSort(key) {
        if (!key) return;
        const needs = key === 'bhl' || key === 'bhc' || (SORT_PRESETS[key] && SORT_PRESETS[key].needsBH);
        if (needs && !state.bhScoresMerged && G.ensureBHScripts) {
            G.ensureBHScripts().then(() => { if (state.activeTab === 'gallery') renderGrid(selection()); }).catch(() => {});
        }
    }

    function formatSortStat(r, key) {
        if (EXTRA_SORT_KEYS[key]) return [EXTRA_SORT_KEYS[key].label, EXTRA_SORT_KEYS[key].fmt(r)];
        if (key === 'm5') return ['Mass (M<sub>☉</sub>)', num(r.m5) ? `${fmt(r.m5)} × 10⁵` : '–'];
        if (key === 'mini5') return ['M<sub>ini</sub> (M<sub>☉</sub>)', num(r.mini5) ? `${fmt(r.mini5)} × 10⁵` : '–'];
        if (key === 'feh') return ['[Fe/H]', num(r.feh) ? r.feh.toFixed(2) : '–'];
        if (key === 'rh_m') return ['r<sub>h</sub>', num(r.rh_m) ? `${fmt(r.rh_m)} pc` : '–'];
        if (key === 'rc') return ['r<sub>c</sub>', num(r.rc) ? `${fmt(r.rc)} pc` : '–'];
        if (key === 'rJ_mean') return ['r<sub>J</sub>', num(r.rJ_mean) ? `${fmt(r.rJ_mean)} pc` : '–'];
        if (key === 'T_Diss') return ['T<sub>diss</sub>', num(r.T_Diss) ? `${fmt(r.T_Diss)} Gyr` : '–'];
        if (key === 'age_gyr') return ['Age', num(r.age_gyr) ? `${fmt(r.age_gyr)} Gyr` : '–'];
        if (key === 'trh') return ['t<sub>rh</sub>', num(r.trh) ? `${fmt(r.trh)} Gyr` : '–'];
        if (key === 'rho_h') return ['ρ<sub>h</sub> (M<sub>☉</sub>/pc³)', fmtSci(r.rho_h)];
        if (VARS[key]) {
            const lbl = (G.SHORT && G.SHORT[key]) || VARS[key][0].split(' [')[0];
            const u = VARS[key][4];
            const unit = u === 'kpc' ? ' kpc' : u === 'pc' ? ' pc' : u === 'vel' ? ' km/s' : u === 'gyr' ? ' Gyr' : u === 'bh' ? '%' : '';
            return [lbl, num(r[key]) ? `${fmt(r[key])}${unit}` : '–'];
        }
        return ['r<sub>h</sub>', num(r.rh_m) ? `${fmt(r.rh_m)} pc` : '–'];
    }

    function getFilteredSorted(rows) {
        populateSortSelects();
        const q = ($('galSearch') ? $('galSearch').value : '').trim().toLowerCase();
        const k1 = $('galSort') ? $('galSort').value : 'm5';
        const k2 = $('galSort2') ? $('galSort2').value : '';
        const mode = $('galSortMode') ? $('galSortMode').value : 'blend';
        let list = (rows || selection()).slice();
        if (q) {
            list = list.filter(r =>
                r.Cluster.toLowerCase().includes(q) ||
                sesameName(r.Cluster).toLowerCase().includes(q)
            );
        }

        const m1 = scoreMapForKey(list, k1, sortDir1);
        const m2 = k2 ? scoreMapForKey(list, k2, sortDir2) : null;

        list.sort((a, b) => {
            const s1a = m1.has(a.Cluster) ? m1.get(a.Cluster) : -1;
            const s1b = m1.has(b.Cluster) ? m1.get(b.Cluster) : -1;
            if (m2) {
                const s2a = m2.has(a.Cluster) ? m2.get(a.Cluster) : -1;
                const s2b = m2.has(b.Cluster) ? m2.get(b.Cluster) : -1;
                if (mode === 'blend') {
                    // Clusters missing both go last; missing one uses neutral 0.25 penalty so complete data leads
                    const ca = (s1a < 0 && s2a < 0) ? -1 : ((s1a < 0 ? 0.25 : s1a) + (s2a < 0 ? 0.25 : s2a)) * 0.5;
                    const cb = (s1b < 0 && s2b < 0) ? -1 : ((s1b < 0 ? 0.25 : s1b) + (s2b < 0 ? 0.25 : s2b)) * 0.5;
                    if (Math.abs(cb - ca) > 1e-9) return cb - ca;
                } else {
                    if (Math.abs(s1b - s1a) > 1e-9) return s1b - s1a;
                    if (Math.abs(s2b - s2a) > 1e-9) return s2b - s2a;
                }
            } else if (Math.abs(s1b - s1a) > 1e-9) {
                return s1b - s1a;
            }
            return a.Cluster.localeCompare(b.Cluster);
        });
        return list;
    }

    function groupLabelFor(r, groupBy) {
        if (groupBy === 'progenitor' && G.classifyProgenitor) {
            const g = G.classifyProgenitor(r);
            return (G.PROGENITOR_META && G.PROGENITOR_META[g] && G.PROGENITOR_META[g].label) || g || 'Unclassified';
        }
        if (groupBy === 'zone') {
            if (!num(r.R_GC)) return 'Unknown radius';
            if (r.R_GC < 3.5) return 'Bulge / Inner (< 3.5 kpc)';
            if (r.R_GC < 10) return 'Disk / Inner Halo (3.5–10 kpc)';
            if (r.R_GC < 25) return 'Mid Halo (10–25 kpc)';
            return 'Outer Halo (> 25 kpc)';
        }
        if (groupBy === 'kick') {
            if (r.kick_group === 'main') return 'Kick-grid: Main';
            if (r.kick_group === 'extra') return 'Kick-grid: Extra';
            return 'Other MW clusters';
        }
        return '';
    }

    function renderGrid(rows) {
        const grid = $('galGrid'), countEl = $('galCount');
        if (!grid) return;
        currentList = getFilteredSorted(rows);
        const survey = $('galSurvey') ? $('galSurvey').value : 'CDS/P/DSS2/color';
        const k1 = $('galSort') ? $('galSort').value : 'm5';
        const k2 = $('galSort2') ? $('galSort2').value : '';
        const groupBy = $('galGroup') ? $('galGroup').value : 'none';

        // Pick 4 display stat keys: default [m5, feh, dsun, rh_m], swapping slot 4 (and 3 if combined)
        // when sorting by another metric so users immediately see why clusters are ranked where they are.
        const activeK1 = SORT_PRESETS[k1] ? SORT_PRESETS[k1].statKey : (k1 === 'name' ? null : k1);
        const activeK2 = k2 ? (SORT_PRESETS[k2] ? SORT_PRESETS[k2].statKey : (k2 === 'name' ? null : k2)) : null;
        const slotKeys = ['m5', 'feh', 'dsun', 'rh_m'];
        if (activeK1 && !slotKeys.includes(activeK1)) slotKeys[3] = activeK1;
        if (activeK2 && !slotKeys.includes(activeK2)) slotKeys[2] = activeK2;

        if (countEl) {
            const indexed = currentList.filter(r => getCoordInfo(r)?.thumb).length;
            const tag = survey === 'CDS/P/DSS2/color' && indexed ? ` · ${indexed} indexed locally` : '';
            const prefix = currentList.length === DATA.length
                ? `${currentList.length} clusters`
                : `${currentList.length} of ${DATA.length} clusters`;
            countEl.textContent = `${prefix}${tag} · click any cluster to inspect above`;
        }

        if (!currentList.length) {
            grid.innerHTML = '<p class="gce-muted" style="grid-column:1/-1;padding:1.25rem 0">No clusters match the current search or global filters.</p>';
            return;
        }

        const selName = activeCluster ? activeCluster.Cluster : (state.selected ? state.selected.Cluster : null);
        const cardHtml = r => {
            const isSel = selName === r.Cluster;
            const disp = r.Cluster.replace(/_/g, ' ');
            const url = thumbUrl(r, survey);
            const statsHtml = slotKeys.map(sk => {
                const [lbl, val] = formatSortStat(r, sk);
                const hi = (sk === activeK1 || sk === activeK2) ? ' class="is-active"' : '';
                return `<div${hi}><dt>${lbl}</dt><dd>${val}</dd></div>`;
            }).join('');
            return `<button type="button" class="gce-gal-card${isSel ? ' is-sel' : ''}" data-gal-cl="${r.Cluster}">` +
                `<div class="gce-gal-img-wrap">` +
                `<img src="${url}" alt="${disp}" loading="lazy" decoding="async">` +
                `<div class="gce-gal-fallback"><i class="fas fa-star" aria-hidden="true"></i><span>${disp}</span></div>` +
                `</div>` +
                `<div class="gce-gal-meta">` +
                `<div class="gce-gal-name">${disp}</div>` +
                `<dl class="gce-gal-stats">${statsHtml}</dl>` +
                `</div></button>`;
        };

        if (groupBy !== 'none') {
            const groups = new Map();
            for (const r of currentList) {
                const gl = groupLabelFor(r, groupBy);
                if (!groups.has(gl)) groups.set(gl, []);
                groups.get(gl).push(r);
            }
            const zoneOrder = ['Bulge / Inner (< 3.5 kpc)', 'Disk / Inner Halo (3.5–10 kpc)', 'Mid Halo (10–25 kpc)', 'Outer Halo (> 25 kpc)', 'Unknown radius'];
            const kickOrder = ['Kick-grid: Main', 'Kick-grid: Extra', 'Other MW clusters'];
            const entries = [...groups.entries()];
            if (groupBy === 'zone') entries.sort((a, b) => zoneOrder.indexOf(a[0]) - zoneOrder.indexOf(b[0]));
            else if (groupBy === 'kick') entries.sort((a, b) => kickOrder.indexOf(a[0]) - kickOrder.indexOf(b[0]));
            else entries.sort((a, b) => b[1].length - a[1].length);

            // Keep Prev/Next navigation consistent with displayed grouped order
            currentList = entries.flatMap(([, arr]) => arr);
            grid.innerHTML = entries.map(([gl, arr]) =>
                `<div class="gce-gal-group-head">${gl} <span>${arr.length}</span></div>` +
                arr.map(cardHtml).join('')
            ).join('');
        } else {
            grid.innerHTML = currentList.map(cardHtml).join('');
        }

        grid.querySelectorAll('.gce-gal-card img').forEach(img => {
            if (img.complete && img.naturalWidth > 0) img.classList.add('is-loaded');
            img.onload = () => img.classList.add('is-loaded');
            img.onerror = () => img.classList.add('is-error');
        });
        grid.querySelectorAll('.gce-gal-card').forEach(btn => {
            btn.onclick = () => {
                const r = DATA.find(x => x.Cluster === btn.dataset.galCl);
                if (r) selectCluster(r, { scrollToTop: true, syncGlobal: true });
            };
        });
    }

    function updateRadiiOverlay(r) {
        if (!aladinInst || !aladinOverlay || !window.A) return;
        try { aladinOverlay.removeAll(); } catch (_) {}
        const show = !$('galShowRadii') || $('galShowRadii').checked;
        if (!show || !lastCoords || !num(lastCoords[0]) || !num(lastCoords[1])) return;
        const [ra, dec] = lastCoords;
        const ang = angularRadiiDeg(r);
        try {
            if (ang.rj && ang.rj > 0.0005) {
                aladinOverlay.add(window.A.circle(ra, dec, ang.rj, { color: '#f59e0b', lineWidth: 1.5 }));
            }
            if (ang.rh && ang.rh > 0.0002) {
                aladinOverlay.add(window.A.circle(ra, dec, ang.rh, { color: '#38bdf8', lineWidth: 2.2 }));
            }
            if (ang.rc && ang.rc > 0.0001) {
                aladinOverlay.add(window.A.circle(ra, dec, ang.rc, { color: '#fb7185', lineWidth: 2.0 }));
            }
            if (aladinOverlay.show) aladinOverlay.show();
        } catch (_) {}
    }

    function setAladinStatus(text) {
        const el = $('galAladinStatus');
        if (el) el.textContent = text;
    }

    function applyAladinTarget(r, isInitial) {
        if (!aladinInst) return;
        const survey = $('galDossierSurvey') ? $('galDossierSurvey').value : 'P/DSS2/color';
        const fov = defaultFovDeg(r);
        const info = getCoordInfo(r);
        if (!isInitial) {
            try { aladinInst.setImageSurvey(survey); } catch (_) {}
        }

        if (info && num(info.ra) && num(info.dec)) {
            lastCoords = [info.ra, info.dec];
            try {
                aladinInst.gotoRaDec(info.ra, info.dec);
                aladinInst.setFoV(fov);
            } catch (_) {}
            setAladinStatus(`RA ${info.ra.toFixed(4)}° · Dec ${info.dec >= 0 ? '+' : ''}${info.dec.toFixed(4)}°`);
            updateRadiiOverlay(r);
            // Re-assert once after initial WebGL frame settles
            setTimeout(() => {
                if (activeCluster && activeCluster.Cluster === r.Cluster && aladinInst) {
                    try {
                        aladinInst.gotoRaDec(info.ra, info.dec);
                        aladinInst.setFoV(fov);
                    } catch (_) {}
                    updateRadiiOverlay(r);
                }
            }, 220);
            return;
        }

        // Fallback: live CDS Sesame resolution if missing from GC_COORDS
        const target = sesameName(r.Cluster);
        lastCoords = null;
        if (aladinOverlay) { try { aladinOverlay.removeAll(); } catch (_) {} }
        setAladinStatus(`Resolving ${target}…`);
        try {
            aladinInst.gotoObject(target, {
                success: (a, b) => {
                    let ra = null, dec = null;
                    if (Array.isArray(a) && a.length >= 2) { ra = +a[0]; dec = +a[1]; }
                    else if (typeof a === 'number' && typeof b === 'number') { ra = a; dec = b; }
                    else if (a && typeof a.ra === 'number') { ra = a.ra; dec = a.dec; }
                    else if (aladinInst.getRaDec) {
                        const cur = aladinInst.getRaDec();
                        if (Array.isArray(cur) && cur.length >= 2) { ra = +cur[0]; dec = +cur[1]; }
                    }
                    if (num(ra) && num(dec)) {
                        lastCoords = [ra, dec];
                        try { aladinInst.gotoRaDec(ra, dec); aladinInst.setFoV(fov); } catch (_) {}
                        setAladinStatus(`RA ${ra.toFixed(4)}° · Dec ${dec >= 0 ? '+' : ''}${dec.toFixed(4)}°`);
                        updateRadiiOverlay(r);
                    }
                },
                error: () => {
                    setAladinStatus(`Could not resolve "${target}"`);
                }
            });
        } catch (err) {
            setAladinStatus('Viewer error: ' + err.message);
        }
    }

    function renderDossierInfo(r) {
        const disp = r.Cluster.replace(/_/g, ' ');
        if ($('galDossierTitle')) $('galDossierTitle').textContent = disp;
        const ang = angularRadiiDeg(r);
        const am = deg => deg != null ? (deg * 60).toFixed(2) + '′' : '–';
        if ($('galRadiiLegend')) {
            $('galRadiiLegend').innerHTML =
                `<button type="button" class="gce-rad-pill" data-zoom-r="rc" style="color:#fb7185" title="Zoom to core radius">● r<sub>c</sub> ${am(ang.rc)}</button>` +
                `<button type="button" class="gce-rad-pill" data-zoom-r="rh" style="color:#38bdf8" title="Zoom to half-mass radius">● r<sub>h,m</sub> ${am(ang.rh)}</button>` +
                `<button type="button" class="gce-rad-pill" data-zoom-r="rj" style="color:#f59e0b" title="Zoom to Jacobi/tidal radius">● r<sub>J</sub> ${am(ang.rj)}</button>` +
                (ang.d ? `<span class="gce-muted" style="margin-left:4px">d<sub>☉</sub> = ${ang.d.toFixed(2)} kpc</span>` : '');
            $('galRadiiLegend').querySelectorAll('[data-zoom-r]').forEach(btn => {
                btn.onclick = () => {
                    if (!aladinInst) return;
                    const kind = btn.dataset.zoomR;
                    const mult = kind === 'rc' ? 4.5 : kind === 'rh' ? 6.5 : 2.4;
                    const rad = ang[kind];
                    if (rad && rad > 0) {
                        const targetFov = Math.max(0.02, Math.min(8, rad * mult));
                        if (lastCoords) { try { aladinInst.gotoRaDec(lastCoords[0], lastCoords[1]); } catch (_) {} }
                        try { aladinInst.setFoV(targetFov); } catch (_) {}
                        updateRadiiOverlay(r);
                    }
                };
            });
        }
        const bm = $('galBaumgardtBtn');
        if (bm) {
            if (r.url) { bm.href = r.url; bm.style.display = 'inline-flex'; }
            else bm.style.display = 'none';
        }
        const kingBtn = $('galKingBtn');
        if (kingBtn) {
            const p = new URLSearchParams();
            if (num(r.conc)) p.set('c', r.conc.toFixed(2));
            if (num(r.rc)) p.set('rc', r.rc.toFixed(2));
            if (num(r.rh_m)) p.set('rh', r.rh_m.toFixed(2));
            p.set('cluster', r.Cluster);
            kingBtn.href = '../tools/king66-viewer.html?' + p.toString();
        }
        const kickBtn = $('galKickBtn');
        if (kickBtn) {
            const p = new URLSearchParams();
            if (num(r.vesc)) p.set('vesc', r.vesc.toFixed(1));
            if (num(r.m5)) p.set('m5', r.m5.toFixed(3));
            p.set('cluster', r.Cluster);
            kickBtn.href = '../tools/kick-estimator.html?' + p.toString();
        }
        const dl = $('galDownloadBtn');
        if (dl) {
            const survey = $('galDossierSurvey') ? $('galDossierSurvey').value : 'P/DSS2/color';
            dl.href = hipsCutoutUrl(r, survey, 900, 600);
            dl.download = r.Cluster + '.jpg';
        }

        const body = $('galDossierBody');
        if (!body) return;
        const tags = getTags(r.Cluster), note = getNote(r.Cluster);
        let html = '';
        if (tags.length || note.trim()) {
            html += `<div class="gce-gal-note-banner">` +
                tags.map(t => `<span class="gce-tag-chip">${t.replace(/</g, '&lt;')}</span>`).join('') +
                (note.trim() ? `<p>${note.replace(/</g, '&lt;')}</p>` : '') +
                `</div>`;
        }
        const groups = ['Orbit', 'Mass & Evolution', 'Structure', 'Dynamics', 'Kinematics', 'Chemistry & BHs'];
        for (const grp of groups) {
            const gKeys = KEYS.filter(k => VARS[k] && VARS[k][2] === grp);
            html += `<div class="gce-prop-group">${grp}</div><table class="gce-prop-table">`;
            for (const k of gKeys) {
                const v = r[k];
                const allVals = DATA.map(x => x[k]).filter(num);
                const pct = num(v) ? Math.round(100 * allVals.filter(a => a <= v).length / allVals.length) : null;
                html += `<tr>
                    <td title="${VARS[k][3]}">${VARS[k][0]}</td>
                    <td class="val">${fmt(v)}</td>
                    <td class="pbar">${pct != null ? `<div class="gce-bar-track"><div class="gce-bar-fill" style="width:${pct}%"></div></div>` : ''}</td>
                    <td class="val gce-muted" style="width:28px">${pct != null ? pct + '%' : '–'}</td>
                </tr>`;
            }
            html += `</table>`;
        }
        body.innerHTML = html;

        const idx = currentList.findIndex(x => x.Cluster === r.Cluster);
        if ($('galPrevBtn')) $('galPrevBtn').disabled = idx <= 0;
        if ($('galNextBtn')) $('galNextBtn').disabled = idx < 0 || idx >= currentList.length - 1;
    }

    function applyIrBlend() {
        if (!aladinInst || !aladinReady) return;
        const sl = $('galIrBlend'); if (!sl) return;
        const alpha = (+sl.value) / 100;
        if ($('galIrBlendVal')) $('galIrBlendVal').textContent = Math.round(alpha * 100) + '%';
        try {
            let layer = aladinInst.getOverlayImageLayer ? aladinInst.getOverlayImageLayer() : null;
            if (alpha > 0.01) {
                if (!layer && aladinInst.setOverlayImageLayer) {
                    aladinInst.setOverlayImageLayer('P/2MASS/color');
                    layer = aladinInst.getOverlayImageLayer ? aladinInst.getOverlayImageLayer() : null;
                }
                if (layer && layer.setOpacity) layer.setOpacity(alpha);
                else if (aladinInst.setOverlayImageLayerOpacity) aladinInst.setOverlayImageLayerOpacity(alpha);
            } else if (layer && layer.setOpacity) {
                layer.setOpacity(0);
            }
        } catch (_) {}
    }

    function downloadAnnotatedCutout(r) {
        if (!r) return;
        const survey = $('galDossierSurvey') ? $('galDossierSurvey').value : 'P/DSS2/color';
        const fov = (aladinInst && aladinInst.getFov) ? (aladinInst.getFov()[0] || defaultFovDeg(r)) : defaultFovDeg(r);
        const url = hipsCutoutUrl(r, survey, 960, 640, fov);
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            try {
                const c = document.createElement('canvas'); c.width = 960; c.height = 640;
                const g = c.getContext('2d');
                g.drawImage(img, 0, 0, 960, 640);
                // Label bottom-left
                const lbl = `${r.Cluster.replace(/_/g, ' ')}  ·  ${survey.replace('P/', '')}`;
                g.font = '700 20px Inter, system-ui, sans-serif';
                const tw = g.measureText(lbl).width;
                g.fillStyle = 'rgba(4,7,17,0.72)'; g.fillRect(18, 588, tw + 24, 34);
                g.fillStyle = '#f8fafc'; g.textAlign = 'left'; g.fillText(lbl, 30, 612);
                // Angular scalebar bottom-right
                const fovArcmin = fov * 60;
                const targetBar = fovArcmin * 0.22;
                const nice = [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60].find(v => v >= targetBar) || 5;
                const barPx = Math.round((nice / fovArcmin) * 960);
                const bx = 942 - barPx, by = 608;
                g.fillStyle = 'rgba(4,7,17,0.72)'; g.fillRect(bx - 12, by - 26, barPx + 24, 38);
                g.strokeStyle = '#ffffff'; g.lineWidth = 3.5;
                g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + barPx, by); g.stroke();
                g.font = '600 15px "Fira Code", ui-monospace, monospace'; g.fillStyle = '#ffffff'; g.textAlign = 'center';
                g.fillText(`${nice}′`, bx + barPx / 2, by - 8);
                const a = document.createElement('a');
                a.href = c.toDataURL('image/png');
                a.download = `${r.Cluster}_cutout.png`;
                a.click();
            } catch (_) {
                window.open(url, '_blank', 'noopener,noreferrer');
            }
        };
        img.onerror = () => window.open(url, '_blank', 'noopener,noreferrer');
        img.src = url;
    }

    function mountAladinIfNeeded(r) {
        const div = $('galAladinDiv');
        if (!div) return;
        const info0 = getCoordInfo(r);
        if (aladinInst && aladinReady) {
            applyAladinTarget(r, false);
            applyIrBlend();
            return;
        }
        if (aladinPromise && !aladinReady) {
            const bg = div.querySelector('.gce-gal-pre-img');
            if (bg && info0 && info0.thumb) bg.src = 'images/gc_thumbs/' + info0.thumb;
            return;
        }
        const preThumb = (info0 && info0.thumb) ? `<img class="gce-gal-pre-img" src="images/gc_thumbs/${info0.thumb}" alt="">` : '';
        div.innerHTML = `<div class="bh-loading gce-gal-pre-wrap">${preThumb}<div class="bh-spinner" aria-hidden="true"></div><span>Loading Aladin Lite sky viewer…</span></div>`;
        ensureAladin()
            .then(A => {
                if (state.activeTab !== 'gallery') return;
                const cur = activeCluster || r;
                div.innerHTML = '';
                const survey = $('galDossierSurvey') ? $('galDossierSurvey').value : 'P/DSS2/color';
                const info = getCoordInfo(cur);
                const opts = {
                    survey,
                    fov: defaultFovDeg(cur),
                    showReticle: false,
                    showZoomControl: true,
                    showFullscreenControl: true,
                    showLayersControl: true,
                    showGotoControl: false,
                    showFrame: true,
                    showCooGridControl: true
                };
                if (info && num(info.ra) && num(info.dec)) {
                    opts.target = `${info.ra} ${info.dec}`;
                }
                aladinInst = A.aladin('#galAladinDiv', opts);
                if (!div.dataset.wheelBound && G.attachWheelZoom) {
                    div.dataset.wheelBound = '1';
                    G.attachWheelZoom(div, null, { passthrough: true });
                }
                aladinOverlay = A.graphicOverlay({ name: 'Cluster radii', color: '#38bdf8', lineWidth: 2 });
                aladinInst.addOverlay(aladinOverlay);
                aladinReady = true;
                applyAladinTarget(cur, true);
                applyIrBlend();
            })
            .catch(() => {
                const cur = activeCluster || r;
                const ci = getCoordInfo(cur);
                const fb = (ci && ci.thumb)
                    ? `<img class="gce-gal-pre-img is-clear" src="images/gc_thumbs/${ci.thumb}" alt="${cur.Cluster}"><span class="gce-gal-offline-tag">Offline preview (Aladin Lite requires internet)</span>`
                    : '<span>Could not load Aladin Lite viewer. Check your internet connection.</span>';
                div.innerHTML = `<div class="bh-loading gce-gal-pre-wrap">${fb}</div>`;
            });
    }

    function setDossierVisible(show) {
        const wrap = $('galDossierWrap');
        if (!wrap) return;
        const wasHidden = wrap.style.display === 'none';
        wrap.style.display = show ? '' : 'none';
        if (show && wasHidden && aladinReady) {
            setTimeout(() => { window.dispatchEvent(new Event('resize')); }, 30);
        }
    }

    function closeDossier() {
        dossierOpen = false;
        setDossierVisible(false);
    }

    function selectCluster(r, opts) {
        opts = opts || {};
        if (!r) return;
        activeCluster = r;
        dossierOpen = true;
        setDossierVisible(true);
        if (opts.syncGlobal) {
            state.selected = r;
            G.showDetail();
            if (G.updateContextStrip) G.updateContextStrip(selection());
        }
        renderDossierInfo(r);
        document.querySelectorAll('#galGrid .gce-gal-card').forEach(b => {
            b.classList.toggle('is-sel', b.dataset.galCl === r.Cluster);
        });
        mountAladinIfNeeded(r);
        if (opts.scrollToTop) {
            const top = $('galDossierWrap');
            if (top) {
                top.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        }
    }

    function drawGallery(rows) {
        renderGrid(rows);
        if (!dossierOpen) {
            setDossierVisible(false);
            return;
        }
        const target = state.selected || activeCluster;
        if (!target) {
            closeDossier();
            return;
        }
        const changed = !activeCluster || activeCluster.Cluster !== target.Cluster;
        activeCluster = target;
        setDossierVisible(true);
        renderDossierInfo(target);
        if (changed || !aladinReady) {
            mountAladinIfNeeded(target);
        }
    }

    function bindGallery() {
        populateSortSelects();
        if ($('galSearch')) $('galSearch').oninput = () => renderGrid(selection());
        if ($('galSort')) $('galSort').onchange = () => {
            const k = $('galSort').value;
            sortDir1 = ASC_DEFAULT_KEYS.has(k) ? 1 : -1;
            syncSortDirUI();
            maybeLoadBHForSort(k);
            renderGrid(selection());
        };
        if ($('galSortDir')) $('galSortDir').onclick = () => {
            sortDir1 = -sortDir1;
            syncSortDirUI();
            renderGrid(selection());
        };
        if ($('galSort2')) $('galSort2').onchange = () => {
            const k = $('galSort2').value;
            if (k) sortDir2 = ASC_DEFAULT_KEYS.has(k) ? 1 : -1;
            syncSortDirUI();
            maybeLoadBHForSort(k);
            renderGrid(selection());
        };
        if ($('galSortDir2')) $('galSortDir2').onclick = () => {
            sortDir2 = -sortDir2;
            syncSortDirUI();
            renderGrid(selection());
        };
        if ($('galSortMode')) $('galSortMode').onchange = () => renderGrid(selection());
        if ($('galGroup')) $('galGroup').onchange = () => renderGrid(selection());
        if ($('galSurvey')) $('galSurvey').onchange = () => renderGrid(selection());
        if ($('galCloseBtn')) $('galCloseBtn').onclick = closeDossier;
        if ($('galPrevBtn')) {
            $('galPrevBtn').onclick = () => {
                if (!activeCluster) return;
                const idx = currentList.findIndex(x => x.Cluster === activeCluster.Cluster);
                if (idx > 0) selectCluster(currentList[idx - 1], { syncGlobal: true });
            };
        }
        if ($('galNextBtn')) {
            $('galNextBtn').onclick = () => {
                if (!activeCluster) return;
                const idx = currentList.findIndex(x => x.Cluster === activeCluster.Cluster);
                if (idx >= 0 && idx < currentList.length - 1) selectCluster(currentList[idx + 1], { syncGlobal: true });
            };
        }
        if ($('galDossierSurvey')) {
            $('galDossierSurvey').onchange = () => {
                const s = $('galDossierSurvey').value;
                if (aladinInst) { try { aladinInst.setImageSurvey(s); } catch (_) {} }
                if (activeCluster && $('galDownloadBtn')) {
                    $('galDownloadBtn').href = hipsCutoutUrl(activeCluster, s, 900, 600);
                }
            };
        }
        if ($('galShowRadii')) {
            $('galShowRadii').onchange = () => { if (activeCluster) updateRadiiOverlay(activeCluster); };
        }
        if ($('galRecenterBtn')) {
            $('galRecenterBtn').onclick = () => { if (activeCluster && aladinInst) applyAladinTarget(activeCluster, false); };
        }
        if ($('galIrBlend')) $('galIrBlend').oninput = applyIrBlend;
        if ($('galDownloadBtn')) {
            $('galDownloadBtn').onclick = e => {
                e.preventDefault();
                downloadAnnotatedCutout(activeCluster);
            };
        }
        if ($('galOrbitBtn')) $('galOrbitBtn').onclick = () => G.switchTab('orbits');
        if ($('galExploreBtn')) $('galExploreBtn').onclick = () => G.switchTab('explore');
        if ($('galCompareBtn')) {
            $('galCompareBtn').onclick = () => {
                if (activeCluster) { toggleCompare(activeCluster); G.switchTab('compare'); }
            };
        }
    }

    G.drawGallery = drawGallery;
    G.openGalleryDossier = r => selectCluster(r, { scrollToTop: true, syncGlobal: true });
    G.bindGallery = bindGallery;
})(window.GCE);
