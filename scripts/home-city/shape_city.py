"""shape_city.py - turn the Blender data passes into the luma map and the three-tone previews.

Needs only numpy (no PIL). Run on its own (after build_city.py has written work/layers.npz):
    /Applications/Blender.app/Contents/Resources/4.5/python/bin/python3.11 shape_city.py
build_city.py calls main() at the end of a Blender run.

Outputs (next to this file):
    city-luma.png            640 x 88, 8-bit grey: one pixel = one dot cell, value = luma
    city-preview-4x.png      2560 x 352: the luma drawn with the page's three-tone rule, at 72 %
    city-preview-center.png  the central 1320 x 352 of that (330 columns = a 1440 px wide screen)
    city-preview-lit.png     the 4x preview with the pointer light at cell (300, 48)
"""
import numpy as np
import os, zlib, struct

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(HERE, "work")
W, H = 640, 88
BASE = 75                 # the ground line row; buildings end on row 74

SKY, FACE, WINDOW, ROOFLINE, MAST, TIP, STAR, HIDDEN = range(8)
NCLS = 8

# ----------------------------------------------------------------------------- the page's rule
M4 = np.array([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5], dtype=np.float64).reshape(4, 4)
INK = np.array([0x12, 0x12, 0x11], dtype=np.float64)
BONE = np.array([0xEC, 0xE9, 0xE2], dtype=np.float64)
STRIP_OPACITY, DIM_ALPHA = 0.72, 0.40


def tones(l):
    """l: float array (H, W) -> uint8 array: 0 = no dot, 1 = dim dot, 2 = full dot."""
    yy, xx = np.indices(l.shape)
    edge = (M4[yy & 3, xx & 3] + 0.5) / 16.0
    q = np.minimum(1.0, l) * 2.0
    out = np.zeros(l.shape, dtype=np.uint8)
    out[(q < 1.0) & (q > edge)] = 1
    out[q >= 1.0] = 1
    out[(q >= 1.0) & ((q - 1.0) > edge)] = 2
    out[l < 0.035] = 0
    return out


def pointer_light(l, px, py, radius=58.0):
    yy, xx = np.indices(l.shape)
    k = np.maximum(0.0, 1.0 - np.hypot(xx - px, yy - py) / radius)
    return l * (1.0 + 1.5 * k * k) + 0.1 * k * k


def dots_image(t, scale=4, dot=3):
    """Three-tone dot picture as the page shows it: 3 px squares on a 4 px pitch, strip at 72 %."""
    h, w = t.shape
    full = np.rint(INK + (BONE - INK) * STRIP_OPACITY).astype(np.uint8)
    dim = np.rint(INK + (BONE - INK) * DIM_ALPHA * STRIP_OPACITY).astype(np.uint8)
    pal = np.stack([INK.astype(np.uint8), dim, full])
    big = np.repeat(np.repeat(t, scale, axis=0), scale, axis=1)
    cell = np.zeros((scale, scale), dtype=bool)
    cell[:dot, :dot] = True
    big = np.where(np.tile(cell, (h, w)), big, 0)
    return pal[big]


# ----------------------------------------------------------------------------- tiny PNG io
def write_png(path, arr):
    arr = np.ascontiguousarray(arr, dtype=np.uint8)
    h, w = arr.shape[:2]
    ctype = 0 if arr.ndim == 2 else 2
    raw = np.concatenate([np.zeros((h, 1), np.uint8), arr.reshape(h, -1)], axis=1).tobytes()

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, ctype, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def read_png_grey8(path):
    """Minimal reader for the 8-bit grey PNG written above (the previews are made from the file)."""
    data = open(path, "rb").read()
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    pos, idat, w, h = 8, b"", 0, 0
    while pos < len(data):
        n, tag = struct.unpack(">I4s", data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + n]
        if tag == b"IHDR":
            w, h, bd, ct = struct.unpack(">IIBB", body[:10])
            assert bd == 8 and ct == 0
        elif tag == b"IDAT":
            idat += body
        pos += 12 + n
    raw = np.frombuffer(zlib.decompress(idat), dtype=np.uint8).reshape(h, w + 1)
    assert (raw[:, 0] == 0).all()
    return raw[:, 1:].copy()


# ----------------------------------------------------------------------------- tone design
# 8-bit values sitting in the middle of a plateau of the three-tone rule (luma = value / 255):
#   32 (0.125) = dim dots on a 2-cell pitch      48 (0.19) = 6 dim dots per 16 cells
#   64 (0.25)  = checker of dim dots             96 (0.375) = dim grid with holes on a 2-cell pitch
#   128 (0.5)  = calm full grid of dim dots      159 (0.62) = dim grid + bright dots on a 2-cell pitch
#   255 (1.0)  = solid bright (windows, roof lines, antenna tips, stars)
# The sun term N.L of a wall picks one of four bands (deep shade, half shade, lit, squarely lit);
# per row the bands map to tones so that every box shows a lighter and a darker wall:
TONES = {
    0: (96, 128, 128, 159),     # near row:   dark side | main | main | sunlit side
    1: (48, 64, 64, 96),        # middle row
    2: (32, 32, 48, 48),        # far row
}
MAST_TONE = 128
LINE_TONE = 128
SUN_DEEP, SUN_LIT, SUN_ACCENT = -0.25, 0.40, 0.80     # band limits on N.L


def reduce_layers(L):
    """8x8 samples per cell -> one decision per cell (majority), so every edge stays crisp."""
    SS = L["cls"].shape[0] // H

    def blk(a):
        return a.reshape(H, SS, W, SS).transpose(0, 2, 1, 3).reshape(H, W, SS * SS)

    cls, bid, pri, shade, lay = blk(L["cls"]), blk(L["bid"]).astype(np.int64), blk(L["pri"]), blk(L["shade"]), blk(L["layer"]).astype(np.int64)
    cov = np.stack([(cls == k).mean(-1) for k in range(NCLS)])
    wall = (cls == FACE) | (cls == WINDOW) | (cls == ROOFLINE)
    built = wall | (cls == MAST) | (cls == TIP) | (cls == HIDDEN)
    row = lay % 4
    nl = shade * 2.0 - 1.0
    level = (nl >= SUN_DEEP).astype(np.int64) + (nl >= SUN_LIT) + (nl >= SUN_ACCENT)
    key = np.where(wall, (bid * 4 + row) * 4 + level, -1)
    ks = np.sort(key, axis=-1)
    nw = wall.sum(-1)
    mid = np.clip(ks.shape[-1] - 1 - nw // 2, 0, ks.shape[-1] - 1)
    kmid = np.take_along_axis(ks, mid[..., None], -1)[..., 0]
    wpri = np.where(cls == WINDOW, pri, 9.0).min(-1)
    frac = built.mean(-1)
    return dict(cov=cov, partial=int(((frac > 0.02) & (frac < 0.98)).sum()), built=frac >= 0.5, has_wall=nw > 0,
                level=kmid % 4, row=(kmid // 4) % 4, bid=kmid // 16, wpri=wpri)


def shape(R):
    cov = R["cov"]
    v = np.zeros((H, W), dtype=np.float64)
    tone = np.zeros((3, 4))
    for r, t in TONES.items():
        tone[r] = t
    wall_tone = tone[np.clip(R["row"], 0, 2), np.clip(R["level"], 0, 3)]
    m = R["built"] & R["has_wall"]
    v[m] = wall_tone[m]
    lit = (cov[WINDOW] >= 0.5) & (R["wpri"] < 0.5)
    v[lit] = 255
    v[cov[ROOFLINE] >= 0.5] = 255
    v[cov[MAST] >= 0.5] = MAST_TONE
    v[cov[TIP] >= 0.5] = 255
    v[cov[STAR] >= 0.5] = 255
    v[BASE:] = 0

    # ground line + sparse reflections: short streaks under the columns with the brightest windows
    v[BASE] = LINE_TONE
    score = (lit[40:BASE] * np.where(R["row"][40:BASE] == 0, 1.0, 0.5)).sum(0)
    order = np.argsort(-score, kind="stable")
    taken = np.zeros(W, dtype=bool)
    for c in order:
        if score[c] < 1.5:
            break
        if taken[max(0, c - 1):c + 2].any():
            continue
        taken[c] = True
        n = int(min(9, 2 + 1.5 * score[c]))
        for i in range(n):
            f = i / max(1, n - 1)
            v[BASE + 1 + i, c] = np.rint(255 * (0.30 - 0.18 * f))
    v[H - 2:] = 0
    return v.astype(np.uint8)


# ----------------------------------------------------------------------------- outputs
ROW_COLORS = np.array([(235, 200, 120), (120, 170, 230), (110, 110, 150)], dtype=np.float64)


def debug_image(R):
    img = np.zeros((H, W, 3))
    m = R["built"] & R["has_wall"]
    col = ROW_COLORS[np.clip(R["row"], 0, 2)] * (0.45 + 0.18 * np.clip(R["level"], 0, 3))[..., None]
    img[m] = col[m]
    img[(R["cov"][WINDOW] >= 0.5) & (R["wpri"] < 0.5)] = (255, 255, 255)
    img[R["cov"][ROOFLINE] >= 0.5] = (255, 120, 120)
    img[R["cov"][MAST] >= 0.5] = (255, 0, 255)
    img[R["cov"][TIP] >= 0.5] = (255, 255, 0)
    img[R["cov"][STAR] >= 0.5] = (255, 255, 255)
    return np.clip(img, 0, 255).astype(np.uint8)


def main():
    L = np.load(os.path.join(WORK, "layers.npz"))
    R = reduce_layers(L)
    luma8 = shape(R)
    write_png(os.path.join(HERE, "city-luma.png"), luma8)

    # everything below is drawn from the file the page will load
    l = read_png_grey8(os.path.join(HERE, "city-luma.png")).astype(np.float64) / 255.0
    assert l.shape == (H, W)
    t = tones(l)
    prev = dots_image(t)
    write_png(os.path.join(HERE, "city-preview-4x.png"), prev)
    write_png(os.path.join(HERE, "city-preview-center.png"), prev[:, 155 * 4:485 * 4])
    t2 = tones(pointer_light(l, 300, 48))
    lit_img = dots_image(t2)
    write_png(os.path.join(HERE, "city-preview-lit.png"), lit_img)

    # working files for review
    write_png(os.path.join(WORK, "review-L.png"), prev[:, 0:320 * 4])
    write_png(os.path.join(WORK, "review-R.png"), prev[:, 320 * 4:640 * 4])
    write_png(os.path.join(WORK, "review-480a.png"), prev[:, 80 * 4:320 * 4])
    write_png(os.path.join(WORK, "review-480b.png"), prev[:, 320 * 4:560 * 4])
    write_png(os.path.join(WORK, "review-lit-C.png"), lit_img[:, 155 * 4:485 * 4])
    write_png(os.path.join(WORK, "debug-classes.png"), np.repeat(np.repeat(debug_image(R), 4, 0), 4, 1)[:, 155 * 4:485 * 4])
    write_png(os.path.join(WORK, "debug-luma-2x.png"), np.repeat(np.repeat(luma8, 2, 0), 2, 1))
    write_png(os.path.join(WORK, "overview-2x.png"), dots_image(t, scale=2, dot=2))

    n = float(t.size)
    print("[tones] empty %.1f%%  dim %.1f%%  full %.1f%%   (middle 330 columns: dim %.1f%%, full %.1f%%)" % (
        (t == 0).sum() / n * 100, (t == 1).sum() / n * 100, (t == 2).sum() / n * 100,
        (t[:, 155:485] == 1).mean() * 100, (t[:, 155:485] == 2).mean() * 100))
    vals, cnt = np.unique(luma8, return_counts=True)
    print("[luma] values used:", " ".join("%d:%d" % (a, b) for a, b in zip(vals, cnt)))
    top = luma8[:16]
    print("[check] rows 0-15: %d bright cells (stars), anything else: %d | last two rows max: %d | built top row: %d" % (
        int((top == 255).sum()), int(((top > 0) & (top < 255)).sum()), int(luma8[H - 2:].max()),
        int(np.nonzero(R["built"].any(1))[0].min())))
    print("[check] cells only partly covered by geometry (soft edges): %d" % R["partial"])
    wins = R["cov"][WINDOW] >= 0.5
    print("[check] window cells %d, lit %d (%.0f%%)" % (int(wins.sum()), int((wins & (R["wpri"] < 0.5)).sum()),
                                                      100.0 * (wins & (R["wpri"] < 0.5)).sum() / max(1, wins.sum())))


if __name__ == "__main__":
    main()
