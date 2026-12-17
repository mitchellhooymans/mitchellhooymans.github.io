/* Globular Cluster Lab — Router, Landing Hub, Shareable Snapshots, CSV Overlay, Notes & Lazy Loaders */
(function (G) {
    'use strict';
    if (!G || !G.ready) return;
    const {
        shell, DATA, state, VARS, KEYS, PRESETS, FILTERS,
        $, normCluster, isDark, selection, hideTip,
        ensureBHScripts, ensurePlotly, updateAssumedAge,
        allTags, exportNotesJSON, importNotesJSON,
        setOverlay, clearOverlay, downloadOverlayTemplate
    } = G;

    const TAB_ORDER = ['explore', 'orbits', 'dist', 'corr', 'bh', 'gallery', 'progenitors', 'tidal', 'compare', 'sky', 'mw3d', 'pca'];
    const VALID_TABS = new Set(['home', ...TAB_ORDER]);
    const TAB_TITLES = {
        home: 'Globular Cluster Lab | Science Lab',
        explore: 'Explore — Globular Cluster Lab',
        orbits: 'Orbits — Globular Cluster Lab',
        dist: 'Distributions — Globular Cluster Lab',
        corr: 'Correlations — Globular Cluster Lab',
        bh: 'BH Diagnostics — Globular Cluster Lab',
        gallery: 'Cluster Gallery & Dossier — Globular Cluster Lab',
        progenitors: 'Age–Metallicity & Progenitors — Globular Cluster Lab',
        tidal: 'Tidal & Dissolution Lab — Globular Cluster Lab',
        compare: 'Comparison Studio — Globular Cluster Lab',
        sky: 'All-Sky Galactic Map — Globular Cluster Lab',
        mw3d: '3D Milky Way Viewer — Globular Cluster Lab',
        pca: 'PCA & Clustering Sandbox — Globular Cluster Lab'
    };

    const heroEl = document.querySelector('.dash-hero');
    const topbarEl = $('topbarShell');
    let bhMounted = false;
    let bhMounting = false;
    let bhLoadRequested = false;

    function parseHash() {
        const raw = (window.location.hash || '').replace(/^#/, '').trim();
        const qIdx = raw.indexOf('?');
        const tabRaw = (qIdx >= 0 ? raw.slice(0, qIdx) : raw).toLowerCase();
        const params = new URLSearchParams(qIdx >= 0 ? raw.slice(qIdx + 1) : '');
        return { tab: VALID_TABS.has(tabRaw) ? tabRaw : 'home', params };
    }

    const PREFS_KEY = 'gce_lab_prefs_v1';
    function loadPrefs() {
        try { return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {}; } catch (_) { return {}; }
    }
    function savePrefs() {
        try {
            localStorage.setItem(PREFS_KEY, JSON.stringify({
                orbPot: $('orbPot') ? $('orbPot').value : 'irrgang1',
                assumedAge: state.assumedAge
            }));
        } catch (_) {}
    }
    function syncBHTheme() {
        const el = $('gc-plot');
        if (!el || !bhMounted || typeof window.Plotly === 'undefined') return;
        const dark = isDark();
        const tickCol = dark ? '#cbd5e1' : '#334155';
        const titleCol = dark ? '#e2e8f0' : '#0f172a';
        const gridCol = dark ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.10)';
        const lineCol = dark ? 'rgba(148,163,184,0.28)' : 'rgba(15,23,42,0.24)';
        const upd = {
            paper_bgcolor: 'rgba(0,0,0,0)',
            plot_bgcolor: dark ? 'rgba(2,6,23,0.45)' : 'rgba(241,245,249,0.75)',
            'font.color': titleCol
        };
        const layout = el._fullLayout || el.layout || {};
        Object.keys(layout).forEach(k => {
            if (/^[xy]axis\d*$/.test(k)) {
                upd[k + '.tickfont.color'] = tickCol;
                upd[k + '.title.font.color'] = titleCol;
                upd[k + '.gridcolor'] = gridCol;
                upd[k + '.linecolor'] = lineCol;
            }
        });
        if (Array.isArray(layout.annotations)) {
            layout.annotations.forEach((_, idx) => {
                upd[`annotations[${idx}].font.color`] = tickCol;
            });
        }
        try { window.Plotly.relayout(el, upd); } catch (_) {}
    }

    function applySnapshotParams(params) {
        if (!params || !Array.from(params.keys()).length) return;
        const pop = params.get('pop');
        if (pop && $('popSelect')) $('popSelect').value = pop;
        const age = params.get('age');
        if (age && isFinite(+age) && $('ageSlider')) {
            $('ageSlider').value = age;
            updateAssumedAge(+age);
        }
        const pot = params.get('pot');
        if (pot && $('orbPot')) $('orbPot').value = pot;
        const oc = params.get('oc');
        if (oc != null && $('orbColor')) $('orbColor').value = oc;
        const dv = params.get('dv');
        if (dv && $('distVar') && VARS[dv]) $('distVar').value = dv;
        const ds = params.get('ds');
        if (ds && $('distSplit')) $('distSplit').value = ds;
        const fx = params.get('fx'), fy = params.get('fy');
        if ((fx || fy) && G.applyCustomAxis && $('fxApply')) {
            if (fx && $('fxInputX')) $('fxInputX').value = fx;
            if (fy && $('fxInputY')) $('fxInputY').value = fy;
            $('fxApply').click();
        }
        const x = params.get('x'), y = params.get('y');
        if (!fx && !fy && x && y && VARS[x] && VARS[y]) {
            const c = params.has('c') ? params.get('c') : $('c').value;
            const lx = params.has('lx') ? params.get('lx') === '1' : null;
            const ly = params.has('ly') ? params.get('ly') === '1' : null;
            G.setAxes(x, y, c, lx, ly);
        }
        const sel = params.get('sel');
        if (sel) {
            const r = DATA.find(d => d.Cluster === sel || normCluster(d.Cluster) === normCluster(sel));
            if (r) state.selected = r;
        }
        const cmp = params.get('cmp');
        if (cmp) {
            state.compared = cmp.split(',')
                .map(s => DATA.find(d => d.Cluster === s.trim() || normCluster(d.Cluster) === normCluster(s.trim())))
                .filter(Boolean)
                .slice(0, 6);
        }
        G.showDetail();
    }

    function buildSnapshotUrl() {
        const base = window.location.href.split('#')[0];
        if (state.activeTab === 'home') return base;
        const p = new URLSearchParams();
        if (state.selected) p.set('sel', state.selected.Cluster);
        if (state.compared.length) p.set('cmp', state.compared.map(c => c.Cluster).join(','));
        if ($('popSelect') && $('popSelect').value !== 'all') p.set('pop', $('popSelect').value);
        if (state.assumedAge !== 12) p.set('age', String(state.assumedAge));
        if (state.activeTab === 'explore') {
            if (state.customAxes._fx) p.set('fx', state.customAxes._fx);
            else p.set('x', $('x').value);
            if (state.customAxes._fy) p.set('fy', state.customAxes._fy);
            else p.set('y', $('y').value);
            p.set('c', $('c').value);
            p.set('lx', $('logx').checked ? '1' : '0'); p.set('ly', $('logy').checked ? '1' : '0');
        } else if (state.activeTab === 'orbits') {
            p.set('pot', $('orbPot').value); p.set('oc', $('orbColor').value);
        } else if (state.activeTab === 'dist') {
            p.set('dv', $('distVar').value); p.set('ds', $('distSplit').value);
        }
        const qs = p.toString();
        return base + '#' + state.activeTab + (qs ? '?' + qs : '');
    }

    function needsBHData() {
        if (state.activeTab === 'corr' || state.activeTab === 'bh' || state.activeTab === 'compare') return true;
        const ids = ['x', 'y', 'c', 'orbColor', 'distVar', 'corrFocus', 'skyColor', 'mw3dColor'];
        return ids.some(id => {
            const el = $(id);
            return el && (el.value === 'bhl' || el.value === 'bhc');
        });
    }

    function syncBHData() {
        if (state.bhScoresMerged || bhLoadRequested || !needsBHData()) return;
        bhLoadRequested = true;
        ensureBHScripts()
            .then(() => { G.showDetail(); drawAll(); })
            .catch(() => { bhLoadRequested = false; });
    }

    function mountBH() {
        const plotEl = $('gc-plot');
        if (bhMounted && window.BHDiagnostics) {
            requestAnimationFrame(() => window.BHDiagnostics.resize());
            return;
        }
        if (bhMounting) return;
        bhMounting = true;
        if (plotEl) {
            plotEl.innerHTML =
                '<div class="bh-loading">' +
                '<div class="bh-spinner" aria-hidden="true"></div>' +
                '<span>Loading Plotly &amp; BH diagnostic datasets…</span>' +
                '</div>';
        }
        Promise.all([ensureBHScripts(), ensurePlotly()])
            .then(() => {
                bhMounting = false;
                if (!window.BHDiagnostics || typeof window.Plotly === 'undefined') {
                    if (plotEl) plotEl.innerHTML = '<div class="bh-loading"><span>BH diagnostics or Plotly failed to load.</span></div>';
                    return;
                }
                if (state.activeTab !== 'bh') return;
                if (plotEl) plotEl.innerHTML = '';
                requestAnimationFrame(() => {
                    window.BHDiagnostics.init({
                        onSelect: (name) => {
                            const r = DATA.find(x => normCluster(x.Cluster) === normCluster(name));
                            if (r && (!state.selected || state.selected.Cluster !== r.Cluster)) {
                                state.selected = r;
                                G.showDetail();
                                G.updateContextStrip(selection());
                                updateHubStatus(selection());
                            }
                        }
                    });
                    bhMounted = true;
                    syncBHTheme();
                    if (state.selected) window.BHDiagnostics.setSearch(state.selected.Cluster);
                    G.showDetail();
                    G.updateContextStrip(selection());
                });
            })
            .catch(() => {
                bhMounting = false;
                if (plotEl) {
                    plotEl.innerHTML =
                        '<div class="bh-loading">' +
                        '<span>Could not load Plotly or BH diagnostic scripts. Check your connection and try again.</span>' +
                        '<button type="button" class="gce-btn gce-btn-sm" id="bhRetryBtn">Retry</button>' +
                        '</div>';
                    const retry = $('bhRetryBtn');
                    if (retry) retry.onclick = () => mountBH();
                }
            });
    }

    function updateHubStatus(rows) {
        const totalEl = $('hubTotalCount');
        if (totalEl) totalEl.textContent = String(DATA.length);
        const shownEl = $('hubShownText');
        if (shownEl) {
            shownEl.innerHTML = rows.length === DATA.length
                ? `<b>${rows.length}</b> clusters active`
                : `<b>${rows.length}</b> / ${DATA.length} filtered`;
        }
        const pill = $('hubActivePill');
        const nameEl = $('hubActiveName');
        if (pill && nameEl) {
            if (state.selected) {
                nameEl.textContent = state.selected.Cluster;
                pill.classList.add('visible');
            } else {
                pill.classList.remove('visible');
            }
        }
    }

    function refreshTagFilter() {
        const sel = $('tagSelect'); if (!sel) return;
        const prev = sel.value;
        sel.innerHTML =
            '<option value="all">Any tag</option>' +
            '<option value="__note__">Has note</option>' +
            '<option value="__tagged__">Has any tag</option>' +
            allTags().map(t => `<option value="${t.replace(/"/g, '&quot;')}">${t.replace(/</g, '&lt;')}</option>`).join('');
        if (Array.from(sel.options).some(o => o.value === prev)) sel.value = prev;
    }

    function updateOverlayUI() {
        const pill = $('ovPill'), txt = $('ovPillText'), conn = $('ovConnectWrap');
        if (!pill || !txt) return;
        if (state.overlay) {
            txt.textContent = `${state.overlay.name} (${state.overlay.rows.length})`;
            pill.classList.add('visible');
            if (conn) conn.style.display = 'inline-flex';
        } else {
            pill.classList.remove('visible');
            if (conn) conn.style.display = 'none';
        }
    }

    function switchTab(tab, opts) {
        opts = opts || {};
        if (!VALID_TABS.has(tab)) tab = 'home';
        const prev = state.activeTab;
        state.activeTab = tab;
        state.hovered = null;
        hideTip();

        const isHome = tab === 'home';
        if (heroEl) heroEl.classList.toggle('is-subapp', !isHome);
        if (topbarEl) topbarEl.classList.toggle('is-hidden', isHome);
        document.title = TAB_TITLES[tab] || TAB_TITLES.home;

        document.querySelectorAll('.gce-tab-btn').forEach(b => {
            const active = b.dataset.tab === tab;
            b.classList.toggle('active', active);
            b.setAttribute('aria-selected', active ? 'true' : 'false');
            if (active && b.scrollIntoView) b.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
        });
        if ($('mobileTabSelect') && !isHome) $('mobileTabSelect').value = tab;
        document.querySelectorAll('.gce-view').forEach(v => v.classList.toggle('active', v.id === 'view-' + tab));

        if (!opts.fromHash) {
            const targetUrl = isHome ? (window.location.pathname + window.location.search) : ('#' + tab);
            const currentHash = (window.location.hash || '').split('?')[0];
            if ((isHome && currentHash) || (!isHome && currentHash !== '#' + tab)) {
                try {
                    if (opts.replace) window.history.replaceState(null, '', targetUrl);
                    else window.history.pushState(null, '', targetUrl);
                } catch (_) {
                    if (!isHome) window.location.hash = tab;
                }
            }
        }

        if (tab !== 'orbits' && G.isOrbitAnimating && G.isOrbitAnimating()) {
            G.toggleOrbitAnim(false);
        }
        if (tab !== 'mw3d' && G.stopMW3DSpin) {
            G.stopMW3DSpin();
        }

        if (tab === 'bh') mountBH();
        else if (tab === 'corr' || tab === 'compare') syncBHData();

        drawAll();

        if (prev === 'home' && !isHome && window.scrollY > 120) {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    }

    function drawAll() {
        const rows = selection();
        const cntEl = $('selCount');
        if (cntEl) cntEl.textContent = rows.length;
        updateHubStatus(rows);
        if (state.activeTab === 'home') return;
        G.updateContextStrip(rows);
        switch (state.activeTab) {
            case 'explore': G.drawMain(rows); break;
            case 'orbits': G.drawOrbits(); break;
            case 'dist': G.drawDistStudio(rows); G.drawSmallMultiples(rows); break;
            case 'corr': G.drawCorrMatrix(rows); G.drawTopCorrelations(rows); G.drawDataTable(rows); break;
            case 'progenitors': if (G.drawProgenitors) G.drawProgenitors(rows); break;
            case 'tidal': if (G.drawTidal) G.drawTidal(rows); break;
            case 'compare': if (G.drawCompare) G.drawCompare(); break;
            case 'sky': if (G.drawSky) G.drawSky(rows); break;
            case 'mw3d': if (G.drawMW3D) G.drawMW3D(rows); break;
            case 'pca': if (G.drawPCA) G.drawPCA(rows); break;
            case 'gallery': if (G.drawGallery) G.drawGallery(rows); break;
        }
    }

    G.drawAll = drawAll;
    G.switchTab = switchTab;
    G.syncBHData = syncBHData;
    G.refreshTagFilter = refreshTagFilter;

    // Populate shared controls
    for (const k of KEYS) {
        for (const id of ['x', 'y', 'c', 'orbColor', 'distVar', 'corrFocus', 'skyColor', 'mw3dColor']) {
            const el = $(id);
            if (el) el.add(new Option(VARS[k][0], k));
        }
    }
    $('c').add(new Option('None', ''), 0);
    $('orbColor').add(new Option('Uniform', ''), 0);
    if ($('skyColor')) $('skyColor').add(new Option('Uniform', ''), 0);
    if ($('mw3dColor')) $('mw3dColor').add(new Option('Uniform', ''), 0);
    $('corrFocus').add(new Option('All pairs', 'ALL'), 0);
    $('orbColor').value = 'feh';
    if ($('skyColor')) $('skyColor').value = 'feh';
    if ($('mw3dColor')) $('mw3dColor').value = 'feh';
    $('distVar').value = 'feh';
    $('corrFocus').value = 'ALL';

    FILTERS.forEach(([k, label]) => {
        const s = document.createElement('span');
        s.className = 'gce-f-item';
        s.innerHTML = `<span>${label}</span><input type="number" step="any" id="${k}_lo" placeholder="min"><span>–</span><input type="number" step="any" id="${k}_hi" placeholder="max">`;
        $('filters').append(s);
    });
    DATA.forEach(r => $('names').append(new Option(r.Cluster)));
    refreshTagFilter();

    // Bind hub cards & topbar navigation
    document.querySelectorAll('[data-open-tab]').forEach(el => {
        el.addEventListener('click', e => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button === 1) return;
            e.preventDefault();
            switchTab(el.dataset.openTab);
        });
    });
    document.querySelectorAll('.gce-tab-btn').forEach(b => b.onclick = () => switchTab(b.dataset.tab));
    if ($('mobileTabSelect')) $('mobileTabSelect').onchange = () => switchTab($('mobileTabSelect').value);
    if ($('ctxCmpPill')) $('ctxCmpPill').onclick = () => switchTab('compare');
    if ($('hubBackBtn')) {
        $('hubBackBtn').addEventListener('click', e => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button === 1) return;
            e.preventDefault();
            switchTab('home');
        });
    }

    $('filterToggle').onclick = () => {
        $('filterDrawer').classList.toggle('open');
        $('filterToggle').classList.toggle('active');
    };

    // Share snapshot URL
    if ($('shareBtn')) {
        $('shareBtn').onclick = () => {
            const url = buildSnapshotUrl();
            const btn = $('shareBtn');
            const orig = btn.innerHTML;
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(url).then(() => {
                    btn.innerHTML = '<i class="fas fa-check" aria-hidden="true"></i> Copied';
                    setTimeout(() => { btn.innerHTML = orig; }, 1600);
                }).catch(() => { window.prompt('Copy snapshot URL:', url); });
            } else {
                window.prompt('Copy snapshot URL:', url);
            }
        };
    }

    const clearSelection = () => {
        state.selected = null;
        state.compared = [];
        state.hovered = null;
        if ($('find')) $('find').value = '';
        if (window.BHDiagnostics) window.BHDiagnostics.setSearch('');
        G.showDetail();
        drawAll();
    };
    if ($('ctxClearSel')) $('ctxClearSel').onclick = clearSelection;
    if ($('hubClearSel')) $('hubClearSel').onclick = clearSelection;

    $('ctxClearFilters').onclick = () => {
        document.querySelectorAll('#filters input').forEach(e => e.value = '');
        $('popSelect').value = 'all';
        if ($('tagSelect')) $('tagSelect').value = 'all';
        state.brush = null;
        G.clearZoom();
        drawAll();
    };
    $('popSelect').onchange = () => { G.clearZoom(); drawAll(); };
    if ($('tagSelect')) $('tagSelect').onchange = () => { G.clearZoom(); drawAll(); };
    document.querySelectorAll('#filters input, #gx, #gy').forEach(e => e.oninput = () => { G.clearZoom(); drawAll(); });

    // Notes export / import
    if ($('notesExportBtn')) $('notesExportBtn').onclick = () => exportNotesJSON();
    if ($('notesImportBtn') && $('notesImportFile')) {
        $('notesImportBtn').onclick = () => $('notesImportFile').click();
        $('notesImportFile').onchange = e => {
            const f = e.target.files && e.target.files[0]; if (!f) return;
            const reader = new FileReader();
            reader.onload = () => {
                try {
                    importNotesJSON(reader.result);
                    refreshTagFilter(); G.showDetail(); drawAll();
                } catch (err) {
                    if ($('err')) $('err').textContent = 'Notes import failed: ' + err.message;
                }
                $('notesImportFile').value = '';
            };
            reader.readAsText(f);
        };
    }

    // CSV Overlay upload / drag-and-drop / clear
    const loadOverlayFile = f => {
        if (!f) return;
        const reader = new FileReader();
        reader.onload = () => {
            try {
                if ($('err')) $('err').textContent = '';
                setOverlay(f.name, reader.result);
                updateOverlayUI();
                drawAll();
            } catch (err) {
                if ($('err')) $('err').textContent = 'CSV overlay: ' + err.message;
            }
        };
        reader.readAsText(f);
    };
    if ($('ovUploadBtn') && $('ovFileInput')) {
        $('ovUploadBtn').onclick = () => $('ovFileInput').click();
        $('ovFileInput').onchange = e => { loadOverlayFile(e.target.files && e.target.files[0]); $('ovFileInput').value = ''; };
    }
    if ($('ovTemplateBtn')) $('ovTemplateBtn').onclick = () => downloadOverlayTemplate();
    if ($('ovConnect')) {
        $('ovConnect').onchange = () => { if (state.overlay) { state.overlay.connect = $('ovConnect').checked; drawAll(); } };
    }
    if ($('ovClearBtn')) {
        $('ovClearBtn').onclick = () => { clearOverlay(); updateOverlayUI(); drawAll(); };
    }
    shell.addEventListener('dragover', e => { if (e.dataTransfer && e.dataTransfer.types.includes('Files')) e.preventDefault(); });
    shell.addEventListener('drop', e => {
        const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (f && /\.csv$/i.test(f.name)) { e.preventDefault(); loadOverlayFile(f); }
    });

    const handleGlobalSearch = () => {
        const q = $('find').value.trim();
        const r = DATA.find(x => x.Cluster.toLowerCase() === q.toLowerCase() || normCluster(x.Cluster) === normCluster(q));
        if (r) { state.selected = r; G.showDetail(); drawAll(); }
        if (window.BHDiagnostics) window.BHDiagnostics.setSearch(q);
    };
    $('find').onchange = handleGlobalSearch;
    $('find').oninput = () => {
        const q = $('find').value.trim();
        if (state.activeTab === 'bh' && window.BHDiagnostics) window.BHDiagnostics.setSearch(q);
        const r = DATA.find(x => x.Cluster.toLowerCase() === q.toLowerCase() || normCluster(x.Cluster) === normCluster(q));
        if (r) { state.selected = r; G.showDetail(); drawAll(); }
    };

    $('reset').onclick = () => {
        document.querySelectorAll('#filters input, #find, #gx, #gy, #tblFilter').forEach(e => e.value = '');
        $('popSelect').value = 'all';
        if ($('tagSelect')) $('tagSelect').value = 'all';
        $('presetSel').value = '0';
        state.brush = null;
        state.compared = [];
        state.selected = null;
        G.clearZoom();
        if (G.clearElzZoom) G.clearElzZoom();
        G.showDetail();
        G.setAxes('R_mean', 'rh_m', 'feh', true, true, PRESETS[0][6]);
    };
    $('csv').onclick = () => {
        const cols = ['Cluster', ...KEYS, 'feh_source'];
        const text = [cols.join(','), ...selection().map(r => cols.map(k => r[k] ?? '').join(','))].join('\n');
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = 'gc_selection.csv'; a.click();
    };

    // Bind individual view modules
    G.bindExplore();
    G.bindOrbits();
    G.bindDist();
    G.bindCorr();
    if (G.bindProgenitors) G.bindProgenitors();
    if (G.bindTidal) G.bindTidal();
    if (G.bindCompare) G.bindCompare();
    if (G.bindSky) G.bindSky();
    if (G.bindMW3D) G.bindMW3D();
    if (G.bindPCA) G.bindPCA();
    if (G.bindGallery) G.bindGallery();

    // Keyboard shortcuts
    document.addEventListener('keydown', e => {
        const tag = (e.target && e.target.tagName) || '';
        const inInput = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
        if (e.key === 'Escape') {
            if (G.hasZoom && G.hasZoom() && state.activeTab === 'explore') {
                G.clearZoom(); G.drawMain(selection());
            } else if ($('filterDrawer').classList.contains('open')) {
                $('filterDrawer').classList.remove('open');
                $('filterToggle').classList.remove('active');
            } else if (inInput) {
                e.target.blur();
            } else if (state.selected || state.compared.length) {
                clearSelection();
            }
        } else if (!inInput && e.key === '/') {
            e.preventDefault();
            if (state.activeTab === 'home') switchTab('explore');
            $('find').focus(); $('find').select();
        } else if (!inInput && !e.ctrlKey && !e.metaKey && !e.altKey && e.key >= '1' && e.key <= '5') {
            switchTab(TAB_ORDER[+e.key - 1]);
        }
    });

    const onHash = () => {
        const { tab, params } = parseHash();
        applySnapshotParams(params);
        switchTab(tab, { fromHash: true });
    };
    window.addEventListener('hashchange', onHash);
    window.addEventListener('popstate', onHash);
    window.addEventListener('resize', () => {
        drawAll();
        if (state.activeTab === 'bh' && bhMounted && window.BHDiagnostics) window.BHDiagnostics.resize();
        if (state.activeTab === 'mw3d' && G.resizeMW3D) G.resizeMW3D();
    });
    document.addEventListener('lab-auth:granted', () => { G.showDetail(); drawAll(); });

    // Initial state (always match site's dark cosmic theme; restore saved prefs)
    shell.setAttribute('data-plot-theme', 'dark');
    const prefs = loadPrefs();
    if (prefs.orbPot && $('orbPot')) $('orbPot').value = prefs.orbPot;
    if (prefs.assumedAge && isFinite(+prefs.assumedAge) && $('ageSlider')) {
        $('ageSlider').value = prefs.assumedAge;
        updateAssumedAge(+prefs.assumedAge);
    }
    if ($('orbPot')) $('orbPot').addEventListener('change', savePrefs);
    if ($('ageSlider')) $('ageSlider').addEventListener('change', savePrefs);

    G.showDetail();
    G.setAxes('R_mean', 'rh_m', 'feh', true, true, PRESETS[0][6]);
    onHash();
})(window.GCE);
