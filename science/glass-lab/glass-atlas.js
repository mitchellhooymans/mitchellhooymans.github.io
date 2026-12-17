/* GLASS Lab — View 4: SED Atlas Browser (129 Brown+14 Galaxies + 113 Brown+19 AGNs) & Compare */
(function (G) {
    'use strict';
    if (!G || !G.ready) return;
    const {
        WL, NWL, GALS, AGNS, state, UVJ_LABELS, UVJ_COLORS,
        $, num, fmt, getGalFlux, getAgnFlux, isDark, cssVar, setup, scaler
    } = G;

    const CMP_COLS = ['#38bdf8', '#f59e0b', '#fb7185', '#34d399', '#a78bfa'];
    let activeLib = 'gal'; // 'gal' | 'agn'
    const sparkCache = new Map();

    function makeSparkPath(lib, idx) {
        const key = lib + idx;
        if (sparkCache.has(key)) return sparkCache.get(key);
        const f = lib === 'gal' ? getGalFlux(idx) : getAgnFlux(idx);
        let peak = 0;
        for (let i = 0; i < NWL; i += 3) {
            if (num(f[i]) && f[i] > 0 && WL[i] * f[i] > peak) peak = WL[i] * f[i];
        }
        if (peak <= 0) { sparkCache.set(key, ''); return ''; }
        const lx0 = Math.log10(0.12), lx1 = Math.log10(120);
        let d = '';
        for (let i = 0; i < NWL; i += 3) {
            const um = WL[i] / 1e4;
            if (um < 0.12 || um > 120 || !num(f[i]) || f[i] <= 0) continue;
            const lv = Math.log10((WL[i] * f[i]) / peak);
            if (lv < -3.2) continue;
            const x = ((Math.log10(um) - lx0) / (lx1 - lx0)) * 160;
            const y = 38 - ((lv + 3.0) / 3.1) * 34;
            d += (d ? 'L' : 'M') + x.toFixed(1) + ',' + Math.max(2, Math.min(40, y)).toFixed(1);
        }
        sparkCache.set(key, d);
        return d;
    }

    function drawCompare() {
        const card = $('atlasCmpCard'); if (!card) return;
        if (!state.atlasCompare.length) { card.style.display = 'none'; return; }
        card.style.display = '';
        const cv = $('atlasCmpCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv);
        const dark = isDark();
        const m = { l: 52, r: 16, t: 16, b: 30 };
        const plotW = W - m.l - m.r, plotH = H - m.t - m.b;
        const sx = scaler(0.1, 200, m.l, m.l + plotW, true);
        const sy = scaler(-3.4, 0.25, m.t + plotH, m.t, false);

        g.fillStyle = dark ? 'rgba(4,7,16,0.72)' : '#f8fafc';
        g.fillRect(m.l, m.t, plotW, plotH);
        g.strokeStyle = cssVar('--grid'); g.fillStyle = cssVar('--text-muted');
        g.font = '10px "Fira Code", monospace'; g.textAlign = 'center';
        for (const tv of [0.1, 0.3, 1, 3, 10, 30, 100]) {
            const px = sx(tv);
            g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
            g.fillText(String(tv) + ' μm', px, m.t + plotH + 14);
        }

        g.save(); g.beginPath(); g.rect(m.l, m.t, plotW, plotH); g.clip();
        state.atlasCompare.forEach((item, ci) => {
            const f = item.lib === 'gal' ? getGalFlux(item.idx) : getAgnFlux(item.idx);
            let peak = 0;
            for (let i = 0; i < NWL; i++) if (num(f[i]) && WL[i] * f[i] > peak) peak = WL[i] * f[i];
            if (peak <= 0) return;
            g.strokeStyle = CMP_COLS[ci % CMP_COLS.length];
            g.lineWidth = 1.9;
            g.beginPath(); let st = false;
            for (let i = 0; i < NWL; i++) {
                if (!num(f[i]) || f[i] <= 0) { st = false; continue; }
                const px = sx(WL[i] / 1e4), py = sy(Math.log10((WL[i] * f[i]) / peak));
                if (!st) { g.moveTo(px, py); st = true; } else g.lineTo(px, py);
            }
            g.stroke();
        });
        g.restore();

        // Legend
        g.font = '600 10.5px Inter, sans-serif'; g.textAlign = 'right';
        state.atlasCompare.forEach((item, ci) => {
            const meta = item.lib === 'gal' ? GALS[item.idx] : AGNS[item.idx];
            g.fillStyle = CMP_COLS[ci % CMP_COLS.length];
            g.fillText(`━ ${meta.name}`, m.l + plotW - 10, m.t + 16 + ci * 14);
        });
        g.strokeStyle = cssVar('--border-strong'); g.strokeRect(m.l, m.t, plotW, plotH);
    }

    function drawAtlas() {
        const grid = $('atlasGrid'), countEl = $('atlasCount');
        if (!grid) return;
        const q = ($('atlasSearch')?.value || '').trim().toLowerCase();
        const clsF = $('atlasClsFilter')?.value || 'all';
        const src = activeLib === 'gal' ? GALS : AGNS;
        const list = src.filter(item => {
            if (q && !item.name.toLowerCase().includes(q)) return false;
            if (clsF !== 'all' && String(item.cls) !== clsF) return false;
            return true;
        });

        if (countEl) {
            const label = activeLib === 'gal' ? 'GALSEDATLAS galaxies' : 'AGNSEDATLAS templates';
            countEl.textContent = `${list.length} of ${src.length} ${label} · click to load in Mixer · Shift-click to compare`;
        }

        const cmpSet = new Set(state.atlasCompare.map(c => c.lib + c.idx));
        grid.innerHTML = list.map(item => {
            const isSel = (activeLib === 'gal' && state.galIdx === item.idx) || (activeLib === 'agn' && state.agnSrc === 'brown' && state.agnIdx === item.idx);
            const isCmp = cmpSet.has(activeLib + item.idx);
            const col = UVJ_COLORS[item.cls] || '#94a3b8';
            const path = makeSparkPath(activeLib, item.idx);
            return `<button type="button" class="gl-atlas-card${isSel ? ' is-sel' : ''}${isCmp ? ' is-cmp' : ''}" data-idx="${item.idx}">` +
                `<div class="gl-atlas-name">${item.name}</div>` +
                `<svg class="gl-atlas-spark" viewBox="0 0 160 42" preserveAspectRatio="none"><path d="${path}" fill="none" stroke="${col}" stroke-width="1.5"/></svg>` +
                `<div class="gl-atlas-meta"><span style="color:${col}">${UVJ_LABELS[item.cls]}</span><span>U−V ${fmt(item.uv0, 1)} · V−J ${fmt(item.vj0, 1)}</span></div>` +
                `</button>`;
        }).join('');

        grid.querySelectorAll('.gl-atlas-card').forEach(btn => {
            btn.onclick = e => {
                const idx = +btn.dataset.idx;
                if (e.shiftKey) {
                    const pos = state.atlasCompare.findIndex(c => c.lib === activeLib && c.idx === idx);
                    if (pos >= 0) state.atlasCompare.splice(pos, 1);
                    else if (state.atlasCompare.length < 5) state.atlasCompare.push({ lib: activeLib, idx });
                    drawAtlas();
                    return;
                }
                if (activeLib === 'gal') {
                    state.galIdx = idx;
                } else {
                    state.agnSrc = 'brown';
                    state.agnIdx = idx;
                }
                G.switchTab('mixer');
            };
        });
        drawCompare();
    }

    function bindAtlas() {
        document.querySelectorAll('#atlasLibSeg button').forEach(b => {
            b.onclick = () => {
                activeLib = b.dataset.lib;
                document.querySelectorAll('#atlasLibSeg button').forEach(x => x.classList.toggle('active', x === b));
                drawAtlas();
            };
        });
        $('atlasClsFilter').onchange = drawAtlas;
        $('atlasSearch').oninput = drawAtlas;
        $('atlasCmpClear').onclick = () => { state.atlasCompare = []; drawAtlas(); };
    }

    G.drawAtlas = drawAtlas;
    G.bindAtlas = bindAtlas;
})(window.GL);
