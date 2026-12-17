/* Globular Cluster Lab - 3D Galactocentric Orbits, MW potentials & integrals of motion */
(function (G) {
    'use strict';
    if (!G || !G.ready) return;
    const {
        DATA, state, VARS, SHORT, COMPARE_COLORS, ORBIT_ANGLES,
        $, num, sorted, quant, fmt, atCanvas, nearestIn,
        cssVar, isDark, activeClusters, toggleCompare,
        cmapColor, exportCanvasPNG, openExportMenu, renderColorbar, selection, setup, scaler, ticks, showTip, hideTip, haloText
    } = G;

    let orbitAnim = false, orbitPhase = 0, orbitRaf = null, lastTs = 0;
    let orbitViewMode = 'split', orbitZoomR = null, lastOrbitMaxR = 25;
    let elzHitPts = [], orbitHitPts = [], rpRaHitPts = [], excHitBars = [], lperpHitPts = [];
    let elzZoom = null, elzDrag = null, elzView = null, elzDragged = false;
    let orbTsMode = 'rz';
    const activePotIds = new Set(['irrgang1', 'irrgang1_bar', 'irrgang1_lmc', 'irrgang2', 'irrgang3', 'bovy14', 'gala17', 'lm10']);
    const ORBIT_CACHE = new Map(), MC_CACHE = new Map(), MW_CACHE = new Map();

    // Official ESA/Gaia/DPAC (Stefan Payne-Wardenaar, 2025) Milky Way maps (CC BY-SA 3.0 IGO)
    // Calibrated against NGC 6715 (Sgr dSph) & heliocentric 5/10/20 kpc rings: half-width = 19.5 kpc
    const MW_IMG_HALF_KPC = 19.5;
    const MW_IMGS = { xy: null, yz: null, xyInv: null, yzInv: null };
    let mwImagesRequested = false;

    function makeInvertedGray(img) {
        const c = document.createElement('canvas'); c.width = 512; c.height = 512;
        const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0, 512, 512);
        const id = ctx.getImageData(0, 0, 512, 512), d = id.data;
        for (let i = 0; i < d.length; i += 4) {
            const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
            const inv = 255 - Math.min(255, lum * 1.15);
            d[i] = d[i + 1] = d[i + 2] = inv;
        }
        ctx.putImageData(id, 0, 0); return c;
    }

    function ensureMWImages() {
        if (mwImagesRequested) return;
        mwImagesRequested = true;
        [['xy', 'images/mw_gaia_faceon.jpg'], ['yz', 'images/mw_gaia_edgeon.jpg']].forEach(([k, src]) => {
            const im = new Image();
            im.onload = () => {
                MW_IMGS[k] = im;
                try { MW_IMGS[k + 'Inv'] = makeInvertedGray(im); } catch (_) {}
                if (state.activeTab === 'orbits') drawOrbitCanvas(selection());
            };
            im.src = src;
        });
    }

    // =========================================================================
    // TAB 2: ORBITS
    // =========================================================================
    // 6 Published 3D Milky Way Gravitational Potentials
    // Right-handed Galactocentric coordinates (Astropy / galpy / Gaia DR3):
    //   Sun at (-8.18, 0, 0) kpc; +X toward GC; +Y = Solar rotation (l=90°);
    //   +Z = North Galactic Pole (b=+90°). Prograde rotation is clockwise from +Z (Lz < 0).
    // Units: kpc, km/s, G = 4.30091727e-6 kpc (km/s)^2 / Msun, G*M_gal = 100 kpc (km/s)^2
    // =========================================================================
    const G_KPC = 4.3009172706e-6, GM_GAL = 100.0;
    function lnGamma(z) {
        const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
        let x = z, y = z, tmp = x + 5.5; tmp -= (x + 0.5) * Math.log(tmp);
        let ser = 1.000000000190015;
        for (let j = 0; j < 6; j++) ser += c[j] / ++y;
        return -tmp + Math.log(2.5066282746310005 * ser / x);
    }
    function gammaP(a, x) {
        if (x <= 0) return 0;
        const lg = lnGamma(a);
        if (x < a + 1) {
            let ap = a, sum = 1 / a, del = sum;
            for (let n = 1; n <= 100; n++) { ap++; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-12) break; }
            return sum * Math.exp(-x + a * Math.log(x) - lg);
        }
        let b = x + 1 - a, c = 1e30, d = 1 / b, h = d;
        for (let i = 1; i <= 100; i++) {
            const an = -i * (i - a); b += 2; d = an * d + b; if (Math.abs(d) < 1e-30) d = 1e-30;
            c = b + an / c; if (Math.abs(c) < 1e-30) c = 1e-30; d = 1 / d; const del = d * c; h *= del;
            if (Math.abs(del - 1) < 1e-12) break;
        }
        return 1 - Math.exp(-x + a * Math.log(x) - lg) * h;
    }
    const accPlummer = (gm, b2, r2) => -gm / Math.pow(r2 + b2, 1.5);
    const accHernquist = (gm, c, r) => -gm / (r * Math.pow(r + c, 2));
    const accMN = (gm, a, b2, R2, z) => { const zb = Math.sqrt(z * z + b2), az = a + zb, den = Math.pow(R2 + az * az, 1.5); return [-gm / den, -gm * az / (zb * den)]; };
    const accNFW = (gm, rs, r) => { const u = r / rs; return -gm / (r * r * r) * (Math.log(1 + u) - u / (1 + u)); };

    const IRR1_MTOT_H = (1018 * GM_GAL) * Math.pow(200 / 2.562, 2) / (1 + 200 / 2.562);
    const LM10_PHI = 97 * Math.PI / 180, LM10_CP = Math.cos(LM10_PHI), LM10_SP = Math.sin(LM10_PHI);
    // Rotating triaxial Long & Murali (1992) bar (Wegg+15 angle 27°, Sormani+22 / Hunter+24 Omega_b = 38 km/s/kpc)
    const BAR_CFG = { gm: G_KPC * 1.0e10, a: 4.0, b: 0.8, c: 0.3, phi0: 27 * Math.PI / 180, omega: 38.0 };
    function accLongMurali(x, y, z, gm, a, b, c) {
        const sz = Math.sqrt(c * c + z * z), sp = b + sz;
        const Tp = Math.sqrt((a + x) * (a + x) + y * y + sp * sp);
        const Tm = Math.sqrt((a - x) * (a - x) + y * y + sp * sp);
        const Tsum = Tp + Tm, Tprod = Tp * Tm;
        const ax = -2 * gm * x / (Tprod * Tsum);
        const fac = -2 * gm * Tsum / (Tprod * (Tsum * Tsum - 4 * a * a));
        return [ax, fac * y, fac * sp * z / sz];
    }

    const phiPlummer = (gm, b2, r2) => -gm / Math.sqrt(r2 + b2);
    const phiHernquist = (gm, c, r) => -gm / (r + c);
    const phiMN = (gm, a, b2, R2, z) => { const az = a + Math.sqrt(z * z + b2); return -gm / Math.sqrt(R2 + az * az); };
    const phiNFW = (gm, rs, r) => r < 1e-6 ? -gm / rs : -gm * Math.log(1 + r / rs) / r;
    const phiLongMurali = (x, y, z, gm, a, b, c) => {
        const sp = b + Math.sqrt(c * c + z * z);
        const Tp = Math.sqrt((a + x) * (a + x) + y * y + sp * sp);
        const Tm = Math.sqrt((a - x) * (a - x) + y * y + sp * sp);
        return (gm / (2 * a)) * Math.log(Math.max(1e-12, x - a + Tm) / (x + a + Tp));
    };
    const IRR1_LAM = 200, IRR1_AH = 2.562, IRR1_GMH = 1018 * GM_GAL;
    const IRR1_L_TERM = Math.log(1 + IRR1_LAM / IRR1_AH) + (IRR1_LAM / IRR1_AH) / (1 + IRR1_LAM / IRR1_AH);
    const phiIrr1Halo = r => r < IRR1_LAM
        ? (IRR1_GMH / IRR1_AH) * (Math.log(1 + r / IRR1_AH) - IRR1_L_TERM)
        : -IRR1_MTOT_H / r;
    const BOVY_G_RATIO = Math.exp(lnGamma(0.1) - lnGamma(0.6));
    const LM10_PHI_REF = 121.858 * 121.858 * Math.log(250 * 250 + 144.0);

    // Live coupled MW + LMC reflex trajectory (Erkal+19 / Vasiliev+21: M=1.38e11 Msun, c=16 kpc)
    // Present-day LMC in right-handed NGP (Kallivayalil+13 / Vasiliev+21)
    const LMC_CFG = { gm: G_KPC * 1.38e11, c: 16.0, pos0: [-1.0, -41.0, -27.8], vel0: [-57.0, -226.0, 221.0] };
    let LMC_TRAJ = null;
    function getLMCPos(tUnit) {
        if (!LMC_TRAJ) {
            const dt = 0.002, nHalf = 2200; // +-4.4 kpc/(km/s) ~ +-4.3 Gyr
            const marchLMC = dir => {
                let [x, y, z] = LMC_CFG.pos0;
                let [vx, vy, vz] = LMC_CFG.vel0.map(v => v * dir);
                const acc = (lx, ly, lz) => {
                    const [ax, ay, az] = MW_POTENTIALS.irrgang1.accel(lx, ly, lz);
                    const r = Math.hypot(lx, ly, lz) + 1e-9;
                    const fr = accHernquist(LMC_CFG.gm, LMC_CFG.c, r); // extra reflex pull in MW frame
                    return [ax + fr * lx, ay + fr * ly, az + fr * lz];
                };
                let [ax, ay, az] = acc(x, y, z);
                const out = new Array(nHalf);
                for (let i = 0; i < nHalf; i++) {
                    vx += 0.5 * dt * ax; vy += 0.5 * dt * ay; vz += 0.5 * dt * az;
                    x += dt * vx; y += dt * vy; z += dt * vz;
                    [ax, ay, az] = acc(x, y, z);
                    vx += 0.5 * dt * ax; vy += 0.5 * dt * ay; vz += 0.5 * dt * az;
                    out[i] = [x, y, z];
                }
                return out;
            };
            LMC_TRAJ = { dt, nHalf, pts: marchLMC(-1).reverse().concat([LMC_CFG.pos0.slice()], marchLMC(1)) };
        }
        const f = LMC_TRAJ.nHalf + tUnit / LMC_TRAJ.dt;
        if (f <= 0) return LMC_TRAJ.pts[0];
        if (f >= LMC_TRAJ.pts.length - 1) return LMC_TRAJ.pts[LMC_TRAJ.pts.length - 1];
        const i = Math.floor(f), w = f - i, a = LMC_TRAJ.pts[i], b = LMC_TRAJ.pts[i + 1];
        return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w];
    }

    const MW_POTENTIALS = {
        irrgang1: {
            name: 'Irrgang+13 I', halo: 'Allen–Santillán', mass: '1.9×10¹²', v0: '242', color: '#38bdf8',
            accel(x, y, z) {
                const R2 = x * x + y * y, r2 = R2 + z * z, r = Math.sqrt(r2) + 1e-9;
                const fb = accPlummer(409 * GM_GAL, 0.23 * 0.23, r2);
                const [fdxy, fdz] = accMN(2856 * GM_GAL, 4.22, 0.292 * 0.292, R2, z);
                const fh = r < 200 ? -IRR1_GMH / (IRR1_AH * (IRR1_AH + r) * r) : -IRR1_MTOT_H / (r2 * r);
                return [(fb + fdxy + fh) * x, (fb + fdxy + fh) * y, (fb + fdz + fh) * z];
            },
            phi(x, y, z) {
                const R2 = x * x + y * y, r2 = R2 + z * z, r = Math.sqrt(r2);
                return phiPlummer(409 * GM_GAL, 0.23 * 0.23, r2) + phiMN(2856 * GM_GAL, 4.22, 0.292 * 0.292, R2, z) + phiIrr1Halo(r);
            }
        },
        irrgang1_bar: {
            name: 'Irrgang+13 I + Bar', halo: 'LM92 bar (Ω=38, 27°)', mass: '1.9×10¹²', v0: '244', color: '#e879f9', hasBar: true,
            accel(x, y, z, tUnit = 0) {
                const R2 = x * x + y * y, r2 = R2 + z * z, r = Math.sqrt(r2) + 1e-9;
                const beta = BAR_CFG.phi0 + BAR_CFG.omega * tUnit;
                const bx = -Math.cos(beta), by = Math.sin(beta), px = -by, py = bx;
                const [fbx, fby, fbz] = accLongMurali(x * bx + y * by, x * px + y * py, z, BAR_CFG.gm, BAR_CFG.a, BAR_CFG.b, BAR_CFG.c);
                const [fdxy, fdz] = accMN(2856 * GM_GAL, 4.22, 0.292 * 0.292, R2, z);
                const fh = r < 200 ? -IRR1_GMH / (IRR1_AH * (IRR1_AH + r) * r) : -IRR1_MTOT_H / (r2 * r);
                return [(fdxy + fh) * x + (fbx * bx + fby * px), (fdxy + fh) * y + (fbx * by + fby * py), (fdz + fh) * z + fbz];
            },
            phi(x, y, z, tUnit = 0) {
                const R2 = x * x + y * y, r = Math.sqrt(R2 + z * z);
                const beta = BAR_CFG.phi0 + BAR_CFG.omega * tUnit;
                const bx = -Math.cos(beta), by = Math.sin(beta), px = -by, py = bx;
                return phiLongMurali(x * bx + y * by, x * px + y * py, z, BAR_CFG.gm, BAR_CFG.a, BAR_CFG.b, BAR_CFG.c)
                    + phiMN(2856 * GM_GAL, 4.22, 0.292 * 0.292, R2, z) + phiIrr1Halo(r);
            }
        },
        irrgang1_lmc: {
            name: 'Irrgang+13 I + LMC', halo: 'AS91 + LMC (reflex)', mass: '2.0×10¹²', v0: '242', color: '#22d3ee', hasLMC: true,
            accel(x, y, z, tUnit = 0) {
                const [ax, ay, az] = MW_POTENTIALS.irrgang1.accel(x, y, z);
                const [lx, ly, lz] = getLMCPos(tUnit);
                const dx = x - lx, dy = y - ly, dz = z - lz;
                const d = Math.hypot(dx, dy, dz) + 1e-9, rl = Math.hypot(lx, ly, lz) + 1e-9;
                const f = accHernquist(LMC_CFG.gm, LMC_CFG.c, d);
                const fr = accHernquist(LMC_CFG.gm, LMC_CFG.c, rl); // -a_LMC(-r_LMC) = +fr * r_LMC
                return [ax + f * dx + fr * lx, ay + f * dy + fr * ly, az + f * dz + fr * lz];
            },
            phi(x, y, z) { return MW_POTENTIALS.irrgang1.phi(x, y, z); }
        },
        irrgang2: {
            name: 'Irrgang+13 II', halo: 'Wilkinson–Evans', mass: '1.2×10¹²', v0: '241', color: '#34d399',
            accel(x, y, z) {
                const R2 = x * x + y * y, r2 = R2 + z * z;
                const fb = accPlummer(175 * GM_GAL, 0.184 * 0.184, r2);
                const [fdxy, fdz] = accMN(2829 * GM_GAL, 4.85, 0.305 * 0.305, R2, z);
                const fh = -(69725 * GM_GAL) / ((r2 + 1e-18) * Math.sqrt(r2 + 40000));
                return [(fb + fdxy + fh) * x, (fb + fdxy + fh) * y, (fb + fdz + fh) * z];
            },
            phi(x, y, z) {
                const R2 = x * x + y * y, r2 = R2 + z * z, r = Math.sqrt(r2) + 1e-9;
                const fh = -(69725 * GM_GAL / 200) * Math.log((Math.sqrt(r2 + 40000) + 200) / r);
                return phiPlummer(175 * GM_GAL, 0.184 * 0.184, r2) + phiMN(2829 * GM_GAL, 4.85, 0.305 * 0.305, R2, z) + fh;
            }
        },
        irrgang3: {
            name: 'Irrgang+13 III', halo: 'Heavy NFW', mass: '3.0×10¹²', v0: '240', color: '#f43f5e',
            accel(x, y, z) {
                const R2 = x * x + y * y, r2 = R2 + z * z, r = Math.sqrt(r2) + 1e-9;
                const fb = accPlummer(439 * GM_GAL, 0.236 * 0.236, r2);
                const [fdxy, fdz] = accMN(3096 * GM_GAL, 3.262, 0.289 * 0.289, R2, z);
                const fh = accNFW(142200 * GM_GAL, 45.02, r);
                return [(fb + fdxy + fh) * x, (fb + fdxy + fh) * y, (fb + fdz + fh) * z];
            },
            phi(x, y, z) {
                const R2 = x * x + y * y, r2 = R2 + z * z, r = Math.sqrt(r2);
                return phiPlummer(439 * GM_GAL, 0.236 * 0.236, r2) + phiMN(3096 * GM_GAL, 3.262, 0.289 * 0.289, R2, z) + phiNFW(142200 * GM_GAL, 45.02, r);
            }
        },
        bovy14: {
            name: 'Bovy+15 MWPot14', halo: 'Light NFW', mass: '0.8×10¹²', v0: '220', color: '#f59e0b',
            accel(x, y, z) {
                const R2 = x * x + y * y, r2 = R2 + z * z, r = Math.sqrt(r2) + 1e-9;
                const fb = -(G_KPC * 4501365375.06545 * gammaP(0.6, r2 / 3.61)) / (r2 * r);
                const [fdxy, fdz] = accMN(G_KPC * 68193902782.346756, 3.0, 0.28 * 0.28, R2, z);
                const fh = accNFW(G_KPC * 4.3683325e11, 16.0, r);
                return [(fb + fdxy + fh) * x, (fb + fdxy + fh) * y, (fb + fdz + fh) * z];
            },
            phi(x, y, z) {
                const R2 = x * x + y * y, r2 = R2 + z * z, r = Math.sqrt(r2) + 1e-9, u = r2 / 3.61;
                const gmb = G_KPC * 4501365375.06545;
                const pb = -gmb * (gammaP(0.6, u) / r + (1 - gammaP(0.1, u)) * BOVY_G_RATIO / 1.9);
                return pb + phiMN(G_KPC * 68193902782.346756, 3.0, 0.28 * 0.28, R2, z) + phiNFW(G_KPC * 4.3683325e11, 16.0, r);
            }
        },
        gala17: {
            name: 'gala MWPot v1', halo: 'NFW + Hernquist', mass: '1.0×10¹²', v0: '231', color: '#a78bfa',
            accel(x, y, z) {
                const R2 = x * x + y * y, r2 = R2 + z * z, r = Math.sqrt(r2) + 1e-9;
                const fn = accHernquist(G_KPC * 1.71e9, 0.07, r);
                const fb = accHernquist(G_KPC * 5.0e9, 1.0, r);
                const [fdxy, fdz] = accMN(G_KPC * 6.8e10, 3.0, 0.28 * 0.28, R2, z);
                const fh = accNFW(G_KPC * 5.4e11, 15.62, r);
                return [(fn + fb + fdxy + fh) * x, (fn + fb + fdxy + fh) * y, (fn + fb + fdz + fh) * z];
            },
            phi(x, y, z) {
                const R2 = x * x + y * y, r = Math.sqrt(R2 + z * z);
                return phiHernquist(G_KPC * 1.71e9, 0.07, r) + phiHernquist(G_KPC * 5.0e9, 1.0, r)
                    + phiMN(G_KPC * 6.8e10, 3.0, 0.28 * 0.28, R2, z) + phiNFW(G_KPC * 5.4e11, 15.62, r);
            }
        },
        lm10: {
            name: 'Law & Majewski 10', halo: 'Triaxial log', mass: '1.4×10¹²', v0: '221', color: '#fb923c',
            accel(x, y, z) {
                const R2 = x * x + y * y, r = Math.sqrt(R2 + z * z) + 1e-9;
                const fb = accHernquist(G_KPC * 3.4e10, 0.7, r);
                const [fdxy, fdz] = accMN(G_KPC * 1.0e11, 6.5, 0.26 * 0.26, R2, z);
                const xp = x * LM10_CP + y * LM10_SP, yp = -x * LM10_SP + y * LM10_CP;
                const den = (xp * xp) / 1.9044 + yp * yp + (z * z) / 1.8496 + 144.0;
                const k2 = 2 * 121.858 * 121.858 / den;
                const fxp = -k2 * xp / 1.9044, fyp = -k2 * yp, fhz = -k2 * z / 1.8496;
                return [(fb + fdxy) * x + (fxp * LM10_CP - fyp * LM10_SP), (fb + fdxy) * y + (fxp * LM10_SP + fyp * LM10_CP), (fb + fdz) * z + fhz];
            },
            phi(x, y, z) {
                const R2 = x * x + y * y, r = Math.sqrt(R2 + z * z);
                const xp = x * LM10_CP + y * LM10_SP, yp = -x * LM10_SP + y * LM10_CP;
                const den = (xp * xp) / 1.9044 + yp * yp + (z * z) / 1.8496 + 144.0;
                return phiHernquist(G_KPC * 3.4e10, 0.7, r) + phiMN(G_KPC * 1.0e11, 6.5, 0.26 * 0.26, R2, z)
                    + 121.858 * 121.858 * Math.log(den) - LM10_PHI_REF;
            }
        }
    };
    const POT_KEYS = Object.keys(MW_POTENTIALS);

    // Published Milky Way spiral arm parameters - Reid et al. (2019, ApJ, 885, 131, Table 2)
    // ln(R / R_kink) = -(beta - beta_kink) * tan(psi); beta = 0° toward Sun (-X), increases clockwise (+Y)
    const REID19_ARMS = [
        { name: '3-kpc',   bKink: 15, rKink: 3.52, psiL: -4.2, psiG: -4.2, w: 0.18, bObs: [15, 18],   bExt: [-155, 195], extPsi: 6.0,  major: false, lblB: 105 },
        { name: 'Norma',   bKink: 18, rKink: 4.46, psiL: -1.0, psiG: 19.5, w: 0.14, bObs: [5, 54],    bExt: [-130, 175], extPsi: 12.2, major: true,  lblB: 42  },
        { name: 'Sct–Cen', bKink: 23, rKink: 4.91, psiL: 14.1, psiG: 12.1, w: 0.23, bObs: [0, 104],   bExt: [-145, 225], extPsi: 12.5, major: true,  lblB: 72  },
        { name: 'Sgr–Car', bKink: 24, rKink: 6.04, psiL: 17.1, psiG: 1.0,  w: 0.27, bObs: [2, 97],    bExt: [-125, 210], extPsi: 11.5, major: true,  lblB: 62  },
        { name: 'Local',   bKink: 9,  rKink: 8.26, psiL: 11.4, psiG: 11.4, w: 0.31, bObs: [-8, 34],   bExt: null,        extPsi: 11.4, major: false, lblB: 22  },
        { name: 'Perseus', bKink: 40, rKink: 8.87, psiL: 10.3, psiG: 8.7,  w: 0.35, bObs: [-23, 115], bExt: [-110, 245], extPsi: 10.0, major: true,  lblB: 16  },
        { name: 'Outer',   bKink: 18, rKink: 12.24, psiL: 3.0, psiG: 9.4,  w: 0.65, bObs: [-16, 71],  bExt: [-95, 195],  extPsi: 10.5, major: true,  lblB: 28  }
    ];

    function reidArmR(arm, bDeg, isExt) {
        const d2r = Math.PI / 180;
        if (!isExt || (bDeg >= arm.bObs[0] && bDeg <= arm.bObs[1])) {
            const psi = (bDeg <= arm.bKink ? arm.psiL : arm.psiG) * d2r;
            return arm.rKink * Math.exp(-(bDeg - arm.bKink) * d2r * Math.tan(psi));
        }
        // Smooth far-side continuation anchored at the observed segment endpoints
        const bAnchor = bDeg < arm.bObs[0] ? arm.bObs[0] : arm.bObs[1];
        const rAnchor = reidArmR(arm, bAnchor, false);
        return rAnchor * Math.exp(-(bDeg - bAnchor) * d2r * Math.tan(arm.extPsi * d2r));
    }

    function has6D(r) {
        return r && num(r.X) && num(r.Y) && num(r.Z) && num(r.U) && num(r.V) && num(r.W);
    }

    function integrateRaw(x0, y0, z0, vx0, vy0, vz0, tHalfGyr, nHalf, dtCapMyr, pot, trackEnergy) {
        const accelFn = pot.accel, phiFn = pot.phi;
        const dtOutMyr = (tHalfGyr * 1000) / nHalf;
        const sub = Math.max(1, Math.ceil(dtOutMyr / dtCapMyr));
        const dtUnit = (dtOutMyr / sub) / 977.79222;
        const invLabel = pot.hasBar ? 'Ej' : 'E';
        const evalInv = (x, y, z, vx, vy, vz, t) => {
            const E = 0.5 * (vx * vx + vy * vy + vz * vz) + phiFn(x, y, z, t);
            return pot.hasBar ? E + BAR_CFG.omega * (x * vy - y * vx) : E;
        };
        const inv0 = trackEnergy && !pot.hasLMC ? evalInv(x0, y0, z0, vx0, vy0, vz0, 0) : null;
        let maxDrift = 0;

        function march(dir) {
            let x = x0, y = y0, z = z0, t = 0;
            let vx = vx0 * dir, vy = vy0 * dir, vz = vz0 * dir;
            let [ax, ay, az] = accelFn(x, y, z, t);
            const out = new Array(nHalf);
            const rels = inv0 != null ? new Array(nHalf) : null;
            for (let i = 0; i < nHalf; i++) {
                for (let s = 0; s < sub; s++) {
                    vx += 0.5 * dtUnit * ax; vy += 0.5 * dtUnit * ay; vz += 0.5 * dtUnit * az;
                    x += dtUnit * vx; y += dtUnit * vy; z += dtUnit * vz;
                    t += dtUnit * dir;
                    [ax, ay, az] = accelFn(x, y, z, t);
                    vx += 0.5 * dtUnit * ax; vy += 0.5 * dtUnit * ay; vz += 0.5 * dtUnit * az;
                }
                out[i] = [x, y, z];
                if (inv0 != null && (i % 4 === 0 || i === nHalf - 1)) {
                    const inv = evalInv(x, y, z, vx * dir, vy * dir, vz * dir, t);
                    const signedRel = (inv - inv0) / Math.max(1, Math.abs(inv0));
                    const rel = Math.abs(signedRel);
                    if (rel > maxDrift) maxDrift = rel;
                    if (rels) rels[i] = signedRel;
                }
            }
            return { out, rels };
        }
        const backR = march(-1);
        const fwdR = march(1);
        const back = backR.out.reverse();
        const fwd = fwdR.out;
        let relE = null;
        if (inv0 != null) {
            relE = backR.rels.reverse().concat([0], fwdR.rels);
        }
        return { pts: back.concat([[x0, y0, z0]], fwd), relE, maxDrift, invLabel, dtOutUnit: dtOutMyr / 977.79222 };
    }

    function integrateOrbit3D(r, spanKey, potKey = 'irrgang1') {
        if (!has6D(r)) return null;
        const pId = MW_POTENTIALS[potKey] ? potKey : 'irrgang1';
        const omTag = pId === 'irrgang1_bar' ? '|' + BAR_CFG.omega.toFixed(1) : '';
        const key = r.Cluster + '|' + spanKey + '|' + pId + omTag;
        if (ORBIT_CACHE.has(key)) return ORBIT_CACHE.get(key);
        const pot = MW_POTENTIALS[pId];

        // Convert Baumgardt (X_sun = +8.18) -> standard right-handed (X_sun = -8.18)
        const x0 = -r.X, y0 = r.Y, z0 = r.Z;
        const vx0 = -r.U, vy0 = r.V, vz0 = r.W;

        const rRef = Math.max(1.2, num(r.R_mean) ? r.R_mean : Math.hypot(x0, y0, z0));
        const tHalfGyr = spanKey === 'auto'
            ? Math.max(0.065, Math.min(3.6, 0.175 * Math.pow(rRef / 8.18, 1.15)))
            : (+spanKey || 1.0) * 0.5;

        // Adaptive timestep cap: finer near inner bulge/pericentre for tight dE/E conservation
        const tightInner = (num(r.R_Per) && r.R_Per < 1.2) || rRef < 2.2;
        const dtCap = tightInner ? 0.12 : 0.4;
        const nHalf = 220;
        const run = integrateRaw(x0, y0, z0, vx0, vy0, vz0, tHalfGyr, nHalf, dtCap, pot, true);
        const pts = run.pts, iNow = nHalf;

        let rMin = Infinity, rMax = 0, zMax = 0, maxExt = 0, iPer = iNow, iApo = iNow;
        let diskCrossings = 0, periPassages = 0;
        const rs = new Float64Array(pts.length);
        for (let i = 0; i < pts.length; i++) {
            const [px, py, pz] = pts[i];
            const rr = Math.hypot(px, py, pz);
            rs[i] = rr;
            if (rr < rMin) { rMin = rr; iPer = i; }
            if (rr > rMax) { rMax = rr; iApo = i; }
            const az = Math.abs(pz);
            if (az > zMax) zMax = az;
            const ex = Math.max(Math.abs(px), Math.abs(py), az);
            if (ex > maxExt) maxExt = ex;
            if (i > 0 && ((pts[i - 1][2] < 0 && pz >= 0) || (pts[i - 1][2] > 0 && pz <= 0))) diskCrossings++;
        }
        for (let i = 2; i < rs.length - 2; i++) {
            if (rs[i] < rs[i - 1] && rs[i] <= rs[i + 1] && rs[i] < rMin + (rMax - rMin) * 0.25) periPassages++;
        }
        const lz = x0 * vy0 - y0 * vx0; // Right-handed NGP: Lz < 0 is prograde (clockwise, same as Sun)
        const v0 = Math.hypot(vx0, vy0, vz0);
        const E0 = 0.5 * v0 * v0 + pot.phi(x0, y0, z0, 0);
        const eccSim = (rMax - rMin) / (rMax + rMin || 1);
        const res = {
            pts, relE: run.relE, iNow, iPer, iApo, rMin, rMax, zMax, maxExt, lz, prograde: lz < 0,
            diskCrossings, periPassages,
            eccSim, E0, v0, bound: E0 < 0,
            drift: pot.hasLMC ? null : run.maxDrift, invLabel: run.invLabel,
            tHalfGyr, dtOutUnit: run.dtOutUnit, potKey: pId
        };
        ORBIT_CACHE.set(key, res);
        return res;
    }

    function getMCOrbits(r, spanKey, potKey) {
        if (!has6D(r) || !num(r.dU)) return [];
        const pId = MW_POTENTIALS[potKey] ? potKey : 'irrgang1';
        const omTag = pId === 'irrgang1_bar' ? '|' + BAR_CFG.omega.toFixed(1) : '';
        const key = r.Cluster + '|' + spanKey + '|' + pId + omTag;
        if (MC_CACHE.has(key)) return MC_CACHE.get(key);
        const pot = MW_POTENTIALS[pId];
        const rRef = Math.max(1.2, num(r.R_mean) ? r.R_mean : Math.hypot(r.X, r.Y, r.Z));
        const tHalfGyr = spanKey === 'auto'
            ? Math.max(0.065, Math.min(3.6, 0.175 * Math.pow(rRef / 8.18, 1.15)))
            : (+spanKey || 1.0) * 0.5;
        // Deterministic seeded RNG (Mulberry32 + Box-Muller) keyed by cluster name
        let seed = 2166136261;
        for (let i = 0; i < r.Cluster.length; i++) { seed ^= r.Cluster.charCodeAt(i); seed = Math.imul(seed, 16777619); }
        const rand = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
        const randn = () => Math.sqrt(-2 * Math.log(Math.max(1e-12, rand()))) * Math.cos(2 * Math.PI * rand());

        const nDraws = 30, dtCap = (num(r.R_Per) && r.R_Per < 1.2) ? 0.35 : 1.0;
        const out = new Array(nDraws);
        for (let k = 0; k < nDraws; k++) {
            const x0 = -(r.X + (r.dX || 0) * randn());
            const y0 = r.Y + (r.dY || 0) * randn();
            const z0 = r.Z + (r.dZ || 0) * randn();
            const vx0 = -(r.U + (r.dU || 0) * randn());
            const vy0 = r.V + (r.dV || 0) * randn();
            const vz0 = r.W + (r.dW || 0) * randn();
            out[k] = integrateRaw(x0, y0, z0, vx0, vy0, vz0, tHalfGyr, 90, dtCap, pot, false).pts;
        }
        if (MC_CACHE.size > 40) MC_CACHE.clear();
        MC_CACHE.set(key, out);
        return out;
    }

    function mapRadius(rKpc, maxR, maxPx, isLog) {
        return isLog
            ? Math.log10(1 + Math.max(0, rKpc) / 0.35) / Math.log10(1 + maxR / 0.35) * maxPx
            : (rKpc / maxR) * maxPx;
    }

    function invMapRadius(pxR, maxR, maxPx, isLog) {
        if (!isLog) return (pxR / maxPx) * maxR;
        return 0.35 * (Math.pow(10, (pxR / maxPx) * Math.log10(1 + maxR / 0.35)) - 1);
    }

    function proj2D(u, v, cx, cy, maxR, maxPx, isLog) {
        if (!isLog) {
            const s = maxPx / maxR;
            return [cx + u * s, cy - v * s];
        }
        const r = Math.hypot(u, v);
        if (r < 1e-9) return [cx, cy];
        const pr = mapRadius(r, maxR, maxPx, true);
        return [cx + (u / r) * pr, cy - (v / r) * pr];
    }

    function unproj2D(px, py, cx, cy, maxR, maxPx, isLog) {
        const dx = px - cx, dy = cy - py;
        if (!isLog) {
            const inv = maxR / maxPx;
            return [dx * inv, dy * inv];
        }
        const pr = Math.hypot(dx, dy);
        if (pr < 1e-6) return [0, 0];
        const r = invMapRadius(pr, maxR, maxPx, true);
        return [(dx / pr) * r, (dy / pr) * r];
    }

    function getMWLayer(plane, W, H, cx, cy, maxR, maxPx, isLog, dark) {
        const key = `${plane}|${W}|${H}|${Math.round(maxR * 10)}|${isLog ? 1 : 0}|${dark ? 1 : 0}`;
        if (MW_CACHE.has(key)) return MW_CACHE.get(key);
        const cv = document.createElement('canvas');
        cv.width = W; cv.height = H;
        const c = cv.getContext('2d');

        const diskEdgePx = mapRadius(15.5, maxR, maxPx, isLog);

        // Helper: smooth outer radial truncation around R = 15.5 kpc
        const outerTaper = R => R < 13.5 ? 1 : 1 / (1 + Math.exp((R - 15.8) / 1.0));

        if (plane === 'xy') {
            // 1) Bland-Hawthorn & Gerhard (2016) exponential stellar disk surface density (Rd = 2.6 kpc)
            //    + Wegg, Gerhard & Portail (2015) long bar (R=5 kpc, phi=27°) & bulge, rendered via ImageData
            const step = 2;
            const gw = Math.ceil(W / step), gh = Math.ceil(H / step);
            const tmp = document.createElement('canvas');
            tmp.width = gw; tmp.height = gh;
            const tc = tmp.getContext('2d');
            const img = tc.createImageData(gw, gh);
            const d = img.data;

            // Bar unit vectors: near end at beta = +27 deg -> (-cos 27°, +sin 27°)
            const phiBar = 27 * Math.PI / 180;
            const bx = -Math.cos(phiBar), by = Math.sin(phiBar);
            const pxBar = -by, pyBar = bx;

            for (let j = 0; j < gh; j++) {
                const py = (j + 0.5) * step;
                for (let i = 0; i < gw; i++) {
                    const px = (i + 0.5) * step;
                    const [x, y] = unproj2D(px, py, cx, cy, maxR, maxPx, isLog);
                    const R = Math.hypot(x, y);
                    if (R > 21) continue;

                    const tap = outerTaper(R);
                    // Exponential thin + thick disk (BHG 2016: Rd_thin = 2.6 kpc, Rd_thick = 2.0 kpc)
                    const sDisk = (Math.exp(-R / 2.6) + 0.14 * Math.exp(-R / 2.0)) * tap;

                    // Wegg+2015 Long Bar (R_bar = 5.0 kpc, half-width ~0.85 kpc) + inner bulge (2.2 kpc)
                    const uB = x * bx + y * by;
                    const vB = x * pxBar + y * pyBar;
                    const qBar = Math.hypot(uB / 4.8, vB / 0.92);
                    const sBar = 0.62 * Math.exp(-Math.pow(qBar, 2.2));
                    const qBulge = Math.hypot(uB / 2.2, vB / 1.35);
                    const sBulge = 1.15 * Math.exp(-Math.pow(qBulge, 1.5));

                    const surf = sDisk + sBar + sBulge;
                    if (surf < 0.004) continue;
                    // Logarithmic / asinh stretch like astronomical FITS imagery
                    const val = Math.min(1, Math.asinh(surf * 3.2) / Math.asinh(5.5));
                    const idx = (j * gw + i) * 4;
                    if (dark) {
                        // Restrained warm-ivory/neutral-slate astronomical palette (no neon)
                        const warm = Math.min(1, (sBulge + sBar) / (surf + 1e-6));
                        d[idx]     = Math.round(168 + 62 * warm);
                        d[idx + 1] = Math.round(182 + 38 * warm);
                        d[idx + 2] = Math.round(206 - 24 * warm);
                        d[idx + 3] = Math.round(val * 46);
                    } else {
                        d[idx]     = 51;
                        d[idx + 1] = 65;
                        d[idx + 2] = 85;
                        d[idx + 3] = Math.round(val * 34);
                    }
                }
            }
            tc.putImageData(img, 0, 0);
            c.imageSmoothingEnabled = true;
            c.drawImage(tmp, 0, 0, W, H);

            // 2) Reid et al. (2019, ApJ, 885, 131, Table 2) kinked log-periodic spiral arms
            if (diskEdgePx > 14) {
                const d2r = Math.PI / 180;
                const drawArmBand = (arm, b0, b1, isExt) => {
                    const nSeg = Math.max(24, Math.round(Math.abs(b1 - b0) / 2.2));
                    const upper = [], lower = [], center = [];
                    for (let i = 0; i <= nSeg; i++) {
                        const bDeg = b0 + (b1 - b0) * (i / nSeg);
                        const r = reidArmR(arm, bDeg, isExt);
                        if (r < 2.2 || r > 18.5) continue;
                        // 1.65 sigma half-width (enclosing 80% of HMSFRs, Reid+2019 Fig. 10), scaling gently with R
                        const hw = 1.65 * arm.w * Math.pow(r / arm.rKink, 0.35);
                        const br = bDeg * d2r;
                        const cb = -Math.cos(br), sb = Math.sin(br);
                        center.push(proj2D(r * cb, r * sb, cx, cy, maxR, maxPx, isLog));
                        upper.push(proj2D((r + hw) * cb, (r + hw) * sb, cx, cy, maxR, maxPx, isLog));
                        lower.push(proj2D(Math.max(1.5, r - hw) * cb, Math.max(1.5, r - hw) * sb, cx, cy, maxR, maxPx, isLog));
                    }
                    if (center.length < 2) return;

                    // Filled 1.65-sigma arm band (fainter on far-side extrapolation)
                    c.beginPath();
                    upper.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y));
                    for (let i = lower.length - 1; i >= 0; i--) c.lineTo(lower[i][0], lower[i][1]);
                    c.closePath();
                    const fillA = isExt
                        ? (dark ? 0.032 : 0.030)
                        : (arm.major ? (dark ? 0.095 : 0.085) : (dark ? 0.068 : 0.060));
                    c.fillStyle = dark ? `rgba(203,213,225,${fillA})` : `rgba(51,65,85,${fillA})`;
                    c.fill();

                    // Crisp centerline (solid for VLBI parallax-measured Table 2 range, dashed for far-side extrapolation)
                    c.save();
                    c.beginPath();
                    center.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y));
                    const lineA = isExt ? (dark ? 0.13 : 0.14) : (arm.major ? (dark ? 0.28 : 0.28) : (dark ? 0.20 : 0.20));
                    c.strokeStyle = dark ? `rgba(226,232,240,${lineA})` : `rgba(30,41,59,${lineA})`;
                    c.lineWidth = isExt ? 0.8 : 1.05;
                    if (isExt) c.setLineDash([3, 4]);
                    c.stroke();
                    c.restore();
                };

                for (const arm of REID19_ARMS) {
                    if (arm.bExt) {
                        if (arm.bExt[0] < arm.bObs[0]) drawArmBand(arm, arm.bExt[0], arm.bObs[0], true);
                        if (arm.bExt[1] > arm.bObs[1]) drawArmBand(arm, arm.bObs[1], arm.bExt[1], true);
                    }
                    drawArmBand(arm, arm.bObs[0], arm.bObs[1], false);
                }

                // 3) Wegg, Gerhard & Portail (2015) Long Bar outline (R = 5.0 kpc, phi = 27° into Q1)
                const drawContourEllipse = (aKpc, bKpc, strokeA, fillA) => {
                    c.beginPath();
                    for (let i = 0; i <= 48; i++) {
                        const t = (i / 48) * Math.PI * 2;
                        const u = aKpc * Math.cos(t), v = bKpc * Math.sin(t);
                        const x = u * bx + v * pxBar, y = u * by + v * pyBar;
                        const [px, py] = proj2D(x, y, cx, cy, maxR, maxPx, isLog);
                        i ? c.lineTo(px, py) : c.moveTo(px, py);
                    }
                    c.closePath();
                    if (fillA > 0) {
                        c.fillStyle = dark ? `rgba(241,232,208,${fillA})` : `rgba(71,85,105,${fillA})`;
                        c.fill();
                    }
                    c.strokeStyle = dark ? `rgba(241,232,208,${strokeA})` : `rgba(51,65,85,${strokeA})`;
                    c.lineWidth = 0.9;
                    c.stroke();
                };
                drawContourEllipse(4.9, 0.92, 0.24, 0.055); // Long bar (Wegg+15)
                drawContourEllipse(2.3, 1.35, 0.20, 0.050); // Boxy/peanut bulge

                // 4) Subtle published arm labels when zoomed to Milky Way scale
                if (!isLog && maxR <= 42) {
                    c.font = '500 10px "Inter", system-ui, sans-serif';
                    c.fillStyle = dark ? 'rgba(203,213,225,0.48)' : 'rgba(51,65,85,0.58)';
                    c.textAlign = 'center';
                    for (const arm of REID19_ARMS) {
                        if (arm.name === '3-kpc' && maxR > 22) continue;
                        const b = arm.lblB;
                        const r = reidArmR(arm, b, false);
                        const [lx, ly] = proj2D(-r * Math.cos(b * d2r), r * Math.sin(b * d2r), cx, cy, maxR, maxPx, false);
                        if (lx > 24 && lx < W - 24 && ly > 26 && ly < H - 18) {
                            c.fillText(arm.name, lx, ly - 3);
                        }
                    }
                }
            }
        } else {
            // Side-on (X-Z): Projected stellar surface density Sigma(X, Z)
            // Bland-Hawthorn & Gerhard (2016, ARA&A, 54, 529) + Wegg et al. (2015) X-shaped bulge
            const step = 2;
            const gw = Math.ceil(W / step), gh = Math.ceil(H / step);
            const tmp = document.createElement('canvas');
            tmp.width = gw; tmp.height = gh;
            const tc = tmp.getContext('2d');
            const img = tc.createImageData(gw, gh);
            const d = img.data;
            const field = new Float32Array(gw * gh);

            const sech2 = u => { const e = Math.exp(-2 * Math.min(20, Math.abs(u))); const t = 2 * Math.exp(-Math.min(20, Math.abs(u))) / (1 + e); return t * t; };

            for (let j = 0; j < gh; j++) {
                const py = (j + 0.5) * step;
                for (let i = 0; i < gw; i++) {
                    const px = (i + 0.5) * step;
                    const [x, z] = unproj2D(px, py, cx, cy, maxR, maxPx, isLog);
                    const ax = Math.abs(x), az = Math.abs(z);
                    if (ax > 21 || az > 10) continue;

                    const tap = outerTaper(ax);
                    // Line-of-sight projected exponential thin disk (Rd=2.6 kpc, hz=0.30 kpc)
                    const sThin = Math.sqrt(1 + ax / 2.6) * Math.exp(-ax / 2.6) * sech2(az / (2 * 0.30)) * tap;
                    // Projected exponential thick disk (Rd=2.0 kpc, hz=0.90 kpc, f_thick=0.14)
                    const sThick = 0.14 * Math.sqrt(1 + ax / 2.0) * Math.exp(-ax / 2.0) * sech2(az / (2 * 0.90)) * tap;
                    // Wegg+2015 boxy/peanut X-shaped bulge (projected at bar angle 27° -> cos 27° = 0.891)
                    const xB = ax / 0.891;
                    const sBulgeCore = 0.95 * Math.exp(-Math.pow(Math.hypot(xB / 2.2, az / 0.85), 1.6));
                    // X-shape peanut lobes peaking near (|x| ~ 1.15 kpc, |z| ~ 0.65 kpc)
                    const sPeanut = 0.28 * Math.exp(-(Math.pow((ax - 1.15) / 0.95, 2) + Math.pow((az - 0.62) / 0.45, 2)));
                    // Thin long bar (R_bar = 5.0 kpc -> |x| <= 4.45 kpc, hz = 0.18 kpc)
                    const sLongBar = 0.35 * Math.exp(-Math.pow(ax / 4.45, 4)) * sech2(az / (2 * 0.18));

                    const surf = sThin + sThick + sBulgeCore + sPeanut + sLongBar;
                    field[j * gw + i] = surf;
                    if (surf < 0.0025) continue;

                    const val = Math.min(1, Math.asinh(surf * 4.0) / Math.asinh(6.0));
                    const idx = (j * gw + i) * 4;
                    if (dark) {
                        const warm = Math.min(1, (sBulgeCore + sPeanut + sLongBar) / (surf + 1e-6));
                        d[idx]     = Math.round(176 + 56 * warm);
                        d[idx + 1] = Math.round(188 + 34 * warm);
                        d[idx + 2] = Math.round(210 - 26 * warm);
                        d[idx + 3] = Math.round(val * 76);
                    } else {
                        d[idx]     = 45;
                        d[idx + 1] = 58;
                        d[idx + 2] = 78;
                        d[idx + 3] = Math.round(val * 58);
                    }
                }
            }
            tc.putImageData(img, 0, 0);
            c.imageSmoothingEnabled = true;
            c.drawImage(tmp, 0, 0, W, H);

            // Subtle astrophysical logarithmic isodensity contours (3 levels)
            const levels = [0.04, 0.22, 0.85];
            c.fillStyle = dark ? 'rgba(226,232,240,0.20)' : 'rgba(30,41,59,0.20)';
            for (let j = 1; j < gh - 1; j++) {
                for (let i = 1; i < gw - 1; i++) {
                    const v = field[j * gw + i];
                    if (v < 0.01) continue;
                    const vr = field[j * gw + i + 1], vb = field[(j + 1) * gw + i];
                    for (let l = 0; l < levels.length; l++) {
                        const lv = levels[l];
                        if ((v >= lv) !== (vr >= lv) || (v >= lv) !== (vb >= lv)) {
                            c.fillRect(i * step, j * step, 1.3, 1.3);
                            break;
                        }
                    }
                }
            }

            // Subtle structural callouts when zoomed in
            if (!isLog && maxR <= 35) {
                c.font = '500 10px "Inter", system-ui, sans-serif';
                c.fillStyle = dark ? 'rgba(203,213,225,0.48)' : 'rgba(51,65,85,0.58)';
                const [tx, ty] = proj2D(10.5, 1.55, cx, cy, maxR, maxPx, false);
                c.textAlign = 'center';
                if (tx < W - 40) c.fillText('Thick disk (h_z≈0.9 kpc)', tx, ty);
                const [bx2, by2] = proj2D(0, -2.05, cx, cy, maxR, maxPx, false);
                c.fillText('Boxy/peanut bulge', bx2, by2);
            }
        }

        if (MW_CACHE.size > 16) MW_CACHE.clear();
        MW_CACHE.set(key, cv);
        return cv;
    }

    function updateOrbitReadout() {
        const potMode = $('orbPot') ? $('orbPot').value : 'irrgang1';
        const isCompare = potMode === 'compare';
        const r = state.hovered || state.selected;
        const spanKey = $('orbSpan') ? $('orbSpan').value : 'auto';

        if ($('orbCorotWrap')) $('orbCorotWrap').style.display = potMode === 'irrgang1_bar' ? 'inline-flex' : 'none';
        if ($('orbitSub')) {
            $('orbitSub').textContent = isCompare
                ? 'Comparing the same Baumgardt 6D Gaia kinematics across 8 published Milky Way potentials (±T synchronized) · click a row below to toggle'
                : `Real 3D orbits integrated in ${MW_POTENTIALS[potMode].name} from Baumgardt 6D Gaia kinematics · hover to highlight · Shift+Click to compare clusters`;
        }

        const fmtDrift = (d, lbl) => d == null ? 'n/a' : `${d < 1e-9 ? '<1e-9' : d.toExponential(1)}`;
        const catFlag = (r, o) => {
            if (!r || !o || !num(r.R_Per) || !num(r.R_Apo) || r.R_Per <= 0 || r.R_Apo <= 0) return '';
            const dp = Math.abs(o.rMin - r.R_Per) / r.R_Per, da = Math.abs(o.rMax - r.R_Apo) / r.R_Apo;
            if (dp > 0.15 || da > 0.15) return ` <span class="gce-obadge warn" title="Catalogue (Irrgang+13 I MC median): Rp ${fmt(r.R_Per)}, Ra ${fmt(r.R_Apo)} kpc">cat ${fmt(r.R_Per)}–${fmt(r.R_Apo)}</span>`;
            return '';
        };

        const bar = $('orbitPotBar');
        if (bar) {
            if (isCompare) {
                bar.classList.add('open');
                const showStats = r && has6D(r);
                const allOn = activePotIds.size === POT_KEYS.length;
                const rowsHtml = POT_KEYS.map(k => {
                    const p = MW_POTENTIALS[k], on = activePotIds.has(k);
                    const o = showStats ? integrateOrbit3D(r, spanKey, k) : null;
                    const statusHtml = o ? (o.bound ? '<span class="gce-obadge bound">Bound</span>' : '<span class="gce-obadge unbound">Unbound</span>') : '–';
                    const haloTxt = k === 'irrgang1_bar' ? `LM92 bar (Ω=${BAR_CFG.omega}, 27°)` : p.halo;
                    return `<tr class="${on ? '' : 'off'}" data-pot="${k}">
                        <td class="name"><span class="gce-pot-dot" style="background:${p.color};border-color:${p.color}"></span>${p.name}</td>
                        <td>${haloTxt}</td>
                        <td class="num">${p.mass}</td>
                        <td class="num">${p.v0}</td>
                        <td class="num">${o ? fmt(o.rMin) : '–'}</td>
                        <td class="num">${o ? fmt(o.rMax) : '–'}</td>
                        <td class="num">${o ? fmt(o.zMax) : '–'}</td>
                        <td class="num">${o ? fmt(o.eccSim) : '–'}</td>
                        <td class="num">${o ? fmtDrift(o.drift, o.invLabel) : '–'}</td>
                        <td>${statusHtml}</td>
                    </tr>`;
                }).join('');
                const titleTxt = showStats
                    ? `${r.Cluster} across 8 Milky Way potentials · click any row to toggle`
                    : '8 Milky Way potentials · select a cluster to compare orbits · click any row to toggle';
                bar.innerHTML = `<div class="gce-pot-bar-head"><span>${titleTxt}</span>${allOn ? '' : '<button type="button" class="gce-link-btn" id="potShowAll" style="font-size:0.68rem">Show all 8</button>'}</div>
                    <div class="gce-pot-tbl-wrap"><table class="gce-pot-tbl">
                        <thead><tr>
                            <th>Potential</th><th>Halo / Perturber</th><th class="num">Mass (M☉)</th><th class="num">v<sub>c</sub>(R<sub>0</sub>)</th>
                            <th class="num">R<sub>p</sub> (kpc)</th><th class="num">R<sub>a</sub> (kpc)</th><th class="num">|Z|<sub>max</sub></th><th class="num">e</th>
                            <th class="num">|ΔE/E|</th><th>Status</th>
                        </tr></thead>
                        <tbody>${rowsHtml}</tbody>
                    </table></div>`;
                bar.querySelectorAll('tbody tr').forEach(tr => {
                    tr.onclick = () => {
                        const k = tr.dataset.pot;
                        if (activePotIds.has(k) && activePotIds.size > 1) activePotIds.delete(k);
                        else activePotIds.add(k);
                        drawOrbitCanvas(selection());
                        drawVcCanvas();
                    };
                });
                const sa = $('potShowAll');
                if (sa) sa.onclick = () => { POT_KEYS.forEach(k => activePotIds.add(k)); drawOrbitCanvas(selection()); drawVcCanvas(); };
            } else {
                bar.classList.remove('open');
            }
        }

        if (!r) {
            $('orbitReadout').innerHTML = '<span class="gce-muted">Click or search a cluster to inspect its 3D orbit · hover any dot to preview</span>';
            return;
        }
        const tag = state.hovered && state.hovered !== state.selected ? 'Hover: ' : '';
        if (isCompare && has6D(r)) {
            const enabled = POT_KEYS.filter(k => activePotIds.has(k)).map(k => integrateOrbit3D(r, spanKey, k));
            const rp0 = Math.min(...enabled.map(o => o.rMin)), rp1 = Math.max(...enabled.map(o => o.rMin));
            const ra0 = Math.min(...enabled.map(o => o.rMax)), ra1 = Math.max(...enabled.map(o => o.rMax));
            const zm0 = Math.min(...enabled.map(o => o.zMax)), zm1 = Math.max(...enabled.map(o => o.zMax));
            const nUnb = enabled.filter(o => !o.bound).length;
            const sense = enabled[0].prograde ? '<span class="gce-pro">Prograde</span>' : '<span class="gce-ret">Retrograde</span>';
            const uBadge = nUnb ? ` <span class="gce-obadge unbound">${nUnb}/${enabled.length} unbound</span>` : ' <span class="gce-obadge bound">Bound</span>';
            $('orbitReadout').innerHTML = `${tag}<b>${r.Cluster}</b> (±${fmt(enabled[0].tHalfGyr)} Gyr) · R<sub>p</sub> ${fmt(rp0)}–${fmt(rp1)} · R<sub>a</sub> ${fmt(ra0)}–${fmt(ra1)} · |Z|<sub>max</sub> ${fmt(zm0)}–${fmt(zm1)} kpc · ${sense}${uBadge}`;
            return;
        }
        const orb = integrateOrbit3D(r, spanKey, isCompare ? 'irrgang1' : potMode);
        if (orb) {
            const sense = orb.prograde ? '<span class="gce-pro">Prograde</span>' : '<span class="gce-ret">Retrograde</span>';
            const bdg = orb.bound ? '<span class="gce-obadge bound">Bound</span>' : '<span class="gce-obadge unbound">Unbound</span>';
            const driftStr = orb.drift != null ? ` · |Δ${orb.invLabel}/${orb.invLabel}| ${fmtDrift(orb.drift)}` : '';
            const cf = potMode === 'irrgang1' ? catFlag(r, orb) : '';
            $('orbitReadout').innerHTML = `${tag}<b>${r.Cluster}</b> · R<sub>p</sub> ${fmt(orb.rMin)} – R<sub>a</sub> ${fmt(orb.rMax)} kpc · R<sub>GC</sub> ${fmt(r.R_GC)} · e ${fmt(orb.eccSim)} · |Z|<sub>max</sub> ${fmt(orb.zMax)} kpc · ${sense}${bdg}${driftStr}${cf}`;
        } else {
            $('orbitReadout').innerHTML = `${tag}<b>${r.Cluster}</b> · R<sub>p</sub> ${fmt(r.R_Per)} – R<sub>a</sub> ${fmt(r.R_Apo)} kpc · R<sub>GC</sub> ${fmt(r.R_GC)} kpc · <i>2D schematic (no 6D Gaia kinematics)</i>`;
        }
    }

    function niceRings(maxR, isLog) {
        if (isLog) return [1, 3, 8.18, 15, 40, 100, 250, 500];
        if (maxR <= 12) return [3, 6, 8.18, 12];
        if (maxR <= 20) return [3, 8.18, 15, 20];
        if (maxR <= 35) return [3, 8.18, 15, 25, 35];
        if (maxR <= 65) return [8.18, 20, 40, 60];
        if (maxR <= 120) return [8.18, 30, 60, 100];
        if (maxR <= 220) return [8.18, 50, 100, 150, 200];
        return [50, 150, 300, 500];
    }

    function drawOrbitCanvas(rows) {
        updateOrbitReadout();
        const cv = $('orbitCanvas');
        const isSplit = orbitViewMode === 'split';
        const [g, W, H] = setup(cv);
        const isLog = $('orbLog').checked, showPop = $('orbPop').checked, showMC = $('orbMC') && $('orbMC').checked, mwMode = $('orbMW').value;
        const potMode = $('orbPot').value, isComparePot = potMode === 'compare';
        const useCorot = potMode === 'irrgang1_bar' && $('orbCorot') && $('orbCorot').checked;
        const spanKey = $('orbSpan').value, colKey = $('orbColor').value;
        const dark = isDark();

        // Determine active scale maxR (Auto-fit frames the full selected + compared 3D orbits)
        const scaleVal = $('orbMaxR').value;
        let maxR;
        if (isLog) {
            maxR = 520;
        } else if (orbitZoomR != null) {
            maxR = orbitZoomR;
        } else if (scaleVal === 'auto') {
            const hasFocus = isComparePot ? (state.selected && has6D(state.selected)) : activeClusters().length > 0;
            let ext = hasFocus ? 11.5 : 16.5; // frame full MW disk (~19.5 kpc) when no cluster is selected
            if (isComparePot && state.selected && has6D(state.selected)) {
                for (const pk of POT_KEYS) {
                    if (!activePotIds.has(pk)) continue;
                    const orb = integrateOrbit3D(state.selected, spanKey, pk);
                    if (orb) ext = Math.max(ext, orb.maxExt, orb.rMax * 0.96);
                }
            } else {
                const pId = isComparePot ? 'irrgang1' : potMode;
                for (const [r] of activeClusters()) {
                    const orb = integrateOrbit3D(r, spanKey, pId);
                    if (orb) ext = Math.max(ext, orb.maxExt, orb.rMax * 0.96);
                    else if (num(r.R_Apo)) ext = Math.max(ext, r.R_Apo);
                }
            }
            maxR = Math.min(540, Math.max(12, ext * 1.18));
        } else {
            maxR = +scaleVal;
        }
        lastOrbitMaxR = maxR;

        g.clearRect(0, 0, W, H);

        // Build viewports: side-by-side (split) or single full pane
        const gap = isSplit ? 8 : 0;
        const sideBySide = isSplit && W >= 620;
        const vpDefs = {
            xy: { plane: 'xy', title: 'TOP-DOWN (NGP) · X–Y', xLbl: '+X (☉ → GC)', yLbl: '+Y ↑ Rotation (↻ CW)' },
            yz: { plane: 'yz', title: 'SIDE-ON (☉ → GC) · Y–Z', xLbl: '+Y → Rotation', yLbl: '+Z ↑ North Gal. Pole' },
            xz: { plane: 'xz', title: 'SIDE-ON · X–Z', xLbl: '+X (☉ → GC)', yLbl: '+Z ↑ North Gal. Pole' },
            rz: { plane: 'rz', title: 'MERIDIONAL · R–Z', xLbl: 'R (cylindrical, kpc) →', yLbl: '+Z ↑ North Gal. Pole' }
        };
        const vps = isSplit
            ? (sideBySide
                ? [
                    Object.assign({ x: 0, y: 0, w: Math.floor((W - gap) / 2), h: H }, vpDefs.xy),
                    Object.assign({ x: Math.floor((W + gap) / 2), y: 0, w: W - Math.floor((W + gap) / 2), h: H }, vpDefs.yz)
                ]
                : [
                    Object.assign({ x: 0, y: 0, w: W, h: Math.floor((H - gap) / 2) }, vpDefs.xy),
                    Object.assign({ x: 0, y: Math.floor((H + gap) / 2), w: W, h: H - Math.floor((H + gap) / 2) }, vpDefs.yz)
                ])
            : [Object.assign({ x: 0, y: 0, w: W, h: H }, vpDefs[orbitViewMode] || vpDefs.xy)];

        const cvVals = colKey ? sorted(DATA.map(r => r[colKey]).filter(num)) : [];
        const c0 = cvVals.length ? quant(cvVals, 0.05) : 0, c1 = cvVals.length ? quant(cvVals, 0.95) : 1;
        const colorOf = (r, a) => colKey && num(r[colKey]) ? cmapColor((r[colKey] - c0) / (c1 - c0 || 1), a) : `rgba(56,189,248,${a})`;

        const validRows = rows.filter(r => has6D(r) || (num(r.R_Per) && num(r.R_Apo)));
        const n6D = validRows.filter(has6D).length;
        orbitHitPts = [];

        for (const vp of vps) {
            const isRZ = vp.plane === 'rz';
            const cx = isRZ ? vp.x + 42 : vp.x + vp.w / 2;
            const cy = vp.y + vp.h / 2;
            const maxPx = isRZ ? Math.min(vp.w - 64, vp.h / 2 - 22) : Math.min(vp.w, vp.h) / 2 - 22;

            g.save();
            g.beginPath(); g.rect(vp.x, vp.y, vp.w, vp.h); g.clip();

            // Background gradient
            const bg = g.createRadialGradient(cx, cy, 4, cx, cy, Math.max(vp.w, vp.h) * 0.65);
            if (dark) { bg.addColorStop(0, '#101b32'); bg.addColorStop(0.45, '#090f1e'); bg.addColorStop(1, '#040814'); }
            else { bg.addColorStop(0, '#e2e8f0'); bg.addColorStop(0.5, '#f1f5f9'); bg.addColorStop(1, '#f8fafc'); }
            g.fillStyle = bg; g.fillRect(vp.x, vp.y, vp.w, vp.h);

            // Milky Way model / ESA/Gaia 2025 calibrated map for scale
            let creditTxt = '';
            const wantGaia = (mwMode === 'gaia' || mwMode === 'both') && !isLog && (vp.plane === 'xy' || vp.plane === 'yz');
            const wantModel = mwMode === 'model' || mwMode === 'both' || (wantGaia && !MW_IMGS[vp.plane]) || (mwMode !== 'off' && (isLog || vp.plane === 'xz' || isRZ));
            if (wantGaia && MW_IMGS[vp.plane]) {
                const halfPx = (MW_IMG_HALF_KPC / maxR) * maxPx;
                g.save();
                if (dark) {
                    g.globalCompositeOperation = 'screen';
                    g.globalAlpha = 0.68;
                    g.drawImage(MW_IMGS[vp.plane], cx - halfPx, cy - halfPx, halfPx * 2, halfPx * 2);
                } else if (MW_IMGS[vp.plane + 'Inv']) {
                    g.globalCompositeOperation = 'multiply';
                    g.globalAlpha = 0.34;
                    g.drawImage(MW_IMGS[vp.plane + 'Inv'], cx - halfPx, cy - halfPx, halfPx * 2, halfPx * 2);
                }
                g.restore();
                creditTxt = mwMode === 'both' && vp.plane === 'xy'
                    ? 'ESA/Gaia/DPAC, S. Payne-Wardenaar · Reid+19'
                    : 'ESA/Gaia/DPAC, S. Payne-Wardenaar';
            }
            if (wantModel && mwMode !== 'off') {
                const modelPlane = vp.plane === 'xy' ? 'xy' : 'xz';
                const mwLayer = getMWLayer(modelPlane, vp.w, vp.h, vp.w / 2, vp.h / 2, maxR, maxPx, isLog, dark);
                g.save();
                if (isRZ) { g.beginPath(); g.rect(cx, vp.y, vp.x + vp.w - cx, vp.h); g.clip(); }
                if (wantGaia && MW_IMGS[vp.plane]) g.globalAlpha = 0.65;
                g.drawImage(mwLayer, isRZ ? cx - vp.w / 2 : vp.x, vp.y);
                g.restore();
                if (!creditTxt) creditTxt = vp.plane === 'xy' ? 'MW: Reid+19 · Wegg+15 · BHG16' : 'MW: BHG16 · Wegg+15';
            }

            // Subtle crosshair axes (and Galactic midplane Z=0 on side views)
            g.strokeStyle = dark ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.10)';
            g.lineWidth = 1;
            g.beginPath(); g.moveTo(vp.x, cy); g.lineTo(vp.x + vp.w, cy); g.moveTo(cx, vp.y); g.lineTo(cx, vp.y + vp.h); g.stroke();
            if (vp.plane === 'xz' || vp.plane === 'yz' || isRZ) {
                g.strokeStyle = dark ? 'rgba(226,232,240,0.20)' : 'rgba(30,41,59,0.18)';
                g.setLineDash([6, 5]);
                g.beginPath(); g.moveTo(isRZ ? cx : vp.x, cy); g.lineTo(vp.x + vp.w, cy); g.stroke();
                g.setLineDash([]);
            }

            // Reference concentric distance rings
            const rings = niceRings(maxR, isLog);
            g.font = '10px "Fira Code", ui-monospace, monospace';
            rings.forEach(rad => {
                const px = mapRadius(rad, maxR, maxPx, isLog);
                if (px < 10 || px > Math.max(vp.w, vp.h) * 0.72) return;
                const isSun = Math.abs(rad - 8.18) < 0.05;
                g.strokeStyle = isSun ? 'rgba(245,158,11,0.42)' : (dark ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.10)');
                g.lineWidth = isSun ? 1.2 : 1;
                g.setLineDash(isSun ? [5, 4] : [2, 4]);
                g.beginPath(); g.arc(cx, cy, px, isRZ ? -Math.PI / 2 : 0, isRZ ? Math.PI / 2 : Math.PI * 2); g.stroke();
                g.setLineDash([]);
                if (px <= maxPx + 6) {
                    g.fillStyle = isSun ? cssVar('--warm') : cssVar('--text-muted');
                    g.textAlign = 'left';
                    g.fillText(isSun ? '☉ 8.2 kpc' : rad + ' kpc', cx + 4, cy - px + 11);
                }
            });

            // Sun marker at (-8.18, 0, 0) (or R=+8.18 in R-Z) & Galactic Centre at (0, 0, 0)
            if (vp.plane !== 'yz') {
                const [sunX, sunY] = proj2D(isRZ ? 8.18 : -8.18, 0, cx, cy, maxR, maxPx, isLog);
                if (sunX >= vp.x - 6 && sunX <= vp.x + vp.w + 6) {
                    g.fillStyle = cssVar('--warm');
                    g.beginPath(); g.arc(sunX, sunY, 3.6, 0, Math.PI * 2); g.fill();
                    g.font = '600 10.5px "Fira Code", ui-monospace, monospace';
                    g.textAlign = 'center';
                    g.fillText('☉', sunX, sunY + 12);
                }
            }
            g.fillStyle = dark ? '#e2e8f0' : '#0f172a';
            g.beginPath(); g.arc(cx, cy, 2.8, 0, Math.PI * 2); g.fill();

            // Helper to draw a cluster's 3D integrated orbit (or 2D schematic fallback)
            const getUV = p => vp.plane === 'xy' ? [p[0], p[1]] : (vp.plane === 'yz' ? [p[1], p[2]] : (isRZ ? [Math.hypot(p[0], p[1]), p[2]] : [p[0], p[2]]));
            function drawClusterOrbit(r, col, lw, isHighlight, potKey = 'irrgang1') {
                const orb = integrateOrbit3D(r, spanKey, potKey);
                if (orb) {
                    const pts3 = orb.pts, n = pts3.length;
                    const toFrame = (p, idx) => {
                        if (!useCorot) return p;
                        // Rotate back by -omega*t (counter-clockwise in X-Y) so the bar stays fixed at 27°
                        const ang = BAR_CFG.omega * (idx - orb.iNow) * orb.dtOutUnit;
                        const ca = Math.cos(ang), sa = Math.sin(ang);
                        return [p[0] * ca - p[1] * sa, p[0] * sa + p[1] * ca, p[2]];
                    };

                    // Draw past (-T_half -> present) slightly softer, future (present -> +T_half) crisp
                    const drawSeg = (i0, i1, alphaScale, dash) => {
                        g.save();
                        g.strokeStyle = col;
                        g.globalAlpha = alphaScale;
                        g.lineWidth = lw;
                        if (dash) g.setLineDash(dash);
                        g.beginPath();
                        for (let i = i0; i <= i1; i++) {
                            const [u, v] = getUV(toFrame(pts3[i], i));
                            const [px, py] = proj2D(u, v, cx, cy, maxR, maxPx, isLog);
                            i === i0 ? g.moveTo(px, py) : g.lineTo(px, py);
                        }
                        g.stroke();
                        g.restore();
                    };

                    if (isHighlight) {
                        drawSeg(0, orb.iNow, 0.55, null);
                        drawSeg(orb.iNow, n - 1, 0.98, null);
                    } else {
                        drawSeg(0, n - 1, 1, null);
                    }

                    // Current or animated position along integrated 3D path
                    let idxF = orb.iNow;
                    if (orbitAnim) {
                        const frac = ((orbitPhase * 0.14) % 1 + 1) % 1;
                        idxF = frac * (n - 1);
                    }
                    const i0 = Math.floor(idxF), i1 = Math.min(n - 1, i0 + 1), f = idxF - i0;
                    const p0 = pts3[i0], p1 = pts3[i1];
                    const cx3 = p0[0] + (p1[0] - p0[0]) * f;
                    const cy3 = p0[1] + (p1[1] - p0[1]) * f;
                    const cz3 = p0[2] + (p1[2] - p0[2]) * f;
                    const [uPos, vPos] = getUV(toFrame([cx3, cy3, cz3], idxF));
                    const [posX, posY] = proj2D(uPos, vPos, cx, cy, maxR, maxPx, isLog);

                    // Glowing motion trail during animation
                    if (orbitAnim && isHighlight) {
                        const trailLen = 28;
                        const tStart = Math.max(0, i0 - trailLen);
                        g.save();
                        g.strokeStyle = col;
                        g.lineWidth = lw + 1.2;
                        g.shadowColor = col; g.shadowBlur = 8;
                        g.beginPath();
                        for (let i = tStart; i <= i0; i++) {
                            const [u, v] = getUV(toFrame(pts3[i], i));
                            const [px, py] = proj2D(u, v, cx, cy, maxR, maxPx, isLog);
                            i === tStart ? g.moveTo(px, py) : g.lineTo(px, py);
                        }
                        g.lineTo(posX, posY);
                        g.stroke();
                        g.restore();
                    }

                    if (isHighlight) {
                        // Pericentre (solid) & Apocentre (ring) markers along the real 3D path
                        const [uP, vP] = getUV(toFrame(pts3[orb.iPer], orb.iPer));
                        const [pPx, pPy] = proj2D(uP, vP, cx, cy, maxR, maxPx, isLog);
                        const [uA, vA] = getUV(toFrame(pts3[orb.iApo], orb.iApo));
                        const [aPx, aPy] = proj2D(uA, vA, cx, cy, maxR, maxPx, isLog);
                        g.fillStyle = col;
                        g.beginPath(); g.arc(pPx, pPy, 3.2, 0, Math.PI * 2); g.fill();
                        g.strokeStyle = col; g.lineWidth = 1.6;
                        g.beginPath(); g.arc(aPx, aPy, 3.6, 0, Math.PI * 2); g.stroke();
                    }
                    return { x: posX, y: posY };
                }

                // Fallback for the 7 clusters without 6D kinematics: 2D schematic ellipse on X-Y only
                if (vp.plane !== 'xy' || !num(r.R_Per) || !num(r.R_Apo)) return null;
                const a = (r.R_Per + r.R_Apo) / 2, e = Math.min(0.99, (r.R_Apo - r.R_Per) / (r.R_Apo + r.R_Per || 1));
                const phi0 = ORBIT_ANGLES.get(r.Cluster) || 0;
                g.save();
                g.strokeStyle = col; g.lineWidth = lw; g.setLineDash([4, 4]);
                g.beginPath();
                for (let i = 0; i <= 72; i++) {
                    const nu = i / 72 * Math.PI * 2, rad = a * (1 - e * e) / (1 + e * Math.cos(nu));
                    const [px, py] = proj2D(rad * Math.cos(nu + phi0), rad * Math.sin(nu + phi0), cx, cy, maxR, maxPx, isLog);
                    i ? g.lineTo(px, py) : g.moveTo(px, py);
                }
                g.closePath(); g.stroke(); g.restore();
                const rNow = num(r.R_GC) ? Math.max(r.R_Per, Math.min(r.R_Apo, r.R_GC)) : a;
                const nu0 = Math.acos(e > 1e-4 ? Math.max(-1, Math.min(1, (a * (1 - e * e) / rNow - 1) / e)) : 0);
                const [posX, posY] = proj2D(rNow * Math.cos(nu0 + phi0), rNow * Math.sin(nu0 + phi0), cx, cy, maxR, maxPx, isLog);
                return { x: posX, y: posY };
            }

            // Population layer: real present-day 3D positions
            if (showPop) {
                for (const r of validRows) {
                    let px, py;
                    if (has6D(r)) {
                        const [u, v] = getUV([-r.X, r.Y, r.Z]);
                        [px, py] = proj2D(u, v, cx, cy, maxR, maxPx, isLog);
                    } else if (vp.plane === 'xy') {
                        const phi0 = ORBIT_ANGLES.get(r.Cluster) || 0, rad = r.R_GC || r.R_mean;
                        [px, py] = proj2D(rad * Math.cos(phi0), rad * Math.sin(phi0), cx, cy, maxR, maxPx, isLog);
                    } else continue;

                    if (px < vp.x - 4 || px > vp.x + vp.w + 4 || py < vp.y - 4 || py > vp.y + vp.h + 4) continue;
                    g.fillStyle = colorOf(r, dark ? 0.65 : 0.72);
                    g.beginPath(); g.arc(px, py, 2.7, 0, Math.PI * 2); g.fill();
                    orbitHitPts.push([px, py, r]);
                }
            }

            // Monte Carlo error-orbit fan (30 seeded Gaia-error draws)
            if (showMC && !isComparePot) {
                const mcTarget = state.selected || state.hovered;
                if (mcTarget && has6D(mcTarget)) {
                    const draws = getMCOrbits(mcTarget, spanKey, potMode);
                    g.save();
                    g.strokeStyle = dark ? 'rgba(56,189,248,0.13)' : 'rgba(2,132,199,0.16)';
                    g.lineWidth = 0.9;
                    for (const dPts of draws) {
                        g.beginPath();
                        for (let i = 0; i < dPts.length; i++) {
                            const [u, v] = getUV(dPts[i]);
                            const [px, py] = proj2D(u, v, cx, cy, maxR, maxPx, isLog);
                            i ? g.lineTo(px, py) : g.moveTo(px, py);
                        }
                        g.stroke();
                    }
                    g.restore();
                }
            }

            // Highlighted clusters (or all 8 potentials overlaid for the selected cluster)
            const drawMarkerAndLabel = (pos, col, label) => {
                g.save(); g.shadowColor = col; g.shadowBlur = 10;
                g.fillStyle = '#fff'; g.beginPath(); g.arc(pos.x, pos.y, 4.8, 0, Math.PI * 2); g.fill();
                g.strokeStyle = col; g.lineWidth = 2.1; g.stroke(); g.restore();
                if (!label) return;
                g.font = '700 11px Inter, system-ui, sans-serif';
                const tw = g.measureText(label).width;
                const lx = pos.x + 10 + tw > vp.x + vp.w - 8 ? pos.x - tw - 12 : pos.x + 9;
                const ly = Math.max(vp.y + 28, Math.min(vp.y + vp.h - 14, pos.y - 6));
                g.fillStyle = dark ? 'rgba(9,12,22,0.88)' : 'rgba(255,255,255,0.92)';
                g.fillRect(lx - 3, ly - 10, tw + 6, 14);
                g.fillStyle = col; g.textAlign = 'left'; g.fillText(label, lx, ly);
            };
            const drawHighlight = (r, col, lw = 2.2, potKey = 'irrgang1') => {
                const pos = drawClusterOrbit(r, col, lw, true, potKey);
                if (!pos) return;
                drawMarkerAndLabel(pos, col, r.Cluster);
                orbitHitPts.push([pos.x, pos.y, r]);
            };

            if (isComparePot) {
                const target = state.selected || state.hovered;
                if (target && has6D(target)) {
                    let firstPos = null;
                    for (const pk of POT_KEYS) {
                        if (!activePotIds.has(pk)) continue;
                        const pCol = MW_POTENTIALS[pk].color;
                        const pos = drawClusterOrbit(target, pCol, 1.9, true, pk);
                        if (pos) {
                            if (!firstPos) firstPos = pos;
                            if (orbitAnim) drawMarkerAndLabel(pos, pCol, '');
                        }
                    }
                    if (firstPos) {
                        drawMarkerAndLabel(firstPos, dark ? '#f8fafc' : '#0f172a', target.Cluster);
                        orbitHitPts.push([firstPos.x, firstPos.y, target]);
                    }
                } else if (target) {
                    drawHighlight(target, '#fb7185', 2.2, 'irrgang1');
                }
                if (state.hovered && (!target || state.hovered.Cluster !== target.Cluster)) {
                    drawHighlight(state.hovered, dark ? 'rgba(224,242,254,0.85)' : '#0284c7', 1.6, 'irrgang1');
                }
            } else {
                activeClusters().slice().reverse().forEach(([r, col]) => drawHighlight(r, col, 2.2, potMode));
                if (state.hovered && (!state.selected || state.hovered.Cluster !== state.selected.Cluster)) {
                    drawHighlight(state.hovered, dark ? '#e0f2fe' : '#0284c7', 2.0, potMode);
                }
            }

            // Faint rotating bar ellipse when animating the rotating-bar potential (or fixed in Bar frame)
            if (vp.plane === 'xy' && ((potMode === 'irrgang1_bar' && (orbitAnim || useCorot)) || (isComparePot && activePotIds.has('irrgang1_bar') && orbitAnim))) {
                const refOrb = state.selected && has6D(state.selected) ? integrateOrbit3D(state.selected, spanKey, 'irrgang1_bar') : null;
                let tBar = 0;
                if (refOrb && orbitAnim && !useCorot) {
                    const frac = ((orbitPhase * 0.14) % 1 + 1) % 1;
                    tBar = (frac * (refOrb.pts.length - 1) - refOrb.iNow) * refOrb.dtOutUnit;
                }
                const beta = BAR_CFG.phi0 + BAR_CFG.omega * tBar;
                const bx = -Math.cos(beta), by = Math.sin(beta), pxb = -by, pyb = bx;
                g.save();
                g.strokeStyle = 'rgba(232,121,249,0.55)'; g.lineWidth = 1.3; g.setLineDash([4, 3]);
                g.beginPath();
                for (let i = 0; i <= 40; i++) {
                    const a = (i / 40) * Math.PI * 2;
                    const x = BAR_CFG.a * Math.cos(a) * bx + BAR_CFG.b * 1.2 * Math.sin(a) * pxb;
                    const y = BAR_CFG.a * Math.cos(a) * by + BAR_CFG.b * 1.2 * Math.sin(a) * pyb;
                    const [qx, qy] = proj2D(x, y, cx, cy, maxR, maxPx, isLog);
                    i ? g.lineTo(qx, qy) : g.moveTo(qx, qy);
                }
                g.closePath(); g.stroke();
                g.restore();
            }

            // LMC marker & dashed trajectory when Irrgang+13 I + LMC is active
            if (potMode === 'irrgang1_lmc' || (isComparePot && activePotIds.has('irrgang1_lmc'))) {
                const refOrb = state.selected && has6D(state.selected) ? integrateOrbit3D(state.selected, spanKey, 'irrgang1_lmc') : null;
                const tHalf = refOrb ? refOrb.tHalfGyr / 0.97779222 : 1.0;
                g.save();
                g.strokeStyle = 'rgba(34,211,238,0.32)'; g.lineWidth = 1.1; g.setLineDash([4, 4]);
                g.beginPath();
                for (let i = 0; i <= 80; i++) {
                    const tt = -tHalf + (2 * tHalf * i) / 80;
                    const [u, v] = getUV(getLMCPos(tt));
                    const [qx, qy] = proj2D(u, v, cx, cy, maxR, maxPx, isLog);
                    i ? g.lineTo(qx, qy) : g.moveTo(qx, qy);
                }
                g.stroke(); g.setLineDash([]);
                let tNow = 0;
                if (orbitAnim && refOrb) {
                    const frac = ((orbitPhase * 0.14) % 1 + 1) % 1;
                    tNow = (frac * (refOrb.pts.length - 1) - refOrb.iNow) * refOrb.dtOutUnit;
                }
                const [lu, lv] = getUV(getLMCPos(tNow));
                const [lx, ly] = proj2D(lu, lv, cx, cy, maxR, maxPx, isLog);
                g.fillStyle = '#22d3ee';
                g.beginPath(); g.arc(lx, ly, 4.2, 0, Math.PI * 2); g.fill();
                g.font = '600 10.5px "Fira Code", ui-monospace, monospace';
                g.textAlign = 'left'; g.fillText('LMC', lx + 6, ly + 3);
                g.restore();
            }

            // Pane badge & axis captions
            g.font = '600 10px "Fira Code", ui-monospace, monospace';
            g.fillStyle = dark ? 'rgba(15,23,42,0.75)' : 'rgba(255,255,255,0.82)';
            const badgeW = g.measureText(vp.title).width + 12;
            g.fillRect(vp.x + 8, vp.y + 8, badgeW, 18);
            g.strokeStyle = cssVar('--border'); g.lineWidth = 1;
            g.strokeRect(vp.x + 8, vp.y + 8, badgeW, 18);
            g.fillStyle = cssVar('--text-dim'); g.textAlign = 'left';
            g.fillText(vp.title, vp.x + 14, vp.y + 20);

            g.font = '600 10.5px "Fira Code", ui-monospace, monospace';
            g.textAlign = 'right';
            haloText(g, vp.xLbl, vp.x + vp.w - 8, cy - 5, cssVar('--text-dim'));
            g.textAlign = 'left';
            haloText(g, vp.yLbl, cx + 6, vp.y + 18, cssVar('--text-dim'));
            if (creditTxt) {
                g.font = '10px "Fira Code", ui-monospace, monospace';
                g.textAlign = 'right';
                haloText(g, creditTxt, vp.x + vp.w - 8, vp.y + vp.h - 8, dark ? 'rgba(226,232,240,0.82)' : 'rgba(30,41,59,0.85)');
            }

            // Subtle pane border
            g.strokeStyle = cssVar('--border'); g.lineWidth = 1;
            g.strokeRect(vp.x + 0.5, vp.y + 0.5, vp.w - 1, vp.h - 1);
            g.restore();
        }

        const scaleTag = isLog ? 'log' : `±${fmt(maxR)} kpc`;
        $('orbitSummary').textContent = `${n6D} 3D orbits · ${scaleTag}`;
    }

    function drawVcCanvas() {
        const cv = $('vcCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv); g.clearRect(0, 0, W, H);
        const showEsc = $('vcShowEsc') && $('vcShowEsc').checked;
        const potMode = $('orbPot').value, isCompare = potMode === 'compare';
        const dark = isDark();

        const m = { l: 48, r: 14, t: 12, b: 34 }, plotW = W - m.l - m.r, plotH = H - m.t - m.b;
        const sx = scaler(0.5, 160, m.l, m.l + plotW, true);
        const yMax = showEsc ? 860 : 340;
        const sy = scaler(0, yMax, m.t + plotH, m.t, false);

        g.fillStyle = dark ? 'rgba(2,6,23,0.55)' : 'rgba(241,245,249,0.7)'; g.fillRect(m.l, m.t, plotW, plotH);
        g.strokeStyle = cssVar('--grid'); g.fillStyle = cssVar('--text-muted'); g.lineWidth = 1;
        g.font = '10px "Fira Code", ui-monospace, monospace'; g.textAlign = 'center';
        for (const t of [0.5, 1, 2, 5, 8.18, 20, 50, 100]) {
            const px = sx(t);
            g.strokeStyle = Math.abs(t - 8.18) < 0.05 ? 'rgba(245,158,11,0.35)' : cssVar('--grid');
            g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
            g.fillText(Math.abs(t - 8.18) < 0.05 ? '☉' : t, px, m.t + plotH + 14);
        }
        g.textAlign = 'right'; g.strokeStyle = cssVar('--grid');
        const yTicks = showEsc ? [0, 200, 400, 600, 800] : [0, 100, 200, 300];
        for (const t of yTicks) {
            const py = sy(t); g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke();
            g.fillText(t, m.l - 6, py + 3.5);
        }

        g.save(); g.beginPath(); g.rect(m.l, m.t, plotW, plotH); g.clip();
        const showKeys = ['irrgang1', 'irrgang2', 'irrgang3', 'bovy14', 'gala17', 'lm10'];
        for (const pk of showKeys) {
            const p = MW_POTENTIALS[pk];
            const active = isCompare ? activePotIds.has(pk) : (potMode === pk || (potMode === 'irrgang1_bar' && pk === 'irrgang1') || (potMode === 'irrgang1_lmc' && pk === 'irrgang1'));
            const alpha = active ? (isCompare ? 0.92 : 1.0) : 0.20;
            const lw = active ? (isCompare ? 1.7 : 2.2) : 1.0;
            // v_c(R)
            g.save(); g.strokeStyle = p.color; g.globalAlpha = alpha; g.lineWidth = lw;
            g.beginPath();
            for (let i = 0; i <= 70; i++) {
                const R = 0.5 * Math.pow(160 / 0.5, i / 70);
                const [ax] = p.accel(-R, 0, 0, 0);
                const vc = Math.sqrt(Math.abs(ax) * R);
                i ? g.lineTo(sx(R), sy(vc)) : g.moveTo(sx(R), sy(vc));
            }
            g.stroke();
            // v_esc(R) = sqrt(2 * max(0, -Phi(R,0,0)))
            if (showEsc && (active || isCompare)) {
                g.setLineDash([4, 3]); g.lineWidth = Math.max(0.9, lw - 0.5); g.globalAlpha = alpha * 0.72;
                g.beginPath();
                for (let i = 0; i <= 70; i++) {
                    const R = 0.5 * Math.pow(160 / 0.5, i / 70);
                    const vesc = Math.sqrt(2 * Math.max(0, -p.phi(-R, 0, 0, 0)));
                    i ? g.lineTo(sx(R), sy(vesc)) : g.moveTo(sx(R), sy(vesc));
                }
                g.stroke();
            }
            g.restore();
        }

        // Selected / hovered cluster (R_GC, v_tot) star marker
        const target = state.hovered || state.selected;
        if (target && has6D(target)) {
            const rgc = Math.hypot(target.X, target.Y, target.Z);
            const vtot = Math.hypot(target.U, target.V, target.W);
            if (rgc >= 0.5 && rgc <= 160) {
                const px = sx(rgc), py = sy(Math.min(yMax, vtot));
                g.save(); g.fillStyle = '#fb7185'; g.shadowColor = '#fb7185'; g.shadowBlur = 8;
                g.beginPath(); g.arc(px, py, 4.8, 0, Math.PI * 2); g.fill();
                g.strokeStyle = '#fff'; g.lineWidth = 1.4; g.stroke();
                g.shadowBlur = 0; g.font = '700 10px Inter, system-ui, sans-serif';
                g.fillStyle = dark ? '#f8fafc' : '#0f172a';
                g.textAlign = px > m.l + plotW - 90 ? 'right' : 'left';
                g.fillText(`${target.Cluster} (${Math.round(vtot)} km/s)`, px + (px > m.l + plotW - 90 ? -8 : 8), py - 4);
                g.restore();
            }
        }
        g.restore();

        g.fillStyle = cssVar('--text-dim'); g.font = '10.5px Inter, system-ui, sans-serif'; g.textAlign = 'center';
        g.fillText('Galactocentric radius R [kpc]', m.l + plotW / 2, H - 5);
        g.save(); g.translate(12, m.t + plotH / 2); g.rotate(-Math.PI / 2); g.fillText('Velocity [km/s]', 0, 0); g.restore();
    }

    function updateOrbitColorbars() {
        const colKey = $('orbColor') ? $('orbColor').value : '';
        [$('orbitColorbar'), $('elzColorbar')].forEach(el => renderColorbar(el, colKey));
    }

    function getMCElzDraws(r, pot, nDraws = 40) {
        if (!r || !has6D(r) || !num(r.dU)) return [];
        let seed = 2166136261;
        for (let i = 0; i < r.Cluster.length; i++) { seed ^= r.Cluster.charCodeAt(i); seed = Math.imul(seed, 16777619); }
        const rand = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
        const randn = () => Math.sqrt(-2 * Math.log(Math.max(1e-12, rand()))) * Math.cos(2 * Math.PI * rand());
        const out = [];
        for (let k = 0; k < nDraws; k++) {
            const x = -(r.X + (r.dX || 0) * randn());
            const y = r.Y + (r.dY || 0) * randn();
            const z = r.Z + (r.dZ || 0) * randn();
            const vx = -(r.U + (r.dU || 0) * randn());
            const vy = r.V + (r.dV || 0) * randn();
            const vz = r.W + (r.dW || 0) * randn();
            const lx = (y * vz - z * vy) / 1000, ly = (z * vx - x * vz) / 1000, lz = (x * vy - y * vx) / 1000;
            const E = pot && pot.phi ? (0.5 * (vx * vx + vy * vy + vz * vz) + pot.phi(x, y, z, 0)) / 1e5 : 0;
            if (isFinite(lz) && isFinite(E)) out.push({ lz, lp: Math.hypot(lx, ly), E });
        }
        return out;
    }

    function drawElzCanvas(rows) {
        const cv = $('elzCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv); g.clearRect(0, 0, W, H);
        const showGrp = $('elzGroups') && $('elzGroups').checked;
        const potMode = $('orbPot').value;
        const pId = (potMode === 'compare' || potMode === 'irrgang1_lmc') ? 'irrgang1' : potMode;
        const pot = MW_POTENTIALS[pId];
        const colKey = $('orbColor').value;
        const dark = isDark();
        elzHitPts = [];
        elzView = null;

        const d = rows.filter(has6D).map(r => {
            const x = -r.X, y = r.Y, z = r.Z, vx = -r.U, vy = r.V, vz = r.W;
            const lz = (x * vy - y * vx) / 1000; // 10^3 kpc km/s (<0 prograde)
            const E = (0.5 * (vx * vx + vy * vy + vz * vz) + pot.phi(x, y, z, 0)) / 1e5; // 10^5 km^2/s^2
            return { r, lz, E };
        }).filter(p => isFinite(p.lz) && isFinite(p.E));
        const resetBtn = $('elzResetZoom');
        if (resetBtn) resetBtn.style.display = elzZoom ? 'inline-flex' : 'none';
        if (!d.length) {
            g.fillStyle = cssVar('--text-muted'); g.font = '12px Inter, system-ui, sans-serif';
            g.fillText('No 6D cluster kinematics in current selection.', 20, H / 2);
            return;
        }

        const allLz = d.map(p => p.lz), allE = d.map(p => p.E);
        const rawLzMin = Math.min(...allLz), rawLzMax = Math.max(...allLz);
        const rawEMin = Math.min(...allE), rawEMax = Math.max(...allE);
        const defLz0 = Math.max(-9, Math.min(-4.5, rawLzMin - 0.35));
        const defLz1 = Math.min(9, Math.max(4.5, rawLzMax + 0.35));
        const eSpan = Math.max(0.4, rawEMax - rawEMin);
        const defE0 = rawEMin - eSpan * 0.08;
        const defE1 = rawEMax + eSpan * 0.12;

        const lz0 = elzZoom ? elzZoom.lz0 : defLz0;
        const lz1 = elzZoom ? elzZoom.lz1 : defLz1;
        const e0 = elzZoom ? elzZoom.e0 : defE0;
        const e1 = elzZoom ? elzZoom.e1 : defE1;

        const m = { l: 52, r: 16, t: 14, b: 36 }, plotW = W - m.l - m.r, plotH = H - m.t - m.b;
        const sx = scaler(lz0, lz1, m.l, m.l + plotW, false);
        const sy = scaler(e0, e1, m.t + plotH, m.t, false);
        elzView = { sx, sy, m, plotW, plotH, lz0, lz1, e0, e1, defLz0, defLz1, defE0, defE1 };

        g.fillStyle = dark ? 'rgba(2,6,23,0.62)' : 'rgba(241,245,249,0.75)'; g.fillRect(m.l, m.t, plotW, plotH);
        g.fillStyle = cssVar('--text-muted'); g.lineWidth = 1;
        g.font = '10px "Fira Code", ui-monospace, monospace'; g.textAlign = 'center';
        for (const t of ticks(lz0, lz1, false, 7)) {
            const px = sx(t);
            if (px < m.l - 1 || px > m.l + plotW + 1) continue;
            g.strokeStyle = Math.abs(t) < 1e-6 ? 'rgba(148,163,184,0.48)' : cssVar('--grid');
            g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
            g.fillText(Math.abs(t) < 1e-6 ? '0' : fmt(t), px, m.t + plotH + 14);
        }
        g.textAlign = 'right';
        for (const t of ticks(e0, e1, false, 6)) {
            const py = sy(t);
            if (py < m.t - 1 || py > m.t + plotH + 1) continue;
            g.strokeStyle = Math.abs(t) < 1e-6 ? 'rgba(244,63,94,0.55)' : cssVar('--grid');
            g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke();
            g.fillText(Math.abs(t) < 1e-6 ? '0.0' : t.toFixed(2).replace(/0$/, ''), m.l - 6, py + 3.5);
        }
        if (e0 <= 0 && e1 >= 0) {
            const py0 = sy(0);
            g.save();
            g.strokeStyle = 'rgba(244,63,94,0.6)'; g.setLineDash([4, 3]); g.lineWidth = 1.1;
            g.beginPath(); g.moveTo(m.l, py0); g.lineTo(m.l + plotW, py0); g.stroke();
            g.setLineDash([]); g.fillStyle = 'rgba(251,113,133,0.85)'; g.font = '600 10px "Fira Code", ui-monospace, monospace';
            g.textAlign = 'right'; g.fillText('E = 0 (unbound)', m.l + plotW - 6, py0 - 4);
            g.restore();
        }

        g.save(); g.beginPath(); g.rect(m.l, m.t, plotW, plotH); g.clip();

        // Approximate circular-orbit envelope in the active potential (out to 250 kpc)
        g.strokeStyle = dark ? 'rgba(148,163,184,0.38)' : 'rgba(51,65,85,0.35)'; g.setLineDash([4, 4]); g.lineWidth = 1.2;
        for (const sgn of [-1, 1]) {
            g.beginPath();
            let started = false;
            for (let i = 0; i <= 100; i++) {
                const R = 0.15 * Math.pow(250 / 0.15, i / 100);
                const [ax] = pot.accel(-R, 0, 0, 0);
                const vc = Math.sqrt(Math.abs(ax) * R);
                const lz = sgn * R * vc / 1000;
                const Ec = (0.5 * vc * vc + pot.phi(-R, 0, 0, 0)) / 1e5;
                if (!isFinite(lz) || !isFinite(Ec)) continue;
                started ? g.lineTo(sx(lz), sy(Ec)) : g.moveTo(sx(lz), sy(Ec));
                started = true;
            }
            g.stroke();
        }
        g.setLineDash([]);

        // Subtle approximate progenitor-group regions (Massari+19 / Callingham+22, shifted by E_phi(8.18))
        if (showGrp) {
            const phiRef = pot.phi(-8.18, 0, 0, 0) / 1e5;
            const regions = [
                { lbl: 'Disk', lz: -1.45, e: phiRef + 0.15, rx: 0.9, ry: 0.26, col: 'rgba(52,211,153,0.18)', edge: 'rgba(52,211,153,0.42)' },
                { lbl: 'GSE', lz: 0.0, e: phiRef + 0.62, rx: 0.58, ry: 0.22, col: 'rgba(56,189,248,0.18)', edge: 'rgba(56,189,248,0.42)' },
                { lbl: 'Helmi', lz: -1.55, e: phiRef + 0.68, rx: 0.55, ry: 0.18, col: 'rgba(167,139,250,0.19)', edge: 'rgba(167,139,250,0.44)' },
                { lbl: 'Sequoia', lz: 2.35, e: phiRef + 0.78, rx: 0.95, ry: 0.22, col: 'rgba(244,63,94,0.18)', edge: 'rgba(244,63,94,0.42)' },
                { lbl: 'Sgr', lz: -2.4, e: phiRef + 0.98, rx: 0.85, ry: 0.22, col: 'rgba(245,158,11,0.18)', edge: 'rgba(245,158,11,0.42)' }
            ];
            g.font = '600 10px Inter, system-ui, sans-serif'; g.textAlign = 'center';
            for (const rg of regions) {
                const px = sx(rg.lz), py = sy(rg.e);
                const rx = Math.abs(sx(rg.lz + rg.rx) - px), ry = Math.abs(sy(rg.e + rg.ry) - py);
                g.fillStyle = rg.col; g.beginPath(); g.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2); g.fill();
                g.strokeStyle = rg.edge; g.lineWidth = 1; g.setLineDash([3, 3]); g.stroke(); g.setLineDash([]);
                g.fillStyle = dark ? 'rgba(226,232,240,0.72)' : 'rgba(15,23,42,0.72)';
                g.fillText(rg.lbl, px, py + 3.5);
            }
        }

        const cvVals = colKey ? sorted(DATA.map(r => r[colKey]).filter(num)) : [];
        const c0 = cvVals.length ? quant(cvVals, 0.05) : 0, c1 = cvVals.length ? quant(cvVals, 0.95) : 1;
        const colorOf = (r, a) => colKey && num(r[colKey]) ? cmapColor((r[colKey] - c0) / (c1 - c0 || 1), a) : `rgba(56,189,248,${a})`;
        const dotEdge = dark ? 'rgba(255,255,255,0.34)' : 'rgba(15,23,42,0.28)';

        const activeMap = new Map(activeClusters().map(([r, col]) => [r.Cluster, col]));
        const topPts = [];

        for (const p of d) {
            const px = sx(p.lz), py = sy(p.E);
            const inBox = px >= m.l - 10 && px <= m.l + plotW + 10 && py >= m.t - 10 && py <= m.t + plotH + 10;
            const isHov = state.hovered && p.r.Cluster === state.hovered.Cluster;
            const actCol = activeMap.get(p.r.Cluster);
            if (isHov || actCol) {
                topPts.push({ p, px, py, col: isHov && !actCol ? (dark ? '#e0f2fe' : '#0284c7') : actCol, isHov, isMain: state.selected && p.r.Cluster === state.selected.Cluster });
            } else if (inBox) {
                g.fillStyle = colorOf(p.r, 0.92);
                g.beginPath(); g.arc(px, py, 3.8, 0, Math.PI * 2); g.fill();
                g.strokeStyle = dotEdge; g.lineWidth = 0.7; g.stroke();
            }
            if (px >= m.l - 6 && px <= m.l + plotW + 6 && py >= m.t - 6 && py <= m.t + plotH + 6) {
                elzHitPts.push([px, py, p.r, p.lz, p.E]);
            }
        }

        // Monte Carlo uncertainty cloud for selected/hovered cluster
        const showElzMC = ($('elzMC') && $('elzMC').checked) || ($('orbMC') && $('orbMC').checked);
        const mcTarget = state.hovered || state.selected;
        if (showElzMC && mcTarget) {
            const draws = getMCElzDraws(mcTarget, pot, 45);
            if (draws.length) {
                g.save();
                g.fillStyle = 'rgba(251,113,133,0.28)';
                draws.forEach(dr => {
                    g.beginPath(); g.arc(sx(dr.lz), sy(dr.E), 2.1, 0, Math.PI * 2); g.fill();
                });
                const mLz = draws.reduce((a, b) => a + b.lz, 0) / draws.length;
                const mE = draws.reduce((a, b) => a + b.E, 0) / draws.length;
                const sLz = Math.sqrt(draws.reduce((a, b) => a + (b.lz - mLz) ** 2, 0) / draws.length);
                const sE = Math.sqrt(draws.reduce((a, b) => a + (b.E - mE) ** 2, 0) / draws.length);
                g.strokeStyle = 'rgba(251,113,133,0.75)'; g.lineWidth = 1.3;
                g.beginPath();
                g.moveTo(sx(mLz - sLz), sy(mE)); g.lineTo(sx(mLz + sLz), sy(mE));
                g.moveTo(sx(mLz), sy(mE - sE)); g.lineTo(sx(mLz), sy(mE + sE));
                g.stroke();
                g.restore();
            }
        }

        // Draw compared / selected / hovered clusters on top
        for (const item of topPts) {
            const { p, px, py, col, isHov, isMain } = item;
            const rad = (isMain || isHov) ? 5.6 : 4.8;
            g.fillStyle = col;
            g.beginPath(); g.arc(px, py, rad, 0, Math.PI * 2); g.fill();
            g.strokeStyle = '#ffffff'; g.lineWidth = 1.6; g.stroke();
            g.font = '700 10px Inter, system-ui, sans-serif';
            const tw = g.measureText(p.r.Cluster).width;
            const lx = px + 8 + tw > m.l + plotW - 4 ? px - 8 - tw : px + 8;
            const ly = py - 8 < m.t + 12 ? py + 15 : py - 7;
            g.fillStyle = dark ? 'rgba(9,12,22,0.88)' : 'rgba(255,255,255,0.92)';
            g.fillRect(lx - 3, ly - 9, tw + 6, 13);
            g.fillStyle = dark ? '#f8fafc' : '#0f172a';
            g.textAlign = 'left';
            g.fillText(p.r.Cluster, lx, ly + 1);
        }

        // Drag-to-zoom selection rectangle
        if (elzDrag && elzDrag.x2 != null && (Math.abs(elzDrag.x2 - elzDrag.x1) > 4 || Math.abs(elzDrag.y2 - elzDrag.y1) > 4)) {
            g.fillStyle = 'rgba(56,189,248,0.14)';
            g.strokeStyle = cssVar('--accent');
            g.lineWidth = 1.2;
            g.fillRect(elzDrag.x1, elzDrag.y1, elzDrag.x2 - elzDrag.x1, elzDrag.y2 - elzDrag.y1);
            g.strokeRect(elzDrag.x1, elzDrag.y1, elzDrag.x2 - elzDrag.x1, elzDrag.y2 - elzDrag.y1);
        }
        g.restore();

        g.strokeStyle = cssVar('--border-strong'); g.lineWidth = 1; g.strokeRect(m.l, m.t, plotW, plotH);
        g.fillStyle = cssVar('--text-dim'); g.font = '600 10.5px Inter, system-ui, sans-serif'; g.textAlign = 'center';
        g.fillText('L_z [10³ kpc km/s]  (← prograde | retrograde →)', m.l + plotW / 2, H - 6);
        g.save(); g.translate(13, m.t + plotH / 2); g.rotate(-Math.PI / 2); g.fillText('E [10⁵ km²/s²]', 0, 0); g.restore();
    }

    function drawRpRaCanvas(rows) {
        const [g, W, H] = setup($('rpRaCanvas')); g.clearRect(0, 0, W, H);
        const colKey = $('orbColor').value;
        const d = rows.filter(r => num(r.R_Per) && num(r.R_Apo) && r.R_Per > 0 && r.R_Apo > 0);
        rpRaHitPts = [];
        if (!d.length) return;

        const m = { l: 50, r: 14, t: 12, b: 34 }, plotW = W - m.l - m.r, plotH = H - m.t - m.b;
        const sx = scaler(0.08, 200, m.l, m.l + plotW, true), sy = scaler(0.3, 600, m.t + plotH, m.t, true);

        g.fillStyle = isDark() ? 'rgba(2,6,23,0.55)' : 'rgba(241,245,249,0.7)'; g.fillRect(m.l, m.t, plotW, plotH);
        g.strokeStyle = cssVar('--grid'); g.fillStyle = cssVar('--text-muted'); g.lineWidth = 1; g.textAlign = 'center';
        for (const t of [0.1, 0.5, 1, 5, 10, 50, 100]) {
            const px = sx(t); if (px >= m.l && px <= m.l + plotW) { g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke(); g.fillText(fmt(t), px, m.t + plotH + 14); }
        }
        g.textAlign = 'right';
        for (const t of [0.5, 1, 5, 10, 50, 100, 500]) {
            const py = sy(t); if (py >= m.t && py <= m.t + plotH) { g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke(); g.fillText(fmt(t), m.l - 6, py + 4); }
        }

        g.save(); g.beginPath(); g.rect(m.l, m.t, plotW, plotH); g.clip();
        for (const e of [0, 0.3, 0.6, 0.85]) {
            const k = (1 + e) / (1 - e);
            g.strokeStyle = e === 0 ? 'rgba(148,163,184,0.45)' : 'rgba(148,163,184,0.22)';
            g.setLineDash(e === 0 ? [] : [4, 4]);
            g.beginPath(); g.moveTo(sx(0.08), sy(0.08 * k)); g.lineTo(sx(200), sy(200 * k)); g.stroke(); g.setLineDash([]);
            const lx = e === 0 ? 45 : (e === 0.3 ? 25 : (e === 0.6 ? 12 : 3.5));
            const tx = sx(lx) + 3, ty = sy(lx * k) - 3, lbl = 'e=' + e;
            g.font = '600 10px "Fira Code", ui-monospace, monospace'; g.textAlign = 'left';
            const lw = g.measureText(lbl).width;
            g.fillStyle = isDark() ? 'rgba(9,12,22,0.84)' : 'rgba(255,255,255,0.88)'; g.fillRect(tx - 2, ty - 9, lw + 4, 12);
            g.fillStyle = cssVar('--text-dim'); g.fillText(lbl, tx, ty);
        }

        const cv = colKey ? sorted(DATA.map(r => r[colKey]).filter(num)) : [];
        const c0 = cv.length ? quant(cv, 0.05) : 0, c1 = cv.length ? quant(cv, 0.95) : 1;
        for (const r of d) {
            const px = sx(r.R_Per), py = sy(r.R_Apo);
            g.fillStyle = colKey && num(r[colKey]) ? cmapColor((r[colKey] - c0) / (c1 - c0 || 1), 0.86) : cssVar('--accent');
            g.beginPath(); g.arc(px, py, 3.8, 0, Math.PI * 2); g.fill(); rpRaHitPts.push([px, py, r]);
        }
        if (state.overlay && state.overlay.rows.length) {
            const ov = state.overlay;
            const oPts = ov.rows.filter(r => num(r.R_Per) && num(r.R_Apo) && r.R_Per > 0 && r.R_Apo > 0);
            if (oPts.length) {
                g.save();
                if (ov.connect && oPts.length >= 2) {
                    g.strokeStyle = ov.color || '#22d3ee'; g.lineWidth = 1.6;
                    g.beginPath(); oPts.forEach((r, i) => i ? g.lineTo(sx(r.R_Per), sy(r.R_Apo)) : g.moveTo(sx(r.R_Per), sy(r.R_Apo))); g.stroke();
                }
                oPts.forEach(r => {
                    const px = sx(r.R_Per), py = sy(r.R_Apo);
                    g.fillStyle = ov.color || '#22d3ee';
                    g.beginPath(); g.moveTo(px, py - 4.5); g.lineTo(px + 4.5, py); g.lineTo(px, py + 4.5); g.lineTo(px - 4.5, py); g.closePath(); g.fill();
                });
                g.restore();
            }
        }
        activeClusters().forEach(([r, col]) => {
            if (!num(r.R_Per) || !num(r.R_Apo)) return;
            g.strokeStyle = col; g.lineWidth = 2.2;
            g.beginPath(); g.arc(sx(r.R_Per), sy(r.R_Apo), 7.5, 0, Math.PI * 2); g.stroke();
        });
        if (state.hovered && num(state.hovered.R_Per) && num(state.hovered.R_Apo)) {
            g.strokeStyle = isDark() ? '#e0f2fe' : '#0284c7'; g.lineWidth = 2;
            g.beginPath(); g.arc(sx(state.hovered.R_Per), sy(state.hovered.R_Apo), 7, 0, Math.PI * 2); g.stroke();
        }
        g.restore();

        g.strokeStyle = cssVar('--border-strong'); g.strokeRect(m.l, m.t, plotW, plotH);
        g.fillStyle = cssVar('--text'); g.textAlign = 'center'; g.font = '600 11px Inter, system-ui, sans-serif';
        g.fillText('Pericentre R_p [kpc] (log)', m.l + plotW / 2, H - 4);
        g.save(); g.translate(13, m.t + plotH / 2); g.rotate(-Math.PI / 2); g.fillText('Apocentre R_a [kpc]', 0, 0); g.restore();
    }

    function drawExcursionCanvas(rows) {
        const [g, W, H] = setup($('excursionCanvas')); g.clearRect(0, 0, W, H);
        const sortKey = $('excSort').value, colKey = $('orbColor').value;
        const d = rows.filter(r => num(r.R_Per) && num(r.R_Apo) && r.R_Per > 0 && r.R_Apo > 0)
            .sort((a, b) => (a[sortKey] ?? -999) - (b[sortKey] ?? -999));
        excHitBars = []; if (!d.length) return;

        const m = { l: 14, r: 14, t: 8, b: 32 }, plotW = W - m.l - m.r, plotH = H - m.t - m.b;
        const sx = scaler(0.08, 520, m.l, m.l + plotW, true);
        g.fillStyle = isDark() ? 'rgba(2,6,23,0.55)' : 'rgba(241,245,249,0.7)'; g.fillRect(m.l, m.t, plotW, plotH);

        g.textAlign = 'center';
        for (const t of [0.1, 0.5, 1, 3, 8.18, 20, 50, 150, 500]) {
            const px = sx(t), isSun = Math.abs(t - 8.18) < 0.05;
            g.strokeStyle = isSun ? 'rgba(245,158,11,0.5)' : cssVar('--grid');
            g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
            g.fillStyle = isSun ? cssVar('--warm') : cssVar('--text-muted');
            g.fillText(isSun ? '☉' : fmt(t), px, m.t + plotH + 14);
        }

        const cv = colKey ? sorted(DATA.map(r => r[colKey]).filter(num)) : [];
        const c0 = cv.length ? quant(cv, 0.05) : 0, c1 = cv.length ? quant(cv, 0.95) : 1;
        const activeMap = new Map(activeClusters().map(([r, col]) => [r.Cluster, col]));
        const rowH = plotH / d.length;
        d.forEach((r, i) => {
            const y = m.t + (i + 0.5) * rowH;
            const isHov = state.hovered && r.Cluster === state.hovered.Cluster;
            const activeCol = activeMap.get(r.Cluster);
            const col = isHov ? (isDark() ? '#e0f2fe' : '#0284c7') : (activeCol || (colKey && num(r[colKey]) ? cmapColor((r[colKey] - c0) / (c1 - c0 || 1), 0.8) : cssVar('--accent')));
            g.strokeStyle = col; g.lineWidth = (isHov || activeCol) ? Math.max(2.6, rowH) : Math.max(1.2, rowH * 0.72);
            g.beginPath(); g.moveTo(sx(r.R_Per), y); g.lineTo(sx(r.R_Apo), y); g.stroke();
            if (num(r.R_GC) && r.R_GC > 0) {
                g.fillStyle = (isHov || activeCol) ? '#fff' : col;
                g.beginPath(); g.arc(sx(r.R_GC), y, (isHov || activeCol) ? 3.4 : Math.min(2.2, Math.max(1.2, rowH * 0.45)), 0, Math.PI * 2); g.fill();
            }
            excHitBars.push([y, Math.max(3, rowH / 2), r]);
        });

        g.strokeStyle = cssVar('--border-strong'); g.strokeRect(m.l, m.t, plotW, plotH);
        g.fillStyle = cssVar('--text'); g.textAlign = 'center'; g.font = '600 11px Inter, system-ui, sans-serif';
        g.fillText('Radius [kpc] (log) · sorted by ' + SHORT[sortKey], m.l + plotW / 2, H - 3);
    }


    function drawOrbitTimeSeries() {
        const cv = $('orbitTsCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv); g.clearRect(0, 0, W, H);
        const readout = $('orbShockReadout');
        const dark = isDark();
        const target = state.hovered || state.selected;
        if (!target || !has6D(target)) {
            if (readout) readout.innerHTML = '<span class="gce-muted">Select or hover a 6D cluster to inspect R(t), Z(t), disk crossings &amp; energy drift.</span>';
            g.fillStyle = cssVar('--text-muted'); g.font = '12px Inter, system-ui, sans-serif'; g.textAlign = 'center';
            g.fillText('Select a cluster with 6D Gaia kinematics to plot its orbit time series', W / 2, H / 2);
            return;
        }
        const potMode = $('orbPot').value;
        const pId = potMode === 'compare' ? 'irrgang1' : potMode;
        const orb = integrateOrbit3D(target, $('orbSpan').value, pId);
        if (!orb) return;

        const spanGyr = orb.tHalfGyr * 2;
        const rate = orb.diskCrossings / Math.max(0.05, spanGyr);
        if (readout) {
            const driftTxt = orb.drift != null ? orb.drift.toExponential(1) : 'n/a (LMC)';
            readout.innerHTML =
                `<b>${target.Cluster}</b> · ` +
                `Disk crossings: <b>${orb.diskCrossings}</b> (${rate.toFixed(1)} Gyr⁻¹) · ` +
                `Pericentres: <b>${orb.periPassages}</b> · ` +
                `|Z|<sub>max</sub>: <b>${fmt(orb.zMax)}</b> kpc · ` +
                `max |Δ${orb.invLabel}/${orb.invLabel}|: <b>${driftTxt}</b>`;
        }

        const n = orb.pts.length;
        const ts = new Float64Array(n);
        for (let i = 0; i < n; i++) ts[i] = ((i - orb.iNow) / orb.iNow) * orb.tHalfGyr;
        const m = { l: 54, r: 16, t: 14, b: 34 }, plotW = W - m.l - m.r, plotH = H - m.t - m.b;
        const sx = scaler(-orb.tHalfGyr, orb.tHalfGyr, m.l, m.l + plotW, false);

        g.fillStyle = dark ? 'rgba(2,6,23,0.6)' : 'rgba(241,245,249,0.75)'; g.fillRect(m.l, m.t, plotW, plotH);

        g.font = '10px "Fira Code", ui-monospace, monospace'; g.textAlign = 'center'; g.fillStyle = cssVar('--text-muted');
        for (const t of ticks(-orb.tHalfGyr, orb.tHalfGyr, false, 6)) {
            const px = sx(t);
            g.strokeStyle = Math.abs(t) < 1e-6 ? 'rgba(251,113,133,0.5)' : cssVar('--grid');
            g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
            g.fillText((Math.abs(t) < 1e-6 ? '0' : (t > 0 ? '+' : '') + t.toFixed(2).replace(/\.?0+$/, '')), px, m.t + plotH + 14);
        }

        g.save(); g.beginPath(); g.rect(m.l, m.t, plotW, plotH); g.clip();
        let yLbl = '';
        if (orbTsMode === 'de') {
            yLbl = `Δ${orb.invLabel} / |${orb.invLabel}₀|`;
            if (!orb.relE) {
                g.fillStyle = cssVar('--text-muted'); g.font = '12px Inter, system-ui, sans-serif'; g.textAlign = 'center';
                g.fillText('Energy is not conserved in time-dependent LMC reflex potential', m.l + plotW / 2, m.t + plotH / 2);
                g.restore(); return;
            }
            const ptsE = [];
            let maxA = 1e-6;
            for (let i = 0; i < n; i++) {
                if (orb.relE[i] != null) { ptsE.push([ts[i], orb.relE[i]]); maxA = Math.max(maxA, Math.abs(orb.relE[i])); }
            }
            const lim = maxA * 1.25;
            const sy = scaler(-lim, lim, m.t + plotH, m.t, false);
            g.strokeStyle = 'rgba(148,163,184,0.35)'; g.beginPath(); g.moveTo(m.l, sy(0)); g.lineTo(m.l + plotW, sy(0)); g.stroke();
            g.strokeStyle = '#f59e0b'; g.lineWidth = 1.7;
            g.beginPath(); ptsE.forEach(([t, v], i) => i ? g.lineTo(sx(t), sy(v)) : g.moveTo(sx(t), sy(v))); g.stroke();
            g.restore();
            g.textAlign = 'right'; g.fillStyle = cssVar('--text-muted'); g.font = '10.5px "Fira Code", ui-monospace, monospace';
            [-lim, 0, lim].forEach(v => g.fillText(v === 0 ? '0' : v.toExponential(1), m.l - 5, sy(v) + 3.5));
        } else {
            const showR = orbTsMode === 'rz' || orbTsMode === 'r';
            const showZ = orbTsMode === 'rz' || orbTsMode === 'z';
            const ys = [];
            for (let i = 0; i < n; i++) {
                const [px, py, pz] = orb.pts[i];
                if (showR) ys.push(Math.hypot(px, py, pz));
                if (showZ) ys.push(pz);
            }
            const y0 = showZ ? Math.min(...ys, -orb.zMax * 0.1) * 1.08 : 0;
            const y1 = Math.max(...ys, 1) * 1.08;
            const sy = scaler(y0, y1, m.t + plotH, m.t, false);
            if (showZ && y0 <= 0 && y1 >= 0) {
                g.strokeStyle = 'rgba(148,163,184,0.38)'; g.setLineDash([4, 3]);
                g.beginPath(); g.moveTo(m.l, sy(0)); g.lineTo(m.l + plotW, sy(0)); g.stroke(); g.setLineDash([]);
            }
            if (showR) {
                g.strokeStyle = '#38bdf8'; g.lineWidth = 1.9;
                g.beginPath();
                for (let i = 0; i < n; i++) {
                    const rr = Math.hypot(orb.pts[i][0], orb.pts[i][1], orb.pts[i][2]);
                    i ? g.lineTo(sx(ts[i]), sy(rr)) : g.moveTo(sx(ts[i]), sy(rr));
                }
                g.stroke();
            }
            if (showZ) {
                g.strokeStyle = '#a78bfa'; g.lineWidth = 1.6;
                g.beginPath();
                for (let i = 0; i < n; i++) {
                    const zz = orb.pts[i][2];
                    i ? g.lineTo(sx(ts[i]), sy(zz)) : g.moveTo(sx(ts[i]), sy(zz));
                }
                g.stroke();
            }
            if (orbitAnim) {
                const frac = (orbitPhase % 1 + 1) % 1;
                const tCur = -orb.tHalfGyr + frac * spanGyr;
                g.strokeStyle = '#fb7185'; g.lineWidth = 1.5;
                g.beginPath(); g.moveTo(sx(tCur), m.t); g.lineTo(sx(tCur), m.t + plotH); g.stroke();
            }
            // Legend badge
            g.font = '600 10.5px Inter, system-ui, sans-serif'; g.textAlign = 'left';
            let lx = m.l + 8;
            if (showR) { g.fillStyle = '#38bdf8'; g.fillText('━ R_GC(t)', lx, m.t + 14); lx += 68; }
            if (showZ) { g.fillStyle = '#a78bfa'; g.fillText('━ Z(t)', lx, m.t + 14); }
            g.restore();
            g.textAlign = 'right'; g.fillStyle = cssVar('--text-muted'); g.font = '10px "Fira Code", ui-monospace, monospace';
            for (const v of ticks(y0, y1, false, 5)) {
                const py = sy(v);
                g.strokeStyle = cssVar('--grid'); g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke();
                g.fillText(fmt(v), m.l - 6, py + 3.5);
            }
            yLbl = 'Distance [kpc]';
        }

        g.strokeStyle = cssVar('--border-strong'); g.lineWidth = 1; g.strokeRect(m.l, m.t, plotW, plotH);
        g.fillStyle = cssVar('--text-dim'); g.font = '600 10.5px Inter, system-ui, sans-serif'; g.textAlign = 'center';
        g.fillText('Time t relative to present [Gyr]', m.l + plotW / 2, H - 6);
        g.save(); g.translate(13, m.t + plotH / 2); g.rotate(-Math.PI / 2); g.fillText(yLbl, 0, 0); g.restore();
    }

    function drawLperpCanvas(rows) {
        const cv = $('lperpCanvas'); if (!cv) return;
        const [g, W, H] = setup(cv); g.clearRect(0, 0, W, H);
        const colKey = $('orbColor').value;
        const dark = isDark();
        lperpHitPts = [];
        const d = rows.filter(has6D).map(r => {
            const x = -r.X, y = r.Y, z = r.Z, vx = -r.U, vy = r.V, vz = r.W;
            const lx = (y * vz - z * vy) / 1000, ly = (z * vx - x * vz) / 1000, lz = (x * vy - y * vx) / 1000;
            return { r, lz, lp: Math.hypot(lx, ly) };
        }).filter(p => isFinite(p.lz) && isFinite(p.lp));
        if (!d.length) return;

        const lzLim = 6.2;
        const lpMax = Math.min(12, Math.max(4.5, quant(sorted(d.map(p => p.lp)), 0.96) * 1.15));
        const m = { l: 48, r: 14, t: 14, b: 34 }, plotW = W - m.l - m.r, plotH = H - m.t - m.b;
        const sx = scaler(-lzLim, lzLim, m.l, m.l + plotW, false);
        const sy = scaler(0, lpMax, m.t + plotH, m.t, false);

        g.fillStyle = dark ? 'rgba(2,6,23,0.6)' : 'rgba(241,245,249,0.75)'; g.fillRect(m.l, m.t, plotW, plotH);
        g.font = '10px "Fira Code", ui-monospace, monospace'; g.fillStyle = cssVar('--text-muted'); g.textAlign = 'center';
        for (const t of ticks(-lzLim, lzLim, false, 6)) {
            const px = sx(t);
            g.strokeStyle = Math.abs(t) < 1e-6 ? 'rgba(148,163,184,0.45)' : cssVar('--grid');
            g.beginPath(); g.moveTo(px, m.t); g.lineTo(px, m.t + plotH); g.stroke();
            g.fillText(Math.abs(t) < 1e-6 ? '0' : fmt(t), px, m.t + plotH + 14);
        }
        g.textAlign = 'right';
        for (const t of ticks(0, lpMax, false, 5)) {
            const py = sy(t);
            g.strokeStyle = cssVar('--grid'); g.beginPath(); g.moveTo(m.l, py); g.lineTo(m.l + plotW, py); g.stroke();
            g.fillText(fmt(t), m.l - 6, py + 3.5);
        }

        g.save(); g.beginPath(); g.rect(m.l, m.t, plotW, plotH); g.clip();
        const cvVals = colKey ? sorted(DATA.map(r => r[colKey]).filter(num)) : [];
        const c0 = cvVals.length ? quant(cvVals, 0.05) : 0, c1 = cvVals.length ? quant(cvVals, 0.95) : 1;
        const dotEdge = dark ? 'rgba(255,255,255,0.32)' : 'rgba(15,23,42,0.28)';
        const activeMap = new Map(activeClusters().map(([r, col]) => [r.Cluster, col]));

        for (const p of d) {
            const px = sx(Math.max(-lzLim, Math.min(lzLim, p.lz)));
            const py = sy(Math.min(lpMax, p.lp));
            const isHov = state.hovered && p.r.Cluster === state.hovered.Cluster;
            const actCol = activeMap.get(p.r.Cluster);
            g.fillStyle = actCol || (isHov ? '#e0f2fe' : (colKey && num(p.r[colKey]) ? cmapColor((p.r[colKey] - c0) / (c1 - c0 || 1), 0.9) : 'rgba(56,189,248,0.88)'));
            g.beginPath(); g.arc(px, py, (actCol || isHov) ? 5.2 : 3.4, 0, Math.PI * 2); g.fill();
            g.strokeStyle = (actCol || isHov) ? '#fff' : dotEdge; g.lineWidth = (actCol || isHov) ? 1.5 : 0.7; g.stroke();
            lperpHitPts.push([px, py, p.r, p.lz, p.lp]);
        }
        const showLpMC = ($('elzMC') && $('elzMC').checked) || ($('orbMC') && $('orbMC').checked);
        const lpMcTarget = state.hovered || state.selected;
        if (showLpMC && lpMcTarget) {
            const draws = getMCElzDraws(lpMcTarget, null, 45);
            g.save(); g.fillStyle = 'rgba(251,113,133,0.28)';
            draws.forEach(dr => {
                g.beginPath(); g.arc(sx(Math.max(-lzLim, Math.min(lzLim, dr.lz))), sy(Math.min(lpMax, dr.lp)), 2.0, 0, Math.PI * 2); g.fill();
            });
            g.restore();
        }
        g.restore();

        g.strokeStyle = cssVar('--border-strong'); g.lineWidth = 1; g.strokeRect(m.l, m.t, plotW, plotH);
        g.fillStyle = cssVar('--text-dim'); g.font = '600 10.5px Inter, system-ui, sans-serif'; g.textAlign = 'center';
        g.fillText('L_z [10³ kpc km/s]  (← prograde | retrograde →)', m.l + plotW / 2, H - 6);
        g.save(); g.translate(13, m.t + plotH / 2); g.rotate(-Math.PI / 2); g.fillText('L_⊥ [10³ kpc km/s]', 0, 0); g.restore();
    }

    function drawOrbits() {
        ensureMWImages();
        updateOrbitColorbars();
        const rows = selection();
        drawOrbitCanvas(rows); drawRpRaCanvas(rows); drawExcursionCanvas(rows);
        drawVcCanvas(); drawElzCanvas(rows);
        drawOrbitTimeSeries(); drawLperpCanvas(rows);
    }

    function toggleOrbitAnim(force) {
        orbitAnim = force != null ? force : !orbitAnim;
        $('playOrbit').textContent = orbitAnim ? '⏸ Pause' : '▶ Animate';
        $('playOrbit').classList.toggle('active', orbitAnim);
        if (orbitAnim) {
            lastTs = performance.now();
            const tick = ts => {
                if (!orbitAnim) return;
                orbitPhase += (ts - lastTs) / 1000 * 0.85; lastTs = ts;
                drawOrbitCanvas(selection()); orbitRaf = requestAnimationFrame(tick);
            };
            orbitRaf = requestAnimationFrame(tick);
        } else if (orbitRaf) { cancelAnimationFrame(orbitRaf); orbitRaf = null; drawOrbitCanvas(selection()); }
    }

    function bindOrbits() {
        $('saveOrbit').onclick = e => {
            e.stopPropagation();
            const pm = $('orbPot').value;
            openExportMenu($('saveOrbit'), 'orbitCanvas', 'gc_orbits', () => drawOrbitCanvas(selection()), () => ({
                title: `3D Galactocentric Orbits (${pm === 'compare' ? '8 Potentials' : (MW_POTENTIALS[pm]?.name || pm)})`,
                colKey: $('orbColor').value || null
            }));
        };
        $('playOrbit').onclick = () => toggleOrbitAnim();
        $('orbLog').onchange = () => { orbitZoomR = null; $('orbMaxWrap').style.display = $('orbLog').checked ? 'none' : 'inline-flex'; G.drawAll(); };
        $('orbMaxR').onchange = () => { orbitZoomR = null; G.drawAll(); };
        ['orbPot', 'orbCorot', 'orbMC', 'orbPop', 'orbMW', 'orbSpan', 'orbColor', 'excSort', 'vcShowEsc', 'elzGroups', 'elzMC'].forEach(id => {
            if ($(id)) $(id).onchange = () => {
                if (id === 'orbPot') elzZoom = null;
                if (id === 'orbColor') G.syncBHData();
                G.drawAll();
            };
        });
        if ($('orbOmega')) {
            $('orbOmega').oninput = () => {
                BAR_CFG.omega = +$('orbOmega').value;
                $('orbOmegaVal').textContent = BAR_CFG.omega.toFixed(1).replace(/\.0$/, '');
                if (state.activeTab === 'orbits') drawOrbits();
            };
        }
        document.querySelectorAll('#orbViewSeg button').forEach(btn => {
            btn.onclick = () => {
                orbitViewMode = btn.dataset.oview;
                document.querySelectorAll('#orbViewSeg button').forEach(b => b.classList.toggle('active', b === btn));
                drawOrbitCanvas(selection());
            };
        });
        let orbWheelRaf = null;
        if (G.attachWheelZoom) {
            G.attachWheelZoom($('orbitCanvas'), scale => {
                const cur = orbitZoomR != null ? orbitZoomR : lastOrbitMaxR;
                orbitZoomR = Math.max(4, Math.min(540, cur * scale));
                if (!orbWheelRaf) orbWheelRaf = requestAnimationFrame(() => { orbWheelRaf = null; drawOrbitCanvas(selection()); });
            }, { allow: () => !$('orbLog').checked });
        }
        $('orbitCanvas').ondblclick = () => { orbitZoomR = null; $('orbMaxR').value = 'auto'; drawOrbitCanvas(selection()); };

        function setHoverOrbit(r) {
            if (state.hovered !== r) { state.hovered = r; drawOrbits(); }
        }
        $('orbitCanvas').onmousemove = e => {
            const [px, py] = atCanvas($('orbitCanvas'), e), r = nearestIn(orbitHitPts, px, py, 14);
            setHoverOrbit(r);
            if (r) {
                const pm = $('orbPot').value;
                const orb = integrateOrbit3D(r, $('orbSpan').value, pm === 'compare' ? 'irrgang1' : pm);
                const rowsTip = [['R_p – R_a', `${fmt(r.R_Per)} – ${fmt(r.R_Apo)} kpc`], ['R_GC', fmt(r.R_GC) + ' kpc'], ['ecc', fmt(r.ecc)]];
                if (orb) rowsTip.push(['Z / |Z|_max', `${fmt(r.Z)} / ${fmt(orb.zMax)} kpc`], ['Sense', orb.prograde ? 'Prograde' : 'Retrograde']);
                rowsTip.push(['[Fe/H]', fmt(r.feh)]);
                showTip(e, r.Cluster, rowsTip);
            } else hideTip();
        };
        $('orbitCanvas').onmouseleave = () => { hideTip(); setHoverOrbit(null); };
        $('orbitCanvas').onclick = e => {
            const [px, py] = atCanvas($('orbitCanvas'), e), r = nearestIn(orbitHitPts, px, py, 14);
            if (r) { if (e.shiftKey) toggleCompare(r); else { state.selected = r; G.showDetail(); G.drawAll(); } }
        };

        $('rpRaCanvas').onmousemove = e => {
            const [px, py] = atCanvas($('rpRaCanvas'), e), r = nearestIn(rpRaHitPts, px, py, 12);
            setHoverOrbit(r);
            if (r) showTip(e, r.Cluster, [['R_p', fmt(r.R_Per) + ' kpc'], ['R_a', fmt(r.R_Apo) + ' kpc'], ['ecc', fmt(r.ecc)]]);
            else hideTip();
        };
        $('rpRaCanvas').onmouseleave = () => { hideTip(); setHoverOrbit(null); };
        $('rpRaCanvas').onclick = e => {
            const [px, py] = atCanvas($('rpRaCanvas'), e), r = nearestIn(rpRaHitPts, px, py, 12);
            if (r) { if (e.shiftKey) toggleCompare(r); else { state.selected = r; G.showDetail(); G.drawAll(); } }
        };

        $('excursionCanvas').onmousemove = e => {
            const [, py] = atCanvas($('excursionCanvas'), e), hit = excHitBars.find(([y, tol]) => Math.abs(y - py) <= tol);
            const r = hit ? hit[2] : null;
            setHoverOrbit(r);
            if (r) showTip(e, r.Cluster, [['R_p → R_a', `${fmt(r.R_Per)} → ${fmt(r.R_Apo)} kpc`], ['R_GC', fmt(r.R_GC) + ' kpc'], ['ecc', fmt(r.ecc)]]);
            else hideTip();
        };
        $('excursionCanvas').onmouseleave = () => { hideTip(); setHoverOrbit(null); };
        $('excursionCanvas').onclick = e => {
            const [, py] = atCanvas($('excursionCanvas'), e), hit = excHitBars.find(([y, tol]) => Math.abs(y - py) <= tol);
            if (hit) { if (e.shiftKey) toggleCompare(hit[2]); else { state.selected = hit[2]; G.showDetail(); G.drawAll(); } }
        };

        if ($('elzResetZoom')) {
            $('elzResetZoom').onclick = () => { elzZoom = null; drawElzCanvas(selection()); };
        }
        if ($('elzCanvas')) {
            const elzCv = $('elzCanvas');
            elzCv.onmousedown = e => {
                if (!elzView || e.button !== 0) return;
                const [px, py] = atCanvas(elzCv, e);
                const { m, plotW, plotH } = elzView;
                if (px >= m.l && px <= m.l + plotW && py >= m.t && py <= m.t + plotH) {
                    elzDrag = { x1: px, y1: py, x2: px, y2: py };
                    elzDragged = false;
                }
            };
            elzCv.onmousemove = e => {
                const [px, py] = atCanvas(elzCv, e);
                if (elzDrag && elzView) {
                    const { m, plotW, plotH } = elzView;
                    elzDrag.x2 = Math.max(m.l, Math.min(m.l + plotW, px));
                    elzDrag.y2 = Math.max(m.t, Math.min(m.t + plotH, py));
                    hideTip();
                    drawElzCanvas(selection());
                    return;
                }
                let best = null, bd = 12;
                for (const p of elzHitPts) { const dd = Math.hypot(p[0] - px, p[1] - py); if (dd < bd) { bd = dd; best = p; } }
                setHoverOrbit(best ? best[2] : null);
                if (best) showTip(e, best[2].Cluster, [['L_z', best[3].toFixed(2) + '×10³'], ['E', best[4].toFixed(2) + '×10⁵'], ['[Fe/H]', fmt(best[2].feh)]]);
                else hideTip();
            };
            elzCv.onmouseup = e => {
                if (!elzDrag || !elzView) { elzDrag = null; return; }
                const d = elzDrag; elzDrag = null;
                if (Math.abs(d.x2 - d.x1) > 10 && Math.abs(d.y2 - d.y1) > 10) {
                    const [lz0, lz1] = sorted([elzView.sx.inv(d.x1), elzView.sx.inv(d.x2)]);
                    const [e0, e1] = sorted([elzView.sy.inv(d.y1), elzView.sy.inv(d.y2)]);
                    elzZoom = { lz0, lz1, e0, e1 };
                    elzDragged = true;
                    drawElzCanvas(selection());
                } else {
                    drawElzCanvas(selection());
                }
            };
            elzCv.onmouseleave = () => {
                if (elzDrag) { elzDrag = null; drawElzCanvas(selection()); }
                hideTip(); setHoverOrbit(null);
            };
            let elzWheelRaf = null;
            if (G.attachWheelZoom) {
                G.attachWheelZoom(elzCv, (scale, e) => {
                    if (!elzView) return;
                    const [px, py] = atCanvas(elzCv, e);
                    const { m, plotW, plotH, lz0, lz1, e0, e1, sx, sy } = elzView;
                    const curLz = sx.inv(px), curE = sy.inv(py);
                    const newLzSpan = Math.max(0.15, Math.min(30, (lz1 - lz0) * scale));
                    const newESpan = Math.max(0.05, Math.min(12, (e1 - e0) * scale));
                    const fx = (px - m.l) / plotW, fy = (m.t + plotH - py) / plotH;
                    elzZoom = {
                        lz0: curLz - fx * newLzSpan,
                        lz1: curLz + (1 - fx) * newLzSpan,
                        e0: curE - fy * newESpan,
                        e1: curE + (1 - fy) * newESpan
                    };
                    if (!elzWheelRaf) elzWheelRaf = requestAnimationFrame(() => { elzWheelRaf = null; drawElzCanvas(selection()); });
                }, {
                    allow: e => {
                        if (!elzView) return false;
                        const [px, py] = atCanvas(elzCv, e);
                        const { m, plotW, plotH } = elzView;
                        return px >= m.l && px <= m.l + plotW && py >= m.t && py <= m.t + plotH;
                    }
                });
            }
            elzCv.ondblclick = () => { elzZoom = null; drawElzCanvas(selection()); };
            elzCv.onclick = e => {
                if (elzDragged) { elzDragged = false; return; }
                const [px, py] = atCanvas(elzCv, e);
                let best = null, bd = 12;
                for (const p of elzHitPts) { const dd = Math.hypot(p[0] - px, p[1] - py); if (dd < bd) { bd = dd; best = p; } }
                if (best) { if (e.shiftKey) toggleCompare(best[2]); else { state.selected = best[2]; G.showDetail(); G.drawAll(); } }
            };
        }
        document.querySelectorAll('#orbTsSeg button').forEach(btn => {
            btn.onclick = () => {
                orbTsMode = btn.dataset.ts;
                document.querySelectorAll('#orbTsSeg button').forEach(b => b.classList.toggle('active', b === btn));
                drawOrbitTimeSeries();
            };
        });
        if ($('lperpCanvas')) {
            $('lperpCanvas').onmousemove = e => {
                const [px, py] = atCanvas($('lperpCanvas'), e);
                let best = null, bd = 12;
                for (const p of lperpHitPts) { const dd = Math.hypot(p[0] - px, p[1] - py); if (dd < bd) { bd = dd; best = p; } }
                setHoverOrbit(best ? best[2] : null);
                if (best) showTip(e, best[2].Cluster, [['L_z', best[3].toFixed(2) + '×10³'], ['L_⊥', best[4].toFixed(2) + '×10³'], ['[Fe/H]', fmt(best[2].feh)]]);
                else hideTip();
            };
            $('lperpCanvas').onmouseleave = () => { hideTip(); setHoverOrbit(null); };
            $('lperpCanvas').onclick = e => {
                const [px, py] = atCanvas($('lperpCanvas'), e);
                let best = null, bd = 12;
                for (const p of lperpHitPts) { const dd = Math.hypot(p[0] - px, p[1] - py); if (dd < bd) { bd = dd; best = p; } }
                if (best) { if (e.shiftKey) toggleCompare(best[2]); else { state.selected = best[2]; G.showDetail(); G.drawAll(); } }
            };
        }
    }

    G.drawOrbits = drawOrbits;
    G.toggleOrbitAnim = toggleOrbitAnim;
    G.isOrbitAnimating = () => orbitAnim;
    G.ensureMWImages = ensureMWImages;
    G.integrateOrbit3D = integrateOrbit3D;
    G.MW_POTENTIALS = MW_POTENTIALS;
    G.has6D = has6D;
    G.getLMCPos = getLMCPos;
    G.clearElzZoom = () => { elzZoom = null; };
    G.bindOrbits = bindOrbits;
})(window.GCE);
