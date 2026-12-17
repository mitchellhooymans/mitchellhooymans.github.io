"""Build embedded, calibrated ESA/Gaia 3D Milky Way textures (face-on + edge-on) for gc-mw3d.js.

Source images (40 kpc x 40 kpc, unlabelled, Jan 2025 ESA/Gaia/DPAC release):
  Face-on: MilkyWay_25J14_40KPC_Top_D53_2K.jpg (ESA505408)
  Edge-on: The best Milky Way map, by Gaia (edge-on) ESA505424.jpg
Credit: ESA/Gaia/DPAC, Stefan Payne-Wardenaar (CC BY-SA 3.0 IGO).

Output coordinate frame (matches science/gc-lab/gc-mw3d.js):
  Face-on (1024x1024):
    u in [0, 1] -> X in [-20, +20] kpc (Sun at X = -8.18, Y = 0; left of centre)
    v in [0, 1] -> Y in [+20, -20] kpc (+Y is top, direction of Galactic rotation)
    Near bar tip in Quadrant I (X < 0, Y > 0, top-left of centre).
  Edge-on (1024x384, un-warped flat strip):
    u in [0, 1] -> radial chord s in [-20, +20] kpc
    v in [0, 1] -> Z in [+7.5, -7.5] kpc
    The S-warp is removed here and re-applied dynamically in 3D by gc-mw3d.js using
    the exact same warp function as the face-on mesh so both stay locked at any yaw.
"""
import base64
import io
import json
import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageEnhance

TOP_SRC = Path(r"C:\Users\Mitchell\.gemini\antigravity\brain\894eb685-04be-4fc1-b3a3-8d177b1146f1\scratch\mw_gaia_top_2k.jpg")
EDGE_SRC = Path(r"C:\Users\Mitchell\.gemini\antigravity\brain\894eb685-04be-4fc1-b3a3-8d177b1146f1\scratch\mw_gaia_edge.jpg")
OUT_JS = Path(r"m:\GitHub\mitchellhooymans.github.io\science\gc-mw-cloud-data.js")
EDGE_PREVIEW = Path(r"C:\Users\Mitchell\.gemini\antigravity\brain\894eb685-04be-4fc1-b3a3-8d177b1146f1\scratch\mw_edge_preview.png")

HALF_KPC = 20.0
TOP_SIZE = 1024
EDGE_W = 1024
EDGE_H = 384
EDGE_HALF_Z = 7.5  # vertical half-height in kpc (384 / 1024 * 20 = 7.5 kpc -> 1:1 aspect ratio)


def warp_z(r_kpc, sin_phi):
    """Shared Milky Way outer warp (kpc), fitted to ESA505424 edge-on centroid."""
    if r_kpc <= 6.8:
        return 0.0
    return 0.112 * (r_kpc - 6.8) * sin_phi


def measure_edge_warp(im):
    """Measure disk vertical centroid (in kpc) vs horizontal s (in kpc) to verify warp_z."""
    w, h = im.size
    small = im.resize((256, 256), Image.Resampling.LANCZOS)
    px = small.load()
    samples = []
    for i in range(16, 240, 16):
        s_kpc = ((i + 0.5) / 256 - 0.5) * 2.0 * HALF_KPC
        num = den = 0.0
        for j in range(64, 192):
            z_kpc = (0.5 - (j + 0.5) / 256) * 2.0 * HALF_KPC
            r, g, b = px[i, j]
            lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0
            wt = max(0.0, lum - 0.06) ** 2
            num += wt * z_kpc
            den += wt
        if den > 0:
            samples.append((round(s_kpc, 1), round(num / den, 2)))
    return samples


def encode_jpeg_uri(im, quality):
    buf = io.BytesIO()
    im.save(buf, format="JPEG", quality=quality, optimize=True, progressive=False)
    raw = buf.getvalue()
    return raw, "data:image/jpeg;base64," + base64.b64encode(raw).decode("ascii")


def build_top():
    im = Image.open(TOP_SRC).convert("RGB")
    im = im.rotate(-90, expand=False)
    im = im.resize((TOP_SIZE, TOP_SIZE), Image.Resampling.LANCZOS)
    im = ImageEnhance.Contrast(im).enhance(1.16)
    im = ImageEnhance.Color(im).enhance(1.18)
    im = ImageEnhance.Brightness(im).enhance(1.14)

    px = im.load()
    for j in range(TOP_SIZE):
        Y = (0.5 - (j + 0.5) / TOP_SIZE) * 2.0 * HALF_KPC
        for i in range(TOP_SIZE):
            X = ((i + 0.5) / TOP_SIZE - 0.5) * 2.0 * HALF_KPC
            R = math.hypot(X, Y)
            w = 1.0
            if R > 17.2:
                t = max(0.0, min(1.0, (19.8 - R) / 2.6))
                w *= t * t * (3.0 - 2.0 * t)
            dsgr = math.hypot(X - 17.6, Y - 1.4)
            if dsgr < 3.0:
                ts = max(0.0, min(1.0, (dsgr - 1.2) / 1.8))
                w *= ts * ts * (3.0 - 2.0 * ts)
            if w < 1.0:
                r, g, b = px[i, j]
                px[i, j] = (int(r * w), int(g * w), int(b * w))
            else:
                r, g, b = px[i, j]
                if r + g + b < 14:
                    px[i, j] = (0, 0, 0)
    return im


def build_edge():
    src = Image.open(EDGE_SRC).convert("RGB")
    print("Measured edge-on warp centroid (s_kpc, z_kpc):", measure_edge_warp(src))

    # Resize to 1024x1024 first so we have exact 1:1 kpc pixels (40 kpc across)
    sq = src.resize((EDGE_W, EDGE_W), Image.Resampling.LANCZOS)
    sq = ImageEnhance.Contrast(sq).enhance(1.12)
    sq = ImageEnhance.Color(sq).enhance(1.14)
    sq = ImageEnhance.Brightness(sq).enhance(1.10)
    spx = sq.load()

    # Un-warp vertically and crop to Z in [-EDGE_HALF_Z, +EDGE_HALF_Z]
    # In ESA505424: left (s < 0) bends UP (+Z), right (s > 0) bends DOWN (-Z)
    out = Image.new("RGB", (EDGE_W, EDGE_H), (0, 0, 0))
    opx = out.load()

    def sample_bilinear(x, y):
        if x < 0 or x >= EDGE_W - 1 or y < 0 or y >= EDGE_W - 1:
            return (0, 0, 0)
        x0, y0 = int(x), int(y)
        fx, fy = x - x0, y - y0
        c00 = spx[x0, y0]
        c10 = spx[x0 + 1, y0]
        c01 = spx[x0, y0 + 1]
        c11 = spx[x0 + 1, y0 + 1]
        return tuple(
            int(
                c00[k] * (1 - fx) * (1 - fy)
                + c10[k] * fx * (1 - fy)
                + c01[k] * (1 - fx) * fy
                + c11[k] * fx * fy
            )
            for k in range(3)
        )

    for i in range(EDGE_W):
        s_kpc = ((i + 0.5) / EDGE_W - 0.5) * 2.0 * HALF_KPC
        # Source image bends UP on left (s < 0 -> sin_phi = +1), DOWN on right (s > 0 -> sin_phi = -1)
        dz_src = warp_z(abs(s_kpc), -1.0 if s_kpc > 0 else 1.0)
        # Smooth horizontal fade at outer edges (|s| = 17.6..19.9 kpc)
        wx = 1.0
        if abs(s_kpc) > 17.6:
            tx = max(0.0, min(1.0, (19.9 - abs(s_kpc)) / 2.3))
            wx = tx * tx * (3.0 - 2.0 * tx)
        for j in range(EDGE_H):
            z_flat = (0.5 - (j + 0.5) / EDGE_H) * 2.0 * EDGE_HALF_Z
            z_src = z_flat + dz_src
            sy = (0.5 - z_src / (2.0 * HALF_KPC)) * EDGE_W - 0.5
            # Smooth vertical fade near top/bottom of strip (|z| = 4.4..7.4 kpc)
            wz = 1.0
            if abs(z_flat) > 4.4:
                tz = max(0.0, min(1.0, (7.4 - abs(z_flat)) / 3.0))
                wz = tz * tz * (3.0 - 2.0 * tz)
            w = wx * wz
            # Mask out tiny Sagittarius dwarf core (s ~ -2.6, z ~ -6.5) softly
            dsgr = math.hypot(s_kpc + 2.6, z_flat + 6.5)
            if dsgr < 1.1:
                ts = max(0.0, min(1.0, (dsgr - 0.35) / 0.75))
                w *= ts * ts * (3.0 - 2.0 * ts)
            if w <= 0.0:
                continue
            r, g, b = sample_bilinear(i, sy)
            r, g, b = int(r * w), int(g * w), int(b * w)
            if r + g + b < 10:
                opx[i, j] = (0, 0, 0)
            else:
                opx[i, j] = (r, g, b)
    return out


def main():
    top_im = build_top()
    edge_im = build_edge()

    top_raw, top_uri = encode_jpeg_uri(top_im, 83)
    edge_raw, edge_uri = encode_jpeg_uri(edge_im, 84)

    payload = {
        "r0": 8.18,
        "halfKpc": HALF_KPC,
        "size": TOP_SIZE,
        "src": top_uri,
        "edge": {
            "w": EDGE_W,
            "h": EDGE_H,
            "halfZ": EDGE_HALF_Z,
            "src": edge_uri,
        },
    }
    js = (
        "/* Auto-generated calibrated ESA/Gaia/DPAC Milky Way face-on + edge-on textures "
        "(Stefan Payne-Wardenaar, CC BY-SA 3.0 IGO, 40 kpc). "
        "Run scripts/build_mw_cloud.py to regenerate. */\n"
        "window.GC_MW_TEXTURE = " + json.dumps(payload, separators=(",", ":")) + ";\n"
    )
    OUT_JS.write_text(js, encoding="utf-8")
    print(f"Top  JPEG: {len(top_raw)/1024:.1f} KB")
    print(f"Edge JPEG: {len(edge_raw)/1024:.1f} KB")
    print(f"Total JS : {OUT_JS.stat().st_size/1024:.1f} KB")

    # Save preview of un-warped edge strip with Z=0 line
    prev = edge_im.copy()
    dr = ImageDraw.Draw(prev, "RGBA")
    dr.line((0, EDGE_H // 2, EDGE_W, EDGE_H // 2), fill=(56, 189, 248, 95), width=1)
    prev.save(EDGE_PREVIEW)
    print(f"Wrote {EDGE_PREVIEW}")


if __name__ == "__main__":
    main()
