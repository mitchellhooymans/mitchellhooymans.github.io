/* GLASS Lab - Core SED decoding, composite synthesis, specphot-compatible photometry & canvas helpers */
(function () {
    'use strict';
    const raw = window.GLASS_DATA;
    const shell = document.getElementById('glShell');
    if (!raw || !shell) {
        window.GL = { ready: false };
        return;
    }

    const C_A_S = 2.99792458e18; // speed of light in Angstrom/s
    const WL = Float64Array.from(raw.wl); // Angstroms (296 pts)
    const NWL = WL.length;
    const SCALE = raw.scale || 1000;
    const NAN_I16 = raw.nan || -32768;

    const $ = id => document.getElementById(id);
    const num = v => v != null && isFinite(v);
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const fmt = (v, d = 2) => num(v) ? v.toFixed(d) : '–';

    // Decode base64 Int16Array -> Int16Array
    function decodeI16(b64) {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return new Int16Array(bytes.buffer);
    }

    const galI16 = decodeI16(raw.gal.b64);
    const agnI16 = decodeI16(raw.agn.b64);
    const skI16 = decodeI16(raw.sk.b64);
    const decompI16 = decodeI16(raw.sk.decompB64);

    // Cache decoded Float64Array F_lambda spectra (exact erg/s/cm^2/A via stored logPeaks)
    const specCache = new Map();
    const galPeaks = raw.gal.logPeaks || [];
    const agnPeaks = raw.agn.logPeaks || [];
    const skPeaks = raw.sk.logPeaks || [];

    function getDecoded(buf, idx, cacheKey, logPeak = 0) {
        if (specCache.has(cacheKey)) return specCache.get(cacheKey);
        const out = new Float64Array(NWL);
        const off = idx * NWL;
        for (let i = 0; i < NWL; i++) {
            const iv = buf[off + i];
            out[i] = iv === NAN_I16 ? NaN : Math.pow(10, iv / SCALE + logPeak);
        }
        specCache.set(cacheKey, out);
        return out;
    }

    const GALS = raw.gal.meta.map((m, i) => ({
        idx: i, name: m[0], code: m[1], cls: m[2], uv0: m[3], vj0: m[4]
    }));
    const AGNS = raw.agn.meta.map((m, i) => ({
        idx: i, name: m[0], code: m[1], cls: m[2], uv0: m[3], vj0: m[4]
    }));

    const getGalFlux = idx => getDecoded(galI16, idx, 'g' + idx, galPeaks[idx] || 0);
    const getAgnFlux = idx => getDecoded(agnI16, idx, 'a' + idx, agnPeaks[idx] || 0);

    function fmtNum(v) { return Number.isInteger(+v) ? String(+v) : String(+v); }

    function getSkirtorKey(t, p, q, oa, inc) {
        return `${fmtNum(t)}_${fmtNum(p)}_${fmtNum(q)}_${fmtNum(oa)}_20_${fmtNum(inc)}`;
    }

    function hasSkirtor(t, p, q, oa, inc) {
        return Object.prototype.hasOwnProperty.call(raw.sk.keys, getSkirtorKey(t, p, q, oa, inc));
    }

    function getSkirtorFlux(t, p, q, oa, inc) {
        const key = getSkirtorKey(t, p, q, oa, inc);
        const idx = raw.sk.keys[key];
        if (idx == null) return null;
        return getDecoded(skI16, idx, 's' + idx, skPeaks[idx] || 0);
    }

    function getSkirtorDecomp(inc) {
        const ii = raw.sk.incs.indexOf(+inc);
        if (ii < 0) return null;
        const totIdx = raw.sk.keys[getSkirtorKey(7, 0.5, 0, 40, inc)];
        const lp = totIdx != null ? (skPeaks[totIdx] || 0) : 0;
        return {
            direct: getDecoded(decompI16, ii * 3, 'd' + ii + '_0', lp),
            scattered: getDecoded(decompI16, ii * 3 + 1, 'd' + ii + '_1', lp),
            dust: getDecoded(decompI16, ii * 3 + 2, 'd' + ii + '_2', lp),
        };
    }

    // Filters (precompute pivot wavelength & photon-counting AB denominator)
    const FILTERS = {};
    const FILTER_COLORS = {
        U: '#818cf8', V: '#34d399', J: '#f59e0b',
        u: '#a78bfa', g: '#38bdf8', r: '#fb7185',
        '3.6': '#fb923c', '4.5': '#f472b6', '5.8': '#c084fc', '8.0': '#fb7185'
    };
    for (const [k, f] of Object.entries(raw.filters)) {
        const w = Float64Array.from(f.w);
        const t = Float64Array.from(f.t);
        let numP = 0, denP = 0, denNu = 0;
        for (let i = 0; i < w.length - 1; i++) {
            const dl = w[i + 1] - w[i];
            numP += 0.5 * (w[i] * t[i] + w[i + 1] * t[i + 1]) * dl;
            denP += 0.5 * (t[i] + t[i + 1]) * dl;
            denNu += 0.5 * ((C_A_S / w[i]) * t[i] + (C_A_S / w[i + 1]) * t[i + 1]) * dl;
        }
        FILTERS[k] = { key: k, w, t, lamEff: numP / (denP || 1), denNu, color: FILTER_COLORS[k] || '#94a3b8' };
    }

    // Shared mutable application state
    const defaultGalIdx = Math.max(0, GALS.findIndex(g => g.code === 'NGC_0584'));
    const defaultAgnIdx = Math.max(0, AGNS.findIndex(a => a.code === '3C273'));
    const state = {
        activeTab: 'home',
        galIdx: defaultGalIdx,
        agnSrc: 'skirtor', // 'skirtor' | 'brown'
        agnIdx: defaultAgnIdx,
        sk: { t: 7, p: 0.5, q: 0, oa: 40, inc: 0 },
        alpha: 0.30,
        z: 0.00,
        norm: 'full', // 'full' | 'cigale' | 'opt' | 'mir'
        unit: 'lfl',  // 'lfl' | 'fl' | 'fnu'
        frame: 'rest', // 'rest' | 'obs'
        overlay: null, // { name, wl, fl }
        atlasCompare: [], // [{ lib: 'gal'|'agn', idx }]
    };

    const NORM_WINDOWS = {
        full: null,
        cigale: [2000, null],    // 0.2 um to reddest overlap edge (~33-35 um for Brown+14)
        opt: [1000, 10000],      // 0.1 - 1.0 um
        mir: [30000, 300000],    // 3.0 - 30 um
    };

    function getActiveAgnFlux() {
        if (state.agnSrc === 'brown') return getAgnFlux(state.agnIdx);
        const { t, p, q, oa, inc } = state.sk;
        return getSkirtorFlux(t, p, q, oa, inc) || getSkirtorFlux(t, 0.5, 0, oa, inc) || getSkirtorFlux(7, 0.5, 0, 40, inc);
    }

    function getActiveAgnLabel() {
        if (state.agnSrc === 'brown') return AGNS[state.agnIdx]?.name || 'AGN';
        const { t, oa, inc } = state.sk;
        return `SKIRTOR i=${inc}° τ=${t} oa=${oa}°`;
    }

    function interpFlux(flux, lam) {
        if (lam < WL[0] || lam > WL[NWL - 1]) return NaN;
        let lo = 0, hi = NWL - 1;
        while (lo + 1 < hi) {
            const mid = (lo + hi) >> 1;
            if (WL[mid] <= lam) lo = mid; else hi = mid;
        }
        const f0 = flux[lo], f1 = flux[hi];
        if (!num(f0) || !num(f1)) return NaN;
        const t = (lam - WL[lo]) / (WL[hi] - WL[lo]);
        return f0 + t * (f1 - f0);
    }

    // Exact GLASS composite synthesis: S = int(F_gal dλ) / int(F_agn dλ), F_comp = F_gal + alpha * S * F_agn
    function createComposite(galF, agnF, alpha, normKey = 'full') {
        const win = NORM_WINDOWS[normKey] || null;
        let iGal = 0, iAgn = 0, lamLo = Infinity, lamHi = -Infinity;
        for (let i = 0; i < NWL - 1; i++) {
            const l0 = WL[i], l1 = WL[i + 1];
            const g0 = galF[i], g1 = galF[i + 1];
            const a0 = agnF[i], a1 = agnF[i + 1];
            if (!num(g0) || !num(g1) || !num(a0) || !num(a1)) continue;
            let lo = l0, hi = l1;
            if (win) {
                if (win[0] != null && hi <= win[0]) continue;
                if (win[1] != null && lo >= win[1]) continue;
                if (win[0] != null) lo = Math.max(lo, win[0]);
                if (win[1] != null) hi = Math.min(hi, win[1]);
            }
            const dl = hi - lo;
            if (dl <= 0) continue;
            if (lo < lamLo) lamLo = lo;
            if (hi > lamHi) lamHi = hi;
            const t0 = (lo - l0) / (l1 - l0), t1 = (hi - l0) / (l1 - l0);
            const gv0 = g0 + t0 * (g1 - g0), gv1 = g0 + t1 * (g1 - g0);
            const av0 = a0 + t0 * (a1 - a0), av1 = a0 + t1 * (a1 - a0);
            iGal += 0.5 * (gv0 + gv1) * dl;
            iAgn += 0.5 * (av0 + av1) * dl;
        }
        const S = iAgn > 0 ? iGal / iAgn : 0;
        const comp = new Float64Array(NWL);
        const agnScaled = new Float64Array(NWL);
        const frac = new Float64Array(NWL);
        const w = alpha * S;
        for (let i = 0; i < NWL; i++) {
            const g = galF[i], a = agnF[i];
            if (!num(g) || !num(a)) { comp[i] = NaN; agnScaled[i] = NaN; frac[i] = NaN; continue; }
            const as = w * a;
            const c = g + as;
            agnScaled[i] = as;
            comp[i] = c;
            frac[i] = c > 0 ? as / c : 0;
        }
        return { comp, agnScaled, frac, S, lamLo, lamHi };
    }

    // Photon-counting f_nu integral matching specphot.SED.calc_flux_nu
    function calcFluxNu(restFlux, filterKey, z = 0) {
        const pb = FILTERS[filterKey];
        if (!pb) return NaN;
        const zp1 = 1 + z;
        const w = pb.w, t = pb.t;
        let numInt = 0;
        for (let i = 0; i < w.length - 1; i++) {
            const f0 = interpFlux(restFlux, w[i] / zp1) / zp1;
            const f1 = interpFlux(restFlux, w[i + 1] / zp1) / zp1;
            if (!num(f0) || !num(f1)) return NaN;
            numInt += 0.5 * (f0 * w[i] * t[i] + f1 * w[i + 1] * t[i + 1]) * (w[i + 1] - w[i]);
        }
        return numInt > 0 ? numInt / pb.denNu : NaN;
    }

    function calcColours(restFlux, z = 0) {
        const fU = calcFluxNu(restFlux, 'U', 0);
        const fV = calcFluxNu(restFlux, 'V', 0);
        const fJ = calcFluxNu(restFlux, 'J', 0);
        const uv = (fU > 0 && fV > 0) ? -2.5 * Math.log10(fU / fV) : NaN;
        const vj = (fV > 0 && fJ > 0) ? -2.5 * Math.log10(fV / fJ) : NaN;

        const fu = calcFluxNu(restFlux, 'u', z);
        const fg = calcFluxNu(restFlux, 'g', z);
        const fr = calcFluxNu(restFlux, 'r', z);
        const ug = (fu > 0 && fg > 0) ? -2.5 * Math.log10(fu / fg) : NaN;
        const gr = (fg > 0 && fr > 0) ? -2.5 * Math.log10(fg / fr) : NaN;

        const f36 = calcFluxNu(restFlux, '3.6', z);
        const f45 = calcFluxNu(restFlux, '4.5', z);
        const f58 = calcFluxNu(restFlux, '5.8', z);
        const f80 = calcFluxNu(restFlux, '8.0', z);
        const xIrac = (f36 > 0 && f58 > 0) ? Math.log10(f58 / f36) : NaN;
        const yIrac = (f45 > 0 && f80 > 0) ? Math.log10(f80 / f45) : NaN;
        const iracMono = (f36 > 0 && f45 > 0 && f58 > 0 && f80 > 0)
            ? (f45 > f36 && f58 > f45 && f80 > f58)
            : false;

        return { uv, vj, ug, gr, xIrac, yIrac, iracMono };
    }

    function classifyUVJ(vj, uv) {
        if (!num(vj) || !num(uv)) return -1;
        const slope = (1.95 - 1.3) / (1.6 - 0.85);
        if (uv > 1.3 && vj < 1.6 && uv > 1.3 + slope * (vj - 0.85)) return 0; // Quiescent
        return vj <= 1.2 ? 1 : 2; // 1=Star-forming, 2=Dusty
    }
    const UVJ_LABELS = { 0: 'Quiescent', 1: 'Star-forming', 2: 'Dusty', '-1': '–' };
    const UVJ_COLORS = { 0: '#fb7185', 1: '#38bdf8', 2: '#f59e0b', '-1': '#64748b' };

    // Lacy et al. (2004, 2007) IRAC wedge (x = log10(f5.8/f36), y = log10(f8.0/f4.5))
    function inLacy(x, y) {
        if (!num(x) || !num(y)) return false;
        return x > -0.1 && y > -0.2 && y < 0.8 * x + 0.5;
    }

    // Donley et al. (2012) stricter IRAC power-law wedge (2D colour polygon)
    function inDonley(x, y) {
        if (!num(x) || !num(y)) return false;
        return x >= 0.08 && y >= 0.15 && y >= 1.21 * x - 0.27 && y <= 1.21 * x + 0.27;
    }

    // Full Donley et al. (2012) Eq. 2 including monotonic power-law flux criterion
    function inDonleyStrict(c) {
        return !!(c && c.iracMono && inDonley(c.xIrac, c.yIrac));
    }

    // 9.7 um silicate feature strength S_9.7 = ln(F_9.7 / F_cont) (continuum linear in log-log between 7.0 & 14.0 um)
    function silicateStrength(flux) {
        const f7 = interpFlux(flux, 70000);
        const f14 = interpFlux(flux, 140000);
        const f97 = interpFlux(flux, 97000);
        if (!(f7 > 0 && f14 > 0 && f97 > 0)) return NaN;
        const t = (Math.log(9.7) - Math.log(7.0)) / (Math.log(14.0) - Math.log(7.0));
        const fCont = Math.exp(Math.log(f7) * (1 - t) + Math.log(f14) * t);
        return Math.log(f97 / fCont);
    }

    function convertUnit(lamA, fLam, unit) {
        if (!num(fLam) || fLam <= 0) return NaN;
        if (unit === 'lfl') return lamA * fLam;
        if (unit === 'fnu') return (lamA * lamA * fLam) / C_A_S;
        return fLam;
    }

    function buildPythonSnippet() {
        const gal = GALS[state.galIdx];
        const win = NORM_WINDOWS[state.norm];
        const pyEdge = v => (v == null ? 'None' : String(v));
        const normStr = !win ? '' : `, norm_range=(${pyEdge(win[0])}, ${pyEdge(win[1])})`;
        let agnLine = '';
        if (state.agnSrc === 'brown') {
            const agn = AGNS[state.agnIdx];
            agnLine = `agn_dfs, agn_names = data_io.read_agnsedatlas_templates(config.AGNSEDATLAS_DIR)\nagn_df = agn_dfs[agn_names.index('${agn.code}')]`;
        } else {
            const { t, p, q, oa, inc } = state.sk;
            agnLine = `agn_df = data_io.read_skirtor_model(\n    config.SKIRTOR_DIR, optical_depth=${t}, p=${p}, q=${q},\n    opening_angle=${oa}, radius_ratio=20, inclination=${inc}\n)`;
        }
        return [
            `from glass import config, data_io, photometry, create_composite_sed, redshift_sed`,
            ``,
            agnLine,
            `gal_dfs, gal_names = data_io.read_brown_galaxy_templates(config.GALSEDATLAS_DIR)`,
            `gal_df = gal_dfs[gal_names.index('${gal.code}')]`,
            ``,
            `comp = create_composite_sed(agn_df, gal_df, alpha=${state.alpha.toFixed(2)}${normStr})`,
            `obs = redshift_sed(comp, z=${state.z.toFixed(2)})`,
            `pb = photometry.load_passbands(config.FILTER_PATHS)`,
            `uv, vj = photometry.calculate_UVJ_colours(comp, pb['U'], pb['V'], pb['J'])`,
            `x_irac, y_irac = photometry.calculate_irac_colours(comp, pb['3.6'], pb['4.5'], pb['5.8'], pb['8.0'], redshift=${state.z.toFixed(2)})`,
        ].join('\n');
    }

    // ---- Canvas2D & UI helpers ----
    let exportDpr = 0;
    const SUP_MAP = { '-': '−', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
    const toSup = s => String(s).replace(/[-0-9]/g, c => SUP_MAP[c] || c);
    const fmtPow10 = n => n === 0 ? '1' : `10${toSup(n)}`;
    const fmtUm = um => {
        if (um >= 10) return String(Math.round(um));
        if (um >= 1) return um.toFixed(1).replace(/\.0$/, '');
        return um.toFixed(2).replace(/0$/, '');
    };
    const isDark = () => shell.getAttribute('data-plot-theme') !== 'light';
    const cssVar = name => getComputedStyle(shell).getPropertyValue(name).trim();

    function haloText(g, txt, x, y, fill, strokeW = 3.2) {
        g.save();
        g.lineJoin = 'round';
        g.lineWidth = strokeW;
        g.strokeStyle = isDark() ? 'rgba(4, 7, 16, 0.9)' : 'rgba(255, 255, 255, 0.94)';
        g.strokeText(txt, x, y);
        g.fillStyle = fill;
        g.fillText(txt, x, y);
        g.restore();
    }

    function setup(cv) {
        const d = exportDpr || window.devicePixelRatio || 1;
        const w = Math.max(100, cv.clientWidth || 300);
        const h = +(cv.dataset.h || (cv.dataset.h = cv.height));
        const pw = Math.round(w * d), ph = Math.round(h * d);
        if (cv.width !== pw) cv.width = pw;
        if (cv.height !== ph) cv.height = ph;
        if (cv.style.height !== h + 'px') cv.style.height = h + 'px';
        const g = cv.getContext('2d');
        g.setTransform(d, 0, 0, d, 0, 0);
        g.clearRect(0, 0, w, h);
        g.font = '11px Inter, system-ui, sans-serif';
        return [g, w, h];
    }

    function scaler(d0, d1, r0, r1, isLog) {
        if (isLog) {
            const l0 = Math.log10(d0), l1 = Math.log10(d1), span = (l1 - l0) || 1;
            const fn = v => r0 + ((Math.log10(v) - l0) / span) * (r1 - r0);
            fn.inv = p => Math.pow(10, l0 + ((p - r0) / (r1 - r0 || 1)) * span);
            return fn;
        }
        const span = (d1 - d0) || 1;
        const fn = v => r0 + ((v - d0) / span) * (r1 - r0);
        fn.inv = p => d0 + ((p - r0) / (r1 - r0 || 1)) * span;
        return fn;
    }

    function linTicks(lo, hi, n = 5) {
        const span = hi - lo;
        if (span <= 0) return [lo];
        const rawStep = span / n;
        const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
        const r = rawStep / mag;
        const step = (r <= 1.5 ? 1 : r <= 3.5 ? 2 : r <= 7.5 ? 5 : 10) * mag;
        const out = [];
        for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(+v.toPrecision(6));
        return out;
    }

    function atCanvas(cv, e) {
        const b = cv.getBoundingClientRect();
        return [e.clientX - b.left, e.clientY - b.top];
    }

    function showTip(e, title, rows) {
        const el = $('glTip'); if (!el) return;
        el.innerHTML = `<div class="gl-tip-title">${title}</div>` +
            rows.map(([k, v]) => `<div class="gl-tip-row"><span>${k}</span><b>${v}</b></div>`).join('');
        el.style.display = 'block';
        el.style.left = Math.min(window.innerWidth - 260, e.clientX + 14) + 'px';
        el.style.top = Math.min(window.innerHeight - 160, e.clientY + 14) + 'px';
    }
    function hideTip() { const el = $('glTip'); if (el) el.style.display = 'none'; }

    // Cooperative normalized wheel zoom (same UX as GC Lab)
    let activeWheelEl = null, hintEl = null, hintTimer = null, lastHintTs = 0;
    function clearWheel() { if (activeWheelEl) { activeWheelEl.classList.remove('gl-zoom-active'); activeWheelEl = null; } }
    document.addEventListener('pointerdown', e => { if (activeWheelEl && !activeWheelEl.contains(e.target)) clearWheel(); }, true);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') clearWheel(); });

    function attachWheelZoom(el, onZoom, opts) {
        if (!el) return;
        const speed = (opts && opts.speed) || 0.00155;
        const allow = (opts && opts.allow) || null;
        el.addEventListener('pointerdown', () => {
            if (activeWheelEl !== el) { clearWheel(); activeWheelEl = el; el.classList.add('gl-zoom-active'); }
        }, true);
        el.addEventListener('pointerleave', () => { if (activeWheelEl === el) clearWheel(); });
        el.addEventListener('wheel', e => {
            if (allow && !allow(e)) return;
            if (activeWheelEl !== el && !e.ctrlKey && !e.metaKey) {
                const now = performance.now();
                if (Math.abs(e.deltaY) >= 4 && now - lastHintTs > 2400) {
                    lastHintTs = now;
                    if (!hintEl) {
                        hintEl = document.createElement('div');
                        hintEl.className = 'gl-zoom-hint';
                        hintEl.textContent = 'Click plot or hold Ctrl + scroll to zoom';
                        document.body.appendChild(hintEl);
                    }
                    hintEl.style.left = Math.min(window.innerWidth - 250, Math.max(12, e.clientX - 105)) + 'px';
                    hintEl.style.top = Math.min(window.innerHeight - 40, Math.max(12, e.clientY + 18)) + 'px';
                    hintEl.classList.add('is-visible');
                    clearTimeout(hintTimer);
                    hintTimer = setTimeout(() => hintEl && hintEl.classList.remove('is-visible'), 1300);
                }
                return;
            }
            e.preventDefault();
            let dy = e.deltaY;
            if (e.deltaMode === 1) dy *= 32; else if (e.deltaMode === 2) dy *= 400;
            if (e.ctrlKey) dy *= 2.0;
            dy = clamp(dy, -240, 240);
            if (Math.abs(dy) < 0.01) return;
            onZoom(Math.exp(dy * speed), e);
        }, { passive: false });
    }

    function openExportMenu(btn, canvasId, baseName, redraw, title) {
        document.querySelectorAll('.gl-export-menu').forEach(m => m.remove());
        const menu = document.createElement('div');
        menu.className = 'gl-export-menu';
        const b = btn.getBoundingClientRect();
        menu.style.left = Math.min(window.innerWidth - 190, b.left) + 'px';
        menu.style.top = (b.bottom + 6) + 'px';
        const doExp = (dpr, light, suffix) => {
            const cv = $(canvasId); if (!cv) return;
            exportDpr = dpr;
            if (light) shell.setAttribute('data-plot-theme', 'light');
            redraw();
            const out = document.createElement('canvas');
            const pad = Math.round(28 * dpr);
            out.width = cv.width; out.height = cv.height + pad;
            const og = out.getContext('2d');
            og.fillStyle = light ? '#ffffff' : '#090d18';
            og.fillRect(0, 0, out.width, out.height);
            og.fillStyle = light ? '#0f172a' : '#f8fafc';
            og.font = `600 ${Math.round(13 * dpr)}px Inter, sans-serif`;
            og.fillText(title || baseName, Math.round(12 * dpr), Math.round(19 * dpr));
            og.drawImage(cv, 0, pad);
            exportDpr = 0;
            if (light) shell.removeAttribute('data-plot-theme');
            redraw();
            const a = document.createElement('a');
            a.download = `${baseName}${suffix}.png`;
            a.href = out.toDataURL('image/png');
            a.click();
            menu.remove();
        };
        [['1× PNG (Dark)', () => doExp(1, false, '')],
         ['3× Hi-Res (Dark)', () => doExp(3, false, '_3x')],
         ['3× Publication (White)', () => doExp(3, true, '_pub')]].forEach(([lbl, fn]) => {
            const bt = document.createElement('button');
            bt.textContent = lbl; bt.onclick = fn; menu.appendChild(bt);
        });
        document.body.appendChild(menu);
        setTimeout(() => document.addEventListener('click', () => menu.remove(), { once: true }), 0);
    }

    function parseCsvOverlay(file, cb) {
        const reader = new FileReader();
        reader.onload = () => {
            const lines = String(reader.result).split(/\r?\n/);
            const wl = [], fl = [];
            for (const line of lines) {
                const s = line.trim();
                if (!s || s.startsWith('#')) continue;
                const p = s.split(/[\s,;]+/);
                const x = parseFloat(p[0]), y = parseFloat(p[1]);
                if (isFinite(x) && isFinite(y) && x > 0 && y > 0) { wl.push(x); fl.push(y); }
            }
            if (!wl.length) return;
            // Heuristic: if max wavelength < 5000, assume microns and convert to Angstroms
            const maxX = Math.max(...wl);
            const scale = maxX < 5000 ? 1e4 : 1;
            const outWl = wl.map(x => x * scale);
            cb({ name: file.name, wl: outWl, fl });
        };
        reader.readAsText(file);
    }

    window.GL = {
        ready: true, shell, raw, WL, NWL, C_A_S,
        GALS, AGNS, FILTERS, FILTER_COLORS, NORM_WINDOWS, state,
        UVJ_LABELS, UVJ_COLORS,
        $, num, clamp, fmt,
        getGalFlux, getAgnFlux, getSkirtorFlux, hasSkirtor, getSkirtorDecomp,
        getActiveAgnFlux, getActiveAgnLabel, interpFlux,
        createComposite, calcFluxNu, calcColours,
        classifyUVJ, inLacy, inDonley, inDonleyStrict, silicateStrength, convertUnit,
        buildPythonSnippet,
        isDark, cssVar, toSup, fmtPow10, fmtUm, haloText, setup, scaler, linTicks, atCanvas,
        showTip, hideTip, attachWheelZoom, openExportMenu, parseCsvOverlay,
        drawAll() {}, switchTab() {}, syncControls() {},
    };
})();
