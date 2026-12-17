/* Globular Cluster Lab - Explore scatter view & Cluster Inspector */
(function (G) {
    'use strict';
    if (!G || !G.ready) return;
    const {
        DATA, state, VARS, SHORT, KEYS, PRESETS, FILTERS,
        $, num, sorted, quant, fmt, atCanvas, nearestIn,
        cssVar, isDark, activeClusters, toggleCompare,
        cmapColor, exportCanvasPNG, openExportMenu, spearman, summaryStats, computeKDE,
        selection, setup, limits, scaler, ticks, showTip, hideTip,
        updateAssumedAge, applyCustomAxis,
        getNote, setNote, getTags, addTag, removeTag, hasAnnotation
    } = G;

    let zoom = null, drag = null, pts = [], view = null;

    // =========================================================================
    // TAB 1: EXPLORE (SCATTER + MARGINALS + AUTO REF LINES + MULTI-COMPARE)
    // =========================================================================
    function drawContours2D(g, d, sx, sy, m, plotW, plotH, dark) {
        if (d.length < 15) return;
        const nx = 28, ny = 24;
        const grid = new Float64Array(nx * ny);
        const ptsPx = d.map(r => [sx(r[$('x').value]), sy(r[$('y').value])]).filter(([px, py]) => isFinite(px) && isFinite(py));
        if (ptsPx.length < 15) return;
        const bwX = plotW * 0.085, bwY = plotH * 0.085;
        let maxV = 0;
        for (let iy = 0; iy < ny; iy++) {
            const gy = m.t + (iy / (ny - 1)) * plotH;
            for (let ix = 0; ix < nx; ix++) {
                const gx = m.l + (ix / (nx - 1)) * plotW;
                let s = 0;
                for (let k = 0; k < ptsPx.length; k++) {
                    const dx = (gx - ptsPx[k][0]) / bwX, dy = (gy - ptsPx[k][1]) / bwY;
                    const r2 = dx * dx + dy * dy;
                    if (r2 < 9) s += Math.exp(-0.5 * r2);
                }
                grid[iy * nx + ix] = s;
                if (s > maxV) maxV = s;
            }
        }
        if (maxV <= 0) return;
        const levels = [0.22, 0.48, 0.74];
        const cols = dark
            ? ['rgba(56,189,248,0.22)', 'rgba(56,189,248,0.38)', 'rgba(167,139,250,0.52)']
            : ['rgba(2,132,199,0.20)', 'rgba(2,132,199,0.36)', 'rgba(124,58,237,0.50)'];
        const interp = (a, b, va, vb, lv) => a + (lv - va) / ((vb - va) || 1e-12) * (b - a);
        const cw = plotW / (nx - 1), ch = plotH / (ny - 1);
        g.save();
        g.lineWidth = 1.15;
        levels.forEach((frac, li) => {
            const lv = frac * maxV;
            g.strokeStyle = cols[li];
            g.beginPath();
            for (let iy = 0; iy < ny - 1; iy++) {
                const y0 = m.t + iy * ch, y1 = y0 + ch;
                for (let ix = 0; ix < nx - 1; ix++) {
                    const x0 = m.l + ix * cw, x1 = x0 + cw;
                    const v00 = grid[iy * nx + ix], v10 = grid[iy * nx + ix + 1];
                    const v01 = grid[(iy + 1) * nx + ix], v11 = grid[(iy + 1) * nx + ix + 1];
                    const segs = [];
                    if ((v00 < lv) !== (v10 < lv)) segs.push([interp(x0, x1, v00, v10, lv), y0]);
                    if ((v10 < lv) !== (v11 < lv)) segs.push([x1, interp(y0, y1, v10, v11, lv)]);
                    if ((v01 < lv) !== (v11 < lv)) segs.push([interp(x0, x1, v01, v11, lv), y1]);
                    if ((v00 < lv) !== (v01 < lv)) segs.push([x0, interp(y0, y1, v00, v01, lv)]);
                    if (segs.length === 2) {
                        g.moveTo(segs[0][0], segs[0][1]); g.lineTo(segs[1][0], segs[1][1]);
                    } else if (segs.length === 4) {
                        g.moveTo(segs[0][0], segs[0][1]); g.lineTo(segs[1][0], segs[1][1]);
                        g.moveTo(segs[2][0], segs[2][1]); g.lineTo(segs[3][0], segs[3][1]);
                    }
                }
            }
            g.stroke();
        });
        g.restore();
    }

    function computeOLS(xs, ys) {
        const n = xs.length;
        if (n < 3) return null;
        let mx = 0, my = 0;
        for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
        mx /= n; my /= n;
        let sxx = 0, sxy = 0, syy = 0;
        for (let i = 0; i < n; i++) {
            const dx = xs[i] - mx, dy = ys[i] - my;
            sxx += dx * dx; sxy += dx * dy; syy += dy * dy;
        }
        if (sxx <= 1e-18) return null;
        const slope = sxy / sxx;
        const intercept = my - slope * mx;
        const r2 = syy > 1e-18 ? (sxy * sxy) / (sxx * syy) : 0;
        return { slope, intercept, r2 };
    }

    function computeTheilSen(xs, ys) {
        const n = xs.length;
        if (n < 3) return null;
        const slopes = [];
        for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
                const dx = xs[j] - xs[i];
                if (Math.abs(dx) > 1e-12) slopes.push((ys[j] - ys[i]) / dx);
            }
        }
        if (!slopes.length) return null;
        slopes.sort((a, b) => a - b);
        const slope = quant(slopes, 0.5);
        const ints = xs.map((x, i) => ys[i] - slope * x).sort((a, b) => a - b);
        return { slope, intercept: quant(ints, 0.5) };
    }

    function drawMain(rows) {
        const [g, W, H] = setup($('main'));
        const x = $('x').value, y = $('y').value, c = $('c').value;
        const logx = $('logx').checked, logy = $('logy').checked;
        const ok = r => num(r[x]) && num(r[y]) && (!logx || r[x] > 0) && (!logy || r[y] > 0);
        const d = rows.filter(ok), all = DATA.filter(ok), rowSet = new Set(rows);
        pts = []; view = null;

        const textCol = cssVar('--text'), dimCol = cssVar('--text-dim'), mutCol = cssVar('--text-muted');
        const gridCol = cssVar('--grid'), accent = cssVar('--accent');

        g.clearRect(0, 0, W, H);
        if (!all.length) { g.fillStyle = dimCol; g.fillText('No valid data (try unchecking log scale).', 24, 40); $('statsLine').textContent = ''; return; }

        const margH = 48, margW = 48, cbarW = c ? 86 : 10;
        const m = { l: 62, r: cbarW + margW + 8, t: 12 + margH, b: 42 };
        const plotW = W - m.l - m.r, plotH = H - m.t - m.b;

        const [x0, x1] = zoom ? zoom.x : limits((d.length ? d : all).map(r => r[x]), x, logx);
        const [y0, y1] = zoom ? zoom.y : limits((d.length ? d : all).map(r => r[y]), y, logy);
        const sx = scaler(x0, x1, m.l, m.l + plotW, logx), sy = scaler(y0, y1, m.t + plotH, m.t, logy);
        view = { sx, sy, m, W, H, x0, x1, y0, y1, logx, logy, plotW, plotH };

        g.fillStyle = isDark() ? 'rgba(2, 6, 23, 0.55)' : 'rgba(241, 245, 249, 0.65)';
        g.fillRect(m.l, m.t, plotW, plotH);

        g.strokeStyle = gridCol; g.fillStyle = mutCol; g.lineWidth = 1;
        g.textAlign = 'center';
        for (const t of ticks(x0, x1, logx)) {
            const px = sx(t); g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
            g.fillText(fmt(t), px, m.t + plotH + 17);
        }
        g.textAlign = 'right';
        for (const t of ticks(y0, y1, logy)) {
            const py = sy(t); g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke();
            g.fillText(fmt(t), m.l - 7, py + 4);
        }
        g.strokeStyle = cssVar('--border-strong'); g.strokeRect(m.l, m.t, plotW, plotH);

        g.fillStyle = textCol; g.font = '600 12px Inter, system-ui, sans-serif'; g.textAlign = 'center';
        g.fillText(VARS[x][0] + (logx ? ' (log)' : ''), m.l + plotW / 2, H - 6);
        g.save(); g.translate(14, m.t + plotH / 2); g.rotate(-Math.PI / 2);
        g.fillText(VARS[y][0] + (logy ? ' (log)' : ''), 0, 0); g.restore();
        g.font = '11.5px Inter, system-ui, sans-serif';

        // Marginal KDEs
        const fX = logx ? Math.log10 : (v => v), fx0 = fX(x0), fx1 = fX(x1);
        const kAllX = computeKDE(all.map(r => fX(r[x])).filter(v => v >= fx0 && v <= fx1), fx0, fx1, 85);
        const kSelX = computeKDE(d.map(r => fX(r[x])).filter(v => v >= fx0 && v <= fx1), fx0, fx1, 85);
        const maxKX = Math.max(1e-9, ...kAllX.map(p => p[1]), ...kSelX.map(p => p[1]));
        const drawMX = (kde, fill, stroke) => {
            if (!kde.length) return;
            g.beginPath();
            kde.forEach(([vx, vy], i) => {
                const px = m.l + (vx - fx0) / (fx1 - fx0) * plotW, py = m.t - 4 - (vy / maxKX) * (margH - 10);
                if (i === 0) { g.moveTo(px, m.t - 4); g.lineTo(px, py); } else g.lineTo(px, py);
            });
            g.lineTo(m.l + plotW, m.t - 4); g.closePath(); g.fillStyle = fill; g.fill(); g.strokeStyle = stroke; g.lineWidth = 1.3; g.stroke();
        };
        drawMX(kAllX, 'rgba(148,163,184,0.1)', 'rgba(148,163,184,0.3)');
        drawMX(kSelX, 'rgba(56,189,248,0.2)', accent);

        const fY = logy ? Math.log10 : (v => v), fy0 = fY(y0), fy1 = fY(y1);
        const kAllY = computeKDE(all.map(r => fY(r[y])).filter(v => v >= fy0 && v <= fy1), fy0, fy1, 85);
        const kSelY = computeKDE(d.map(r => fY(r[y])).filter(v => v >= fy0 && v <= fy1), fy0, fy1, 85);
        const maxKY = Math.max(1e-9, ...kAllY.map(p => p[1]), ...kSelY.map(p => p[1]));
        const baseX = m.l + plotW + 4;
        const drawMY = (kde, fill, stroke) => {
            if (!kde.length) return;
            g.beginPath();
            kde.forEach(([vy, vx], i) => {
                const py = m.t + plotH - (vy - fy0) / (fy1 - fy0) * plotH, px = baseX + (vx / maxKY) * (margW - 10);
                if (i === 0) { g.moveTo(baseX, py); g.lineTo(px, py); } else g.lineTo(px, py);
            });
            g.lineTo(baseX, m.t); g.closePath(); g.fillStyle = fill; g.fill(); g.strokeStyle = stroke; g.lineWidth = 1.3; g.stroke();
        };
        drawMY(kAllY, 'rgba(148,163,184,0.1)', 'rgba(148,163,184,0.3)');
        drawMY(kSelY, 'rgba(56,189,248,0.2)', accent);

        // Highlighted cluster markers on marginals
        const actives = activeClusters();
        actives.forEach(([r, col]) => {
            if (!ok(r)) return;
            const px = sx(r[x]), py = sy(r[y]);
            if (px >= m.l && px <= m.l + plotW) { g.strokeStyle = col; g.lineWidth = 1.6; g.beginPath(); g.moveTo(px, m.t - margH + 6); g.lineTo(px, m.t - 3); g.stroke(); }
            if (py >= m.t && py <= m.t + plotH) { g.strokeStyle = col; g.lineWidth = 1.6; g.beginPath(); g.moveTo(baseX, py); g.lineTo(baseX + margW - 6, py); g.stroke(); }
        });

        const cv = c ? sorted(all.map(r => r[c]).filter(num)) : [];
        const c0 = cv.length ? quant(cv, 0.04) : 0, c1 = cv.length ? quant(cv, 0.96) : 1;

        g.save(); g.beginPath(); g.rect(m.l, m.t, plotW, plotH); g.clip();

        // Automatic physical reference lines
        const ux = VARS[x][4], uy = VARS[y][4];
        g.save();
        if (x !== y && ux === uy && ['kpc','mass','pc','vel','bh','gyr'].includes(ux)) {
            const vLo = Math.max(x0, y0), vHi = Math.min(x1, y1);
            if (vHi > vLo) {
                g.strokeStyle = isDark() ? 'rgba(148,163,184,0.38)' : 'rgba(71,85,105,0.35)';
                g.lineWidth = 1.2; g.setLineDash([5, 4]);
                g.beginPath(); g.moveTo(sx(vLo), sy(vLo)); g.lineTo(sx(vHi), sy(vHi)); g.stroke();
                g.setLineDash([]);
                const mid = logx && logy ? Math.sqrt(vLo * vHi) : (vLo + vHi) / 2;
                g.fillStyle = mutCol; g.font = '10px "Fira Code", ui-monospace, monospace'; g.textAlign = 'left';
                g.fillText('1:1', sx(mid) + 5, sy(mid) - 4);
            }
        }
        if (ux === 'kpc' && 8.18 > x0 && 8.18 < x1) {
            const px = sx(8.18);
            g.strokeStyle = 'rgba(245,158,11,0.38)'; g.lineWidth = 1.1; g.setLineDash([4, 4]);
            g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke(); g.setLineDash([]);
            g.fillStyle = cssVar('--warm'); g.font = '10px "Fira Code", ui-monospace, monospace'; g.textAlign = 'left';
            g.fillText('☉ 8.2', px + 4, m.t + 12);
        }
        if (uy === 'kpc' && 8.18 > y0 && 8.18 < y1) {
            const py = sy(8.18);
            g.strokeStyle = 'rgba(245,158,11,0.38)'; g.lineWidth = 1.1; g.setLineDash([4, 4]);
            g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke(); g.setLineDash([]);
            g.fillStyle = cssVar('--warm'); g.font = '10px "Fira Code", ui-monospace, monospace'; g.textAlign = 'right';
            g.fillText('☉ 8.2', m.l + plotW - 6, py - 4);
        }
        if (x === 'feh' && -1.0 > x0 && -1.0 < x1) {
            const px = sx(-1.0);
            g.strokeStyle = 'rgba(148,163,184,0.32)'; g.lineWidth = 1.1; g.setLineDash([4, 4]);
            g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke(); g.setLineDash([]);
        }
        if (y === 'feh' && -1.0 > y0 && -1.0 < y1) {
            const py = sy(-1.0);
            g.strokeStyle = 'rgba(148,163,184,0.32)'; g.lineWidth = 1.1; g.setLineDash([4, 4]);
            g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke(); g.setLineDash([]);
        }
        // King concentration c = 2.5 core-collapse threshold
        if (x === 'conc' && 2.5 > x0 && 2.5 < x1) {
            const px = sx(2.5);
            g.strokeStyle = 'rgba(251,113,133,0.45)'; g.lineWidth = 1.2; g.setLineDash([5, 4]);
            g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke(); g.setLineDash([]);
            g.fillStyle = cssVar('--coral'); g.font = '10px "Fira Code", ui-monospace, monospace'; g.textAlign = 'left';
            g.fillText('c = 2.5', px + 4, m.t + 12);
        }
        if (y === 'conc' && 2.5 > y0 && 2.5 < y1) {
            const py = sy(2.5);
            g.strokeStyle = 'rgba(251,113,133,0.45)'; g.lineWidth = 1.2; g.setLineDash([5, 4]);
            g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke(); g.setLineDash([]);
            g.fillStyle = cssVar('--coral'); g.font = '10px "Fira Code", ui-monospace, monospace'; g.textAlign = 'right';
            g.fillText('c = 2.5', m.l + plotW - 6, py - 4);
        }
        g.restore();

        // Unselected ghost points
        for (const r of all) {
            if (!rowSet.has(r)) {
                g.fillStyle = isDark() ? 'rgba(148,163,184,0.14)' : 'rgba(100,116,139,0.16)';
                g.beginPath(); g.arc(sx(r[x]), sy(r[y]), 3.2, 0, Math.PI * 2); g.fill();
            }
        }

        // 2D density contours
        if ($('contours') && $('contours').checked && d.length >= 15) {
            drawContours2D(g, d, sx, sy, m, plotW, plotH, isDark());
        }

        // OLS linear fit
        let fitInfo = null;
        if ($('fitLine') && $('fitLine').checked && d.length >= 3) {
            const fxs = d.map(r => logx ? Math.log10(r[x]) : r[x]);
            const fys = d.map(r => logy ? Math.log10(r[y]) : r[y]);
            fitInfo = computeOLS(fxs, fys);
            if (fitInfo) {
                const lx0 = logx ? Math.log10(x0) : x0, lx1 = logx ? Math.log10(x1) : x1;
                const ly0 = fitInfo.slope * lx0 + fitInfo.intercept;
                const ly1 = fitInfo.slope * lx1 + fitInfo.intercept;
                g.save();
                g.strokeStyle = cssVar('--warm'); g.lineWidth = 1.9; g.setLineDash([6, 4]);
                g.beginPath();
                g.moveTo(sx(logx ? 10 ** lx0 : lx0), sy(logy ? 10 ** ly0 : ly0));
                g.lineTo(sx(logx ? 10 ** lx1 : lx1), sy(logy ? 10 ** ly1 : ly1));
                g.stroke(); g.setLineDash([]);
                g.restore();
            }
        }

        // Theil-Sen robust regression fit
        let tsInfo = null;
        if ($('tsLine') && $('tsLine').checked && d.length >= 3) {
            const fxs = d.map(r => logx ? Math.log10(r[x]) : r[x]);
            const fys = d.map(r => logy ? Math.log10(r[y]) : r[y]);
            tsInfo = computeTheilSen(fxs, fys);
            if (tsInfo) {
                const lx0 = logx ? Math.log10(x0) : x0, lx1 = logx ? Math.log10(x1) : x1;
                const ly0 = tsInfo.slope * lx0 + tsInfo.intercept;
                const ly1 = tsInfo.slope * lx1 + tsInfo.intercept;
                g.save();
                g.strokeStyle = cssVar('--green'); g.lineWidth = 1.9; g.setLineDash([3, 3]);
                g.beginPath();
                g.moveTo(sx(logx ? 10 ** lx0 : lx0), sy(logy ? 10 ** ly0 : ly0));
                g.lineTo(sx(logx ? 10 ** lx1 : lx1), sy(logy ? 10 ** ly1 : ly1));
                g.stroke(); g.setLineDash([]);
                g.restore();
            }
        }

        // Running median + IQR
        if ($('med').checked && d.length >= 20) {
            const s = d.slice().sort((p, q) => p[x] - q[x]);
            const nb = Math.min(9, Math.max(5, Math.floor(s.length / 12)));
            const medPts = [], q25Pts = [], q75Pts = [];
            for (let i = 0; i < nb; i++) {
                const b = s.slice(Math.floor(i * s.length / nb), Math.floor((i + 1) * s.length / nb));
                if (!b.length) continue;
                const bx = quant(sorted(b.map(r => r[x])), 0.5), by = sorted(b.map(r => r[y]));
                medPts.push([sx(bx), sy(quant(by, 0.5))]);
                q25Pts.push([sx(bx), sy(quant(by, 0.25))]);
                q75Pts.push([sx(bx), sy(quant(by, 0.75))]);
            }
            if (medPts.length >= 2) {
                g.fillStyle = isDark() ? 'rgba(56,189,248,0.12)' : 'rgba(2,132,199,0.10)';
                g.beginPath();
                q75Pts.forEach(([px, py], i) => i ? g.lineTo(px, py) : g.moveTo(px, py));
                for (let i = q25Pts.length - 1; i >= 0; i--) g.lineTo(q25Pts[i][0], q25Pts[i][1]);
                g.closePath(); g.fill();
                g.strokeStyle = textCol; g.lineWidth = 2;
                g.beginPath(); medPts.forEach(([px, py], i) => i ? g.lineTo(px, py) : g.moveTo(px, py)); g.stroke();
            }
        }

        const inside = r => r[x] >= x0 && r[x] <= x1 && r[y] >= y0 && r[y] <= y1;
        for (const r of d) {
            const px = sx(r[x]), py = sy(r[y]);
            const col = !c ? (isDark() ? 'rgba(56,189,248,0.82)' : 'rgba(2,132,199,0.78)')
                : num(r[c]) ? cmapColor((r[c] - c0) / (c1 - c0 || 1), 0.9) : 'rgba(148,163,184,0.45)';
            g.fillStyle = col; g.beginPath(); g.arc(px, py, 4.6, 0, Math.PI * 2); g.fill();
            g.strokeStyle = isDark() ? 'rgba(2,6,23,0.55)' : 'rgba(255,255,255,0.75)'; g.lineWidth = 0.8; g.stroke();
            if (inside(r)) pts.push([px, py, r]);
        }

        // Model grid
        const parseNodes = id => $(id).value.split(',').filter(s => s.trim() !== '').map(Number).filter(isFinite);
        const gxNodes = parseNodes('gx'), gyNodes = parseNodes('gy');
        if (gxNodes.length && gyNodes.length) {
            g.strokeStyle = cssVar('--warm'); g.lineWidth = 1.8;
            for (const a of gxNodes) for (const b of gyNodes) {
                if ((logx && a <= 0) || (logy && b <= 0)) continue;
                const px = sx(a), py = sy(b);
                g.beginPath(); g.moveTo(px - 6, py); g.lineTo(px + 6, py); g.moveTo(px, py - 6); g.lineTo(px, py + 6); g.stroke();
            }
        }

        // Kick-study sample rings & name tags (Full kick grid = sky-blue, Additional = coral)
        if ($('kickTags').checked) {
            const kickRows = d.filter(r => (r.kick_group === 'main' || r.kick_group === 'extra') && inside(r));
            kickRows.forEach(r => {
                const px = sx(r[x]), py = sy(r[y]);
                const ringCol = r.kick_group === 'main' ? '#8fb0f0' : '#f0858a';
                g.strokeStyle = ringCol; g.lineWidth = 2.2;
                g.beginPath(); g.arc(px, py, 7.2, 0, Math.PI * 2); g.stroke();
                g.font = '600 10.5px Inter, system-ui, sans-serif';
                const lbl = r.Cluster.replace(/_/g, ' ');
                const tw = g.measureText(lbl).width;
                const lx = px + 10 + tw > m.l + plotW ? px - tw - 12 : px + 9;
                const ly = py - 8 < m.t + 12 ? py + 14 : py - 7;
                g.fillStyle = isDark() ? 'rgba(9,12,22,0.82)' : 'rgba(255,255,255,0.88)';
                g.fillRect(lx - 2, ly - 9, tw + 4, 12);
                g.fillStyle = ringCol; g.textAlign = 'left'; g.fillText(lbl, lx, ly + 1);
            });
        }

        // Drop-in CSV / model overlay
        if (state.overlay && state.overlay.rows.length) {
            const ov = state.overlay;
            const oPts = ov.rows
                .filter(r => num(r[x]) && num(r[y]) && (!logx || r[x] > 0) && (!logy || r[y] > 0))
                .map(r => [sx(r[x]), sy(r[y]), r]);
            if (oPts.length) {
                g.save();
                if (ov.connect && oPts.length >= 2) {
                    g.strokeStyle = ov.color || '#22d3ee'; g.lineWidth = 2; g.globalAlpha = 0.85;
                    g.beginPath();
                    oPts.forEach(([px, py], i) => i ? g.lineTo(px, py) : g.moveTo(px, py));
                    g.stroke();
                }
                g.globalAlpha = 1;
                oPts.forEach(([px, py, r], i) => {
                    g.fillStyle = ov.color || '#22d3ee';
                    g.strokeStyle = '#07111f'; g.lineWidth = 1.1;
                    g.beginPath();
                    g.moveTo(px, py - 5.2); g.lineTo(px + 5.2, py); g.lineTo(px, py + 5.2); g.lineTo(px - 5.2, py); g.closePath();
                    g.fill(); g.stroke();
                    if (oPts.length <= 12 || i === 0 || i === oPts.length - 1) {
                        g.font = '600 10.5px "Fira Code", ui-monospace, monospace';
                        g.fillStyle = ov.color || '#22d3ee'; g.textAlign = 'left';
                        g.fillText(String(r.Cluster || ''), px + 7, py - 4);
                    }
                });
                g.restore();
            }
        }

        // Highlight selected + compared clusters
        actives.forEach(([r, col]) => {
            if (!ok(r)) return;
            const px = sx(r[x]), py = sy(r[y]);
            g.strokeStyle = col; g.lineWidth = 2.4;
            g.beginPath(); g.arc(px, py, 8.5, 0, Math.PI * 2); g.stroke();
            g.font = '600 11.5px Inter, system-ui, sans-serif';
            const tw = g.measureText(r.Cluster).width;
            const lx = px + 12 + tw > m.l + plotW ? px - tw - 15 : px + 11;
            const ly = py - 10 < m.t + 12 ? py + 15 : py - 9;
            g.fillStyle = isDark() ? 'rgba(9,12,22,0.9)' : 'rgba(255,255,255,0.92)';
            g.fillRect(lx - 3, ly - 10, tw + 6, 14);
            g.fillStyle = col; g.textAlign = 'left'; g.fillText(r.Cluster, lx, ly + 1);
        });

        if (drag && drag.x2 != null) {
            g.fillStyle = 'rgba(56,189,248,0.12)'; g.strokeStyle = accent; g.lineWidth = 1.2;
            g.fillRect(drag.x, drag.y, drag.x2 - drag.x, drag.y2 - drag.y);
            g.strokeRect(drag.x, drag.y, drag.x2 - drag.x, drag.y2 - drag.y);
        }
        g.restore();

        if (c && cv.length) {
            const cbX = W - 78, cbY = m.t + 6, cbH = Math.min(220, plotH - 20);
            for (let i = 0; i < 100; i++) { g.fillStyle = cmapColor(i / 99); g.fillRect(cbX, cbY + (99 - i) / 100 * cbH, 11, cbH / 98 + 1); }
            g.strokeStyle = cssVar('--border-strong'); g.strokeRect(cbX, cbY, 11, cbH);
            g.fillStyle = dimCol; g.textAlign = 'left'; g.font = '10px "Fira Code", ui-monospace, monospace';
            g.fillText(fmt(c1), cbX + 15, cbY + 8);
            g.fillText(fmt((c0 + c1) / 2), cbX + 15, cbY + cbH / 2 + 3.5);
            g.fillText(fmt(c0), cbX + 15, cbY + cbH);
            g.save(); g.translate(W - 9, cbY + cbH / 2); g.rotate(-Math.PI / 2);
            g.textAlign = 'center'; g.fillStyle = textCol; g.font = '600 11px Inter, system-ui, sans-serif';
            g.fillText(VARS[c][0], 0, 0); g.restore();
        }

        const [rs, n] = spearman(rows, x, y);
        const fitTxt = fitInfo ? ` · OLS <b>${fitInfo.slope.toFixed(2)}</b> (R² ${fitInfo.r2.toFixed(2)})` : '';
        const tsTxt = tsInfo ? ` · TS <b>${tsInfo.slope.toFixed(2)}</b>` : '';
        $('statsLine').innerHTML = `N = <b>${n}</b> · r<sub>s</sub> = <b>${rs == null ? '–' : rs.toFixed(2)}</b>${fitTxt}${tsTxt}`;
        $('resetZoom').style.display = zoom ? 'inline-flex' : 'none';
    }

    function updateContextStrip(rows) {
        const clrSel = $('ctxClearSel');
        if (state.selected) {
            $('ctxName').textContent = state.selected.Cluster;
            $('ctxStats').textContent = `M ${fmt(state.selected.m5)}×10⁵ M☉ · [Fe/H] ${fmt(state.selected.feh)} · R_circ ${fmt(state.selected.R_mean)} kpc · r_c/r_h ${fmt(state.selected.core)}`;
            const link = $('ctxBaumgardt');
            if (state.selected.url) { link.href = state.selected.url; link.style.display = 'inline-flex'; }
            else link.style.display = 'none';
            if (clrSel) clrSel.style.display = 'inline-flex';
        } else {
            $('ctxName').textContent = 'No cluster selected';
            $('ctxStats').textContent = 'Click any dot or search above';
            $('ctxBaumgardt').style.display = 'none';
            if (clrSel) clrSel.style.display = state.compared.length ? 'inline-flex' : 'none';
        }
        const cmpPill = $('ctxCmpPill');
        if (cmpPill) {
            const nCmp = state.compared.length;
            cmpPill.style.display = nCmp ? 'inline-flex' : 'none';
            if (nCmp) cmpPill.textContent = `${nCmp} compared →`;
        }
        const isFiltered = rows.length < DATA.length;
        $('ctxFilterPill').classList.toggle('visible', isFiltered);
        if (isFiltered) {
            const parts = [`${rows.length}/${DATA.length} shown`];
            if (state.brush) parts.push(`brush: ${SHORT[state.brush.key]}`);
            $('ctxFilterText').textContent = parts.join(' · ');
        }
    }

    // =========================================================================
    // CLUSTER INSPECTOR
    // =========================================================================
    function clusterSummaryText(r) {
        const parts = [];
        if (num(r.R_mean)) parts.push(r.R_mean < 4 ? 'Bulge / Inner' : r.R_mean < 15 ? 'Disk / Inner Halo' : 'Outer Halo');
        if (num(r.feh)) parts.push(r.feh < -1.0 ? 'Metal-poor' : 'Metal-rich');
        if (num(r.ecc)) parts.push(r.ecc > 0.7 ? 'Radial orbit' : r.ecc < 0.3 ? 'Near-circular' : 'Moderate ecc');
        if (num(r.core)) { if (r.core < 0.1) parts.push('Core-collapsed'); else if (r.core > 0.32) parts.push('Fluffy core'); }
        return parts.join(' · ');
    }

    function findTwins(target, k = 3) {
        const feats = ['R_mean', 'ecc', 'm5', 'feh', 'rh_m', 'core', 'mu'], logs = new Set(['R_mean', 'm5', 'rh_m']);
        const stats = {};
        for (const f of feats) stats[f] = summaryStats(DATA.map(r => r[f]).filter(v => num(v) && (!logs.has(f) || v > 0)).map(v => logs.has(f) ? Math.log10(v) : v));
        return DATA.filter(r => r.Cluster !== target.Cluster).map(r => {
            let dist = 0, cnt = 0;
            for (const f of feats) {
                const a = target[f], b = r[f];
                if (num(a) && num(b) && (!logs.has(f) || (a > 0 && b > 0))) {
                    const va = logs.has(f) ? Math.log10(a) : a, vb = logs.has(f) ? Math.log10(b) : b;
                    dist += ((va - vb) / (stats[f].std || 1)) ** 2; cnt++;
                }
            }
            return [cnt >= 4 ? Math.sqrt(dist / cnt) : 999, r];
        }).sort((a, b) => a[0] - b[0]).slice(0, k);
    }

    function drawMiniOrbit(cv, list) {
        const [g, W, H] = setup(cv); g.clearRect(0, 0, W, H);
        const valid = list.filter(([r]) => num(r.R_Per) && num(r.R_Apo));
        if (!valid.length) { g.fillStyle = cssVar('--text-muted'); g.fillText('No orbit data', 12, H / 2); return; }
        const maxR = Math.max(10, ...valid.map(([r]) => r.R_Apo * 1.15));
        const cx = W / 2, cy = H / 2 - 4, scale = (Math.min(W, H) / 2 - 14) / maxR;
        g.strokeStyle = 'rgba(245,158,11,0.35)'; g.setLineDash([3, 3]); g.lineWidth = 1;
        g.beginPath(); g.arc(cx, cy, 8.18 * scale, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
        g.fillStyle = '#fcd34d'; g.beginPath(); g.arc(cx, cy, 2.8, 0, Math.PI * 2); g.fill();
        valid.slice().reverse().forEach(([r, col, isMain]) => {
            const a = (r.R_Per + r.R_Apo) / 2, e = (r.R_Apo - r.R_Per) / (r.R_Apo + r.R_Per || 1);
            const b = a * Math.sqrt(Math.max(0.01, 1 - e * e)), c = a * e;
            g.strokeStyle = col; g.lineWidth = isMain ? 1.8 : 1.3;
            g.beginPath(); g.ellipse(cx - c * scale, cy, a * scale, b * scale, 0, 0, Math.PI * 2); g.stroke();
            if (num(r.R_GC)) {
                const rC = Math.max(r.R_Per, Math.min(r.R_Apo, r.R_GC));
                const nu = Math.acos(e > 1e-4 ? Math.max(-1, Math.min(1, (a * (1 - e * e) / rC - 1) / e)) : 0);
                g.fillStyle = '#fff'; g.strokeStyle = col; g.lineWidth = 1.5;
                g.beginPath(); g.arc(cx + rC * Math.cos(nu) * scale, cy - rC * Math.sin(nu) * scale, isMain ? 3.5 : 2.8, 0, Math.PI * 2); g.fill(); g.stroke();
            }
        });
        const primary = valid[0][0];
        g.fillStyle = cssVar('--text-muted'); g.font = '10.5px "Fira Code", ui-monospace, monospace'; g.textAlign = 'center';
        g.fillText(`${fmt(primary.R_Per)} – ${fmt(primary.R_Apo)} kpc`, W / 2, H - 4);
    }

    function drawMiniStructure(cv, r) {
        const [g, W, H] = setup(cv); g.clearRect(0, 0, W, H);
        if (!num(r.rh_m)) { g.fillStyle = cssVar('--text-muted'); g.fillText('No structure data', 12, H / 2); return; }
        const cx = W / 2, cy = H / 2 - 4, maxPx = Math.min(W, H) / 2 - 14;
        const rJ = num(r.rJ_mean) ? r.rJ_mean : r.rh_m * 8;
        const radH = Math.max(5, maxPx * Math.sqrt(r.rh_m / rJ));
        const radC = num(r.rc) ? Math.max(2, maxPx * Math.sqrt(r.rc / rJ)) : 3;
        g.strokeStyle = 'rgba(148,163,184,0.45)'; g.setLineDash([4, 3]); g.lineWidth = 1.1;
        g.beginPath(); g.arc(cx, cy, maxPx, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
        g.fillStyle = 'rgba(56,189,248,0.18)'; g.strokeStyle = cssVar('--accent'); g.lineWidth = 1.4;
        g.beginPath(); g.arc(cx, cy, radH, 0, Math.PI * 2); g.fill(); g.stroke();
        g.fillStyle = 'rgba(251,113,133,0.65)'; g.strokeStyle = cssVar('--coral'); g.lineWidth = 1.1;
        g.beginPath(); g.arc(cx, cy, radC, 0, Math.PI * 2); g.fill(); g.stroke();
        g.fillStyle = cssVar('--text-muted'); g.font = '10.5px "Fira Code", ui-monospace, monospace'; g.textAlign = 'center';
        g.fillText(`${fmt(r.rc)} / ${fmt(r.rh_m)} / ${fmt(r.rJ_mean)} pc`, W / 2, H - 4);
    }

    function _showDetail() {
        if (!state.selected) {
            $('who').textContent = 'Cluster';
            $('orbitJumpBtn').style.display = 'none';
            if ($('galleryJumpBtn')) $('galleryJumpBtn').style.display = 'none';
            $('detail').innerHTML = '<p class="gce-muted">Click any cluster in a plot or search above.</p>';
            return;
        }
        const kickBadge = state.selected.kick_group === 'main'
            ? '<span class="gce-kick-badge main">Full kick grid</span>'
            : state.selected.kick_group === 'extra'
                ? '<span class="gce-kick-badge extra">Additional sample</span>'
                : '';
        $('who').innerHTML = state.selected.Cluster + kickBadge;
        $('orbitJumpBtn').style.display = 'inline-flex';
        if ($('galleryJumpBtn')) $('galleryJumpBtn').style.display = 'inline-flex';

        const actives = activeClusters();
        const isComparing = actives.length > 1;

        let html = `<div class="gce-cl-summary">${clusterSummaryText(state.selected)}</div>`;
        if (state.selected.url) {
            html += `<a class="gce-baumgardt-btn" href="${state.selected.url}" target="_blank" rel="noopener noreferrer">` +
                `<i class="fas fa-external-link-alt" aria-hidden="true"></i> Open on Baumgardt's catalogue</a>`;
        }
        const kp = new URLSearchParams({ cluster: state.selected.Cluster });
        if (num(state.selected.conc)) kp.set('c', state.selected.conc.toFixed(2));
        if (num(state.selected.rc)) kp.set('rc', state.selected.rc.toFixed(2));
        if (num(state.selected.rh_m)) kp.set('rh', state.selected.rh_m.toFixed(2));
        const bkp = new URLSearchParams({ cluster: state.selected.Cluster });
        if (num(state.selected.vesc)) bkp.set('vesc', state.selected.vesc.toFixed(1));
        if (num(state.selected.m5)) bkp.set('m5', state.selected.m5.toFixed(3));
        html += `<div class="gce-tool-links">` +
            `<a href="../tools/king66-viewer.html?${kp}" target="_blank" rel="noopener noreferrer">King profile ↗</a>` +
            `<a href="../tools/kick-estimator.html?${bkp}" target="_blank" rel="noopener noreferrer">Kick retention ↗</a>` +
            `</div>`;
        html += `<div class="gce-cmp-row"><input id="cmpAdd" type="text" list="names" placeholder="Compare with another cluster…" autocomplete="off"></div>`;
        if (isComparing) {
            html += `<div class="gce-cmp-list">` +
                actives.map(([r, col, isMain]) =>
                    `<span class="gce-cmp-item"><span class="gce-cmp-dot" style="background:${col}"></span>${r.Cluster}` +
                    (isMain ? '' : `<button type="button" class="gce-cmp-rm" data-rm="${r.Cluster}" title="Remove">×</button>`) + `</span>`
                ).join('') +
                `<button type="button" class="gce-link-btn" id="cmpClear">Clear</button></div>`;
        }

        html += `<div class="gce-mini-vis-grid">
            <div class="gce-mini-box"><div class="lbl"><span>Orbit</span><span>e = ${fmt(state.selected.ecc)}</span></div><canvas id="miniOrb" height="110"></canvas></div>
            <div class="gce-mini-box"><div class="lbl"><span>Structure</span><span>r<sub>h</sub>/r<sub>J</sub> = ${fmt(state.selected.fill)}</span></div><canvas id="miniStr" height="110"></canvas></div>
        </div>`;

        const groups = ['Orbit', 'Mass & Evolution', 'Structure', 'Dynamics', 'Kinematics', 'Chemistry & BHs'];
        for (const grp of groups) {
            const gKeys = KEYS.filter(k => VARS[k][2] === grp);
            html += `<div class="gce-prop-group">${grp}</div><table class="gce-prop-table">`;
            if (isComparing) {
                html += `<tr><td class="gce-muted">Property</td>` + actives.map(([r, col]) =>
                    `<td class="val" style="color:${col};font-weight:600">${r.Cluster.replace('NGC_', 'N')}</td>`
                ).join('') + `</tr>`;
                for (const k of gKeys) {
                    html += `<tr><td title="${VARS[k][3]}">${SHORT[k]}</td>` + actives.map(([r]) => `<td class="val">${fmt(r[k])}</td>`).join('') + `</tr>`;
                }
            } else {
                for (const k of gKeys) {
                    const v = state.selected[k];
                    const allVals = DATA.map(r => r[k]).filter(num);
                    const pct = num(v) ? Math.round(100 * allVals.filter(a => a <= v).length / allVals.length) : null;
                    html += `<tr>
                        <td title="${VARS[k][3]}">${VARS[k][0]}</td>
                        <td class="val">${fmt(v)}</td>
                        <td class="pbar">${pct != null ? `<div class="gce-bar-track"><div class="gce-bar-fill" style="width:${pct}%"></div></div>` : ''}</td>
                        <td class="val gce-muted" style="width:28px">${pct != null ? pct + '%' : '–'}</td>
                    </tr>`;
                }
            }
            html += `</table>`;
        }

        const twins = findTwins(state.selected, 3);
        const curTags = getTags(state.selected.Cluster);
        const curNote = getNote(state.selected.Cluster);
        const quickTags = ['BH candidate', 'Follow up', 'Core-collapsed', 'Check paper'].filter(t => !curTags.includes(t));
        html += `<div class="gce-prop-group">Research Notes &amp; Tags</div>` +
            `<div class="gce-notes-box">` +
            `<div class="gce-tag-chips">` +
            curTags.map(t => `<span class="gce-tag-chip">${t.replace(/</g, '&lt;')}<button type="button" data-del-tag="${t.replace(/"/g, '&quot;')}" title="Remove tag">×</button></span>`).join('') +
            `</div>` +
            `<div class="gce-tag-add-row"><input id="inspTagInput" type="text" placeholder="Add tag &amp; press Enter…"><button type="button" class="gce-btn gce-btn-sm" id="inspTagBtn">+</button></div>` +
            (quickTags.length ? `<div class="gce-quick-tags">` + quickTags.map(t => `<button type="button" class="gce-qtag" data-qtag="${t}">+ ${t}</button>`).join('') + `</div>` : '') +
            `<textarea id="inspNoteArea" class="gce-note-area" rows="2" placeholder="Personal research notes (saved locally)…">${curNote.replace(/</g, '&lt;')}</textarea>` +
            `</div>`;
        html += `<div class="gce-twins-line"><span class="gce-muted">Similar clusters:</span> ` +
            twins.map(([, r]) => `<button type="button" class="gce-twin-link" data-twin="${r.Cluster}">${r.Cluster}</button>`).join('') +
            `<br><span class="gce-muted">[Fe/H] source: ${state.selected.feh_source || '–'}</span></div>`;

        $('detail').innerHTML = html;

        const clName = state.selected.Cluster;
        const doAddTag = val => {
            if (addTag(clName, val)) { if (G.refreshTagFilter) G.refreshTagFilter(); showDetail(); G.drawAll(); }
        };
        if ($('inspTagInput')) {
            $('inspTagInput').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); doAddTag($('inspTagInput').value); } };
        }
        if ($('inspTagBtn')) $('inspTagBtn').onclick = () => doAddTag($('inspTagInput').value);
        $('detail').querySelectorAll('[data-qtag]').forEach(b => b.onclick = () => doAddTag(b.dataset.qtag));
        $('detail').querySelectorAll('[data-del-tag]').forEach(b => b.onclick = () => {
            removeTag(clName, b.dataset.delTag);
            if (G.refreshTagFilter) G.refreshTagFilter();
            showDetail(); G.drawAll();
        });
        if ($('inspNoteArea')) {
            $('inspNoteArea').oninput = () => { setNote(clName, $('inspNoteArea').value); };
        }

        $('cmpAdd').onchange = () => {
            const q = $('cmpAdd').value.trim().toLowerCase();
            const r = DATA.find(x => x.Cluster.toLowerCase() === q);
            if (r) { $('cmpAdd').value = ''; toggleCompare(r); }
        };
        $('detail').querySelectorAll('[data-rm]').forEach(btn => {
            btn.onclick = () => { state.compared = state.compared.filter(c => c.Cluster !== btn.dataset.rm); showDetail(); G.drawAll(); };
        });
        const clr = $('cmpClear');
        if (clr) clr.onclick = () => { state.compared = []; showDetail(); G.drawAll(); };
        $('detail').querySelectorAll('[data-twin]').forEach(btn => {
            btn.onclick = () => { const r = DATA.find(x => x.Cluster === btn.dataset.twin); if (r) { state.selected = r; showDetail(); G.drawAll(); } };
        });

        drawMiniOrbit($('miniOrb'), actives);
        drawMiniStructure($('miniStr'), state.selected);
    }


    function syncAgeControl() {
        const show = $('x').value === 't_over_trh' || $('y').value === 't_over_trh';
        $('ageWrap').classList.toggle('visible', show);
    }

    function setAxes(x, y, c, lx, ly, note) {
        $('x').value = x; $('y').value = y; $('c').value = c ?? '';
        if (lx != null) $('logx').checked = lx;
        if (ly != null) $('logy').checked = ly;
        if (note) $('presetNote').textContent = note;
        if (x === 't_over_trh' || y === 't_over_trh') $('kickTags').checked = true;
        syncAgeControl();
        zoom = null;
        G.syncBHData();
        G.drawAll();
    }

    function bindExplore() {
        PRESETS.forEach(([name], i) => $('presetSel').add(new Option(name, i)));
        $('presetSel').onchange = () => {
            const [, x, y, c, lx, ly, note] = PRESETS[+$('presetSel').value];
            setAxes(x, y, c, lx, ly, note);
        };
        ['x','y','c','logx','logy','med','kickTags','fitLine','tsLine','contours'].forEach(id => {
            if ($(id)) $(id).onchange = () => {
                if (id !== 'med' && id !== 'kickTags' && id !== 'fitLine' && id !== 'tsLine' && id !== 'contours') zoom = null;
                syncAgeControl();
                if (id === 'x' || id === 'y' || id === 'c') G.syncBHData();
                G.drawAll();
            };
        });
        if ($('fxToggle') && $('fxRow')) {
            $('fxToggle').onclick = () => { $('fxRow').classList.toggle('open'); $('fxToggle').classList.toggle('active'); };
        }
        const ensureCustomOpt = (selId, slot, expr) => {
            const sel = $(selId);
            let opt = Array.from(sel.options).find(o => o.value === slot);
            if (!opt) { opt = new Option('fx: ' + expr, slot); sel.add(opt, 0); }
            else opt.text = 'fx: ' + expr;
            sel.value = slot;
        };
        if ($('fxApply')) {
            $('fxApply').onclick = () => {
                const err = $('fxErr'); if (err) err.textContent = '';
                const ex = $('fxInputX') ? $('fxInputX').value.trim() : '';
                const ey = $('fxInputY') ? $('fxInputY').value.trim() : '';
                try {
                    if (ex) { applyCustomAxis('_fx', ex); ensureCustomOpt('x', '_fx', ex); $('logx').checked = false; }
                    if (ey) { applyCustomAxis('_fy', ey); ensureCustomOpt('y', '_fy', ey); $('logy').checked = false; }
                    zoom = null; G.drawAll();
                } catch (e) {
                    if (err) err.textContent = e.message;
                }
            };
        }
        if ($('fxClear')) {
            $('fxClear').onclick = () => {
                if ($('fxInputX')) $('fxInputX').value = '';
                if ($('fxInputY')) $('fxInputY').value = '';
                if ($('fxErr')) $('fxErr').textContent = '';
                ['x', 'y'].forEach((sid, idx) => {
                    const slot = idx ? '_fy' : '_fx';
                    const sel = $(sid);
                    const opt = Array.from(sel.options).find(o => o.value === slot);
                    if (opt) opt.remove();
                    if (sel.value === slot) sel.value = idx ? 'rh_m' : 'R_mean';
                });
                state.customAxes._fx = null; state.customAxes._fy = null;
                zoom = null; G.drawAll();
            };
        }
        $('swapAxes').onclick = () => {
            const tx = $('x').value, ty = $('y').value, tlx = $('logx').checked, tly = $('logy').checked;
            $('x').value = ty; $('y').value = tx; $('logx').checked = tly; $('logy').checked = tlx;
            zoom = null; syncAgeControl(); G.drawAll();
        };
        $('resetZoom').onclick = () => { zoom = null; drawMain(selection()); };
        $('ageSlider').oninput = () => { updateAssumedAge(+$('ageSlider').value); showDetail(); G.drawAll(); };
        $('orbitJumpBtn').onclick = () => G.switchTab('orbits');
        if ($('galleryJumpBtn')) $('galleryJumpBtn').onclick = () => {
            if (state.selected && G.openGalleryDossier) { G.switchTab('gallery'); G.openGalleryDossier(state.selected); }
            else G.switchTab('gallery');
        };
        $('saveScatter').onclick = e => {
            e.stopPropagation();
            openExportMenu($('saveScatter'), 'main', `gc_${$('x').value}_vs_${$('y').value}`, () => drawMain(selection()), () => ({
                title: `${VARS[$('y').value][0]} vs ${VARS[$('x').value][0]}`
            }));
        };

        // Scatter canvas interactions
        $('main').onmousedown = e => { const [x, y] = atCanvas($('main'), e); drag = { x, y }; };
        $('main').onmousemove = e => {
            const [px, py] = atCanvas($('main'), e);
            if (drag) { drag.x2 = px; drag.y2 = py; drawMain(selection()); return; }
            const r = nearestIn(pts, px, py, 13);
            if (r) showTip(e, r.Cluster, [...new Set([$('x').value, $('y').value, $('c').value].filter(Boolean))].map(k => [VARS[k][0], fmt(r[k])]));
            else hideTip();
        };
        $('main').onmouseleave = () => { hideTip(); drag = null; };
        $('main').onmouseup = e => {
            const [px, py] = atCanvas($('main'), e), d = drag; drag = null;
            if (!d || !view) return;
            if (Math.abs(px - d.x) > 10 && Math.abs(py - d.y) > 10) {
                zoom = { x: sorted([view.sx.inv(d.x), view.sx.inv(px)]), y: sorted([view.sy.inv(d.y), view.sy.inv(py)]) }; drawMain(selection());
            } else {
                const r = nearestIn(pts, px, py, 13);
                if (r) {
                    if ((e.ctrlKey || e.metaKey) && r.url) window.open(r.url, '_blank', 'noopener,noreferrer');
                    else if (e.shiftKey) toggleCompare(r);
                    else { state.selected = r; showDetail(); G.drawAll(); }
                } else drawMain(selection());
            }
        };
        $('main').ondblclick = () => { zoom = null; drawMain(selection()); };
        let mainWheelRaf = null;
        if (G.attachWheelZoom) {
            const zoomAxis = (v0, v1, cur, frac, scale, isLog) => {
                if (isLog && v0 > 0 && v1 > 0 && cur > 0) {
                    const l0 = Math.log10(v0), l1 = Math.log10(v1), lc = Math.log10(cur);
                    const span = Math.max(0.04, Math.min(14, (l1 - l0) * scale));
                    return [Math.pow(10, lc - frac * span), Math.pow(10, lc + (1 - frac) * span)];
                }
                const span = Math.max(1e-6, (v1 - v0) * scale);
                return [cur - frac * span, cur + (1 - frac) * span];
            };
            G.attachWheelZoom($('main'), (scale, e) => {
                if (!view) return;
                const [px, py] = atCanvas($('main'), e);
                const { sx, sy, m, plotW, plotH, logx, logy } = view;
                const [cx0, cx1] = zoom ? zoom.x : [view.x0, view.x1];
                const [cy0, cy1] = zoom ? zoom.y : [view.y0, view.y1];
                const fx = Math.max(0, Math.min(1, (px - m.l) / plotW));
                const fy = Math.max(0, Math.min(1, (m.t + plotH - py) / plotH));
                zoom = {
                    x: zoomAxis(cx0, cx1, sx.inv(px), fx, scale, logx),
                    y: zoomAxis(cy0, cy1, sy.inv(py), fy, scale, logy)
                };
                if (!mainWheelRaf) mainWheelRaf = requestAnimationFrame(() => { mainWheelRaf = null; drawMain(selection()); });
            }, {
                allow: e => {
                    if (!view) return false;
                    const [px, py] = atCanvas($('main'), e);
                    const { m, plotW, plotH } = view;
                    return px >= m.l && px <= m.l + plotW && py >= m.t && py <= m.t + plotH;
                }
            });
        }
    }

    function showDetail() {
        _showDetail();
        if (state.selected && !state.bhScoresMerged) {
            G.ensureBHScripts().then(() => { _showDetail(); }).catch(() => {});
        }
    }

    G.drawMain = drawMain;
    G.updateContextStrip = updateContextStrip;
    G.showDetail = showDetail;
    G.findTwins = findTwins;
    G.setAxes = setAxes;
    G.syncAgeControl = syncAgeControl;
    G.clearZoom = () => { zoom = null; };
    G.hasZoom = () => !!zoom;
    G.bindExplore = bindExplore;
})(window.GCE);
