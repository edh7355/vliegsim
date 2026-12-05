# Builds the Airbus models for Vliegsim in Blender from their published dimensions (metres).
# Run inside Blender: exec(open(<this file>).read()); build_all(export_dir)
# Axes match Cesium_Air.glb: nose toward -Y, Z up, wings along X.
# Origin = the sim's physics point: main gear in Y, wheels GEAR metres below it.
import bpy, bmesh, math
from mathutils import Vector

GEAR = 1.1  # = GEAR in index.html
rad = math.radians

# Wing roots end at the main gear (le + root ~ 0), as on the real aircraft; sweep is at the leading edge.
# The A350 was checked against paperscan's "A350 QTR" (Sketchfab, CC-BY 4.0): wing, engines, nose and tail profile.
# eng: (span position, nacelle length, diameter, share of the nacelle ahead of the wing leading edge)
TYPES = {
    'A220': dict(name='A220-300', L=38.7, W=3.51, H=3.70, clear=1.55, sg=19.4, nose_gear=4.6,
        kn=1.75, kt=2.8, win=(0.30, 0.44), pitch=0.70, win_z=0.22,
        wing=dict(root=6.8, kink=(5.6, 4.3), tip=1.2, b=17.55, sweep=28, dih=5, le=-6.5, z=-0.45, t=(0.15, 0.11), let=None),
        ht=dict(b=6.1, root=3.3, tip=1.2, sweep=32, dih=7, s=32.8), vt=dict(h=6.0, root=6.2, tip=2.3, sweep=38, s=30.2),
        eng=[(5.2, 4.1, 2.15, 0.75)], gear=dict(track=3.4, wheel=0.56, bogie=0),
        doors=[(5.6, 0.82), (35.0, 0.82)], exits=[(15.2,), (15.9,)], tail=(0.10, 0.30, 0.62)),
    'A320': dict(name='A320neo', L=37.57, W=3.95, H=4.14, clear=1.65, sg=17.7, nose_gear=5.1,
        kn=1.7, kt=2.8, win=(0.24, 0.34), pitch=0.533, win_z=0.22,
        wing=dict(root=7.5, kink=(6.3, 4.7), tip=1.55, b=17.05, sweep=28, dih=5.1, le=-7.2, z=-0.45, t=(0.15, 0.11),
                  let=dict(h=2.43, chord=1.25, tip=0.55, kind='sharklet')),
        ht=dict(b=6.2, root=3.6, tip=1.3, sweep=32, dih=6, s=31.8), vt=dict(h=6.1, root=6.0, tip=2.0, sweep=40, s=28.6),
        eng=[(5.75, 4.7, 2.45, 0.75)], gear=dict(track=3.8, wheel=0.57, bogie=0),
        doors=[(5.3, 0.81), (33.5, 0.81)], exits=[(13.4,), (14.3,)], tail=(0.06, 0.18, 0.45)),
    'A350': dict(name='A350-900', L=66.8, W=5.96, H=6.09, clear=1.85, sg=35.5, nose_gear=6.2,
        kn=1.85, kt=2.85, win=(0.30, 0.46), pitch=0.635, win_z=0.24, mask=True,
        wing=dict(root=15.4, kink=(10.5, 9.1), tip=2.4, b=30.5, sweep=35.5, dih=6.4, le=-15.1, z=-0.42, t=(0.15, 0.10),
                  let=dict(h=3.0, chord=2.2, tip=0.7, kind='curved')),
        ht=dict(b=10.0, root=6.2, tip=2.2, sweep=34, dih=6, s=57.5), vt=dict(h=9.0, root=11.0, tip=3.4, sweep=40, s=54.5),
        eng=[(10.6, 7.0, 3.55, 0.85)], gear=dict(track=5.4, wheel=0.66, bogie=1),
        doors=[(7.0, 1.07), (19.2, 1.07), (45.8, 1.07), (59.0, 1.07)], exits=[], tail=(0.03, 0.10, 0.24)),
    'A380': dict(name='A380-800', L=72.7, W=7.14, H=8.41, clear=2.2, sg=39.0, nose_gear=7.4,
        kn=1.45, kt=2.5, win=(0.30, 0.42), pitch=0.53, win_z=-0.28, win2_z=0.52,
        wing=dict(root=20.0, kink=(13.5, 11.0), tip=4.0, b=39.9, sweep=36, dih=5.6, le=-18.5, z=-0.5, t=(0.14, 0.09),
                  let=dict(h=1.6, chord=2.6, tip=1.6, kind='fence')),
        ht=dict(b=15.2, root=9.5, tip=3.0, sweep=35, dih=6, s=58.5), vt=dict(h=14.2, root=16.0, tip=4.5, sweep=40, s=55.8),
        eng=[(14.6, 7.0, 3.45, 0.75), (25.8, 6.6, 3.35, 0.75)], gear=dict(track=6.0, wheel=0.70, bogie=2),
        doors=[(8.6, 1.07), (21.5, 1.07), (31.0, 1.07), (45.4, 1.07), (60.7, 1.07)],
        doors2=[(13.6, 1.07), (40.0, 1.07), (60.0, 1.07)], exits=[], tail=(0.20, 0.05, 0.30)),
}

# ---------- materials ----------
def mat(name, rgb, metal=0.0, rough=0.4):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = (*rgb, 1)
    p.inputs['Metallic'].default_value = metal
    p.inputs['Roughness'].default_value = rough
    return m

def materials(tail):
    return dict(
        paint=mat('bb_paint', (0.90, 0.91, 0.93), 0.0, 0.32),
        belly=mat('bb_belly', (0.55, 0.58, 0.62), 0.1, 0.45),
        wing=mat('bb_wing', (0.66, 0.68, 0.71), 0.35, 0.42),
        tail=mat('bb_tail_%.2f%.2f%.2f' % tail, tail, 0.1, 0.3),
        glass=mat('bb_glass', (0.015, 0.025, 0.04), 0.3, 0.06),
        mask=mat('bb_mask', (0.012, 0.012, 0.015), 0.0, 0.45),
        metal=mat('bb_metal', (0.78, 0.79, 0.80), 1.0, 0.28),
        dark=mat('bb_dark', (0.035, 0.035, 0.04), 0.4, 0.5),
        tyre=mat('bb_tyre', (0.025, 0.025, 0.025), 0.0, 0.9),
        line=mat('bb_line', (0.50, 0.52, 0.56), 0.0, 0.5),
    )

def new_obj(name, bm, mats, coll, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    for m in mats: me.materials.append(m)
    if smooth: me.shade_smooth()
    o = bpy.data.objects.new(name, me)
    coll.objects.link(o)
    return o

def loft(bm, rings, closed_start=True, closed_end=True, flip=False, mi=0):
    """rings: list of vertex-position lists of equal length; returns faces."""
    vs = [[bm.verts.new(p) for p in r] for r in rings]
    n = len(rings[0]); faces = []
    for a, b in zip(vs, vs[1:]):
        for i in range(n):
            q = [a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]]
            if flip: q.reverse()
            if len(set(q)) == 4: faces.append(bm.faces.new(q))
    for ring, rev in ((vs[0], not flip) if closed_start else (None, 0), (vs[-1], flip) if closed_end else (None, 0)):
        if ring:
            c = bm.verts.new(sum((v.co for v in ring), Vector()) / n)
            for i in range(n):
                tri = [ring[i], ring[(i + 1) % n], c]
                if rev: tri.reverse()
                faces.append(bm.faces.new(tri))
    for f in faces: f.material_index = mi
    return faces

# ---------- fuselage ----------
class Body:
    def __init__(s, t):
        s.t = t; s.L = t['L']; s.R = t['W'] / 2; s.Hh = t['H'] / 2
        s.nl = t['kn'] * t['W']; s.tl = t['kt'] * t['W']
        s.z0 = -GEAR + t['clear'] + s.Hh  # centreline height
        s.sg = t['sg']

    def prof(s, x):  # x = metres from the nose tip -> (half width, half height, centre z offset)
        R, H = s.R, s.Hh
        if x < s.nl:
            # tip low; the crown rises slowly to the windscreen, the underside flattens fast (fitted on the A350 ref)
            u = max(0.0, x / s.nl); tip = -0.42 * H
            top = tip + (H - tip) * (1 - (1 - u) ** 2.0) ** 0.5
            bot = tip - (H + tip) * (1 - (1 - u) ** 4.0) ** 0.5
            return R * (1 - (1 - u) ** 2.3) ** 0.5, (top - bot) / 2, (top + bot) / 2
        if x > s.L - s.tl:
            u = min(1.0, (x - (s.L - s.tl)) / s.tl)
            top = H * (1 - 0.50 * u ** 2.4)
            bot = -H + 1.32 * H * u ** 1.25
            return R * (1 - 0.90 * u ** 1.6), (top - bot) / 2, (top + bot) / 2
        return R, H, 0.0

    def y(s, x): return x - s.sg

    def pt(s, x, th, off=0.0):
        w, h, zc = s.prof(x)
        n = Vector((math.cos(th) / max(w, .01), 0, math.sin(th) / max(h, .01))).normalized()
        return Vector((w * math.cos(th), s.y(x), s.z0 + zc + h * math.sin(th))) + n * off

def build_fuselage(B, M, coll):
    bm = bmesh.new()
    xs = [B.nl * (1 - math.cos(math.pi / 2 * i / 22)) for i in range(1, 23)]
    xs += [B.nl + (B.L - B.tl - B.nl) * i / 10 for i in range(1, 10)]
    xs += [B.L - B.tl + B.tl * i / 18 for i in range(0, 19)]
    xs = [0.02] + xs
    N = 48
    rings = [[B.pt(x, 2 * math.pi * j / N) for j in range(N)] for x in xs]
    faces = loft(bm, rings)
    n_q = (len(xs) - 1) * N
    for i, f in enumerate(faces[:n_q + N]):  # the lower part in belly grey, along whole rings (and the nose cap)
        j = i % N
        if math.sin(2 * math.pi * (j + 0.5) / N) < -0.62: f.material_index = 1
    return new_obj('fuselage', bm, [M['paint'], M['belly']], coll)

def patch(bm, B, x1, x2, lo, hi, off, mi, nx=8, nt=8):
    """Grid patch on the body between x1..x2 and angles lo(x)..hi(x)."""
    rows = []
    for i in range(nx + 1):
        x = x1 + (x2 - x1) * i / nx
        a, b = lo(x), hi(x)
        rows.append([B.pt(x, a + (b - a) * j / nt, off) for j in range(nt + 1)])
    vs = [[bm.verts.new(p) for p in r] for r in rows]
    for i in range(nx):
        for j in range(nt):
            bm.faces.new([vs[i][j], vs[i][j + 1], vs[i + 1][j + 1], vs[i + 1][j]]).material_index = mi

def ellipse_on(bm, B, x, th, dx, dth, off, mi, n=12):
    vs = [bm.verts.new(B.pt(x + dx * math.cos(2 * math.pi * k / n), th + dth * math.sin(2 * math.pi * k / n), off)) for k in range(n)]
    bm.faces.new(vs if math.cos(th) > 0 else vs[::-1]).material_index = mi

def frame_on(bm, B, x, th, dx, dth, wl, wa, off, mi):
    """Thin rectangular outline (a door seam)."""
    outer = [(x - dx, th - dth), (x + dx, th - dth), (x + dx, th + dth), (x - dx, th + dth)]
    inner = [(x - dx + wl, th - dth + wa), (x + dx - wl, th - dth + wa), (x + dx - wl, th + dth - wa), (x - dx + wl, th + dth - wa)]
    o = [bm.verts.new(B.pt(a, b, off)) for a, b in outer]
    i_ = [bm.verts.new(B.pt(a, b, off)) for a, b in inner]
    for k in range(4):
        q = [o[k], o[(k + 1) % 4], i_[(k + 1) % 4], i_[k]]
        if math.cos(th) < 0: q.reverse()
        bm.faces.new(q).material_index = mi

def build_details(B, M, coll):
    t = B.t; bm = bmesh.new()
    sides = (lambda a: a, lambda a: math.pi - a)
    dw, dh = t['win'][0] / 2, t['win'][1] / 2
    decks = [(t['win_z'], t['doors'])] + ([(t['win2_z'], t['doors2'])] if 'win2_z' in t else [])
    for k, (wz, doors) in enumerate(decks):
        th0 = math.asin(wz)
        dth = dh / B.Hh / math.cos(th0)
        door_th = th0 - (0.25 if k == 0 else 0.05) * dth * 4 / 4
        x = B.nl + (2.2 if k == 0 else 4.0)
        xe = B.L - B.tl + (1.2 if k == 0 else -3.0)
        blocked = [d for d, _ in doors] + [e[0] for e in t['exits']]
        while x < xe:
            if all(abs(x - d) > 0.9 for d in blocked):
                for f in sides: ellipse_on(bm, B, x, f(th0), dw, dth, 0.025, 0)
            x += t['pitch']
        for d, w in doors:  # door seams, 1.9 m tall
            ddh = 0.95 / B.Hh / math.cos(th0)
            for f in sides:
                frame_on(bm, B, d, f(door_th - 0.12), w / 2, ddh, 0.035, 0.035 / B.Hh, 0.02, 1)
                ellipse_on(bm, B, d, f(door_th + ddh * 0.35), 0.11, dth * 0.55, 0.03, 0)
        for (e,) in t['exits'] if k == 0 else []:
            for f in sides:
                frame_on(bm, B, e, f(th0 - 0.05), 0.27, 0.5 / B.Hh, 0.03, 0.03 / B.Hh, 0.02, 1)
                ellipse_on(bm, B, e, f(th0), dw, dth, 0.03, 0)
    # cockpit: windscreen + side windows (right side angles, mirrored)
    nl = B.nl
    xc = nl * (0.36 if 'mask' not in t else 0.30)
    if t.get('mask'):  # A350 "mask": a black band over the windscreen, tapering to a point behind the side windows
        x0, x1, x2 = xc - 0.03 * nl, xc + 0.165 * nl, xc + 0.34 * nl
        patch(bm, B, x0, x1, lambda x: rad(20), lambda x: rad(160), 0.012, 2, 6, 28)
        for f in sides:
            lo = lambda x, f=f: min(f(rad(20 + 14 * (x - x1) / (x2 - x1))), f(rad(62 - 26 * (x - x1) / (x2 - x1))))
            hi = lambda x, f=f: max(f(rad(20 + 14 * (x - x1) / (x2 - x1))), f(rad(62 - 26 * (x - x1) / (x2 - x1))))
            patch(bm, B, x1, x2, lo, hi, 0.012, 2, 6, 6)
    panes = [(0.00, 0.14, 61, 88.5), (0.02, 0.15, 39, 58), (0.10, 0.12, 25, 36)]
    for a, ln, t1, t2 in panes:
        x1, x2 = xc + a * nl, xc + (a + ln) * nl
        for f in sides:
            lo, hi = sorted((f(rad(t1)), f(rad(t2))))
            patch(bm, B, x1, x2, lambda x, lo=lo: lo, lambda x, hi=hi: hi, 0.03, 0, 3, 4)
    return new_obj('windows', bm, [M['glass'], M['line'], M['mask']], coll)

# ---------- lifting surfaces ----------
def airfoil(n=14):
    """Upper then lower surface, chord 0..1, thickness 1 (NACA 00xx shape, slight camber)."""
    cs = [(1 - math.cos(math.pi * i / n)) / 2 for i in range(n + 1)]
    th = lambda c: 5 * (0.2969 * c ** .5 - .1260 * c - .3516 * c ** 2 + .2843 * c ** 3 - .1015 * c ** 4)
    up = [(c, th(c) + 0.15 * math.sin(math.pi * c)) for c in cs]
    low = [(c, -th(c) + 0.08 * math.sin(math.pi * c)) for c in cs[1:-1]]
    return up[::-1] + low  # from trailing edge over the top to the leading edge, back underneath

AF = airfoil()

def surface(bm, stations, sign=1, mi=0):
    """stations: (Vector leading edge, chord, thickness ratio, roll angle phi in degrees)."""
    rings = []
    for le, c, tr, phi in stations:
        tn = Vector((-math.sin(rad(phi)), 0, math.cos(rad(phi))))
        rings.append([Vector((le.x * sign, le.y, le.z)) + Vector((0, c * u, 0)) + Vector((tn.x * sign, 0, tn.z)) * (v * tr * c) for u, v in AF])
    return loft(bm, rings, flip=(sign < 0), mi=mi)

def wing_stations(w, z_root, rootx):
    tan = math.tan(rad(w['sweep'])); dz = math.tan(rad(w['dih']))
    kx, kc = w['kink']; b = w['b']
    st = []
    for x in [rootx, kx * 0.5, kx, kx + (b - kx) * 0.33, kx + (b - kx) * 0.66, b]:
        c = w['root'] + (kc - w['root']) * x / kx if x <= kx else kc + (w['tip'] - kc) * (x - kx) / (b - kx)
        tr = w['t'][0] + (w['t'][1] - w['t'][0]) * x / b
        st.append((Vector((x, w['le'] + x * tan, z_root + x * dz)), c, tr, w['dih']))
    let = w.get('let')
    if let and let['kind'] != 'fence':
        le, c, tr, phi = st[-1]
        steps = 6
        for i in range(1, steps + 1):
            u = i / steps
            a = (u ** 0.7) * 82 if let['kind'] == 'sharklet' else 90 * (1 - (1 - u) ** 2)
            h = let['h'] * u
            out = let['h'] * (0.28 if let['kind'] == 'sharklet' else 0.45) * math.sin(math.pi / 2 * u)
            ch = c + (let['tip'] - c) * u
            back = (c - ch) * 0.9 + h * 0.55
            st.append((le + Vector((out, back, h)), ch, 0.09, w['dih'] + a))
    return st

def build_surfaces(B, M, coll):
    t = B.t; w = t['wing']
    bm = bmesh.new()
    zr = B.z0 + w['z'] * B.Hh
    st = wing_stations(w, zr, 0.0)
    for s in (1, -1): surface(bm, st, s, 0)
    wing = new_obj('wings', bm, [M['wing']], coll)
    if w.get('let') and w['let']['kind'] == 'fence':
        bm = bmesh.new()
        le, c, tr, phi = st[-1]
        f = w['let']
        fs = [(le + Vector((0, -0.4, -0.6)), f['chord'], 0.07, 90), (le + Vector((0, 0.15, f['h'])), f['tip'], 0.07, 90)]
        for s in (1, -1): surface(bm, [(Vector((p.x, p.y, p.z)), c2, tr2, 90) for p, c2, tr2, _ in fs], s, 0)
        new_obj('fences', bm, [M['tail']], coll)
    # horizontal tail
    h = t['ht']; bm = bmesh.new()
    ws, hs, zc = B.prof(h['s'])
    st = []
    for x in (0.0, h['b'] * 0.5, h['b']):
        c = h['root'] + (h['tip'] - h['root']) * x / h['b']
        st.append((Vector((x, B.y(h['s']) + x * math.tan(rad(h['sweep'])), B.z0 + zc + x * math.tan(rad(h['dih'])))), c, 0.11, h['dih']))
    for s in (1, -1): surface(bm, st, s, 0)
    new_obj('stabilizer', bm, [M['wing']], coll)
    # fin
    v = t['vt']; bm = bmesh.new()
    ws, hs, zc = B.prof(v['s'] + 0.5 * v['root'])
    ztop = B.z0 + zc + hs
    st = []
    for z, c in ((-0.8, v['root'] * 1.05), (0.0, v['root']), (v['h'] * 0.5, None), (v['h'], v['tip'])):
        cc = c if c else (v['root'] + v['tip']) / 2
        st.append((Vector((0, B.y(v['s']) + max(z, 0) * math.tan(rad(v['sweep'])), ztop + z)), cc, 0.11, 90))
    surface(bm, st, 1, 0)
    new_obj('fin', bm, [M['tail']], coll)
    return st

def wing_at(B, x):
    """Leading edge, chord and underside z of the wing at span x."""
    w = B.t['wing']; st = wing_stations(w, B.z0 + w['z'] * B.Hh, 0.0)[:6]
    for (a, ca, ta, _), (b, cb, tb, _) in zip(st, st[1:]):
        if a.x <= x <= b.x:
            u = (x - a.x) / (b.x - a.x)
            le = a.lerp(b, u); c = ca + (cb - ca) * u; tr = ta + (tb - ta) * u
            return le, c, le.z - 0.45 * tr * c
    raise ValueError(x)

# ---------- engines ----------
def nacelle(bm, x, ylead, zc, ln, D, sign):
    R = D / 2
    prof = [(0.00, 0.90), (0.03, 0.98), (0.12, 1.0), (0.45, 0.97), (0.75, 0.86), (0.92, 0.72), (1.0, 0.66)]
    N = 32
    ring = lambda y, r: [Vector((sign * x + r * math.cos(2 * math.pi * j / N), y, zc + r * math.sin(2 * math.pi * j / N))) for j in range(N)]
    # outer skin (white), lip in metal
    lip = loft(bm, [ring(ylead + ln * u, R * r) for u, r in prof[:3]], False, False, mi=1)
    loft(bm, [ring(ylead + ln * u, R * r) for u, r in prof[2:]], False, False, mi=0)
    # inlet wall and fan face
    loft(bm, [ring(ylead, R * 0.90), ring(ylead + 0.35, R * 0.84)], False, True, flip=True, mi=2)
    # core exhaust with a cone
    loft(bm, [ring(ylead + ln, R * 0.62), ring(ylead + ln + 0.06 * ln, R * 0.48), ring(ylead + ln + 0.18 * ln, R * 0.30)], False, False, mi=1)
    loft(bm, [ring(ylead + ln + 0.1 * ln, R * 0.34), ring(ylead + ln + 0.26 * ln, R * 0.05)], True, True, mi=2)

def build_engines(B, M, coll):
    bm = bmesh.new()
    for x, ln, D, ahead in B.t['eng']:
        le, c, zbot = wing_at(B, x)
        ylead = le.y - ahead * ln
        zc = zbot - D / 2 - 0.15 * D
        for s in (1, -1):
            nacelle(bm, x, ylead, zc, ln, D, s)
            # pylon: a vertical fin from the nacelle top to the wing underside
            surface(bm, [(Vector((x, ylead + 0.35 * ln, zc + D * 0.35)), 0.95 * ln, 0.12, 90),
                         (Vector((x, le.y - 0.25 * c, zbot + 0.25)), 0.9 * c, 0.12, 90)], s, 3)
    return new_obj('engines', bm, [M['paint'], M['metal'], M['dark'], M['wing']], coll)

# ---------- landing gear ----------
def cyl(bm, a, b, r, mi, n=14):
    d = (b - a).normalized()
    u = d.orthogonal().normalized(); v = d.cross(u)
    ring = lambda p: [p + (u * math.cos(2 * math.pi * k / n) + v * math.sin(2 * math.pi * k / n)) * r for k in range(n)]
    loft(bm, [ring(a), ring(b)], mi=mi)

def wheel(bm, c, r, wdt):
    cyl(bm, c - Vector((wdt / 2, 0, 0)), c + Vector((wdt / 2, 0, 0)), r, 0, 20)
    cyl(bm, c - Vector((wdt / 2 + 0.01, 0, 0)), c + Vector((wdt / 2 + 0.01, 0, 0)), r * 0.55, 1, 14)

def build_gear(B, M, coll):
    t = B.t; g = t['gear']; r = g['wheel']; bm = bmesh.new()
    zax = -GEAR + r; wdt = r * 0.75
    # nose gear: two wheels on a strut
    yn = B.y(t['nose_gear'])
    zfus = B.z0 + B.prof(t['nose_gear'])[2] - B.prof(t['nose_gear'])[1] * 0.9
    nr = r * 0.62; nz = -GEAR + nr
    for s in (1, -1): wheel(bm, Vector((s * (nr * 0.55 + 0.05), yn, nz)), nr, nr * 0.7)
    cyl(bm, Vector((0, yn, nz)), Vector((0, yn - 0.2, zfus + 0.3)), 0.09 * r / 0.57, 1)
    # main gear: one leg per side (2 wheels, or a bogie of 4 / 6)
    legs = [(g['track'], 0.0)]
    if g['bogie'] == 2: legs = [(g['track'] * 0.62, 1.6), (g['track'] * 1.55, -1.4)]  # A380: body + wing gear
    for lx, ly in legs:
        rows = [0.0] if g['bogie'] == 0 else ([-0.75 * r * 2.1 / 2, 0.75 * r * 2.1 / 2] if not (g['bogie'] == 2 and lx < g['track']) else [-1.1 * r * 2, 0, 1.1 * r * 2])
        for s in (1, -1):
            for dy in rows:
                for dx in (-1, 1):
                    wheel(bm, Vector((s * lx + dx * (wdt / 2 + 0.12), ly + dy, zax)), r, wdt)
            top = B.z0 - B.Hh * 0.55
            cyl(bm, Vector((s * lx, ly, zax)), Vector((s * lx * 0.97, ly + 0.1, top)), 0.14 * r / 0.57 + 0.04, 1)
            if len(rows) > 1:
                cyl(bm, Vector((s * lx, ly + rows[0], zax)), Vector((s * lx, ly + rows[-1], zax)), 0.08, 1)
    # belly fairing over the wing box
    w = t['wing']
    bm2 = bmesh.new()
    bmesh.ops.create_uvsphere(bm2, u_segments=32, v_segments=16, radius=1.0)
    for v in bm2.verts:
        v.co = Vector((v.co.x * B.R * 0.86, w['le'] + w['root'] * (0.5 + 0.78 * v.co.y), B.z0 - B.Hh * 0.70 + v.co.z * B.Hh * 0.36))
    new_obj('fairing', bm2, [M['belly']], coll)
    return new_obj('gear', bm, [M['tyre'], M['metal']], coll)

# ---------- assembly ----------
def build(key, export_dir=None):
    t = TYPES[key]
    name = 'Airbus ' + t['name']
    old = bpy.data.collections.get(name)
    if old:
        for o in list(old.objects): bpy.data.objects.remove(o)
        bpy.data.collections.remove(old)
    coll = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(coll)
    M = materials(t['tail']); B = Body(t)
    build_fuselage(B, M, coll); build_details(B, M, coll); build_surfaces(B, M, coll)
    build_engines(B, M, coll); build_gear(B, M, coll)
    # one mesh per aircraft: fewer draw calls in Cesium
    objs = list(coll.objects)
    with bpy.context.temp_override(active_object=objs[0], selected_editable_objects=objs, selected_objects=objs):
        bpy.ops.object.join()
    o = coll.objects[0]; o.name = t['name']
    if export_dir:
        for x in bpy.context.view_layer.objects: x.select_set(False)
        o.select_set(True); bpy.context.view_layer.objects.active = o
        bpy.ops.export_scene.gltf(filepath='%s/%s.glb' % (export_dir, key), export_format='GLB', use_selection=True,
                                  export_apply=True, export_yup=True)
    return o

def build_all(export_dir=None, gap=90):
    out = {}
    for i, k in enumerate(TYPES):
        o = build(k, export_dir)
        o.location.x = 0
        out[k] = dict(tris=sum(len(p.vertices) - 2 for p in o.data.polygons), dims=[round(d, 2) for d in o.dimensions])
    return out
