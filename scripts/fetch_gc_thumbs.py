"""
Fetch exact J2000 (RA, Dec) via CDS Sesame and compact public-domain DSS2 Color
thumbnail cutouts (300x200 JPEG) via CDS HiPS2FITS for all 172 Milky Way
globular clusters in science/gc-explorer-data.js.

Outputs:
  - science/gc-coords-data.js        (window.GC_COORDS index)
  - science/images/gc_thumbs/*.jpg   (local indexed thumbnails)
"""

import concurrent.futures
import json
import math
import os
import re
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_JS = os.path.join(ROOT, 'science', 'gc-explorer-data.js')
COORDS_JS = os.path.join(ROOT, 'science', 'gc-coords-data.js')
THUMB_DIR = os.path.join(ROOT, 'science', 'images', 'gc_thumbs')

ALIASES = {
    'Crater': ['Crater cluster', 'PSO J174.0675-10.8774', 'Laevens 1'],
    'Eridanus': ['Eridanus cluster', 'Cl Eridanus'],
    'Pyxis': ['Pyxis cluster', 'Cl Pyxis'],
    'Mer_5': ['Mercer 5', 'GLIMPSE-C01'],
    'E_3': ['E 3', 'ESO 37-1'],
    'Sagittarius_II': ['Sagittarius II', 'Laevens 5'],
    'VVV-CL001': ['VVV CL001'],
    'VVV-CL002': ['VVV CL002'],
    'VVV-CL160': ['VVV CL160'],
    '2MASS-GC01': ['2MASS-GC01', '2MASS GC01'],
    '2MASS-GC02': ['2MASS-GC02', '2MASS GC02'],
    'BH_140': ['vdBH 140', 'Cl VdB-Hagen 140', 'C 1250-669'],
    'BH_261': ['vdBH 261', 'AL 3', 'Cl VdB-Hagen 261'],
    'HP_1': ['Cl Haute-Provence 1', 'BH 229', 'ESO 454-2'],
    'FSR_1716': ['FSR 1716', 'VVV-GC002', 'Minni 22'],
    'FSR_1735': ['FSR 1735', '2MASS-GC03'],
    'FSR_1758': ['FSR 1758', '[FSR2007] 1758'],
    'RLGC_1': ['Ryu 059', 'RLGC 1'],
    'RLGC_2': ['Ryu 879', 'RLGC 2'],
    'Garro_1': ['Garro 1', '[GMM2020] Garro 01'],
    'Gran_1': ['Gran 1', '[GZC2019] 1'],
    'Gran_2': ['Gran 2'],
    'Gran_3': ['Gran 3'],
    'Gran_4': ['Gran 4'],
    'Gran_5': ['Gran 5'],
}


def sesame_candidates(name):
    cands = []
    if name in ALIASES:
        cands.extend(ALIASES[name])
    if name.startswith('Ter_'):
        cands.append('Terzan ' + name[4:])
    elif name.startswith('Djor_'):
        cands.append('Djorg ' + name[5:])
    elif name.startswith('Rup_'):
        cands.append('Ruprecht ' + name[4:])
    elif name.startswith('Ton_'):
        cands.append('Tonantzintla ' + name[4:])
        cands.append('Ton ' + name[4:])
    elif name.startswith('BH_'):
        cands.append('BH ' + name[3:])
        cands.append('ESO ' + name[3:])
    base = name.replace('_', ' ')
    if base not in cands:
        cands.append(base)
    return cands


def resolve_sesame(name):
    for q in sesame_candidates(name):
        url = 'https://cds.unistra.fr/cgi-bin/nph-sesame/-oI/A?' + urllib.parse.quote(q)
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'GC-Lab-Fetcher/1.0'})
            with urllib.request.urlopen(req, timeout=15) as resp:
                txt = resp.read().decode('utf-8', errors='replace')
            m = re.search(r'^%J\s+([0-9.+-]+)\s+([0-9.+-]+)', txt, re.M)
            if m:
                return float(m.group(1)), float(m.group(2))
        except Exception:
            continue
    return None, None


def compute_fov(row):
    x, y, z, rh = row.get('X'), row.get('Y'), row.get('Z'), row.get('rh_m')
    if all(isinstance(v, (int, float)) and math.isfinite(v) for v in (x, y, z, rh)) and rh > 0:
        d = math.hypot(-x + 8.18, y, z)
        if d > 0.05:
            theta_h = (rh / (d * 1000.0)) * (180.0 / math.pi)
            return round(max(0.08, min(0.85, theta_h * 7.5)), 4)
    return 0.18


def safe_filename(name):
    return re.sub(r'[^A-Za-z0-9_.-]+', '_', name) + '.jpg'


def process_one(row, existing):
    name = row['Cluster']
    fov = compute_fov(row)
    entry = existing.get(name, {})
    ra, dec = entry.get('ra'), entry.get('dec')
    if ra is None or dec is None:
        ra, dec = resolve_sesame(name)
    if ra is None or dec is None:
        return name, None, 'unresolved'

    fname = safe_filename(name)
    out_path = os.path.join(THUMB_DIR, fname)
    thumb_ok = os.path.isfile(out_path) and os.path.getsize(out_path) > 1500
    status = 'cached'

    if not thumb_ok:
        url = (
            'https://alasky.cds.unistra.fr/hips-image-services/hips2fits'
            f'?hips=CDS%2FP%2FDSS2%2Fcolor&ra={ra:.6f}&dec={dec:.6f}'
            f'&fov={fov:.4f}&width=300&height=200&projection=TAN&format=jpg'
        )
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'GC-Lab-Fetcher/1.0'})
            with urllib.request.urlopen(req, timeout=25) as resp:
                data = resp.read()
            if data[:2] == b'\xff\xd8' and len(data) > 1200:
                with open(out_path, 'wb') as f:
                    f.write(data)
                thumb_ok = True
                status = 'downloaded'
            else:
                status = 'bad-img'
        except Exception as e:
            status = f'err:{type(e).__name__}'

    return name, {
        'ra': round(ra, 6),
        'dec': round(dec, 6),
        'fov': fov,
        'thumb': fname if thumb_ok else None
    }, status


def main():
    os.makedirs(THUMB_DIR, exist_ok=True)
    raw_js = open(DATA_JS, encoding='utf-8').read()
    m = re.search(r'window\.GC_EXPLORER_DATA\s*=\s*(\[[\s\S]*\])\s*;?', raw_js)
    if not m:
        raise SystemExit('Could not parse GC_EXPLORER_DATA')
    rows = json.loads(m.group(1))

    existing = {}
    if os.path.isfile(COORDS_JS):
        ej = open(COORDS_JS, encoding='utf-8').read()
        em = re.search(r'window\.GC_COORDS\s*=\s*(\{[\s\S]*\})\s*;?', ej)
        if em:
            existing = json.loads(em.group(1))

    out = {}
    counts = {}
    unresolved = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        futs = [ex.submit(process_one, r, existing) for r in rows]
        for i, fut in enumerate(concurrent.futures.as_completed(futs), 1):
            name, info, status = fut.result()
            counts[status] = counts.get(status, 0) + 1
            if info:
                out[name] = info
            else:
                unresolved.append(name)
            if i % 25 == 0 or i == len(rows):
                print(f'[{i}/{len(rows)}] {counts}', flush=True)

    sorted_out = {k: out[k] for k in sorted(out.keys())}
    header = '/* Exact J2000 (RA, Dec) via CDS Sesame & local DSS2 thumbnail index */\nwindow.GC_COORDS = '
    with open(COORDS_JS, 'w', encoding='utf-8', newline='\n') as f:
        f.write(header + json.dumps(sorted_out, separators=(',', ':')) + ';\n')

    total_bytes = sum(
        os.path.getsize(os.path.join(THUMB_DIR, fn))
        for fn in os.listdir(THUMB_DIR) if fn.endswith('.jpg')
    )
    print(f'Saved {len(sorted_out)}/{len(rows)} coords -> {COORDS_JS}')
    print(f'Total thumbnails size: {total_bytes / (1024 * 1024):.2f} MB')
    if unresolved:
        print('Unresolved:', ', '.join(sorted(unresolved)))


if __name__ == '__main__':
    main()
