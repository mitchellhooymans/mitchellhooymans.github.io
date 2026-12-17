/* GLASS Lab - Hash router, shared context strip, copy snippet & CSV drag-drop */
(function (G) {
    'use strict';
    if (!G || !G.ready) return;
    const {
        shell, GALS, state, UVJ_LABELS, UVJ_COLORS,
        $, getGalFlux, getActiveAgnFlux, getActiveAgnLabel,
        createComposite, calcColours, classifyUVJ, buildPythonSnippet, parseCsvOverlay
    } = G;

    const TABS = ['mixer', 'torus', 'colors', 'atlas'];

    function updateContextStrip() {
        const gal = GALS[state.galIdx];
        if ($('ctxGal')) $('ctxGal').textContent = gal ? gal.name : '–';
        if ($('ctxAgn')) $('ctxAgn').textContent = getActiveAgnLabel();
        if ($('ctxAlpha')) $('ctxAlpha').textContent = state.alpha.toFixed(2);
        if ($('ctxZ')) $('ctxZ').textContent = state.z.toFixed(2);
        if ($('ctxUvj') && gal) {
            const c = calcColours(createComposite(getGalFlux(state.galIdx), getActiveAgnFlux(), state.alpha, state.norm).comp, state.z);
            const cls = classifyUVJ(c.vj, c.uv);
            $('ctxUvj').textContent = UVJ_LABELS[cls];
            $('ctxUvj').style.color = UVJ_COLORS[cls];
        }
    }

    function drawAll() {
        updateContextStrip();
        switch (state.activeTab) {
            case 'mixer': if (G.drawMixer) G.drawMixer(); break;
            case 'torus': if (G.drawTorus) G.drawTorus(); break;
            case 'colors': if (G.drawColors) G.drawColors(); break;
            case 'atlas': if (G.drawAtlas) G.drawAtlas(); break;
        }
    }

    function switchTab(tab, pushHash = true) {
        const next = (tab === 'home' || TABS.includes(tab)) ? tab : 'home';
        state.activeTab = next;
        const isHome = next === 'home';
        shell.classList.toggle('is-home', isHome);
        document.querySelectorAll('.gl-view').forEach(v => v.classList.toggle('active', v.id === 'view-' + next));
        document.querySelectorAll('.gl-tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === next));
        if ($('glMobileTab') && !isHome) $('glMobileTab').value = next;
        if (pushHash) {
            const h = isHome ? '#home' : '#' + next;
            if (location.hash !== h) history.replaceState(null, '', h);
        }
        drawAll();
    }

    function copyPython(btn) {
        const code = buildPythonSnippet();
        navigator.clipboard?.writeText(code).then(() => {
            const old = btn.innerHTML;
            btn.innerHTML = '<i class="fas fa-check" aria-hidden="true"></i> Copied';
            setTimeout(() => { btn.innerHTML = old; }, 1400);
        }).catch(() => {});
    }

    // Bind navigation
    document.querySelectorAll('.gl-hub-card[data-open-tab]').forEach(a => {
        a.onclick = e => {
            if (e.ctrlKey || e.metaKey || e.shiftKey) return;
            e.preventDefault();
            switchTab(a.dataset.openTab);
        };
    });
    document.querySelectorAll('.gl-tab-btn').forEach(b => b.onclick = () => switchTab(b.dataset.tab));
    if ($('glMobileTab')) $('glMobileTab').onchange = e => switchTab(e.target.value);
    if ($('glBackHome')) $('glBackHome').onclick = e => { e.preventDefault(); switchTab('home'); };
    if ($('glCopyPyTop')) $('glCopyPyTop').onclick = () => copyPython($('glCopyPyTop'));
    if ($('mixCopyPy')) $('mixCopyPy').onclick = () => copyPython($('mixCopyPy'));
    if ($('glResetBtn')) $('glResetBtn').onclick = () => {
        state.galIdx = Math.max(0, GALS.findIndex(g => g.code === 'NGC_0584'));
        state.agnSrc = 'skirtor';
        state.sk = { t: 7, p: 0.5, q: 0, oa: 40, inc: 0 };
        state.alpha = 0.30;
        state.z = 0.00;
        state.norm = 'full';
        state.unit = 'lfl';
        state.frame = 'rest';
        if (G.clearMixerZoom) G.clearMixerZoom();
        drawAll();
    };

    // Global CSV drag & drop overlay
    shell.addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
    shell.addEventListener('drop', e => {
        const f = e.dataTransfer?.files?.[0];
        if (!f || !/\.(csv|txt|dat)$/i.test(f.name)) return;
        e.preventDefault();
        parseCsvOverlay(f, ov => {
            state.overlay = ov;
            if ($('mixCsvClear')) $('mixCsvClear').style.display = 'inline-flex';
            if ($('mixCsvLegend')) $('mixCsvLegend').style.display = 'inline-flex';
            if ($('mixCsvName')) $('mixCsvName').textContent = ov.name;
            switchTab('mixer');
        });
    });

    // Keyboard shortcuts 1-4
    document.addEventListener('keydown', e => {
        const tag = (e.target?.tagName || '').toUpperCase();
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
        if (e.key === 'Escape' && state.activeTab === 'mixer' && G.clearMixerZoom) { G.clearMixerZoom(); drawAll(); }
        if (e.key >= '1' && e.key <= '4') switchTab(TABS[+e.key - 1]);
    });

    window.addEventListener('hashchange', () => switchTab(location.hash.replace('#', '') || 'home', false));
    let resTimer = null;
    window.addEventListener('resize', () => { clearTimeout(resTimer); resTimer = setTimeout(drawAll, 90); });

    G.drawAll = drawAll;
    G.switchTab = switchTab;

    if (G.bindMixer) G.bindMixer();
    if (G.bindTorus) G.bindTorus();
    if (G.bindColors) G.bindColors();
    if (G.bindAtlas) G.bindAtlas();

    switchTab(location.hash.replace('#', '') || 'home', false);
})(window.GL);
