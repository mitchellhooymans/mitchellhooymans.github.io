r"""Export compact, high-precision GLASS spectral datasets for the browser GLASS Lab.

Reads directly from m:\GitHub\GLASS\src\glass\data\ (using GLASS's exact unit
conventions from data_io.py) and writes science/glass-data.js (~480 KB, taint-free).

Includes:
  - All 129 Brown et al. (2014) GALSEDATLAS rest-frame galaxy templates
  - All 113 Brown et al. (2019) AGNSEDATLAS rest-frame AGN/Seyfert templates
  - SKIRTOR (Stalevski et al. 2012, 2016) 310-model slice:
      * Full (tau x oa x inc) cube: tau in [3,5,7,9,11], oa in [20,30,40,50,60],
        inc in [0..90 step 10] at p=0.5, q=0, R=20  (250 models)
      * (p, q) variation around tau=7, oa=40, R=20 across all 10 inclinations (60 models)
      * 3-component decomposition (direct, scattered, dust) at tau=7, p=0.5, q=0, oa=40, R=20
  - All 10 SVO/GLASS filter transmission curves (U, V, J, u, g, r, IRAC 3.6/4.5/5.8/8.0)

Encoding:
  Spectra are resampled onto a shared 296-point wavelength grid (in Angstroms,
  900 A to 5e6 A = 0.09 to 500 um, denser in optical/NIR and around the 9.7 um
  silicate feature). Each spectrum is normalized to its peak F_lambda = 1 and
  stored as base64 Int16Array of round(log10(F_lambda) * 1000) (~0.0025 mag
  precision, 15 decades range; -32768 = missing/outside template coverage).
"""
import base64
import json
import math
import os
import re
import struct
from pathlib import Path

GLASS_DATA = Path(r"m:\GitHub\GLASS\src\glass\data")
OUT_JS = Path(r"m:\GitHub\mitchellhooymans.github.io\science\glass-data.js")

C_A_S = 2.99792458e18  # speed of light in Angstrom/s
NAN_I16 = -32768
SCALE_I16 = 1000.0


def build_wavelength_grid():
    """Build 326-point log-spaced Angstrom grid (100 A to 5e6 A) matching GLASS's full overlap."""
    def logspace(a, b, n, include_end=False):
        la, lb = math.log10(a), math.log10(b)
        denom = (n - 1) if include_end else n
        return [10.0 ** (la + (lb - la) * i / denom) for i in range(n)]

    pts = []
    pts += logspace(100, 900, 28)        # EUV (matches GALSEDATLAS 100 A start & SKIRTOR disk peak!)
    pts += logspace(900, 3000, 34)       # FUV/NUV
    pts += logspace(3000, 12000, 74)     # optical + J (Balmer/4000A breaks)
    pts += logspace(12000, 30000, 32)    # NIR
    pts += logspace(30000, 70000, 38)    # IRAC 3.6-5.8 + 6.2 PAH
    pts += logspace(70000, 150000, 56)   # 7.7/8.6/11.3 PAH + 9.7 um silicate + IRAC 8.0
    pts += logspace(150000, 500000, 32)  # mid-IR
    pts += logspace(500000, 5000000, 32, include_end=True)  # far-IR
    return [round(x, 2) for x in pts]


def read_two_col(path, col_x, col_y, skiprows=0, x_scale=1.0, y_from_lamflam_wm2=False):
    xs, ys = [], []
    with open(path, "r", encoding="utf-8", errors="ignore") as f:
        for idx, line in enumerate(f):
            if idx < skiprows:
                continue
            s = line.strip()
            if not s or s.startswith("#"):
                continue
            parts = s.split()
            if len(parts) <= max(col_x, col_y):
                continue
            try:
                x = float(parts[col_x]) * x_scale
                y = float(parts[col_y])
            except ValueError:
                continue
            if y_from_lamflam_wm2:
                y = (y * 1e7) / x if x > 0 else 0.0
            if math.isfinite(x) and math.isfinite(y) and x > 0:
                xs.append(x)
                ys.append(y)
    return xs, ys


def read_skirtor_all(path):
    """Return wl_A, total, direct, scattered, dust in erg/s/cm^2/A."""
    wl, tot, dir_, scat, dust = [], [], [], [], []
    with open(path, "r", encoding="utf-8", errors="ignore") as f:
        for idx, line in enumerate(f):
            if idx < 5:
                continue
            s = line.strip()
            if not s or s.startswith("#"):
                continue
            parts = s.split()
            if len(parts) < 5:
                continue
            x = float(parts[0]) * 1e4  # micron -> A
            fac = 1e3 / x  # 1 W/m^2 = 1e3 erg/s/cm^2; lambda*F_lambda -> F_lambda per Angstrom
            wl.append(x)
            tot.append(float(parts[1]) * fac)
            dir_.append(float(parts[2]) * fac)
            scat.append(float(parts[3]) * fac)
            dust.append(float(parts[4]) * fac)
    return wl, tot, dir_, scat, dust


def interp_log(grid, xs, ys):
    """Linearly interpolate (xs, ys) onto sorted `grid`; returns list of float|None."""
    if not xs:
        return [None] * len(grid)
    x_min, x_max = xs[0], xs[-1]
    out = []
    j = 0
    n = len(xs)
    for g in grid:
        if g < x_min or g > x_max:
            out.append(None)
            continue
        while j + 1 < n and xs[j + 1] < g:
            j += 1
        if j + 1 >= n:
            out.append(ys[-1])
        else:
            x0, x1 = xs[j], xs[j + 1]
            t = (g - x0) / (x1 - x0) if x1 > x0 else 0.0
            out.append(ys[j] + t * (ys[j + 1] - ys[j]))
    return out


def encode_spectrum(vals, norm_peak=None):
    """Encode flux values relative to peak (or given norm_peak) as Int16 log10*1000."""
    if norm_peak is None:
        pos = [v for v in vals if v is not None and v > 0]
        if not pos:
            return None, 0.0
        norm_peak = max(pos)
    log_peak = math.log10(norm_peak) if norm_peak > 0 else 0.0
    arr = []
    for v in vals:
        if v is None:
            arr.append(NAN_I16)
        elif v <= 0:
            arr.append(-20000)
        else:
            lv = math.log10(v) - log_peak
            iv = int(round(lv * SCALE_I16))
            if iv < -20000:
                iv = -20000
            elif iv > 12000:
                iv = 12000
            arr.append(iv)
    return struct.pack(f"<{len(arr)}h", *arr), log_peak


def resample_filter(path, max_pts=48):
    xs, ys = read_two_col(path, 0, 1)
    # Trim zero tails
    nz = [i for i, y in enumerate(ys) if y > 1e-4 * max(ys)]
    if not nz:
        return [], []
    i0 = max(0, nz[0] - 1)
    i1 = min(len(xs) - 1, nz[-1] + 1)
    xs, ys = xs[i0:i1 + 1], ys[i0:i1 + 1]
    ymax = max(ys) or 1.0
    ys = [y / ymax for y in ys]
    if len(xs) > max_pts:
        step = (len(xs) - 1) / (max_pts - 1)
        idxs = [int(round(k * step)) for k in range(max_pts)]
        xs = [xs[i] for i in idxs]
        ys = [ys[i] for i in idxs]
    # Precompute pivot wavelength & AB denominator integral((c/lam)*T dlam)
    return [round(x, 1) for x in xs], [round(y, 4) for y in ys]


def calc_flux_nu_on_grid(grid, vals, fx, fy):
    """Match specphot.SED.calc_flux_nu on passband grid."""
    fvals = []
    for lx in fx:
        # binary search in grid
        lo, hi = 0, len(grid) - 1
        if lx < grid[lo] or lx > grid[hi]:
            return None
        while lo + 1 < hi:
            mid = (lo + hi) // 2
            if grid[mid] <= lx:
                lo = mid
            else:
                hi = mid
        v0, v1 = vals[lo], vals[hi]
        if v0 is None or v1 is None:
            return None
        t = (lx - grid[lo]) / (grid[hi] - grid[lo])
        fvals.append(v0 + t * (v1 - v0))
    num = den = 0.0
    for i in range(len(fx) - 1):
        dl = fx[i + 1] - fx[i]
        num += 0.5 * (fvals[i] * fx[i] * fy[i] + fvals[i + 1] * fx[i + 1] * fy[i + 1]) * dl
        den += 0.5 * ((C_A_S / fx[i]) * fy[i] + (C_A_S / fx[i + 1]) * fy[i + 1]) * dl
    return num / den if (num > 0 and den > 0) else None


def main():
    wl = build_wavelength_grid()
    print(f"Wavelength grid: {len(wl)} pts ({wl[0]:.0f} - {wl[-1]:.0f} A)")

    # 1. Filters
    f_map = {
        "U": "Generic_Johnson.U.dat",
        "V": "Generic_Johnson.V.dat",
        "J": "2MASS_2MASS.J.dat",
        "u": "Paranal_OmegaCAM.u_SDSS.dat",
        "g": "Paranal_OmegaCAM.g_SDSS.dat",
        "r": "Paranal_OmegaCAM.r_SDSS.dat",
        "3.6": "Spitzer_IRAC.I1.dat",
        "4.5": "Spitzer_IRAC.I2.dat",
        "5.8": "Spitzer_IRAC.I3.dat",
        "8.0": "Spitzer_IRAC.I4.dat",
    }
    filters = {}
    for k, fn in f_map.items():
        fx, fy = resample_filter(GLASS_DATA / "Filters" / fn, max_pts=44)
        filters[k] = {"w": fx, "t": fy}
    print(f"Loaded {len(filters)} filters")

    # Helper to classify UVJ on rest-frame spectrum
    def uvj_class(vals):
        fu = calc_flux_nu_on_grid(wl, vals, filters["U"]["w"], filters["U"]["t"])
        fv = calc_flux_nu_on_grid(wl, vals, filters["V"]["w"], filters["V"]["t"])
        fj = calc_flux_nu_on_grid(wl, vals, filters["J"]["w"], filters["J"]["t"])
        if not (fu and fv and fj):
            return None, None, -1
        uv = -2.5 * math.log10(fu / fv)
        vj = -2.5 * math.log10(fv / fj)
        slope = (1.95 - 1.3) / (1.6 - 0.85)
        is_q = (uv > 1.3) and (vj < 1.6) and (uv > 1.3 + slope * (vj - 0.85))
        cls = 0 if is_q else (1 if vj <= 1.2 else 2)  # 0=Q, 1=SF, 2=Dusty
        return round(uv, 3), round(vj, 3), cls

    # 2. Brown+14 GALSEDATLAS (129 galaxies)
    gal_dir = GLASS_DATA / "Brown" / "GALSEDATLAS"
    gal_meta = []
    gal_peaks = []
    gal_bytes = bytearray()
    for fn in sorted(os.listdir(gal_dir)):
        if not fn.endswith("_spec.dat"):
            continue
        m = re.search(r"multi_multi_(.+)_multi_v1_spec\.dat$", fn)
        name = m.group(1).upper().replace("-", " ") if m else fn
        code = m.group(1).upper().replace("-", "_") if m else fn
        xs, ys = read_two_col(gal_dir / fn, 0, 1)
        vals = interp_log(wl, xs, ys)
        packed, log_pk = encode_spectrum(vals)
        if packed is None:
            continue
        uv, vj, cls = uvj_class(vals)
        gal_meta.append([name, code, cls, uv, vj])
        gal_peaks.append(round(log_pk, 5))
        gal_bytes.extend(packed)
    print(f"Encoded {len(gal_meta)} GALSEDATLAS galaxies ({len(gal_bytes)/1024:.1f} KB raw)")

    # 3. Brown+19 AGNSEDATLAS (113 empirical AGNs)
    agn_dir = GLASS_DATA / "Brown" / "AGNSEDATLAS"
    agn_meta = []
    agn_peaks = []
    agn_bytes = bytearray()
    for fn in sorted(os.listdir(agn_dir)):
        if not fn.endswith("_spec-rest.txt"):
            continue
        m = re.search(r"multi_multi_(.+)_multi_v1_spec-rest\.txt$", fn)
        name = m.group(1).upper().replace("-", " ") if m else fn
        code = m.group(1).upper().replace("-", "_") if m else fn
        xs, ys = read_two_col(agn_dir / fn, 0, 2, x_scale=1e4)
        vals = interp_log(wl, xs, ys)
        packed, log_pk = encode_spectrum(vals)
        if packed is None:
            continue
        uv, vj, cls = uvj_class(vals)
        agn_meta.append([name, code, cls, uv, vj])
        agn_peaks.append(round(log_pk, 5))
        agn_bytes.extend(packed)
    print(f"Encoded {len(agn_meta)} AGNSEDATLAS templates ({len(agn_bytes)/1024:.1f} KB raw)")

    # 4. SKIRTOR curated grid
    sk_dir = GLASS_DATA / "Skirtor"
    taus = [3, 5, 7, 9, 11]
    oas = [20, 30, 40, 50, 60]
    incs = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90]
    ps = [0, 0.5, 1, 1.5]
    qs = [0, 0.5, 1, 1.5]

    sk_keys = {}
    sk_peaks = []
    sk_bytes = bytearray()
    sk_count = 0

    def fmt_num(v):
        return str(int(v)) if float(v).is_integer() else str(v)

    def add_skirtor(t, p, q, oa, R, inc):
        nonlocal sk_count
        key = f"{fmt_num(t)}_{fmt_num(p)}_{fmt_num(q)}_{fmt_num(oa)}_{fmt_num(R)}_{fmt_num(inc)}"
        if key in sk_keys:
            return
        fn = f"t{fmt_num(t)}_p{fmt_num(p)}_q{fmt_num(q)}_oa{fmt_num(oa)}_R{fmt_num(R)}_Mcl0.97_i{fmt_num(inc)}_sed.dat"
        fp = sk_dir / fn
        if not fp.exists():
            return
        xs, tot, _, _, _ = read_skirtor_all(fp)
        vals = interp_log(wl, xs, tot)
        packed, log_pk = encode_spectrum(vals)
        if packed is None:
            return
        sk_keys[key] = sk_count
        sk_peaks.append(round(log_pk, 5))
        sk_bytes.extend(packed)
        sk_count += 1

    # Full (tau x oa x inc) cube at p=0.5, q=0, R=20
    for t in taus:
        for oa in oas:
            for inc in incs:
                add_skirtor(t, 0.5, 0, oa, 20, inc)
    # p & q variations at tau=7, oa=40, R=20
    for p in ps:
        for inc in incs:
            add_skirtor(7, p, 0, 40, 20, inc)
    for q in qs:
        for inc in incs:
            add_skirtor(7, 0.5, q, 40, 20, inc)

    # 3-component decomposition for default tau=7, p=0.5, q=0, oa=40, R=20 across all 10 inclinations
    decomp_bytes = bytearray()
    for inc in incs:
        fp = sk_dir / f"t7_p0.5_q0_oa40_R20_Mcl0.97_i{inc}_sed.dat"
        xs, tot, dir_, scat, dust = read_skirtor_all(fp)
        v_tot = interp_log(wl, xs, tot)
        peak = max(v for v in v_tot if v is not None and v > 0)
        for comp in (dir_, scat, dust):
            vc = interp_log(wl, xs, comp)
            packed, _ = encode_spectrum(vc, norm_peak=peak)
            decomp_bytes.extend(packed)

    print(f"Encoded {sk_count} SKIRTOR models ({len(sk_bytes)/1024:.1f} KB raw) + 10x3 decomp ({len(decomp_bytes)/1024:.1f} KB)")

    payload = {
        "wl": wl,
        "scale": int(SCALE_I16),
        "nan": NAN_I16,
        "filters": filters,
        "gal": {"meta": gal_meta, "logPeaks": gal_peaks, "b64": base64.b64encode(gal_bytes).decode("ascii")},
        "agn": {"meta": agn_meta, "logPeaks": agn_peaks, "b64": base64.b64encode(agn_bytes).decode("ascii")},
        "sk": {
            "taus": taus, "oas": oas, "incs": incs, "ps": ps, "qs": qs, "R": 20,
            "keys": sk_keys,
            "logPeaks": sk_peaks,
            "b64": base64.b64encode(sk_bytes).decode("ascii"),
            "decompB64": base64.b64encode(decomp_bytes).decode("ascii"),
        },
    }

    js = (
        "/* Auto-generated GLASS spectral bundle (GALSEDATLAS Brown+14, AGNSEDATLAS Brown+19, "
        "SKIRTOR Stalevski+12/16, SVO Filters). Run scripts/build_glass_data.py to regenerate. */\n"
        "window.GLASS_DATA = " + json.dumps(payload, separators=(",", ":")) + ";\n"
    )
    OUT_JS.write_text(js, encoding="utf-8")
    print(f"Wrote {OUT_JS} ({OUT_JS.stat().st_size / 1024:.1f} KB total)")


if __name__ == "__main__":
    main()
