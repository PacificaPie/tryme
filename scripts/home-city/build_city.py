"""build_city.py - "city of lights" skyline strip for the TryMe home page (three-tone dot matrix).

Rebuild everything with one command:
    /Applications/Blender.app/Contents/MacOS/Blender -b --python-exit-code 1 -P build_city.py

What it does
    1. Models a night skyline in Blender: three rows of box buildings (near / middle / far) standing
       on one ground line, each box turned on its vertical axis so the camera sees two walls, plus
       window quads, stepped tops, roof lines, antennas and a few stars. One sun lamp from the
       left-front decides which wall of every box is the lighter one.
    2. Renders the scene through a level, long-lens perspective camera placed at ground height
       (so every row stands on the same baseline) with Workbench: flat, no anti-aliasing,
       deterministic, 8x the final cell resolution. The colour attributes carry data, not colour
       (surface class, building id, row, sun term of the wall, window priority).
    3. Stores the passes in work/layers.npz and calls shape_city.py, which reduces them to
       640 x 88 cells, maps them onto the page's tone levels and writes city-luma.png + previews.

All screen-space numbers are in dot cells of the final 640 x 88 image
(x to the right, y down; cell (c, r) covers [c, c+1) x [r, r+1)).
"""
import bpy
import numpy as np
import math, os, sys, random, json, time
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
WORK = os.path.join(HERE, "work")
os.makedirs(WORK, exist_ok=True)

SEED = 20261204

# ----------------------------------------------------------------------------- frame / camera
W, H = 640, 88            # final image, in cells
SS = 8                    # render samples per cell edge (render is 5120 x 704)
F = 4500.0                # focal length in cells: a long lens, about 8 degrees across the strip
CX, CY = 320.0, 75.0      # principal point: centre column / the common baseline row
HC = 0.0                  # the camera sits on the ground plane and looks level
ROW_DEPTH = (9000.0, 11000.0, 14000.0)     # distance of the near / middle / far row (metres)
STAR_DEPTH = 60000.0
CLIP_NEAR, CLIP_FAR = 500.0, 100000.0
SUN_AZ, SUN_EL = 60.0, 30.0   # sun: 60 degrees to the left of the view axis, 30 degrees up
TOP_LIMIT = 16            # nothing but stars above this row

SKY, FACE, WINDOW, ROOFLINE, MAST, TIP, STAR, HIDDEN = range(8)
from shape_city import SUN_DEEP, SUN_LIT, SUN_ACCENT      # where the sun term changes tone


def rnd(v):
    return int(math.floor(v + 0.5))


SUN = (-math.sin(math.radians(SUN_AZ)) * math.cos(math.radians(SUN_EL)),
       -math.cos(math.radians(SUN_AZ)) * math.cos(math.radians(SUN_EL)),
       math.sin(math.radians(SUN_EL)))        # unit vector from the scene toward the sun


def plane_pt(c, r, p0, d):
    """World point on the vertical plane through p0 = (x, y) with horizontal direction d that
    projects to screen position (c, r)."""
    m = (c - CX) / F
    t = (m * p0[1] - p0[0]) / (d[0] - m * d[1])
    x, y = p0[0] + t * d[0], p0[1] + t * d[1]
    return (x, y, HC - (r - CY) * y / F)


# ----------------------------------------------------------------------------- geometry sink
class Geo:
    def __init__(self):
        self.verts, self.faces = [], []
        self.cls, self.bid, self.pri, self.shade, self.layer = [], [], [], [], []

    def poly(self, pts, cls, bid=0, pri=0.0, shade=0.0, layer=0):
        n0 = len(self.verts)
        self.verts.extend(pts)
        self.faces.append(tuple(range(n0, n0 + len(pts))))
        self.cls.append(cls)
        self.bid.append(bid)
        self.pri.append(pri)
        self.shade.append(shade)
        self.layer.append(layer)

    def cells(self, ca, ra, cb, rb, p0, d, cls, **kw):
        """Quad on a vertical plane that projects exactly onto cells [ca, cb) x [ra, rb)."""
        self.poly([plane_pt(ca, rb, p0, d), plane_pt(cb, rb, p0, d), plane_pt(cb, ra, p0, d), plane_pt(ca, ra, p0, d)],
                  cls, **kw)


# ----------------------------------------------------------------------------- one building
def add_block(g, b, rng):
    """b: layer, cL, c0, cR (left edge, near corner, right edge columns), rt (top row), theta (yaw).
    The box is solved so that its three visible vertical edges project exactly onto those columns
    and its top onto row rt (like font hinting), then windows etc. are laid out on the cell grid."""
    layer, bid = b['layer'], b['id']
    y0 = b.get('y0', ROW_DEPTH[layer])
    th = math.radians(b['theta'])
    s, c = math.sin(th), math.cos(th)
    cL, c0, cR, rt = b['cL'], b['c0'], b['cR'], b['rt']
    x0 = (c0 - CX) * y0 / F
    a = (c0 - cL) * y0 / ((cL - CX) * s + F * c)       # length of the left wall
    w = (cR - c0) * y0 / (F * s - (cR - CX) * c)       # length of the right wall
    dL, dR = (-c, s), (s, c)                           # wall directions, away from the near corner
    nL, nR = (-s, -c), (c, -s)                         # outward normals
    p0 = (x0, y0)
    pL = (x0 + a * dL[0], y0 + a * dL[1])
    pR = (x0 + w * dR[0], y0 + w * dR[1])
    pB = (pL[0] + w * dR[0], pL[1] + w * dR[1])
    z0 = b.get('z0', 0.0)
    z1 = (CY - rt) * y0 / F
    shL = nL[0] * SUN[0] + nL[1] * SUN[1]              # N.L of the two visible walls (walls are vertical)
    shR = nR[0] * SUN[0] + nR[1] * SUN[1]
    kw = dict(bid=bid, layer=layer)
    g.poly([(pL[0], pL[1], z0), (p0[0], p0[1], z0), (p0[0], p0[1], z1), (pL[0], pL[1], z1)], FACE, shade=shL, **kw)
    g.poly([(p0[0], p0[1], z0), (pR[0], pR[1], z0), (pR[0], pR[1], z1), (p0[0], p0[1], z1)], FACE, shade=shR, **kw)
    g.poly([(pR[0], pR[1], z0), (pB[0], pB[1], z0), (pB[0], pB[1], z1), (pR[0], pR[1], z1)], HIDDEN, **kw)
    g.poly([(pB[0], pB[1], z0), (pL[0], pL[1], z0), (pL[0], pL[1], z1), (pB[0], pB[1], z1)], HIDDEN, **kw)
    g.poly([(p0[0], p0[1], z1), (pR[0], pR[1], z1), (pB[0], pB[1], z1), (pL[0], pL[1], z1)], HIDDEN, **kw)

    def off(n, dist):
        return (p0[0] + n[0] * dist, p0[1] + n[1] * dist)

    walls = ((cL, c0, dL, nL, shL), (c0, cR, dR, nR, shR))
    # bright line along the roof edge
    if b.get('roofline'):
        for ca, cb, d, n, sh in walls:
            if cb > ca:
                g.cells(ca, rt, cb, rt + 1, off(n, 6.0), d, ROOFLINE, shade=sh, **kw)
    # windows: a regular grid of single cells on each wall; the squarely sunlit wall stays plain
    # (its tone already carries bright dots) and so does a dark side wall that is only a sliver
    win = b.get('win')
    if win:
        px, py, frac = win['px'], win['py'], win['frac']
        r_first = rt + win.get('top', 1) + (1 if b.get('roofline') else 0)
        rows = list(range(r_first, int(CY) - win.get('foot', 2), py))
        for ca, cb, d, n, sh in walls:
            wd = cb - ca
            if wd < 3 or not rows or sh >= SUN_ACCENT or (sh < SUN_DEEP and wd < 4):
                continue
            ncol = (wd - 2 + (px - 1)) // px
            if ncol < 1:
                continue
            span = (ncol - 1) * px + 1
            left = ca + max(1, (wd - span) // 2)
            for r in rows:
                for i in range(ncol):
                    col = left + i * px
                    u = rng.random()
                    g.cells(col, r, col + 1, r + 1, off(n, 4.0), d, WINDOW, pri=min(0.999, 0.5 * u / frac), shade=sh, **kw)
    # antenna: 1 cell wide, bright tip
    ant = b.get('antenna')
    if ant:
        col, r_tip, r_base = ant
        pa = (0.0, y0 + 10.0)
        g.cells(col, r_tip + 1, col + 1, r_base, pa, (1.0, 0.0), MAST, **kw)
        g.cells(col, r_tip, col + 1, r_tip + 1, pa, (1.0, 0.0), TIP, **kw)
    # stepped top: a smaller box of the same yaw standing on the roof
    for (kL, k0, kR, krt) in b.get('crowns', []):
        add_block(g, dict(layer=layer, id=bid, cL=kL, c0=k0, cR=kR, rt=krt, theta=b['theta'], y0=y0 + 5.0, z0=z1 - 0.5), rng)


# ----------------------------------------------------------------------------- skyline layout
def bump(c, mu, sig):
    return math.exp(-((c - mu) / sig) ** 2)


def env_near(c):
    return 9.0 + 26.0 * bump(c, 252, 40) + 22.0 * bump(c, 400, 38) + 4.0 * bump(c, 320, 150)


def env_mid(c):
    return 17.0 + 28.0 * bump(c, 244, 56) + 25.0 * bump(c, 410, 52) + 4.0 * bump(c, 320, 170)


def env_far(c):
    return 14.0 + 15.0 * bump(c, 320, 220)


def split(rng, w):
    """Width of the left wall for a block w cells wide: mostly one wide wall and one narrow one."""
    u = rng.random()
    if w < 10:
        lw = rng.choice([w - 3, 3, w - 3])
    elif u < 0.42:
        lw = rnd(w * rng.uniform(0.62, 0.78))
    elif u < 0.84:
        lw = rnd(w * rng.uniform(0.22, 0.38))
    else:
        lw = w // 2
    return max(3, min(w - 3, lw))


def yaw(rng, lw, rw):
    """Yaw that gives those wall widths for a roughly square footprint."""
    return max(9.0, min(81.0, math.degrees(math.atan2(rw * rng.uniform(0.8, 1.25), lw))))


def gen_row(rng, layer, heroes, heights_front):
    """Walk along the baseline and drop blocks with small gaps. heights_front[c] is the height (rows)
    of whatever already stands in front at column c, so farther rows can be made to show."""
    out = []
    taken = np.zeros(W + 80, dtype=bool)
    for hb in heroes:
        taken[max(0, hb['cL'] + 40 - 2):hb['cR'] + 40 + 2] = True
    c = -rng.randint(4, 14)
    while c < W + 6:
        if layer == 0:
            w = rnd(rng.triangular(10, 30, 16))
        elif layer == 1:
            w = rnd(rng.triangular(9, 22, 13))
        else:
            w = rnd(rng.triangular(8, 16, 11))
        mid = c + w / 2.0
        edge = max(0.0, abs(mid - 320.0) - 200.0) / 120.0        # 0 in the middle .. 1 at the ends
        if taken[max(0, c + 40):c + w + 40].any():
            c += 1
            continue
        if layer == 0:
            e = env_near(mid)
            hgt = e * (rng.uniform(0.88, 1.04) if rng.random() < 0.30 else rng.uniform(0.42, 0.78))
            hgt = max(5.0, hgt)
            if hgt > 28:
                w = min(w, rng.randint(11, 20))
        elif layer == 1:
            e = env_mid(mid)
            hgt = e * (rng.uniform(0.86, 1.03) if rng.random() < 0.34 else rng.uniform(0.50, 0.82))
            if hgt > 36:
                w = min(w, rng.randint(10, 17))
            front = np.percentile(heights_front[max(0, c):max(1, min(W, c + w))], 70) if c < W and c + w > 0 else 0
            if hgt < front + 4:
                hgt = front + rng.randint(4, 12) if rng.random() < 0.72 else 0
        else:
            e = env_far(mid)
            hgt = e * rng.uniform(0.62, 1.05)
            front = np.percentile(heights_front[max(0, c):max(1, min(W, c + w))], 60) if c < W and c + w > 0 else 0
            if hgt < front + 3:
                hgt = front + rng.randint(3, 8) if (rng.random() < 0.6 and front + 8 < 40) else 0
        rt = int(CY) - rnd(hgt)
        if hgt >= 5 and rt >= TOP_LIMIT + 4:
            lw = split(rng, w)
            b = dict(layer=layer, cL=c, c0=c + lw, cR=c + w, rt=rt, theta=yaw(rng, lw, w - lw))
            out.append(b)
        gap = rng.choice([1, 1, 1, 2, 2, 2, 3, 4]) + (rng.randint(1, 8) if rng.random() < 0.18 + 0.5 * edge else 0)
        c += w + gap
    return out


def decorate(rng, b):
    """Windows, roof lines, stepped tops and antennas, by row."""
    layer = b['layer']
    w, hgt = b['cR'] - b['cL'], int(CY) - b['rt']
    if layer == 0:
        b.setdefault('win', dict(px=rng.choice([2, 2, 3]), py=rng.choice([2, 3, 3]), frac=rng.uniform(0.28, 0.45)))
    elif layer == 1:
        if rng.random() < 0.7:
            b.setdefault('win', dict(px=rng.choice([2, 3, 3]), py=rng.choice([3, 3, 4]), frac=rng.uniform(0.22, 0.36)))
    if layer < 2 and hgt >= 16:
        u = rng.random()
        lw, rw = b['c0'] - b['cL'], b['cR'] - b['c0']
        top = b['rt']
        if u < 0.30 and lw >= 4 and rw >= 4 and top > TOP_LIMIT + 9 and 'crowns' not in b:
            il, ir = max(1, lw // 4), max(1, rw // 4)
            up = rng.randint(2, 4)
            b['crowns'] = [(b['cL'] + il, b['c0'], b['cR'] - ir, top - up)]
            top -= up
        elif u < 0.44 and 'roofline' not in b:
            b['roofline'] = True
        if rng.random() < 0.18 and top > TOP_LIMIT + 7 and 'antenna' not in b:
            col = b['c0'] + rng.choice([-2, -1, 1]) if lw >= 4 else b['c0'] + 1
            n = rng.randint(4, 8)
            b['antenna'] = (col, max(TOP_LIMIT, top - n - 1), top)


def hero_blocks():
    """The handful of hand-placed towers: a cluster a bit left and a bit right of centre."""
    Hs = []

    def hb(layer, cL, c0, cR, rt, **kw):
        b = dict(layer=layer, cL=cL, c0=c0, cR=cR, rt=rt, hero=True,
                 theta=max(9.0, min(81.0, math.degrees(math.atan2(cR - c0, c0 - cL)))))
        b.update(kw)
        Hs.append(b)

    # left cluster (the tallest tower of the skyline stands in the near row)
    hb(0, 236, 247, 253, 24, crowns=[(238, 247, 251, 21)], antenna=(245, 16, 21), win=dict(px=2, py=3, frac=0.40))
    hb(1, 216, 222, 233, 30, roofline=True, win=dict(px=3, py=3, frac=0.30))
    hb(1, 256, 268, 275, 33, win=dict(px=3, py=3, frac=0.28))
    hb(0, 262, 268, 284, 41, roofline=True, win=dict(px=2, py=2, frac=0.42))
    hb(0, 203, 216, 221, 47, win=dict(px=3, py=2, frac=0.36))
    # right cluster (its tallest tower stands in the middle row)
    hb(1, 402, 408, 420, 25, antenna=(410, 18, 25), win=dict(px=3, py=3, frac=0.30))
    hb(0, 380, 393, 400, 34, crowns=[(383, 393, 398, 31)], antenna=(391, 25, 31), win=dict(px=2, py=3, frac=0.40))
    hb(0, 421, 427, 443, 44, roofline=True, win=dict(px=3, py=3, frac=0.36))
    hb(1, 356, 367, 374, 36, win=dict(px=2, py=4, frac=0.30))
    hb(1, 436, 447, 455, 34, win=dict(px=3, py=3, frac=0.28))
    return Hs


STARS = [(36, 9), (104, 4), (176, 11), (222, 5), (303, 3), (348, 10), (431, 5), (498, 12), (566, 7), (617, 3)]


def build_geometry():
    rng = random.Random(SEED)
    g = Geo()
    heroes = hero_blocks()
    blocks = []
    front = np.zeros(W)
    for layer in (0, 1, 2):
        hs = [h for h in heroes if h['layer'] == layer]
        row = hs + gen_row(rng, layer, hs, front)
        for b in row:
            a, z = max(0, b['cL']), min(W, b['cR'])
            if z > a:
                front[a:z] = np.maximum(front[a:z], int(CY) - b['rt'])
        blocks.extend(row)
    for i, b in enumerate(blocks):
        b['id'] = i + 1
        decorate(rng, b)
        add_block(g, b, rng)
    for (c, r) in STARS:
        g.cells(c, r, c + 1, r + 1, (0.0, STAR_DEPTH), (1.0, 0.0), STAR)
    meta = [{k: v for k, v in b.items() if k != 'hero'} for b in blocks]
    return g, meta


# ----------------------------------------------------------------------------- blender scene + render
def make_scene(g):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    me = bpy.data.meshes.new("city")
    me.from_pydata(g.verts, [], g.faces)
    me.update()
    nloop = len(me.loops)
    counts = np.array([len(f) for f in g.faces])
    rep = lambda v, t: np.repeat(np.array(v, dtype=t), counts)
    cls, bid, pri = rep(g.cls, np.float32), rep(g.bid, np.int64), rep(g.pri, np.float32)
    shade, layer = rep(g.shade, np.float32), rep(g.layer, np.float32)
    a = np.ones((nloop, 4), dtype=np.float32)
    a[:, 0] = cls / 32.0
    a[:, 1] = (bid % 1024) / 1024.0
    a[:, 2] = (bid // 1024) / 64.0
    b = np.ones((nloop, 4), dtype=np.float32)
    b[:, 0] = pri
    b[:, 1] = (shade + 1.0) / 2.0          # N.L in -1..1 -> 0..1
    b[:, 2] = layer / 8.0
    for name, data in (("pass_id", a), ("pass_geo", b)):
        attr = me.color_attributes.new(name, 'FLOAT_COLOR', 'CORNER')
        attr.data.foreach_set('color', data.ravel())
    ob = bpy.data.objects.new("city", me)
    scene.collection.objects.link(ob)

    cam = bpy.data.cameras.new("cam")
    cam.sensor_fit = 'HORIZONTAL'
    cam.sensor_width = 36.0
    cam.lens = 36.0 * F / W
    cam.shift_x = (W / 2 - CX) / W
    cam.shift_y = (CY - H / 2) / W
    cam.clip_start, cam.clip_end = CLIP_NEAR, CLIP_FAR
    co = bpy.data.objects.new("cam", cam)
    co.location = (0.0, 0.0, HC)
    co.rotation_euler = (math.radians(90.0), 0.0, 0.0)      # level, looking along +Y
    scene.collection.objects.link(co)
    scene.camera = co

    # the one directional light of the scene; the wall term in the data pass is N.L for this lamp
    sun = bpy.data.lights.new("sun", 'SUN')
    so = bpy.data.objects.new("sun", sun)
    so.rotation_euler = Vector(SUN).to_track_quat('Z', 'Y').to_euler()   # lamp shines along its -Z
    scene.collection.objects.link(so)

    scene.render.engine = 'BLENDER_WORKBENCH'
    sh = scene.display.shading
    sh.light = 'FLAT'
    sh.color_type = 'VERTEX'
    sh.show_shadows = False
    sh.show_cavity = False
    sh.show_object_outline = False
    sh.show_specular_highlight = False
    sh.show_backface_culling = False
    scene.display.render_aa = 'OFF'
    r = scene.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = W * SS, H * SS, 100
    r.film_transparent = True
    r.image_settings.file_format = 'OPEN_EXR'
    r.image_settings.color_mode = 'RGBA'
    r.image_settings.color_depth = '32'
    r.image_settings.exr_codec = 'ZIP'
    scene.view_settings.view_transform = 'Standard'
    return scene, me


def render_pass(scene, me, name):
    idx = me.color_attributes.find(name)
    me.color_attributes.active_color = me.color_attributes[idx]
    me.color_attributes.render_color_index = idx
    path = os.path.join(WORK, name + ".exr")
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path)
    px = np.empty(W * SS * H * SS * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    return px.reshape(H * SS, W * SS, 4)[::-1].copy()       # row 0 = top


def main():
    t0 = time.time()
    g, meta = build_geometry()
    print("[city] blocks: %d, faces: %d" % (len(meta), len(g.faces)))
    scene, me = make_scene(g)
    A = render_pass(scene, me, "pass_id")
    B = render_pass(scene, me, "pass_geo")
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(WORK, "city.blend"))
    alpha = A[:, :, 3] > 0.5
    cls = np.where(alpha, np.rint(A[:, :, 0] * 32.0), 0).astype(np.uint8)
    bid = np.where(alpha, np.rint(A[:, :, 1] * 1024.0) + 1024 * np.rint(A[:, :, 2] * 64.0), 0).astype(np.uint16)
    pri = np.where(alpha, B[:, :, 0], 0).astype(np.float32)
    shade = np.where(alpha, B[:, :, 1], 0).astype(np.float32)
    layer = np.where(alpha, np.rint(B[:, :, 2] * 8.0), 0).astype(np.uint8)
    np.savez_compressed(os.path.join(WORK, "layers.npz"), cls=cls, bid=bid, pri=pri, shade=shade, layer=layer)
    with open(os.path.join(WORK, "buildings.json"), "w") as f:
        json.dump(meta, f)
    print("[city] rendered 2 data passes at %dx%d (%.1fs)" % (W * SS, H * SS, time.time() - t0))
    import shape_city
    shape_city.main()


if __name__ == "__main__":
    main()
