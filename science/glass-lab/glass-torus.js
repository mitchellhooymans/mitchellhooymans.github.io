/* GLASS Lab — View 2: SKIRTOR Torus Explorer (3D cutaway + SED + 9.7 um silicate zoom) */
(function (G) {
    'use strict';
    if (!G || !G.ready) return;
    const {
        WL, NWL, raw, state,
        $, num, fmt,
        getSkirtorFlux, hasSkirtor, getSkirtorDecomp, silicateStrength,
        isDark, cssVar, setup, scaler, openExportMenu
    } = G;

    // Seeded clumpy dust clouds for the 3D cutaway schematic
    const CLUMPS = (() => {
        let s = 42019;
        const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
        const arr = [];
        for (let i = 0; i < 190; i++) {
            const ang = rnd() * Math.PI * 2;
            const u = rnd();
            const r = 1.2 + u * 3.1;
            const phi = (rnd() - 0.5) * 2; // [-1, 1] scaled by oa
            const sz = 0.22 + rnd() * 0.28 + u * 0.14;
            arr.push({ ang, r, phi, sz });
        }
        return arr;
    })();

    function drawTorus3D() {
        const cv = $('torus3dCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv);
        const { inc, t, oa } = state.sk;
        const cx = W / 2, cy = H / 2 + 4;
        const sc = Math.min(W, H) * 0.1;

        // Space backdrop
        const bg = g.createRadialGradient(cx, cy, 4, cx, cy, Math.max(W, H) * 0.6);
        bg.addColorStop(0, '#141c33');
        bg.addColorStop(0.6, '#070b16');
        bg.addColorStop(1, '#03050c');
        g.fillStyle = bg;
        g.fillRect(0, 0, W, H);

        // Camera viewing angle: inc = 0 (face-on, pitch = pi/2), inc = 90 (edge-on, pitch = 0)
        const pitch = ((90 - inc) * Math.PI) / 180;
        const cp = Math.cos(pitch), sp = Math.sin(pitch);
        const proj = (x, y, z) => {
            const y2 = z * cp - y * sp;
            const depth = y * cp + z * sp;
            const p = 14 / (14 - depth);
            return [cx + x * sc * p, cy - y2 * sc * p, depth, p];
        };

        // Polar ionisation cones (half-opening = 90 - oa)
        const coneHalf = ((90 - oa) * Math.PI) / 180;
        const coneH = 4.6, coneR = Math.min(4.0, coneH * Math.tan(coneHalf));
        const drawCone = sign => {
            const [ax, ay] = proj(0, 0, 0);
            const [lx, ly] = proj(-coneR, 0, sign * coneH);
            const [rx, ry] = proj(coneR, 0, sign * coneH);
            const grd = g.createLinearGradient(ax, ay, (lx + rx) / 2, (ly + ry) / 2);
            grd.addColorStop(0, 'rgba(56, 189, 248, 0.28)');
            grd.addColorStop(0.6, 'rgba(129, 140, 248, 0.08)');
            grd.addColorStop(1, 'rgba(56, 189, 248, 0)');
            g.fillStyle = grd;
            g.beginPath(); g.moveTo(ax, ay); g.lineTo(lx, ly); g.lineTo(rx, ry); g.closePath();
            g.fill();
        };
        drawCone(1); drawCone(-1);

        // Build depth-sorted clumps (cut away front-right wedge so you can see the core!)
        const oaRad = (oa * Math.PI) / 180;
        const tauNorm = (t - 3) / 8; // 0..1
        const items = [];
        for (const c of CLUMPS) {
            const x = Math.cos(c.ang) * c.r;
            const y = Math.sin(c.ang) * c.r;
            const z = c.phi * c.r * Math.tan(oaRad);
            // Cutaway octant facing slightly viewer-right when edge-on so accretion disk is visible
            const isCut = (inc > 25) && (x > 0.3 && y > 0.3 && Math.abs(x - y) < 2.2);
            if (isCut) continue;
            const [px, py, depth, p] = proj(x, y, z);
            items.push({ kind: 'c', px, py, depth, p, r: c.r, sz: c.sz });
        }
        const [bx, by, bDepth, bp] = proj(0, 0, 0);
        items.push({ kind: 'core', px: bx, py: by, depth: bDepth, p: bp });
        items.sort((a, b) => a.depth - b.depth);

        for (const it of items) {
            if (it.kind === 'core') {
                // Accretion disk glow
                const dg = g.createRadialGradient(it.px, it.py, 1, it.px, it.py, 22 * it.p);
                dg.addColorStop(0, 'rgba(255,255,255,0.98)');
                dg.addColorStop(0.25, 'rgba(125,211,252,0.75)');
                dg.addColorStop(0.65, 'rgba(56,189,248,0.18)');
                dg.addColorStop(1, 'rgba(56,189,248,0)');
                g.fillStyle = dg;
                g.beginPath(); g.arc(it.px, it.py, 22 * it.p, 0, Math.PI * 2); g.fill();
                // Tiny tilted accretion disk ellipse
                g.strokeStyle = '#7dd3fc'; g.lineWidth = 1.6;
                g.beginPath(); g.ellipse(it.px, it.py, 9 * it.p, Math.max(1.8, 9 * sp * it.p), 0, 0, Math.PI * 2); g.stroke();
                // SMBH dot
                g.fillStyle = '#02040a';
                g.beginPath(); g.arc(it.px, it.py, 3.2 * it.p, 0, Math.PI * 2); g.fill();
            } else {
                const rad = it.sz * sc * it.p * (0.9 + 0.35 * tauNorm);
                const heat = 1 - Math.min(1, (it.r - 1.2) / 3.1); // hot inner dust -> cooler outer rust
                const rr = Math.round(135 + 120 * heat);
                const gg = Math.round(62 + 128 * heat);
                const bb = Math.round(32 + 52 * heat);
                const alpha = (0.28 + 0.42 * tauNorm) * (0.65 + 0.35 * heat);
                g.fillStyle = `rgba(${rr},${gg},${bb},${alpha.toFixed(2)})`;
                g.beginPath(); g.arc(it.px, it.py, rad, 0, Math.PI * 2); g.fill();
            }
        }

        // Polar axis & equator indicator
        g.font = '600 10px "Fira Code", monospace';
        const [tx, ty] = proj(0, 0, 4.9);
        g.fillStyle = '#7dd3fc'; g.textAlign = 'center';
        g.fillText('Polar axis (i=0°)', tx, Math.max(14, ty));

        const typeStr = inc < 90 - oa ? 'Type 1 (unobscured)' : inc === 90 - oa ? 'Grazing edge' : 'Type 2 (obscured)';
        const lbl = $('torTypeLabel');
        if (lbl) lbl.textContent = `i = ${inc}° · ${typeStr} · oa = ${oa}°`;
    }

    function drawSkirtorSed() {
        const cv = $('torSedCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv);
        const dark = isDark();
        const m = { l: 56, r: 16, t: 18, b: 34 };
        const plotW = W - m.l - m.r, plotH = H - m.t - m.b;
        const { t, p, q, oa, inc } = state.sk;

        const isDefaultPQ = (+p === 0.5 && +q === 0);
        const activeF = getSkirtorFlux(t, p, q, oa, inc) || getSkirtorFlux(t, 0.5, 0, oa, inc);
        if (!activeF) return;

        // Reference peak at i=0 so flux drop from Type 1 -> Type 2 is visible
        const refF = getSkirtorFlux(t, isDefaultPQ ? 0.5 : p, isDefaultPQ ? 0 : q, oa, 0) || activeF;
        let peak = 0;
        for (let i = 0; i < NWL; i++) if (num(refF[i]) && WL[i] * refF[i] > peak) peak = WL[i] * refF[i];
        if (peak <= 0) peak = 1;

        const sx = scaler(0.09, 350, m.l, m.l + plotW, true);
        const sy = scaler(-4.2, 0.3, m.t + plotH, m.t, false);

        g.fillStyle = dark ? 'rgba(4,7,16,0.72)' : '#f8fafc';
        g.fillRect(m.l, m.t, plotW, plotH);
        g.strokeStyle = cssVar('--grid'); g.fillStyle = cssVar('--text-muted');
        g.font = '10px "Fira Code", monospace'; g.textAlign = 'center';
        for (const tv of [0.1, 0.3, 1, 3, 10, 30, 100, 300]) {
            const px = sx(tv);
            g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
            g.fillText(String(tv), px, m.t + plotH + 14);
        }
        g.textAlign = 'right';
        for (let lv = -4; lv <= 0; lv++) {
            const py = sy(lv);
            g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke();
            g.fillText(lv === 0 ? '1' : `10^${lv}`, m.l - 7, py + 3);
        }

        // Shade 5-20 um silicate window
        g.fillStyle = 'rgba(245, 158, 11, 0.08)';
        g.fillRect(sx(5), m.t, sx(20) - sx(5), plotH);

        const drawF = (arr, col, lw, dash, alpha) => {
            g.save(); g.strokeStyle = col; g.lineWidth = lw; g.globalAlpha = alpha;
            if (dash) g.setLineDash(dash);
            g.beginPath(); let st = false;
            for (let i = 0; i < NWL; i++) {
                if (!num(arr[i]) || arr[i] <= 0) { st = false; continue; }
                const lv = Math.log10((WL[i] * arr[i]) / peak);
                const px = sx(WL[i] / 1e4), py = sy(lv);
                if (!st) { g.moveTo(px, py); st = true; } else g.lineTo(px, py);
            }
            g.stroke(); g.restore();
        };

        g.save(); g.beginPath(); g.rect(m.l, m.t, plotW, plotH); g.clip();
        if ($('torShowFan')?.checked) {
            raw.sk.incs.forEach(ii => {
                const ff = getSkirtorFlux(t, isDefaultPQ ? 0.5 : p, isDefaultPQ ? 0 : q, oa, ii);
                if (!ff) return;
                const frac = ii / 90;
                const col = `rgb(${Math.round(56 + 195 * frac)},${Math.round(189 - 80 * frac)},${Math.round(248 - 165 * frac)})`;
                drawF(ff, col, 1.0, null, ii === inc ? 0 : 0.34);
            });
        }
        const canComp = (+t === 7 && isDefaultPQ && +oa === 40);
        if ($('torShowComp')?.checked && canComp) {
            const dc = getSkirtorDecomp(inc);
            if (dc) {
                drawF(dc.direct, '#38bdf8', 1.3, [4, 3], 0.8);
                drawF(dc.scattered, '#a78bfa', 1.2, [2, 2], 0.8);
                drawF(dc.dust, '#fb7185', 1.35, [5, 3], 0.85);
            }
        }
        drawF(activeF, '#f59e0b', 2.4, null, 1.0);
        g.restore();

        g.strokeStyle = cssVar('--border-strong'); g.strokeRect(m.l, m.t, plotW, plotH);
        g.fillStyle = cssVar('--text-dim'); g.font = '500 11px Inter, sans-serif'; g.textAlign = 'center';
        g.fillText('Rest-frame wavelength [μm]', m.l + plotW / 2, H - 5);

        // Legend for components
        if ($('torShowComp')?.checked && canComp) {
            g.font = '10px Inter, sans-serif'; g.textAlign = 'right';
            g.fillStyle = '#f59e0b'; g.fillText('━ Total', m.l + plotW - 10, m.t + 16);
            g.fillStyle = '#38bdf8'; g.fillText('╌ Direct AGN', m.l + plotW - 10, m.t + 29);
            g.fillStyle = '#a78bfa'; g.fillText('┄ Scattered', m.l + plotW - 10, m.t + 42);
            g.fillStyle = '#fb7185'; g.fillText('╌ Thermal dust', m.l + plotW - 10, m.t + 55);
        }

        const note = $('torNote');
        if (note) {
            note.textContent = (!hasSkirtor(t, p, q, oa, inc))
                ? 'Note: p/q variations are bundled at τ=7, oa=40°; showing p=0.5, q=0 for this (τ, oa).'
                : '';
        }
        drawSilicate(activeF, peak);
    }

    function drawSilicate(activeF) {
        const cv = $('torSilCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv);
        const dark = isDark();
        const m = { l: 56, r: 16, t: 16, b: 30 };
        const plotW = W - m.l - m.r, plotH = H - m.t - m.b;

        let lo = 1e9, hi = -1e9;
        for (let i = 0; i < NWL; i++) {
            const um = WL[i] / 1e4;
            if (um < 5 || um > 20 || !num(activeF[i]) || activeF[i] <= 0) continue;
            const lv = Math.log10(WL[i] * activeF[i]);
            if (lv < lo) lo = lv; if (lv > hi) hi = lv;
        }
        if (!isFinite(lo)) return;
        const pad = Math.max(0.18, (hi - lo) * 0.16);
        const sx = scaler(5, 20, m.l, m.l + plotW, true);
        const sy = scaler(lo - pad, hi + pad, m.t + plotH, m.t, false);

        g.fillStyle = dark ? 'rgba(4,7,16,0.72)' : '#f8fafc';
        g.fillRect(m.l, m.t, plotW, plotH);
        g.strokeStyle = cssVar('--grid'); g.fillStyle = cssVar('--text-muted');
        g.font = '10px "Fira Code", monospace'; g.textAlign = 'center';
        for (const tv of [5, 7, 9.7, 14, 18, 20]) {
            const px = sx(tv);
            g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
            g.fillText(tv === 9.7 ? '9.7' : String(tv), px, m.t + plotH + 14);
        }
        // Highlight 9.7 um
        g.strokeStyle = 'rgba(251, 113, 133, 0.65)'; g.setLineDash([3, 3]);
        g.beginPath(); g.moveTo(sx(9.7), m.t); g.lineTo(sx(9.7), m.t + plotH); g.stroke();
        g.setLineDash([]);

        g.strokeStyle = '#f59e0b'; g.lineWidth = 2.2;
        g.beginPath(); let st = false;
        for (let i = 0; i < NWL; i++) {
            const um = WL[i] / 1e4;
            if (um < 5 || um > 20 || !num(activeF[i]) || activeF[i] <= 0) continue;
            const px = sx(um), py = sy(Math.log10(WL[i] * activeF[i]));
            if (!st) { g.moveTo(px, py); st = true; } else g.lineTo(px, py);
        }
        g.stroke();
        g.strokeStyle = cssVar('--border-strong'); g.strokeRect(m.l, m.t, plotW, plotH);

        const s97 = silicateStrength(activeF);
        const lbl = $('torSilLabel');
        if (lbl) {
            const tag = !num(s97) ? '–' : (s97 > 0.05 ? 'Emission (warm, unobscured)' : s97 < -0.05 ? 'Absorption (obscured dust)' : 'Nearly flat');
            const col = !num(s97) ? '' : (s97 > 0.05 ? '#38bdf8' : s97 < -0.05 ? '#fb7185' : '#cbd5e1');
            lbl.innerHTML = `S<sub>9.7</sub> = <b style="color:${col};font-family:var(--mono)">${fmt(s97, 2)}</b> · ${tag}`;
        }
    }

    function syncTorusUI() {
        const { inc, t, oa, p, q } = state.sk;
        if ($('torInc')) $('torInc').value = inc;
        if ($('torIncVal')) $('torIncVal').textContent = inc + '°';
        if ($('torTau')) $('torTau').value = t;
        if ($('torTauVal')) $('torTauVal').textContent = t;
        if ($('torOa')) $('torOa').value = oa;
        if ($('torOaVal')) $('torOaVal').textContent = oa + '°';
        if ($('torP')) $('torP').value = String(p);
        if ($('torQ')) $('torQ').value = String(q);
    }

    function bindTorus() {
        $('torInc').oninput = e => { state.sk.inc = +e.target.value; state.agnSrc = 'skirtor'; G.drawAll(); };
        $('torTau').oninput = e => { state.sk.t = +e.target.value; state.agnSrc = 'skirtor'; G.drawAll(); };
        $('torOa').oninput = e => { state.sk.oa = +e.target.value; state.agnSrc = 'skirtor'; G.drawAll(); };
        $('torP').onchange = e => { state.sk.p = +e.target.value; state.sk.q = 0; state.sk.t = 7; state.sk.oa = 40; state.agnSrc = 'skirtor'; G.drawAll(); };
        $('torQ').onchange = e => { state.sk.q = +e.target.value; state.sk.p = 0.5; state.sk.t = 7; state.sk.oa = 40; state.agnSrc = 'skirtor'; G.drawAll(); };
        $('torShowFan').onchange = drawSkirtorSed;
        $('torShowComp').onchange = drawSkirtorSed;
        $('torExportBtn').onclick = e => {
            e.stopPropagation();
            openExportMenu($('torExportBtn'), 'torSedCanvas', `skirtor_t${state.sk.t}_oa${state.sk.oa}_i${state.sk.inc}`, drawSkirtorSed, `SKIRTOR τ=${state.sk.t}, oa=${state.sk.oa}°, i=${state.sk.inc}°`);
        };
    }

    G.drawTorus = () => { syncTorusUI(); drawTorus3D(); drawSkirtorSed(); };
    G.bindTorus = bindTorus;
})(window.GL);
