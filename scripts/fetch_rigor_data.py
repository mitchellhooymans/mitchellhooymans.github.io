"""
Fetch:
  1. Massari et al. (2019, A&A 630, L4) Table A.1 progenitor memberships from CDS VizieR
     -> science/gc-massari19-data.js
  2. Exact J2000 (RA, Dec) for any missing clusters (Garro_1, Gran_1..5) from Baumgardt's
     public GC parameter table, and download their DSS2 Color thumbnails via CDS HiPS2FITS.
"""

import json
import math
import os
import re
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_JS = os.path.join(ROOT, 'science', 'gc-explorer-data.js')
COORDS_JS = os.path.join(ROOT, 'science', 'gc-coords-data.js')
MASSARI_JS = os.path.join(ROOT, 'science', 'gc-massari19-data.js')
THUMB_DIR = os.path.join(ROOT, 'science', 'images', 'gc_thumbs')


def norm(s):
    return re.sub(r'[\s_\-]+', '', str(s or '')).lower()


def fetch_text(url, timeout=25):
    req = urllib.request.Request(url, headers={'User-Agent': 'GC-Lab-Fetcher/1.0'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode('utf-8', errors='replace')


def fetch_massari19(rows):
    # CDS VizieR ASU-TSV for J/A+A/630/L4/tablea1
    url = 'https://vizier.cds.unistra.fr/viz-bin/asu-tsv?-source=J/A%2BA/630/L4/tablea1&-out.max=500&-out=Name,Assoc'
    txt = fetch_text(url)
    by_norm = {norm(r['Cluster']): r['Cluster'] for r in rows}
    # Handle common Massari+19 naming variants
    alias_norm = {
        'ngc104': 'NGC_104', 'terzan1': 'Ter_1', 'terzan2': 'Ter_2', 'terzan3': 'Ter_3',
        'terzan4': 'Ter_4', 'terzan5': 'Ter_5', 'terzan6': 'Ter_6', 'terzan7': 'Ter_7',
        'terzan8': 'Ter_8', 'terzan9': 'Ter_9', 'terzan10': 'Ter_10', 'terzan12': 'Ter_12',
        'djorg1': 'Djor_1', 'djorg2': 'Djor_2', 'ruprecht106': 'Rup_106', 'ton2': 'Ton_2',
        'tonantzintla2': 'Ton_2', 'vdbh140': 'BH_140', 'vdbh261': 'BH_261', 'al3': 'BH_261',
        'vdbh176': 'BH_176', 'eso280': 'ESO_280-SC06', 'eso452': 'ESO_452-SC11',
        'mercer5': 'Mer_5', '2massgc01': '2MASS-GC01', '2massgc02': '2MASS-GC02',
    }
    out = {}
    raw_count = 0
    for line in txt.splitlines():
        if not line.strip() or line.startswith('#') or line.startswith('-'):
            continue
        parts = line.split('\t')
        if len(parts) < 2:
            continue
        name, assoc = parts[0].strip(), parts[1].strip()
        if name in ('Name', '') or assoc in ('Assoc', ''):
            continue
        raw_count += 1
        nk = norm(name)
        cl = by_norm.get(nk) or alias_norm.get(nk)
        if not cl and nk.startswith('terzan'):
            cl = by_norm.get('ter' + nk[6:])
        if not cl and nk.startswith('ngc0'):
            cl = by_norm.get('ngc' + nk[4:])
        if cl:
            out[cl] = assoc
    print(f'Massari+19: parsed {raw_count} rows, matched {len(out)} clusters')
    if out:
        sorted_out = {k: out[k] for k in sorted(out.keys())}
        hdr = '/* Massari et al. (2019, A&A 630, L4) Table A.1 progenitor associations via CDS VizieR */\nwindow.GC_MASSARI19 = '
        open(MASSARI_JS, 'w', encoding='utf-8', newline='\n').write(hdr + json.dumps(sorted_out, separators=(',', ':')) + ';\n')
    return out


def fetch_missing_coords(rows):
    existing = {}
    if os.path.isfile(COORDS_JS):
        em = re.search(r'window\.GC_COORDS\s*=\s*(\{[\s\S]*\})\s*;?', open(COORDS_JS, encoding='utf-8').read())
        if em:
            existing = json.loads(em.group(1))
    missing = [r for r in rows if r['Cluster'] not in existing]
    if not missing:
        print('No missing coords.')
        return
    print('Missing coords:', [r['Cluster'] for r in missing])

    # Try Baumgardt's ASCII parameter file (combined_params / table)
    found = {}
    for url in [
        'https://people.smp.uq.edu.au/HolgerBaumgardt/globular/combined_table.txt',
        'https://people.smp.uq.edu.au/HolgerBaumgardt/globular/parameter.html',
    ]:
        try:
            txt = fetch_text(url, timeout=20)
            for r in missing:
                if r['Cluster'] in found:
                    continue
                nm = r['Cluster'].replace('_', r'[\s_]+')
                m = re.search(rf'\b{nm}\b[^0-9\n]{{0,12}}([0-9]+\.[0-9]+)\s+([+-]?[0-9]+\.[0-9]+)', txt)
                if m:
                    ra, dec = float(m.group(1)), float(m.group(2))
                    if 0 <= ra <= 360 and -90 <= dec <= 90:
                        found[r['Cluster']] = (ra, dec)
        except Exception as e:
            print('Note:', url, type(e).__name__)

    for r in missing:
        name = r['Cluster']
        if name not in found:
            print('Still missing:', name)
            continue
        ra, dec = found[name]
        x, y, z, rh = r.get('X'), r.get('Y'), r.get('Z'), r.get('rh_m')
        fov = 0.18
        if all(isinstance(v, (int, float)) and math.isfinite(v) for v in (x, y, z, rh)) and rh > 0:
            d = math.hypot(-x + 8.18, y, z)
            if d > 0.05:
                fov = round(max(0.08, min(0.85, (rh / (d * 1000.0)) * (180.0 / math.pi) * 7.5)), 4)
        fname = re.sub(r'[^A-Za-z0-9_.-]+', '_', name) + '.jpg'
        out_path = os.path.join(THUMB_DIR, fname)
        thumb_ok = False
        try:
            u = (
                'https://alasky.cds.unistra.fr/hips-image-services/hips2fits'
                f'?hips=CDS%2FP%2FDSS2%2Fcolor&ra={ra:.6f}&dec={dec:.6f}'
                f'&fov={fov:.4f}&width=300&height=200&projection=TAN&format=jpg'
            )
            req = urllib.request.Request(u, headers={'User-Agent': 'GC-Lab-Fetcher/1.0'})
            with urllib.request.urlopen(req, timeout=25) as resp:
                data = resp.read()
            if data[:2] == b'\xff\xd8' and len(data) > 1200:
                open(out_path, 'wb').write(data)
                thumb_ok = True
        except Exception as e:
            print('Thumb err for', name, type(e).__name__)
        existing[name] = {'ra': round(ra, 6), 'dec': round(dec, 6), 'fov': fov, 'thumb': fname if thumb_ok else None}
        print(f'Added {name}: ({ra:.4f}, {dec:.4f}) thumb={thumb_ok}')

    sorted_out = {k: existing[k] for k in sorted(existing.keys())}
    hdr = '/* Exact J2000 (RA, Dec) via CDS Sesame & local DSS2 thumbnail index */\nwindow.GC_COORDS = '
    open(COORDS_JS, 'w', encoding='utf-8', newline='\n').write(hdr + json.dumps(sorted_out, separators=(',', ':')) + ';\n')


def main():
    raw_js = open(DATA_JS, encoding='utf-8').read()
    m = re.search(r'window\.GC_EXPLORER_DATA\s*=\s*(\[[\s\S]*\])\s*;?', raw_js)
    rows = json.loads(m.group(1))
    try:
        fetch_massari19(rows)
    except Exception as e:
        print('Massari+19 fetch skipped:', e)
    fetch_missing_coords(rows)


if __name__ == '__main__':
    main()
