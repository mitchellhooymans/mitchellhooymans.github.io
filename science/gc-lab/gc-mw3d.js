/* Globular Cluster Lab — Fast 60 FPS Interactive 3D Milky Way Viewer (Canvas2D perspective) */
(function (G) {
    'use strict';
    if (!G || !G.ready) return;
    const {
        DATA, state, VARS,
        $, num, sorted, quant, fmt, atCanvas, nearestIn,
        cssVar, isDark, activeClusters, toggleCompare,
        cmapColor, openExportMenu, renderColorbar,
        selection, setup, showTip, hideTip, haloText
    } = G;

    let yaw = 0.68;      // azimuth (rad)
    let pitch = 0.42;    // elevation (rad), clamped [-1.45, 1.45]
    let zoom = 1.0;
    let spinning = false;
    let spinRaf = null;
    let lastTs = 0;
    let dragging = null;
    let didDrag = false;
    let hitPts = [];
    let lastColKey = undefined;
    let dragRaf = null;
    let wheelTimer = null;
    let galaxyTex = null;     // { img, halfKpc, size, ready, edge: { img, w, h, halfZ, ready } | null }
    let texScratch = null;    // reusable offscreen canvas for seamless mesh compositing

    function smoothstep(e0, e1, x) {
        const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
        return t * t * (3 - 2 * t);
    }

    function warpZ(rKpc, sinPhi) {
        return rKpc > 6.8 ? 0.112 * (rKpc - 6.8) * sinPhi : 0;
    }

    function getGalaxyTex() {
        if (galaxyTex !== null) return galaxyTex;
        const raw = window.GC_MW_TEXTURE;
        if (!raw || !raw.src) { galaxyTex = false; return false; }
        const onLoad = () => { if (state.activeTab === 'mw3d') drawMW3D(selection()); };
        const img = new Image();
        const entry = { img, halfKpc: raw.halfKpc || 20, size: raw.size || 1024, ready: false, edge: null };
        img.onload = () => { entry.ready = true; onLoad(); };
        img.src = raw.src;
        if (raw.edge && raw.edge.src) {
            const eimg = new Image();
            const eEntry = { img: eimg, w: raw.edge.w || 1024, h: raw.edge.h || 384, halfZ: raw.edge.halfZ || 7.5, ready: false };
            eimg.onload = () => { eEntry.ready = true; onLoad(); };
            eimg.src = raw.edge.src;
            entry.edge = eEntry;
        }
        galaxyTex = entry;
        return entry;
    }

    function drawTexturedTri(ctx, img, x0, y0, u0, v0, x1, y1, u1, v1, x2, y2, u2, v2) {
        const du1 = u1 - u0, dv1 = v1 - v0;
        const du2 = u2 - u0, dv2 = v2 - v0;
        const det = du1 * dv2 - du2 * dv1;
        if (Math.abs(det) < 1e-4) return;
        const dx1 = x1 - x0, dy1 = y1 - y0;
        const dx2 = x2 - x0, dy2 = y2 - y0;
        // Skip degenerate slivers (nearly edge-on)
        if (Math.abs(dx1 * dy2 - dx2 * dy1) < 0.25) return;

        // Expand clip triangle slightly outward from centroid to prevent hairline seams
        const cx = (x0 + x1 + x2) / 3, cy = (y0 + y1 + y2) / 3;
        const pad = 0.85;
        const ex0 = x0 - cx, ey0 = y0 - cy, l0 = Math.hypot(ex0, ey0) || 1;
        const ex1 = x1 - cx, ey1 = y1 - cy, l1 = Math.hypot(ex1, ey1) || 1;
        const ex2 = x2 - cx, ey2 = y2 - cy, l2 = Math.hypot(ex2, ey2) || 1;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(x0 + ex0 / l0 * pad, y0 + ey0 / l0 * pad);
        ctx.lineTo(x1 + ex1 / l1 * pad, y1 + ey1 / l1 * pad);
        ctx.lineTo(x2 + ex2 / l2 * pad, y2 + ey2 / l2 * pad);
        ctx.closePath();
        ctx.clip();

        const a = (dx1 * dv2 - dx2 * dv1) / det;
        const b = (dy1 * dv2 - dy2 * dv1) / det;
        const c = (dx2 * du1 - dx1 * du2) / det;
        const d = (dy2 * du1 - dy1 * du2) / det;
        const e = x0 - a * u0 - c * v0;
        const f = y0 - b * u0 - d * v0;
        ctx.transform(a, b, c, d, e, f);
        ctx.drawImage(img, 0, 0);
        ctx.restore();
    }

    function compositeScratch(g, dark, alpha) {
        g.save();
        if (dark) {
            g.globalCompositeOperation = 'screen';
            g.globalAlpha = alpha;
            g.drawImage(texScratch, 0, 0);
        } else {
            g.globalCompositeOperation = 'multiply';
            g.globalAlpha = alpha * 0.5;
            if ('filter' in g) g.filter = 'invert(1) saturate(0.6) contrast(1.1)';
            g.drawImage(texScratch, 0, 0);
        }
        g.restore();
    }

    function drawGalaxyDisk3D(g, W, H, proj, scaleKpc, dark, lowDetail) {
        const tex = getGalaxyTex();
        if (!tex || (!tex.ready && (!tex.edge || !tex.edge.ready))) return;

        const half = tex.halfKpc;
        const effScale = scaleKpc / zoom;
        const absSinP = Math.abs(Math.sin(pitch));
        const topAlpha = 0.96 * smoothstep(0.02, 0.48, absSinP);
        const edgeAlpha = 0.98 * (1 - smoothstep(0.04, 0.84, absSinP));

        if (!texScratch) texScratch = document.createElement('canvas');
        if (texScratch.width !== W) texScratch.width = W;
        if (texScratch.height !== H) texScratch.height = H;
        const sg = texScratch.getContext('2d');

        // 1. Perspective-projected ESA/Gaia face-on 1024x1024 mesh with matched outer warp
        if (tex.ready && topAlpha > 0.01) {
            const S = tex.size;
            const N = effScale > 110 ? 4 : (effScale > 65 ? 6 : (lowDetail ? 8 : 14));
            const step = (2 * half) / N;
            const uvStep = S / N;
            const grid = new Array((N + 1) * (N + 1));

            for (let j = 0; j <= N; j++) {
                const Y = half - j * step;
                for (let i = 0; i <= N; i++) {
                    const X = -half + i * step;
                    const R = Math.hypot(X, Y);
                    const Z = warpZ(R, R > 1e-6 ? Y / R : 0);
                    const [px, py] = proj(X, Y, Z);
                    grid[j * (N + 1) + i] = [px, py, i * uvStep, j * uvStep, R];
                }
            }

            sg.clearRect(0, 0, W, H);
            const rSkip = half * 1.12;
            for (let j = 0; j < N; j++) {
                for (let i = 0; i < N; i++) {
                    const p00 = grid[j * (N + 1) + i];
                    const p10 = grid[j * (N + 1) + i + 1];
                    const p01 = grid[(j + 1) * (N + 1) + i];
                    const p11 = grid[(j + 1) * (N + 1) + i + 1];
                    if (p00[4] > rSkip && p10[4] > rSkip && p01[4] > rSkip && p11[4] > rSkip) continue;
                    const minX = Math.min(p00[0], p10[0], p01[0], p11[0]);
                    const maxX = Math.max(p00[0], p10[0], p01[0], p11[0]);
                    const minY = Math.min(p00[1], p10[1], p01[1], p11[1]);
                    const maxY = Math.max(p00[1], p10[1], p01[1], p11[1]);
                    if (maxX < 0 || minX > W || maxY < 0 || minY > H) continue;

                    drawTexturedTri(sg, tex.img, p00[0], p00[1], p00[2], p00[3], p10[0], p10[1], p10[2], p10[3], p11[0], p11[1], p11[2], p11[3]);
                    drawTexturedTri(sg, tex.img, p00[0], p00[1], p00[2], p00[3], p11[0], p11[1], p11[2], p11[3], p01[0], p01[1], p01[2], p01[3]);
                }
            }
            compositeScratch(g, dark, topAlpha);
        }

        // 2. Camera-facing vertical ESA/Gaia edge-on 1024x384 mesh (locked to the exact same 3D warp!)
        if (tex.edge && tex.edge.ready && edgeAlpha > 0.01) {
            const e = tex.edge;
            const NX = effScale > 100 ? 6 : (lowDetail ? 10 : 14);
            const NZ = 2;
            const cy = Math.cos(yaw), sy = Math.sin(yaw);
            const grid = new Array((NZ + 1) * (NX + 1));

            for (let j = 0; j <= NZ; j++) {
                const vf = j / NZ;
                const zFlat = e.halfZ * (1 - 2 * vf);
                for (let i = 0; i <= NX; i++) {
                    const uf = i / NX;
                    const s = half * (2 * uf - 1);
                    const X = s * cy;
                    const Y = -s * sy;
                    const R = Math.abs(s);
                    const Z = zFlat + warpZ(R, R > 1e-6 ? Y / R : 0);
                    const [px, py] = proj(X, Y, Z);
                    grid[j * (NX + 1) + i] = [px, py, uf * e.w, vf * e.h];
                }
            }

            sg.clearRect(0, 0, W, H);
            for (let j = 0; j < NZ; j++) {
                for (let i = 0; i < NX; i++) {
                    const p00 = grid[j * (NX + 1) + i];
                    const p10 = grid[j * (NX + 1) + i + 1];
                    const p01 = grid[(j + 1) * (NX + 1) + i];
                    const p11 = grid[(j + 1) * (NX + 1) + i + 1];
                    const minX = Math.min(p00[0], p10[0], p01[0], p11[0]);
                    const maxX = Math.max(p00[0], p10[0], p01[0], p11[0]);
                    const minY = Math.min(p00[1], p10[1], p01[1], p11[1]);
                    const maxY = Math.max(p00[1], p10[1], p01[1], p11[1]);
                    if (maxX < 0 || minX > W || maxY < 0 || minY > H) continue;

                    drawTexturedTri(sg, e.img, p00[0], p00[1], p00[2], p00[3], p10[0], p10[1], p10[2], p10[3], p11[0], p11[1], p11[2], p11[3]);
                    drawTexturedTri(sg, e.img, p00[0], p00[1], p00[2], p00[3], p11[0], p11[1], p11[2], p11[3], p01[0], p01[1], p01[2], p01[3]);
                }
            }
            // At mid-tilt angles, smoothly feather the outer edge-on disk wings away so only
            // the lush 3D golden bulge & halo rises out of the spiral plane (zero hard line seam).
            const bulgeOnly = smoothstep(0.10, 0.56, absSinP);
            if (bulgeOnly > 0.01) {
                const [gx, gy, , gp] = proj(0, 0, 0);
                const f = Math.min(W, H) * 0.46 * zoom / scaleKpc;
                const rx = Math.max(12, (20 - 12.2 * bulgeOnly) * f * gp);
                const ry = Math.max(8, (7.6 - 2.6 * bulgeOnly) * f * gp);
                sg.save();
                sg.globalCompositeOperation = 'destination-in';
                sg.translate(gx, gy);
                sg.scale(1, ry / rx);
                const mg = sg.createRadialGradient(0, 0, rx * (0.28 + 0.32 * (1 - bulgeOnly)), 0, 0, rx);
                mg.addColorStop(0, 'rgba(0,0,0,1)');
                mg.addColorStop(0.65, 'rgba(0,0,0,0.45)');
                mg.addColorStop(1, 'rgba(0,0,0,0)');
                sg.fillStyle = mg;
                sg.fillRect(-W, -H * (rx / ry), W * 2, H * 2 * (rx / ry));
                sg.restore();
            }
            compositeScratch(g, dark, edgeAlpha);
        }
    }

    function scheduleDraw() {
        if (dragRaf) return;
        dragRaf = requestAnimationFrame(() => {
            dragRaf = null;
            drawMW3D(selection());
        });
    }

    // Precompute logarithmic 2-arm + bar disk geometry (in kpc) once
    const SPIRAL_ARMS = (() => {
        const arms = [];
        for (let a = 0; a < 2; a++) {
            const pts = [];
            const off = a * Math.PI - 0.47;
            for (let i = 0; i <= 54; i++) {
                const t = i / 54;
                const r = 2.6 + t * 13.0;
                const ang = off + t * 3.1; // counter-clockwise outward (trailing clockwise rotation from +Z)
                pts.push([Math.cos(ang) * r, Math.sin(ang) * r, 0]);
            }
            arms.push(pts);
        }
        return arms;
    })();

    const BAR_PTS = (() => {
        const pts = [];
        const beta = 27 * Math.PI / 180;
        const cb = Math.cos(beta), sb = Math.sin(beta);
        for (let i = 0; i <= 28; i++) {
            const th = (i / 28) * Math.PI * 2;
            const lx = 4.2 * Math.cos(th), ly = 1.1 * Math.sin(th);
            pts.push([-lx * cb - ly * sb, lx * sb - ly * cb, 0]);
        }
        return pts;
    })();

    function makeProjector(W, H, scaleKpc) {
        const cy = Math.cos(yaw), sy = Math.sin(yaw);
        const cp = Math.cos(pitch), sp = Math.sin(pitch);
        const f = Math.min(W, H) * 0.46 * zoom / scaleKpc;
        const camDist = scaleKpc * 3.8;
        const ox = W / 2, oy = H / 2;

        return (x, y, z) => {
            // Rotate around Z by yaw, then around X by pitch
            const x1 = x * cy - y * sy;
            const y1 = x * sy + y * cy;
            const z2 = z * cp - y1 * sp;
            const depth = y1 * cp + z * sp; // +depth is toward viewer
            const persp = camDist / Math.max(scaleKpc * 0.4, camDist - depth);
            return [ox + x1 * f * persp, oy - z2 * f * persp, depth, persp];
        };
    }

    function drawRing(g, proj, rKpc, color, lw, dash) {
        g.save();
        g.strokeStyle = color;
        g.lineWidth = lw;
        if (dash) g.setLineDash(dash);
        g.beginPath();
        for (let i = 0; i <= 64; i++) {
            const a = (i / 64) * Math.PI * 2;
            const [px, py] = proj(Math.cos(a) * rKpc, Math.sin(a) * rKpc, 0);
            i ? g.lineTo(px, py) : g.moveTo(px, py);
        }
        g.stroke();
        g.restore();
    }

    function drawPolyline3D(g, proj, pts, color, lw, alpha) {
        if (!pts.length) return;
        g.save();
        g.strokeStyle = color;
        g.lineWidth = lw;
        g.globalAlpha = alpha;
        g.beginPath();
        for (let i = 0; i < pts.length; i++) {
            const [px, py] = proj(pts[i][0], pts[i][1], pts[i][2]);
            i ? g.lineTo(px, py) : g.moveTo(px, py);
        }
        g.stroke();
        g.restore();
    }

    function drawMW3D(rows) {
        const cv = $('mw3dCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv);
        g.clearRect(0, 0, W, H);
        const dark = isDark();
        hitPts = [];

        // Subtle space radial backdrop
        const bg = g.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, Math.max(W, H) * 0.62);
        if (dark) {
            bg.addColorStop(0, '#0d152b');
            bg.addColorStop(0.55, '#060a15');
            bg.addColorStop(1, '#02040a');
        } else {
            bg.addColorStop(0, '#f8fafc');
            bg.addColorStop(1, '#e2e8f0');
        }
        g.fillStyle = bg;
        g.fillRect(0, 0, W, H);

        const colKey = $('mw3dColor') ? $('mw3dColor').value : 'feh';
        const showPop = !$('mw3dPop') || $('mw3dPop').checked;
        const showGalaxy = !$('mw3dGalaxy') || $('mw3dGalaxy').checked;
        const showDisk = !$('mw3dDisk') || $('mw3dDisk').checked;
        const showLmc = !$('mw3dLmc') || $('mw3dLmc').checked;
        const potId = $('mw3dPot') ? $('mw3dPot').value : 'irrgang1';
        const spanKey = $('mw3dSpan') ? $('mw3dSpan').value : 'auto';
        const scaleMode = $('mw3dScale') ? $('mw3dScale').value : '35';
        const scaleKpc = +scaleMode || 35;

        const proj = makeProjector(W, H, scaleKpc);
        if (colKey !== lastColKey) {
            lastColKey = colKey;
            renderColorbar($('mw3dColorbar'), colKey);
        }

        // Coordinate axes triad
        const axLen = Math.min(scaleKpc * 0.9, 40);
        const [ox, oy] = proj(0, 0, 0);
        const axes = [
            [axLen, 0, 0, '+X'],
            [0, axLen, 0, '+Y'],
            [0, 0, axLen * 0.8, '+Z']
        ];
        g.font = '600 10.5px "Fira Code", ui-monospace, monospace';
        axes.forEach(([ax, ay, az, lbl]) => {
            const [px, py] = proj(ax, ay, az);
            g.strokeStyle = dark ? 'rgba(148,163,184,0.22)' : 'rgba(15,23,42,0.2)';
            g.lineWidth = 1;
            g.beginPath(); g.moveTo(ox, oy); g.lineTo(px, py); g.stroke();
            g.textAlign = 'center';
            haloText(g, lbl, px, py - 4, cssVar('--text-muted'));
        });

        // Perspective-projected ESA/Gaia 1024x1024 Milky Way disk + 3D bulge/bar (scaled to R0 = 8.18 kpc)
        if (showGalaxy) {
            const lowDetail = !!(dragging || wheelTimer || spinning);
            drawGalaxyDisk3D(g, W, H, proj, scaleKpc, dark, lowDetail);
        }

        // Galactic disk reference rings (plus synthetic guide arms/bar only when Galaxy image is toggled off)
        if (showDisk) {
            drawRing(g, proj, 5, dark ? 'rgba(148,163,184,0.22)' : 'rgba(15,23,42,0.16)', 1);
            drawRing(g, proj, 8.18, 'rgba(245,158,11,0.52)', 1.2, [4, 3]);
            drawRing(g, proj, 15, dark ? 'rgba(148,163,184,0.28)' : 'rgba(15,23,42,0.2)', 1.1);
            if (scaleKpc >= 35) drawRing(g, proj, 30, dark ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.12)', 1, [5, 4]);
            if (scaleKpc >= 80) drawRing(g, proj, 60, dark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.1)', 1, [6, 5]);
            if (!showGalaxy) {
                SPIRAL_ARMS.forEach(arm => drawPolyline3D(g, proj, arm, dark ? 'rgba(129,140,248,0.34)' : 'rgba(79,70,229,0.26)', 1.4, 1.0));
                drawPolyline3D(g, proj, BAR_PTS, 'rgba(252,211,77,0.42)', 1.3, 1.0);
            }
        }

        // Active cluster integrated 3D orbits (drawn before depth-sorted markers, strided for 60fps)
        const actives = activeClusters();
        const activeMap = new Map(actives.map(([r, col, isMain]) => [r.Cluster, { col, isMain }]));
        actives.slice().reverse().forEach(([r, col, isMain]) => {
            if (!G.integrateOrbit3D || !G.has6D || !G.has6D(r)) return;
            const orb = G.integrateOrbit3D(r, spanKey, potId);
            if (!orb || !orb.pts.length) return;
            const stride = orb.pts.length > 240 ? 2 : 1;
            const sub = [];
            for (let i = 0; i < orb.pts.length; i += stride) sub.push(orb.pts[i]);
            drawPolyline3D(g, proj, sub, col, isMain ? 2.4 : 1.5, isMain ? 0.92 : 0.65);
        });

        // Build depth-sorted draw list (back to front)
        const items = [];
        // GC & Sun
        items.push({ kind: 'gc', x: 0, y: 0, z: 0 });
        items.push({ kind: 'sun', x: -8.18, y: 0, z: 0 });
        if (showLmc && G.getLMCPos) {
            const [lx, ly, lz] = G.getLMCPos(0);
            items.push({ kind: 'lmc', x: lx, y: ly, z: lz });
        }

        const cvVals = colKey ? sorted(DATA.map(r => r[colKey]).filter(num)) : [];
        const c0 = cvVals.length ? quant(cvVals, 0.05) : 0;
        const c1 = cvVals.length ? quant(cvVals, 0.95) : 1;
        const list = (rows || selection()).filter(r => num(r.X) && num(r.Y) && num(r.Z));

        if (showPop) {
            for (const r of list) {
                items.push({ kind: 'cl', r, x: -r.X, y: r.Y, z: r.Z });
            }
        } else {
            actives.forEach(([r]) => {
                if (num(r.X) && num(r.Y) && num(r.Z)) items.push({ kind: 'cl', r, x: -r.X, y: r.Y, z: r.Z });
            });
        }

        const projected = items.map(it => {
            const [px, py, depth, persp] = proj(it.x, it.y, it.z);
            return { it, px, py, depth, persp };
        });
        projected.sort((a, b) => a.depth - b.depth);

        const dotEdge = dark ? 'rgba(255,255,255,0.34)' : 'rgba(15,23,42,0.3)';
        const labels = [];

        for (const { it, px, py, persp } of projected) {
            if (it.kind === 'gc') {
                g.save();
                g.fillStyle = '#fcd34d';
                g.shadowColor = '#fcd34d'; g.shadowBlur = 12;
                g.beginPath(); g.arc(px, py, Math.max(3, 4.4 * persp), 0, Math.PI * 2); g.fill();
                g.restore();
                labels.push(['GC', px + 7, py - 4, '#fcd34d', '700 10.5px "Fira Code", ui-monospace, monospace']);
            } else if (it.kind === 'sun') {
                g.fillStyle = '#f59e0b';
                g.beginPath(); g.arc(px, py, Math.max(2.6, 3.6 * persp), 0, Math.PI * 2); g.fill();
                g.strokeStyle = '#fff'; g.lineWidth = 1; g.stroke();
                labels.push(['☉ Sun', px + 6, py - 4, '#f59e0b', '600 10.5px Inter, system-ui, sans-serif']);
            } else if (it.kind === 'lmc') {
                const rad = Math.max(3.8, 5.2 * persp);
                g.strokeStyle = '#22d3ee'; g.lineWidth = 1.8;
                g.beginPath();
                g.moveTo(px, py - rad); g.lineTo(px + rad, py); g.lineTo(px, py + rad); g.lineTo(px - rad, py); g.closePath();
                g.stroke();
                labels.push(['LMC', px + 8, py + 3, '#22d3ee', '700 10.5px "Fira Code", ui-monospace, monospace']);
            } else {
                const r = it.r;
                const act = activeMap.get(r.Cluster);
                const rad = Math.max(2.2, (act ? (act.isMain ? 6.0 : 5.0) : 3.5) * Math.min(1.4, persp));
                const col = act
                    ? act.col
                    : (colKey && num(r[colKey]) ? cmapColor((r[colKey] - c0) / (c1 - c0 || 1), 0.92) : 'rgba(56,189,248,0.9)');
                g.fillStyle = col;
                g.beginPath(); g.arc(px, py, rad, 0, Math.PI * 2); g.fill();
                g.strokeStyle = act ? '#ffffff' : dotEdge;
                g.lineWidth = act ? 1.5 : 0.65;
                g.stroke();
                if (act) labels.push([r.Cluster, px + rad + 5, py - 3, act.col, '700 11px Inter, system-ui, sans-serif']);
                hitPts.push([px, py, r]);
            }
        }

        // Labels on top with crisp halo
        g.textAlign = 'left';
        labels.forEach(([txt, lx, ly, col, font]) => {
            g.font = font;
            haloText(g, txt, lx, ly, col);
        });

        // Subtle HUD corner hint
        g.font = '10px "Fira Code", ui-monospace, monospace';
        g.textAlign = 'left';
        haloText(g, `±${Math.round(scaleKpc / zoom)} kpc · ${list.length} clusters`, 12, H - 10, cssVar('--text-muted'));
    }

    function setSpin(on) {
        spinning = !!on;
        if ($('mw3dSpin')) $('mw3dSpin').checked = spinning;
        if (spinning) {
            lastTs = performance.now();
            const tick = ts => {
                if (!spinning || state.activeTab !== 'mw3d') { spinRaf = null; return; }
                const dt = Math.min(0.08, (ts - lastTs) / 1000);
                lastTs = ts;
                yaw += dt * 0.28;
                drawMW3D(selection());
                spinRaf = requestAnimationFrame(tick);
            };
            spinRaf = requestAnimationFrame(tick);
        } else if (spinRaf) {
            cancelAnimationFrame(spinRaf);
            spinRaf = null;
        }
    }

    function bindMW3D() {
        ['mw3dPot', 'mw3dSpan', 'mw3dColor', 'mw3dPop', 'mw3dGalaxy', 'mw3dDisk', 'mw3dLmc', 'mw3dScale'].forEach(id => {
            if ($(id)) $(id).onchange = () => {
                if (id === 'mw3dScale') zoom = 1.0;
                if (id === 'mw3dColor') G.syncBHData();
                drawMW3D(selection());
            };
        });
        if ($('mw3dSpin')) $('mw3dSpin').onchange = () => setSpin($('mw3dSpin').checked);
        if ($('mw3dSaveBtn')) {
            $('mw3dSaveBtn').onclick = e => {
                e.stopPropagation();
                openExportMenu($('mw3dSaveBtn'), 'mw3dCanvas', 'gc_milkyway_3d', () => drawMW3D(selection()), () => ({
                    title: '3D Milky Way Globular Cluster System',
                    colKey: $('mw3dColor') ? $('mw3dColor').value || null : null
                }));
            };
        }

        const cv = $('mw3dCanvas');
        if (!cv) return;
        cv.style.cursor = 'grab';
        cv.style.touchAction = 'none';

        cv.addEventListener('pointerdown', e => {
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            dragging = { x: e.clientX, y: e.clientY, yaw0: yaw, pitch0: pitch };
            didDrag = false;
            cv.style.cursor = 'grabbing';
            if (cv.setPointerCapture) cv.setPointerCapture(e.pointerId);
        });
        cv.addEventListener('pointermove', e => {
            if (dragging) {
                const dx = e.clientX - dragging.x, dy = e.clientY - dragging.y;
                if (Math.hypot(dx, dy) > 4) didDrag = true;
                yaw = dragging.yaw0 + dx * 0.007;
                pitch = Math.max(-1.45, Math.min(1.45, dragging.pitch0 + dy * 0.007));
                hideTip();
                scheduleDraw();
                return;
            }
            const [px, py] = atCanvas(cv, e);
            const r = nearestIn(hitPts, px, py, 12);
            if (r) {
                const colKey = $('mw3dColor') ? $('mw3dColor').value : '';
                const rows = [['R_GC', fmt(r.R_GC) + ' kpc'], ['Z', fmt(r.Z) + ' kpc']];
                if (colKey && VARS[colKey]) rows.push([VARS[colKey][0], fmt(r[colKey])]);
                showTip(e, r.Cluster, rows);
            } else {
                hideTip();
            }
        });
        const endDrag = () => {
            const wasDragging = !!dragging;
            dragging = null;
            cv.style.cursor = 'grab';
            if (wasDragging) drawMW3D(selection());
        };
        cv.addEventListener('pointerup', endDrag);
        cv.addEventListener('pointercancel', endDrag);
        cv.addEventListener('pointerleave', () => { if (!dragging) hideTip(); });

        if (G.attachWheelZoom) {
            G.attachWheelZoom(cv, scale => {
                zoom = Math.max(0.25, Math.min(8.0, zoom / scale));
                clearTimeout(wheelTimer);
                wheelTimer = setTimeout(() => { wheelTimer = null; drawMW3D(selection()); }, 140);
                scheduleDraw();
            });
        }

        cv.ondblclick = () => { yaw = 0.68; pitch = 0.42; zoom = 1.0; drawMW3D(selection()); };
        cv.onclick = e => {
            if (didDrag) { didDrag = false; return; }
            const [px, py] = atCanvas(cv, e);
            const r = nearestIn(hitPts, px, py, 12);
            if (r) {
                if (e.shiftKey) toggleCompare(r);
                else { state.selected = r; G.showDetail(); G.drawAll(); }
            }
        };
    }

    G.drawMW3D = drawMW3D;
    G.stopMW3DSpin = () => setSpin(false);
    G.resizeMW3D = () => drawMW3D(selection());
    G.bindMW3D = bindMW3D;
})(window.GCE);
