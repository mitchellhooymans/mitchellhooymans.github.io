/* GLASS Lab - View 2: SKIRTOR Torus Explorer (3D cutaway + SED + 9.7 um silicate zoom) */
(function (G) {
    'use strict';
    if (!G || !G.ready) return;
    const {
        WL, NWL, raw, state,
        $, num, clamp, fmt, fmtPow10, fmtUm, haloText,
        getSkirtorFlux, hasSkirtor, getSkirtorDecomp, silicateStrength, interpFlux,
        isDark, cssVar, setup, scaler, atCanvas, showTip, hideTip, openExportMenu
    } = G;

    let yaw = 0.55;
    let dragging = null;
    let sedView = null;
    let silView = null;
    let clumpSprite = null;

    // Seeded clumpy dust clouds for the 3D cutaway schematic
    const CLUMPS = (() => {
        let s = 42019;
        const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
        const arr = [];
        for (let i = 0; i < 210; i++) {
            const ang = rnd() * Math.PI * 2;
            const u = rnd();
            const r = 1.25 + u * 3.1;
            const phi = (rnd() - 0.5) * 2;
            const sz = 0.30 + rnd() * 0.32 + u * 0.16;
            arr.push({ ang, r, phi, sz });
        }
        return arr;
    })();

    function getClumpSprites() {
        if (clumpSprite) return clumpSprite;
        clumpSprite = [0, 1, 2, 3].map(level => {
            const heat = 1 - level / 3;
            const rr = Math.round(115 + 140 * heat);
            const gg = Math.round(48 + 145 * heat);
            const bb = Math.round(28 + 68 * heat);
            const c = document.createElement('canvas');
            c.width = c.height = 32;
            const ctx = c.getContext('2d');
            const grd = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
            grd.addColorStop(0, `rgba(${rr},${gg},${bb},0.92)`);
            grd.addColorStop(0.45, `rgba(${rr},${gg},${bb},0.48)`);
            grd.addColorStop(1, `rgba(${rr},${gg},${bb},0)`);
            ctx.fillStyle = grd;
            ctx.fillRect(0, 0, 32, 32);
            return c;
        });
        return clumpSprite;
    }

    function drawSideInset(g, inc, oa) {
        // Crisp 2D cross-section inset in top-left showing exact opening angle oa and observer angle i
        const ix = 44, iy = 46, r = 28;
        g.save();
        g.fillStyle = 'rgba(6, 10, 22, 0.72)';
        g.strokeStyle = 'rgba(148, 163, 184, 0.25)';
        g.lineWidth = 1;
        g.beginPath();
        if (g.roundRect) g.roundRect(10, 12, 68, 68, 8);
        else g.rect(10, 12, 68, 68);
        g.fill(); g.stroke();

        const oaRad = (oa * Math.PI) / 180;
        // Left & right torus wedges
        g.fillStyle = 'rgba(245, 158, 11, 0.28)';
        g.strokeStyle = 'rgba(245, 158, 11, 0.72)';
        g.lineWidth = 1;
        for (const sgn of [-1, 1]) {
            g.beginPath();
            g.moveTo(ix, iy);
            const a0 = sgn === 1 ? -oaRad : Math.PI - oaRad;
            const a1 = sgn === 1 ? oaRad : Math.PI + oaRad;
            g.arc(ix, iy, r, a0, a1);
            g.closePath(); g.fill(); g.stroke();
        }
        // Polar axis
        g.strokeStyle = 'rgba(125, 211, 252, 0.45)'; g.setLineDash([2, 2]);
        g.beginPath(); g.moveTo(ix, iy - r - 2); g.lineTo(ix, iy + r + 2); g.stroke();
        g.setLineDash([]);
        // Observer sightline at inclination i from polar axis (+up)
        const iRad = (inc * Math.PI) / 180;
        const ox = ix + Math.sin(iRad) * (r + 1);
        const oy = iy - Math.cos(iRad) * (r + 1);
        const isT1 = inc < 90 - oa;
        g.strokeStyle = isT1 ? '#38bdf8' : '#fb7185';
        g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(ix, iy); g.lineTo(ox, oy); g.stroke();
        g.fillStyle = isT1 ? '#38bdf8' : '#fb7185';
        g.beginPath(); g.arc(ox, oy, 2.4, 0, Math.PI * 2); g.fill();
        g.font = '600 8.5px "Fira Code", monospace';
        g.fillStyle = isT1 ? '#7dd3fc' : '#fda4af';
        g.textAlign = 'left';
        g.fillText(`i=${inc}°`, 14, 75);
        g.restore();
    }

    function drawTorus3D() {
        const cv = $('torus3dCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv);
        const { inc, t, oa } = state.sk;
        const cx = W / 2 + 12, cy = H / 2 + 4;
        const sc = Math.min(W, H) * 0.1;

        const bg = g.createRadialGradient(cx, cy, 4, cx, cy, Math.max(W, H) * 0.65);
        bg.addColorStop(0, '#141c33');
        bg.addColorStop(0.58, '#070b16');
        bg.addColorStop(1, '#03050c');
        g.fillStyle = bg; g.fillRect(0, 0, W, H);

        const pitch = ((90 - inc) * Math.PI) / 180;
        const cyw = Math.cos(yaw), syw = Math.sin(yaw);
        const cp = Math.cos(pitch), sp = Math.sin(pitch);
        const proj = (x, y, z) => {
            const x1 = x * cyw - y * syw;
            const y1 = x * syw + y * cyw;
            const y2 = z * cp - y1 * sp;
            const depth = y1 * cp + z * sp;
            const p = 14 / (14 - depth);
            return [cx + x1 * sc * p, cy - y2 * sc * p, depth, p];
        };

        // Faint equatorial guide ring
        g.strokeStyle = 'rgba(148, 163, 184, 0.16)'; g.lineWidth = 1;
        g.beginPath();
        for (let i = 0; i <= 48; i++) {
            const a = (i / 48) * Math.PI * 2;
            const [px, py] = proj(Math.cos(a) * 4.4, Math.sin(a) * 4.4, 0);
            i ? g.lineTo(px, py) : g.moveTo(px, py);
        }
        g.stroke();

        // Polar ionisation cones
        const coneHalf = ((90 - oa) * Math.PI) / 180;
        const coneH = 4.6, coneR = Math.min(4.0, coneH * Math.tan(coneHalf));
        const drawCone = sign => {
            const [ax, ay] = proj(0, 0, 0);
            const [lx, ly] = proj(-coneR * cyw, coneR * syw, sign * coneH);
            const [rx, ry] = proj(coneR * cyw, -coneR * syw, sign * coneH);
            const grd = g.createLinearGradient(ax, ay, (lx + rx) / 2, (ly + ry) / 2);
            grd.addColorStop(0, 'rgba(56, 189, 248, 0.28)');
            grd.addColorStop(0.65, 'rgba(129, 140, 248, 0.08)');
            grd.addColorStop(1, 'rgba(56, 189, 248, 0)');
            g.fillStyle = grd;
            g.beginPath(); g.moveTo(ax, ay); g.lineTo(lx, ly); g.lineTo(rx, ry); g.closePath();
            g.fill();
        };
        drawCone(1); drawCone(-1);

        const sprites = getClumpSprites();
        const oaRad = (oa * Math.PI) / 180;
        const tauNorm = (t - 3) / 8;
        const items = [];
        for (const c of CLUMPS) {
            const x = Math.cos(c.ang) * c.r;
            const y = Math.sin(c.ang) * c.r;
            const z = c.phi * c.r * Math.tan(oaRad);
            // Cut away a fixed viewer-facing wedge when tilted so the core stays readable
            const relAng = Math.atan2(y, x) + yaw;
            const normA = Math.atan2(Math.sin(relAng), Math.cos(relAng));
            if (inc > 25 && normA > 0.95 && normA < 2.05) continue;
            const [px, py, depth, p] = proj(x, y, z);
            items.push({ kind: 'c', px, py, depth, p, r: c.r, sz: c.sz });
        }
        const [bx, by, bDepth, bp] = proj(0, 0, 0);
        items.push({ kind: 'core', px: bx, py: by, depth: bDepth, p: bp });
        items.sort((a, b) => a.depth - b.depth);

        for (const it of items) {
            if (it.kind === 'core') {
                const dg = g.createRadialGradient(it.px, it.py, 1, it.px, it.py, 24 * it.p);
                dg.addColorStop(0, 'rgba(255,255,255,1)');
                dg.addColorStop(0.25, 'rgba(125,211,252,0.82)');
                dg.addColorStop(0.6, 'rgba(56,189,248,0.2)');
                dg.addColorStop(1, 'rgba(56,189,248,0)');
                g.fillStyle = dg;
                g.beginPath(); g.arc(it.px, it.py, 24 * it.p, 0, Math.PI * 2); g.fill();
                g.strokeStyle = '#7dd3fc'; g.lineWidth = 1.6;
                g.beginPath(); g.ellipse(it.px, it.py, 9.5 * it.p, Math.max(1.8, 9.5 * sp * it.p), 0, 0, Math.PI * 2); g.stroke();
                g.fillStyle = '#02040a';
                g.beginPath(); g.arc(it.px, it.py, 3.2 * it.p, 0, Math.PI * 2); g.fill();
            } else {
                const rad = it.sz * sc * it.p * (0.95 + 0.35 * tauNorm);
                const heat = 1 - clamp((it.r - 1.25) / 3.1, 0, 1);
                const sIdx = clamp(Math.round((1 - heat) * 3), 0, 3);
                g.globalAlpha = (0.38 + 0.48 * tauNorm) * (0.65 + 0.35 * heat);
                g.drawImage(sprites[sIdx], it.px - rad, it.py - rad, rad * 2, rad * 2);
            }
        }
        g.globalAlpha = 1;

        drawSideInset(g, inc, oa);

        // Bottom caption badge
        const isT1 = inc < 90 - oa;
        const isGraze = inc === 90 - oa;
        const typeStr = isT1 ? 'Type 1 · unobscured core' : isGraze ? 'Grazing torus rim' : 'Type 2 · dust-obscured';
        g.font = '600 10.5px "Fira Code", monospace';
        g.textAlign = 'center';
        haloText(g, typeStr, W / 2, H - 11, isT1 ? '#7dd3fc' : isGraze ? '#fcd34d' : '#fda4af');

        const lbl = $('torTypeLabel');
        if (lbl) lbl.textContent = `i = ${inc}° · oa = ${oa}° · drag to rotate cutaway`;
    }

    function drawSkirtorSed() {
        const cv = $('torSedCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv);
        const dark = isDark();
        const m = { l: 58, r: 18, t: 20, b: 36 };
        const plotW = W - m.l - m.r, plotH = H - m.t - m.b;
        const { t, p, q, oa, inc } = state.sk;

        const isDefaultPQ = (+p === 0.5 && +q === 0);
        const activeF = getSkirtorFlux(t, p, q, oa, inc) || getSkirtorFlux(t, 0.5, 0, oa, inc);
        if (!activeF) return;

        const refF = getSkirtorFlux(t, isDefaultPQ ? 0.5 : p, isDefaultPQ ? 0 : q, oa, 0) || activeF;
        let peak = 0;
        for (let i = 0; i < NWL; i++) if (num(refF[i]) && WL[i] * refF[i] > peak) peak = WL[i] * refF[i];
        if (peak <= 0) peak = 1;

        const sx = scaler(0.09, 350, m.l, m.l + plotW, true);
        const sy = scaler(-4.2, 0.3, m.t + plotH, m.t, false);
        sedView = { sx, sy, m, plotW, plotH, activeF, peak };

        g.fillStyle = dark ? 'rgba(4,7,16,0.78)' : '#f8fafc';
        g.fillRect(m.l, m.t, plotW, plotH);

        // Shade 5-20 um silicate window
        g.fillStyle = 'rgba(245, 158, 11, 0.085)';
        g.fillRect(sx(5), m.t, sx(20) - sx(5), plotH);
        g.font = '500 9.5px Inter, sans-serif'; g.textAlign = 'center';
        haloText(g, '5–20 μm zoom', (sx(5) + sx(20)) / 2, m.t + 12, 'rgba(251, 191, 36, 0.85)');

        g.strokeStyle = cssVar('--grid'); g.fillStyle = cssVar('--text-muted');
        g.font = '10.5px "Fira Code", monospace'; g.textAlign = 'center';
        for (const tv of [0.1, 0.3, 1, 3, 10, 30, 100, 300]) {
            const px = sx(tv);
            g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
            g.fillText(fmtUm(tv), px, m.t + plotH + 15);
        }
        g.textAlign = 'right';
        for (let lv = -4; lv <= 0; lv++) {
            const py = sy(lv);
            g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke();
            g.fillText(fmtPow10(lv), m.l - 7, py + 3.5);
        }

        const drawF = (arr, col, lw, dash, alpha) => {
            g.save(); g.strokeStyle = col; g.lineWidth = lw; g.globalAlpha = alpha;
            if (dash) g.setLineDash(dash);
            g.beginPath(); let st = false;
            for (let i = 0; i < NWL; i++) {
                if (!num(arr[i]) || arr[i] <= 0) { st = false; continue; }
                const px = sx(WL[i] / 1e4), py = sy(Math.log10((WL[i] * arr[i]) / peak));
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
                drawF(ff, col, 1.05, null, ii === inc ? 0 : 0.36);
            });
        }
        const canComp = (+t === 7 && isDefaultPQ && +oa === 40);
        if ($('torShowComp')?.checked && canComp) {
            const dc = getSkirtorDecomp(inc);
            if (dc) {
                drawF(dc.direct, '#38bdf8', 1.35, [4, 3], 0.84);
                drawF(dc.scattered, '#a78bfa', 1.25, [2, 2], 0.84);
                drawF(dc.dust, '#fb7185', 1.4, [5, 3], 0.88);
            }
        }
        drawF(activeF, '#f59e0b', 2.5, null, 1.0);
        g.restore();

        // Compact legend & fan colourbar
        let legY = m.t + 16;
        g.font = '600 10px Inter, sans-serif'; g.textAlign = 'right';
        if ($('torShowFan')?.checked) {
            const bx = m.l + plotW - 92, bw = 82;
            const grd = g.createLinearGradient(bx, 0, bx + bw, 0);
            grd.addColorStop(0, 'rgb(56,189,248)');
            grd.addColorStop(1, 'rgb(251,109,83)');
            g.fillStyle = grd; g.fillRect(bx, legY - 7, bw, 5);
            g.fillStyle = cssVar('--text-muted'); g.font = '9.5px "Fira Code", monospace';
            g.textAlign = 'left'; g.fillText('0°', bx, legY + 7);
            g.textAlign = 'right'; g.fillText('90°', bx + bw, legY + 7);
            legY += 22;
        }
        if ($('torShowComp')?.checked && canComp) {
            g.font = '10px Inter, sans-serif'; g.textAlign = 'right';
            haloText(g, '━ Total', m.l + plotW - 10, legY, '#f59e0b');
            haloText(g, '╌ Direct AGN', m.l + plotW - 10, legY + 13, '#38bdf8');
            haloText(g, '┄ Scattered', m.l + plotW - 10, legY + 26, '#a78bfa');
            haloText(g, '╌ Thermal dust', m.l + plotW - 10, legY + 39, '#fb7185');
        }

        g.strokeStyle = cssVar('--border-strong'); g.strokeRect(m.l, m.t, plotW, plotH);
        g.fillStyle = cssVar('--text-dim'); g.font = '500 11px Inter, sans-serif'; g.textAlign = 'center';
        g.fillText('Rest-frame wavelength [μm]', m.l + plotW / 2, H - 6);
        g.save(); g.translate(14, m.t + plotH / 2); g.rotate(-Math.PI / 2);
        g.fillText('Normalised λFλ (rel. to i = 0°)', 0, 0); g.restore();

        const note = $('torNote');
        if (note) {
            if (!hasSkirtor(t, p, q, oa, inc)) {
                note.textContent = 'Note: p/q variations are bundled at τ = 7, oa = 40°; showing p = 0.5, q = 0 for this (τ, oa).';
            } else if ($('torShowComp')?.checked && !canComp) {
                note.textContent = 'Component breakdown is bundled at default τ = 7, oa = 40°, p = 0.5, q = 0.';
            } else {
                note.textContent = '';
            }
        }
        drawSilicate(activeF);
    }

    function drawSilicate(activeF) {
        const cv = $('torSilCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv);
        const dark = isDark();
        const m = { l: 58, r: 18, t: 16, b: 34 };
        const plotW = W - m.l - m.r, plotH = H - m.t - m.b;

        // Normalise to 7.0 um anchor so log-scale reads cleanly relative to continuum
        const f7 = interpFlux(activeF, 70000);
        const f14 = interpFlux(activeF, 140000);
        const f97 = interpFlux(activeF, 97000);
        const norm = (f7 > 0) ? (70000 * f7) : 1;

        let lo = 1e9, hi = -1e9;
        for (let i = 0; i < NWL; i++) {
            const um = WL[i] / 1e4;
            if (um < 5 || um > 20 || !num(activeF[i]) || activeF[i] <= 0) continue;
            const lv = Math.log10((WL[i] * activeF[i]) / norm);
            if (lv < lo) lo = lv; if (lv > hi) hi = lv;
        }
        if (!isFinite(lo)) return;
        const pad = Math.max(0.22, (hi - lo) * 0.22);
        const ly0 = lo - pad, ly1 = hi + pad;
        const sx = scaler(5, 20, m.l, m.l + plotW, true);
        const sy = scaler(ly0, ly1, m.t + plotH, m.t, false);
        silView = { sx, sy, m, plotW, plotH, activeF, norm };

        g.fillStyle = dark ? 'rgba(4,7,16,0.78)' : '#f8fafc';
        g.fillRect(m.l, m.t, plotW, plotH);

        g.strokeStyle = cssVar('--grid'); g.fillStyle = cssVar('--text-muted');
        g.font = '10px "Fira Code", monospace'; g.textAlign = 'center';
        for (const tv of [5, 7, 9.7, 14, 18, 20]) {
            const px = sx(tv);
            g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
            g.fillText(tv === 9.7 ? '9.7' : String(tv), px, m.t + plotH + 14);
        }
        g.textAlign = 'right';
        const step = (ly1 - ly0) > 1.8 ? 1 : 0.5;
        for (let lv = Math.ceil(ly0 / step) * step; lv <= ly1; lv += step) {
            const py = sy(lv);
            g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke();
            g.fillText(Math.abs(lv) < 1e-6 ? '0' : (lv > 0 ? '+' : '−') + Math.abs(lv).toFixed(step < 1 ? 1 : 0), m.l - 7, py + 3);
        }

        // Shade emission/absorption area between SED and log-log continuum (7 -> 14 um)
        const s97 = silicateStrength(activeF);
        if (f7 > 0 && f14 > 0) {
            const lf7 = Math.log(f7), lf14 = Math.log(f14);
            const contAt = um => {
                const t = (Math.log(um) - Math.log(7)) / (Math.log(14) - Math.log(7));
                return Math.exp(lf7 * (1 - t) + lf14 * t);
            };
            g.save(); g.beginPath(); g.rect(m.l, m.t, plotW, plotH); g.clip();
            g.beginPath(); let st = false;
            const segPts = [];
            for (let i = 0; i < NWL; i++) {
                const um = WL[i] / 1e4;
                if (um < 7 || um > 14 || !num(activeF[i]) || activeF[i] <= 0) continue;
                const px = sx(um), py = sy(Math.log10((WL[i] * activeF[i]) / norm));
                segPts.push([px, um]);
                if (!st) { g.moveTo(px, py); st = true; } else g.lineTo(px, py);
            }
            for (let i = segPts.length - 1; i >= 0; i--) {
                const [px, um] = segPts[i];
                g.lineTo(px, sy(Math.log10((um * 1e4 * contAt(um)) / norm)));
            }
            g.closePath();
            g.fillStyle = s97 >= 0 ? 'rgba(56, 189, 248, 0.2)' : 'rgba(251, 113, 133, 0.22)';
            g.fill();

            // Dashed continuum line
            g.strokeStyle = 'rgba(226, 232, 240, 0.65)'; g.setLineDash([4, 3]); g.lineWidth = 1.25;
            g.beginPath();
            g.moveTo(sx(7), sy(Math.log10((70000 * f7) / norm)));
            g.lineTo(sx(14), sy(Math.log10((140000 * f14) / norm)));
            g.stroke(); g.setLineDash([]);
            g.restore();
        }

        // 9.7 um vertical line
        g.strokeStyle = 'rgba(251, 113, 133, 0.6)'; g.setLineDash([2, 3]);
        g.beginPath(); g.moveTo(sx(9.7), m.t); g.lineTo(sx(9.7), m.t + plotH); g.stroke();
        g.setLineDash([]);

        g.save(); g.beginPath(); g.rect(m.l, m.t, plotW, plotH); g.clip();
        g.strokeStyle = '#f59e0b'; g.lineWidth = 2.3;
        g.beginPath(); let st = false;
        for (let i = 0; i < NWL; i++) {
            const um = WL[i] / 1e4;
            if (um < 5 || um > 20 || !num(activeF[i]) || activeF[i] <= 0) continue;
            const px = sx(um), py = sy(Math.log10((WL[i] * activeF[i]) / norm));
            if (!st) { g.moveTo(px, py); st = true; } else g.lineTo(px, py);
        }
        g.stroke();
        if (f97 > 0) {
            g.fillStyle = s97 >= 0 ? '#38bdf8' : '#fb7185'; g.strokeStyle = '#fff'; g.lineWidth = 1.4;
            g.beginPath(); g.arc(sx(9.7), sy(Math.log10((97000 * f97) / norm)), 3.6, 0, Math.PI * 2); g.fill(); g.stroke();
        }
        g.restore();

        g.strokeStyle = cssVar('--border-strong'); g.strokeRect(m.l, m.t, plotW, plotH);
        g.fillStyle = cssVar('--text-dim'); g.font = '500 10.5px Inter, sans-serif'; g.textAlign = 'center';
        g.fillText('Rest-frame wavelength [μm]  (dashed: 7–14 μm continuum)', m.l + plotW / 2, H - 5);
        g.save(); g.translate(14, m.t + plotH / 2); g.rotate(-Math.PI / 2);
        g.fillText('log₁₀(λFλ / λFλ,7μm)', 0, 0); g.restore();

        const lbl = $('torSilLabel');
        if (lbl) {
            const tag = !num(s97) ? '–' : (s97 > 0.05 ? 'Emission (hot illuminated dust)' : s97 < -0.05 ? 'Absorption (cold foreground dust)' : 'Nearly flat');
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
            openExportMenu($('torExportBtn'), 'torSedCanvas', `skirtor_t${state.sk.t}_oa${state.sk.oa}_i${state.sk.inc}`, drawSkirtorSed, `SKIRTOR τ = ${state.sk.t}, oa = ${state.sk.oa}°, i = ${state.sk.inc}°`);
        };

        // Drag 3D cutaway to rotate yaw
        const tcv = $('torus3dCanvas');
        tcv.style.cursor = 'grab';
        tcv.addEventListener('pointerdown', e => {
            dragging = { x: e.clientX, yaw0: yaw };
            tcv.style.cursor = 'grabbing';
            if (tcv.setPointerCapture) tcv.setPointerCapture(e.pointerId);
        });
        tcv.addEventListener('pointermove', e => {
            if (!dragging) return;
            yaw = dragging.yaw0 + (e.clientX - dragging.x) * 0.012;
            drawTorus3D();
        });
        const endD = () => { dragging = null; tcv.style.cursor = 'grab'; };
        tcv.addEventListener('pointerup', endD);
        tcv.addEventListener('pointercancel', endD);

        // Hover tooltips on SED & silicate zoom
        const bindHover = (cv, getV, labelFn) => {
            cv.onmousemove = e => {
                const v = getV(); if (!v) return;
                const [px, py] = atCanvas(cv, e);
                if (px < v.m.l || px > v.m.l + v.plotW || py < v.m.t || py > v.m.t + v.plotH) { hideTip(); return; }
                const um = v.sx.inv(px);
                const f = interpFlux(v.activeF, um * 1e4);
                if (!num(f) || f <= 0) { hideTip(); return; }
                showTip(e, `λ = ${fmtUm(um)} μm`, labelFn(um, f, v));
            };
            cv.onmouseleave = hideTip;
        };
        bindHover($('torSedCanvas'), () => sedView, (um, f, v) => [['λFλ / peak(i=0°)', ((um * 1e4 * f) / v.peak).toExponential(2)]]);
        bindHover($('torSilCanvas'), () => silView, (um, f, v) => [['log₁₀(λFλ / 7 μm)', Math.log10((um * 1e4 * f) / v.norm).toFixed(3)]]);
    }

    G.drawTorus = () => { syncTorusUI(); drawTorus3D(); drawSkirtorSed(); };
    G.bindTorus = bindTorus;
})(window.GL);
