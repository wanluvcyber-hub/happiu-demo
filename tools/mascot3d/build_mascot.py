"""
HappiU mascot — procedural 3D clay elephant, animated, rendered headless in Blender.

Usage (Blender runs inside a flatpak sandbox, so keep every path under $HOME):
  flatpak run org.blender.Blender -b -P tools/mascot3d/build_mascot.py -- \
      --mode still --frames 1,18,36,54 --out tools/mascot3d/out/still
  flatpak run org.blender.Blender -b -P tools/mascot3d/build_mascot.py -- \
      --mode anim --out tools/mascot3d/out/frames

The loop is N_FRAMES long and every motion is a whole-number harmonic of the
loop, so frame N_FRAMES+1 == frame 1 (seamless loop).
"""
import bpy, bmesh, math, sys, os, argparse
from mathutils import Vector, Matrix, Euler

N_FRAMES = 72          # 3 s @ 24 fps
FPS = 24

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--mode", default="still", choices=["still", "anim"])
ap.add_argument("--pose", default="wave",
                choices=["rest", "wave", "search", "celebrate", "confused", "think", "stop"])
ap.add_argument("--frames", default="1")
ap.add_argument("--out", default="//out/still")
ap.add_argument("--res", type=int, default=640)      # render width in px
ap.add_argument("--samples", type=int, default=48)
ap.add_argument("--save-blend", default="")
ap.add_argument("--inspect", action="store_true",
                help="print world-space facts (hands, head, feet) for --frames instead of rendering")
ap.add_argument("--solve", default="",
                help="'side:x,y,z' (side L|R): search shoulder/elbow angles that put the hand at x,y,z")
args = ap.parse_args(argv)

# ----------------------------------------------------------------- scene reset
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def srgb(hex_):
    """'#rrggbb' sRGB -> linear RGBA tuple."""
    h = hex_.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [(x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return (*lin, 1.0)


def clay(name, hex_, rough=0.62, sss=0.12, spec=0.35, sheen=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = srgb(hex_)
    b.inputs["Roughness"].default_value = rough
    for k, v in (("Subsurface Weight", sss), ("Specular IOR Level", spec),
                 ("Sheen Weight", sheen)):
        try:
            b.inputs[k].default_value = v
        except KeyError:
            pass
    try:
        b.inputs["Subsurface Radius"].default_value = (0.25, 0.18, 0.12)
        b.inputs["Subsurface Scale"].default_value = 0.08
    except KeyError:
        pass
    return m


# --------------------------------------------------------------- palette (from
# the clay landing art: soft grey skin, orange hoodie, sage backpack, gold tassel)
M = {
    "skin":   clay("skin",   "#9b9ea6", 0.66, 0.10),
    "ear_in": clay("ear_in", "#e9a39a", 0.7, 0.14),
    "hoodie": clay("hoodie", "#f08a3c", 0.7, 0.05, sheen=0.3),
    "hoodie2": clay("hoodie2", "#f59a4e", 0.7, 0.05, sheen=0.3),
    "pack":   clay("pack",   "#8fb59c", 0.72, 0.04),
    "pack_d": clay("pack_d", "#6f9a80", 0.72, 0.04),
    "cap":    clay("cap",    "#2c2c30", 0.5, 0.0, 0.4),
    "gold":   clay("gold",   "#f0a53a", 0.45, 0.05, 0.5),
    "white":  clay("white",  "#f4efe6", 0.7, 0.05),
    "eye_w":  clay("eye_w",  "#fbf7f0", 0.25, 0.0, 0.6),
    "iris":   clay("iris",   "#3a2218", 0.2, 0.0, 0.6),
    "pupil":  clay("pupil",  "#0a0707", 0.15, 0.0, 0.6),
    "hilite": clay("hilite", "#ffffff", 0.1, 0.0, 0.5),
    "mouth":  clay("mouth",  "#9c3a3c", 0.5, 0.1),
    "tongue": clay("tongue", "#f08c86", 0.55, 0.1),
    "cheek":  clay("cheek",  "#f2a49b", 0.7, 0.1),
    "phone":  clay("phone",  "#2a2b2f", 0.28, 0.0, 0.6),
    "brow":   clay("brow",   "#4a3a33", 0.6, 0.0),
    "screen": clay("screen", "#0e0f12", 0.08, 0.0, 0.8),
}


# ----------------------------------------------------------------- primitives
def smooth(obj, subsurf=0):
    me = obj.data
    try:
        me.shade_smooth()
    except Exception:
        for p in me.polygons:
            p.use_smooth = True
    if subsurf:
        s = obj.modifiers.new("sub", "SUBSURF")
        s.levels = subsurf
        s.render_levels = subsurf


def place(obj, mat, parent):
    obj.data.materials.append(mat)
    if parent is not None:
        obj.parent = parent
        obj.matrix_parent_inverse = parent.matrix_world.inverted()
    return obj


def empty(name, loc, parent=None):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = "PLAIN_AXES"
    e.empty_display_size = 0.05
    scene.collection.objects.link(e)
    e.location = loc
    bpy.context.view_layer.update()
    if parent is not None:
        e.parent = parent
        e.matrix_parent_inverse = parent.matrix_world.inverted()
    return e


def ball(name, loc, scale, mat, parent=None, rot=(0, 0, 0), seg=48, rings=24, r=1.0):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, radius=r,
                                          location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = scale
    smooth(o)
    return place(o, mat, parent)


def pillow(name, loc, size, mat, parent=None, rot=(0, 0, 0), bevel=0.05, seg=5):
    """Rounded box (clay slab). size = half extents."""
    bpy.ops.mesh.primitive_cube_add(size=2, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    b = o.modifiers.new("bev", "BEVEL")
    b.width = bevel
    b.segments = seg
    b.limit_method = "NONE"
    s = o.modifiers.new("sub", "SUBSURF")
    s.levels = 1
    s.render_levels = 2
    smooth(o)
    return place(o, mat, parent)


def cyl(name, loc, radius, depth, mat, parent=None, rot=(0, 0, 0), bevel=0.03, verts=48):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth,
                                         location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    b = o.modifiers.new("bev", "BEVEL")
    b.width = bevel
    b.segments = 4
    b.limit_method = "ANGLE"
    smooth(o)
    return place(o, mat, parent)


def catmull(pts, radii, per_seg=6):
    P = [Vector(p) for p in pts]
    out, rad = [], []
    n = len(P)
    for i in range(n - 1):
        p0 = P[max(i - 1, 0)]
        p1, p2 = P[i], P[i + 1]
        p3 = P[min(i + 2, n - 1)]
        for j in range(per_seg):
            t = j / per_seg
            t2, t3 = t * t, t * t * t
            q = 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
                       (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
            out.append(q)
            rad.append(radii[i] * (1 - t) + radii[i + 1] * t)
    out.append(P[-1])
    rad.append(radii[-1])
    return out, rad


def tube(name, pts, radii, mat, parent=None, sides=24, cap_start=True, cap_end=True,
         subsurf=1, per_seg=6):
    path, rad = catmull(pts, radii, per_seg)
    bm = bmesh.new()
    rings = []
    prev_n = None
    for i, p in enumerate(path):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        if prev_n is None:
            a = Vector((0, 1, 0)) if abs(t.y) < 0.9 else Vector((1, 0, 0))
            nrm = t.cross(a).normalized()
        else:
            nrm = (prev_n - prev_n.dot(t) * t).normalized()
        prev_n = nrm
        bino = t.cross(nrm)
        ring = []
        for k in range(sides):
            ang = 2 * math.pi * k / sides
            ring.append(bm.verts.new(p + (nrm * math.cos(ang) + bino * math.sin(ang)) * rad[i]))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for k in range(sides):
            bm.faces.new((rings[i][k], rings[i][(k + 1) % sides],
                          rings[i + 1][(k + 1) % sides], rings[i + 1][k]))
    if cap_start:
        t0 = (path[0] - path[1]).normalized()
        tip = bm.verts.new(path[0] + t0 * rad[0] * 0.55)
        for k in range(sides):
            bm.faces.new((rings[0][(k + 1) % sides], rings[0][k], tip))
    if cap_end:
        t1 = (path[-1] - path[-2]).normalized()
        tip = bm.verts.new(path[-1] + t1 * rad[-1] * 0.55)
        for k in range(sides):
            bm.faces.new((rings[-1][k], rings[-1][(k + 1) % sides], tip))
    bm.normal_update()
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    smooth(o, subsurf)
    return place(o, mat, parent)


# ===================================================================== BUILD
root = empty("Root", (0, 0, 0))

# Proportions follow the clay landing art (img/extracted/js-4637ca27e2b7.webp):
# big round head, compact pear-shaped hoodie torso, short thick legs close
# together, phone in the screen-left hand, other hand on the backpack strap.
# Blender: -Y faces the camera, +X is screen-right.

# ---- torso (hoodie): small and rounded so the head dominates (chibi) ---------
ball("torso", (0, 0.02, 0.52), (0.48, 0.38, 0.44), M["hoodie"], root)
ball("belly", (0, -0.04, 0.34), (0.50, 0.38, 0.30), M["hoodie"], root)
ball("hood", (0, 0.20, 0.92), (0.38, 0.22, 0.15), M["hoodie2"], root)             # hood roll behind neck
pillow("pocket", (0, -0.40, 0.28), (0.22, 0.04, 0.085), M["hoodie2"], root, rot=(math.radians(-14), 0, 0), bevel=0.04)
for s in (-1, 1):                                                                 # drawstrings
    tube(f"string{s}", [(0.08 * s, -0.33, 0.84), (0.09 * s, -0.39, 0.72), (0.09 * s, -0.41, 0.64)],
         [0.018, 0.018, 0.018], M["white"], root, sides=12, subsurf=0)
    ball(f"stringend{s}", (0.09 * s, -0.42, 0.61), (0.034, 0.034, 0.042), M["white"], root, seg=16, rings=10)

# ---- backpack: centred behind the body, two straps over both shoulders ------
pillow("pack", (0, 0.36, 0.50), (0.50, 0.18, 0.36), M["pack"], root, bevel=0.16)
for s in (-1, 1):
    tube(f"strap{s}", [(0.25 * s, 0.10, 0.93), (0.27 * s, -0.22, 0.86), (0.29 * s, -0.35, 0.62), (0.30 * s, -0.33, 0.36)],
         [0.042, 0.042, 0.042, 0.042], M["pack_d"], root, sides=12, subsurf=1)

# ---- legs / feet: short and stubby -------------------------------------------
for s in (-1, 1):
    tube(f"leg{s}", [(0.18 * s, 0.0, 0.18), (0.18 * s, -0.01, 0.02), (0.18 * s, -0.02, -0.12)],
         [0.19, 0.195, 0.20], M["skin"], root, sides=28, cap_start=False, cap_end=False)
    ball(f"foot{s}", (0.18 * s, -0.05, -0.17), (0.21, 0.23, 0.10), M["skin"], root)

# ---- neck group (everything on the head rotates about the neck) ----------------
neck = empty("Neck", (0, 0, 0.95), root)

HEAD_C = (0, 0, 1.50)
ball("head", HEAD_C, (0.68, 0.58, 0.58), M["skin"], neck, seg=64, rings=32)
ball("chin", (0, -0.12, 1.12), (0.42, 0.34, 0.26), M["skin"], neck)       # fuller lower face
for s in (-1, 1):                                                          # round baby cheeks
    ball(f"jowl{s}", (0.30 * s, -0.22, 1.22), (0.32, 0.30, 0.26), M["skin"], neck)

# ears — hinge empties sit at the head side, ear meshes are offset outward
EAR_Z = 1.52
ears = {}
for s, name in ((1, "R"), (-1, "L")):
    hinge = empty(f"ear{name}", (0.52 * s, 0.06, EAR_Z), neck)
    rz = math.radians(10 * s)            # almost facing the camera: round, open ears
    c = Vector((0.80 * s, 0.12, EAR_Z - 0.06))
    ball(f"earout{name}", c, (0.40, 0.08, 0.42), M["skin"], hinge, rot=(math.radians(-6), 0, rz))
    ball(f"earin{name}", c + Vector((-0.02 * s, -0.05, -0.02)), (0.30, 0.05, 0.32), M["ear_in"], hinge,
         rot=(math.radians(-6), 0, rz))
    ears[name] = hinge

# eyes + brows
EYE_Y = -0.535
eye_pivots = []
for s in (-1, 1):
    e = empty(f"eye{s}", (0.25 * s, EYE_Y, 1.53), neck)
    ball(f"eyew{s}", (0.25 * s, EYE_Y, 1.53), (0.125, 0.05, 0.145), M["eye_w"], e, seg=32, rings=16)
    ball(f"iris{s}", (0.25 * s + 0.012, EYE_Y - 0.034, 1.525), (0.10, 0.035, 0.12), M["iris"], e, seg=32, rings=16)
    ball(f"pupil{s}", (0.25 * s + 0.014, EYE_Y - 0.052, 1.525), (0.056, 0.02, 0.07), M["pupil"], e, seg=24, rings=12)
    ball(f"hilite{s}", (0.25 * s + 0.036, EYE_Y - 0.064, 1.575), (0.03, 0.012, 0.034), M["hilite"], e, seg=16, rings=8)
    eye_pivots.append(e)
    ball(f"cheek{s}", (0.40 * s, -0.47, 1.30), (0.09, 0.03, 0.06), M["cheek"], neck, seg=24, rings=12,
         rot=(0, 0, math.radians(22 * s)))
brows = []
for s in (-1, 1):
    bp = empty(f"brow{s}", (0.25 * s, -0.49, 1.74), neck)
    tube(f"browm{s}", [(0.16 * s, -0.49, 1.72), (0.25 * s, -0.51, 1.75), (0.33 * s, -0.48, 1.725)],
         [0.022, 0.026, 0.02], M["brow"], bp, sides=12, subsurf=1)
    brows.append(bp)

# mouth (big open smile, screen-right of the trunk root)
mouth = empty("mouthPiv", (0.18, -0.50, 1.18), neck)
ball("upperlip", (0.17, -0.50, 1.19), (0.15, 0.09, 0.05), M["skin"], mouth, rot=(0, math.radians(-10), 0))
ball("mouth", (0.17, -0.50, 1.15), (0.12, 0.05, 0.075), M["mouth"], mouth, rot=(0, math.radians(-10), 0), seg=32, rings=16)
ball("tongue", (0.18, -0.535, 1.115), (0.065, 0.03, 0.036), M["tongue"], mouth, seg=24, rings=12)

# trunk: down from between the eyes, then out to screen-left and curling up
trunk_piv = empty("trunk", (0.0, -0.48, 1.42), neck)
tpts = [(0.00, -0.56, 1.42), (-0.06, -0.70, 1.29), (-0.20, -0.76, 1.21),
        (-0.36, -0.73, 1.24), (-0.46, -0.66, 1.35)]
trad = [0.165, 0.15, 0.13, 0.115, 0.10]
tube("trunk_mesh", tpts, trad, M["skin"], trunk_piv, sides=28, subsurf=1, per_seg=8)

# graduation cap
cap_tilt = (math.radians(-9), math.radians(5), math.radians(7))
cap = empty("cap", (0, 0, 2.02), neck)
cyl("cap_base", (0, 0.02, 2.05), 0.46, 0.30, M["cap"], cap, bevel=0.05)
pillow("cap_board", (0, 0.0, 2.27), (0.70, 0.70, 0.035), M["cap"], cap,
       rot=cap_tilt, bevel=0.03)
ball("cap_button", (0, -0.02, 2.32), (0.05, 0.05, 0.03), M["gold"], cap, seg=16, rings=8)
tube("cap_cord", [(0, -0.02, 2.31), (0.32, -0.10, 2.29), (0.60, -0.12, 2.19), (0.68, -0.10, 2.04)],
     [0.02, 0.02, 0.02, 0.02], M["gold"], cap, sides=10, subsurf=0)
tassel = empty("tassel", (0.68, -0.10, 2.04), cap)
tube("tassel_body", [(0.68, -0.10, 2.05), (0.68, -0.10, 1.92)], [0.04, 0.045], M["gold"], tassel,
     sides=16, subsurf=0)
tube("tassel_fringe", [(0.68, -0.10, 1.92), (0.68, -0.10, 1.74)], [0.07, 0.04], M["gold"], tassel,
     sides=16, subsurf=1)


# ---- arms ------------------------------------------------------------------
def arm(tag, S, E, W, kind):
    """shoulder pivot -> upper arm -> elbow pivot -> forearm -> wrist pivot -> hand.
    The hand is built along the forearm direction, so wherever the forearm
    points, the fingers follow (forearm up = waving hand)."""
    S, E, W = Vector(S), Vector(E), Vector(W)
    sp = empty(f"shoulderPiv{tag}", S, root)
    ball(f"shoulder{tag}", S, (0.14, 0.14, 0.14), M["hoodie"], sp, seg=32, rings=16)
    tube(f"upperarm{tag}", [S, (S + E) / 2, E], [0.14, 0.135, 0.13], M["hoodie"], sp,
         sides=24, cap_start=False, cap_end=False)
    ep = empty(f"elbow{tag}", E, sp)
    ball(f"elbowjoint{tag}", E, (0.13, 0.13, 0.13), M["hoodie"], ep, seg=24, rings=12)
    tube(f"forearm{tag}", [E, (E + W) / 2, W], [0.13, 0.125, 0.12], M["hoodie"], ep,
         sides=24, cap_start=False, cap_end=False)
    ball(f"cuff{tag}", W, (0.13, 0.13, 0.13), M["hoodie2"], ep, seg=24, rings=12)
    wp = empty(f"wrist{tag}", W, ep)
    d = (W - E).normalized()
    u = d.cross(Vector((0, -1, 0)))
    u = u.normalized() if u.length > 1e-4 else Vector((1, 0, 0))
    H = W + d * 0.12
    if kind == "open":
        ball(f"palm{tag}", H, (0.125, 0.10, 0.125), M["skin"], wp, seg=32, rings=16)
        for i, k in enumerate((-0.075, 0.0, 0.075)):
            base = H + d * 0.06 + u * k
            tube(f"finger{tag}{i}", [base, base + d * 0.08 + u * k * 0.25, base + d * 0.15 + u * k * 0.45],
                 [0.052, 0.05, 0.045], M["skin"], wp, sides=14, subsurf=1)
        tube(f"thumb{tag}", [H - u * 0.09, H - u * 0.16 + d * 0.04 + Vector((0, -0.03, 0)),
                             H - u * 0.19 + d * 0.11 + Vector((0, -0.05, 0))],
             [0.052, 0.048, 0.042], M["skin"], wp, sides=14, subsurf=1)
    else:  # phone held upright in a fist
        ball(f"fist{tag}", H, (0.125, 0.115, 0.125), M["skin"], wp, seg=32, rings=16)
        P = H + Vector((0.02, -0.08, 0.20))
        rot = (math.radians(-8), math.radians(6), math.radians(14))
        pillow("phone", P, (0.15, 0.028, 0.27), M["phone"], wp, rot=rot, bevel=0.045)
        pillow("phone_screen", P + Vector((0, -0.03, 0)), (0.128, 0.004, 0.25), M["screen"], wp, rot=rot, bevel=0.03)
        tube(f"thumb{tag}", [H + Vector((0.10, -0.05, 0.0)), H + Vector((0.08, -0.12, 0.08)),
                             H + Vector((0.03, -0.13, 0.14))], [0.05, 0.046, 0.04], M["skin"], wp, sides=14, subsurf=1)
    return sp, ep, wp


# screen-left: holds the phone at chest height; screen-right: grips the strap
shoulderL, elbowL, wristL = arm("L", (-0.44, -0.02, 0.80), (-0.60, -0.14, 0.50), (-0.62, -0.44, 0.62), "phone")
shoulderR, elbowR, wristR = arm("R", (0.44, -0.02, 0.80), (0.58, -0.12, 0.48), (0.36, -0.44, 0.55), "open")

# base arm angles per pose (shoulder xyz, elbow y), found with --solve
Z = ((0, 0, 0), 0.0)
ARM_BASE = {
    "rest":      {"R": Z, "L": Z},
    "wave":      {"R": ((-0.785, -0.382, 0.349), 2.040), "L": Z},
    "search":    {"R": ((-1.331, 0.971, -0.502), -1.047), "L": Z},
    "celebrate": {"R": ((-2.269, 0.109, -0.273), -2.214), "L": ((-2.149, -0.164, 0.480), -2.520)},
    "confused":  {"R": ((-1.996, -0.109, -0.011), -2.062), "L": Z},
    "think":     {"R": ((-0.971, 1.091, -0.524), -0.622), "L": Z},
    "stop":      {"R": ((-0.960, 0.600, 0.524), -0.829), "L": Z},
}


def set_arm(side, sh_rot, el_y):
    sp, ep = (shoulderL, elbowL) if side == "L" else (shoulderR, elbowR)
    sp.rotation_euler = sh_rot
    ep.rotation_euler = (0, el_y, 0)


# magnifying glass (search pose only): built while the arm is in its search
# position so it parents to the wrist in the right place.
if args.pose == "search" and "search" in ARM_BASE:
    glass = clay("glass", "#dff1f5", 0.05, 0.0, 0.6)
    glass.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value = 0.35
    try:
        glass.surface_render_method = "BLENDED"
    except Exception:
        pass
    set_arm("R", *ARM_BASE["search"]["R"])
    bpy.context.view_layer.update()
    pw = bpy.data.objects["palmR"].matrix_world.translation.copy()
    ring_c = pw + Vector((-0.10, -0.12, 0.42))
    tube("mag_handle", [pw + Vector((0, -0.08, -0.06)), pw + Vector((-0.04, -0.10, 0.12)),
                        ring_c + Vector((0, 0, -0.22))], [0.05, 0.05, 0.046], M["gold"], wristR, sides=16)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.20, minor_radius=0.042, major_segments=48, minor_segments=16,
                                     location=ring_c, rotation=(math.radians(90), 0, 0))
    ring = bpy.context.active_object
    ring.name = "mag_ring"
    smooth(ring, 1)
    place(ring, M["hoodie"], wristR)
    cyl("mag_lens", ring_c, 0.185, 0.02, glass, wristR, rot=(math.radians(90), 0, 0), bevel=0.0)
    set_arm("R", (0, 0, 0), 0.0)
    bpy.context.view_layer.update()

# ================================================================== CAMERA/LIGHT
cam_data = bpy.data.cameras.new("cam")
cam_data.lens = 82
cam_data.sensor_width = 36
cam = bpy.data.objects.new("cam", cam_data)
scene.collection.objects.link(cam)
cam.location = (0.0, -7.7, 1.75)
tgt = empty("camtarget", (0.0, 0.0, 1.14))
con = cam.constraints.new("TRACK_TO")
con.target = tgt
con.track_axis = "TRACK_NEGATIVE_Z"
con.up_axis = "UP_Y"
scene.camera = cam


def area(name, loc, energy, size, color=(1, 1, 1)):
    d = bpy.data.lights.new(name, "AREA")
    d.energy = energy
    d.size = size
    d.color = color
    o = bpy.data.objects.new(name, d)
    scene.collection.objects.link(o)
    o.location = loc
    c = o.constraints.new("TRACK_TO")
    c.target = tgt
    c.track_axis = "TRACK_NEGATIVE_Z"
    c.up_axis = "UP_Y"
    return o


area("key", (-3.2, -4.6, 5.0), 520, 4.0, (1.0, 0.96, 0.92))
area("fill", (4.0, -4.0, 2.2), 190, 5.0, (0.92, 0.95, 1.0))
area("rim", (1.5, 4.5, 4.2), 330, 3.0, (1.0, 0.95, 0.9))

world = bpy.data.worlds.new("w")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs["Color"].default_value = (0.95, 0.93, 0.9, 1)
bg.inputs["Strength"].default_value = 0.32

# ===================================================================== RENDER
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = args.samples
scene.cycles.use_denoising = True
try:
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
except Exception:
    pass
scene.render.film_transparent = True
scene.view_settings.view_transform = "Standard"
scene.view_settings.look = "None"
scene.render.resolution_x = args.res
scene.render.resolution_y = int(args.res * 1.0)
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.fps = FPS
scene.frame_start = 1
scene.frame_end = N_FRAMES

# ================================================================== ANIMATION
TAU = 2 * math.pi
BLINK = {50: 0.55, 51: 0.12, 52: 0.12, 53: 0.55}


def key(obj, f, **kw):
    for path, val in kw.items():
        if path == "loc":
            obj.location = val
            obj.keyframe_insert("location", frame=f)
        elif path == "rot":
            obj.rotation_euler = val
            obj.keyframe_insert("rotation_euler", frame=f)
        elif path == "scl":
            obj.scale = val
            obj.keyframe_insert("scale", frame=f)


EYE_HOME = [e.location.copy() for e in eye_pivots]


def eyes(f, dx=0.0, dz=0.0, blink=True):
    bz = BLINK.get(f, 1.0) if blink else 1.0
    for e, h in zip(eye_pivots, EYE_HOME):
        key(e, f, loc=(h.x + dx, h.y, h.z + dz), scl=(1, 1, bz))


def brow(f, lift=0.0, tilt=0.0):
    for s, bp in zip((-1, 1), brows):
        key(bp, f, rot=(0, tilt * s, 0), scl=(1, 1, 1))


def arms(f, pose, dR=(0, 0, 0, 0), dL=(0, 0, 0, 0)):
    """Key both arms at the pose's solved base angles plus small offsets."""
    base = ARM_BASE.get(pose, ARM_BASE["rest"])
    for side, sp, ep, d in (("R", shoulderR, elbowR, dR), ("L", shoulderL, elbowL, dL)):
        (sx, sy, sz), ey = base[side]
        key(sp, f, rot=(sx + d[0], sy + d[1], sz + d[2]))
        key(ep, f, rot=(0, ey + d[3], 0))
    key(wristR, f, rot=(0, 0, 0))
    key(wristL, f, rot=(0, 0, 0))


def idle_head(f, t, amp=1.0):
    key(neck, f, loc=(0, 0, 0.95), rot=(0.025 * amp * math.sin(2 * t), 0.04 * amp * math.sin(t - 0.8),
                                       0.05 * amp * math.sin(t + 1.0)))


def pose_rest(f, p, t):
    key(root, f, loc=(0, 0, 0.015 * math.sin(t)), rot=(0, 0, 0.02 * math.sin(t + 0.6)), scl=(1, 1, 1))
    idle_head(f, t)
    key(ears["R"], f, rot=(0, 0, 0.06 * math.sin(t - 1.4)))
    key(ears["L"], f, rot=(0, 0, -0.06 * math.sin(t - 0.9)))
    key(trunk_piv, f, rot=(0.04 * math.sin(2 * t), 0, 0.05 * math.sin(t - 0.5)))
    key(tassel, f, rot=(0.08 * math.sin(2 * t + 0.4), 0.12 * math.sin(t - 1.6), 0))
    key(mouth, f, scl=(1, 1, 1))
    brow(f)
    eyes(f)
    arms(f, "rest", dL=(0.03 * math.sin(t), 0, 0, 0))


def pose_wave(f, p, t):
    env = math.sin(math.pi * p) ** 0.7            # wave happens mid-loop, eases in/out
    sw = math.sin(3 * t)                           # 3 waves per loop
    key(root, f, loc=(0, 0, 0.018 * math.sin(t)), rot=(0, 0, 0.025 * math.sin(t + 0.6)), scl=(1, 1, 1))
    key(neck, f, loc=(0, 0, 0.95), rot=(0.025 * math.sin(2 * t), -0.05 + 0.04 * math.sin(t - 0.8),
                                       0.05 * math.sin(t + 1.0) + 0.03 * env * sw))
    key(ears["R"], f, rot=(0, 0, 0.07 * math.sin(t - 1.4) + 0.04 * env * math.sin(3 * t + 0.5)))
    key(ears["L"], f, rot=(0, 0, -0.07 * math.sin(t - 0.9) - 0.04 * env * math.sin(3 * t + 0.9)))
    key(trunk_piv, f, rot=(0.05 * math.sin(2 * t), 0, 0.06 * math.sin(t - 0.5) + 0.03 * math.sin(2 * t + 1)))
    key(tassel, f, rot=(0.10 * math.sin(2 * t + 0.4), 0.16 * math.sin(t - 1.6) + 0.08 * env * sw, 0))
    key(mouth, f, scl=(1, 1, 1))
    brow(f)
    eyes(f)
    arms(f, "wave", dR=(0, 0.30 * env * sw, 0, 0.10 * env * sw))


def pose_search(f, p, t):
    """Peers through a magnifier, scanning left/right; loading / searching."""
    scan = math.sin(t)
    key(root, f, loc=(0, 0, 0.015 * math.sin(2 * t)), rot=(0, 0, 0.05 * scan), scl=(1, 1, 1))
    key(neck, f, loc=(0, 0, 0.95), rot=(-0.04 + 0.02 * math.sin(2 * t), 0.03 * scan, 0.20 * scan))
    key(ears["R"], f, rot=(0, 0, 0.06 * math.sin(t - 1.2)))
    key(ears["L"], f, rot=(0, 0, -0.06 * math.sin(t - 0.7)))
    key(trunk_piv, f, rot=(0.04 * math.sin(2 * t), 0, 0.08 * math.sin(t - 0.6)))
    key(tassel, f, rot=(0.08 * math.sin(2 * t + 0.4), 0.20 * math.sin(t - 1.4), 0))
    key(mouth, f, scl=(0.7, 1, 0.7))
    brow(f, tilt=0.12)
    eyes(f, dx=0.02 * scan)
    arms(f, "search", dR=(0, 0, 0.16 * scan, 0))


def pose_celebrate(f, p, t):
    """Three happy hops per loop, both arms up; success / applied / checked in."""
    hop = abs(math.sin(1.5 * t))                     # 3 humps over the loop
    land = (1 - hop) ** 6
    key(root, f, loc=(0, 0, 0.16 * hop), rot=(0, 0, 0.03 * math.sin(3 * t)),
        scl=(1 + 0.05 * land, 1 + 0.05 * land, 1 - 0.07 * land))
    key(neck, f, loc=(0, 0, 0.95), rot=(-0.08 + 0.05 * hop, 0.05 * math.sin(3 * t), 0))
    key(ears["R"], f, rot=(0, 0, 0.18 * math.sin(6 * t)))
    key(ears["L"], f, rot=(0, 0, -0.18 * math.sin(6 * t + 0.4)))
    key(trunk_piv, f, rot=(-0.15 - 0.08 * hop, 0, 0.06 * math.sin(3 * t)))
    key(tassel, f, rot=(0.30 * (1 - hop), 0.15 * math.sin(3 * t), 0))
    key(mouth, f, scl=(1.15, 1, 1.25))
    brow(f)
    eyes(f, dz=0.006)
    arms(f, "celebrate", dR=(0, -0.10 * hop, 0, 0.12 * math.sin(3 * t)), dL=(0, 0.10 * hop, 0, -0.12 * math.sin(3 * t)))


def pose_confused(f, p, t):
    """Head tilt + scratching head; empty states / no results."""
    key(root, f, loc=(0, 0, 0.012 * math.sin(t)), rot=(0, 0, 0), scl=(1, 1, 1))
    key(neck, f, loc=(0, 0, 0.95), rot=(0.03 * math.sin(t), 0.16 + 0.03 * math.sin(t), 0.04 * math.sin(t + 1)))
    key(ears["R"], f, rot=(0, 0, -0.10 + 0.03 * math.sin(t)))
    key(ears["L"], f, rot=(0, 0, 0.10 - 0.03 * math.sin(t)))
    key(trunk_piv, f, rot=(0.08, 0, -0.06 + 0.05 * math.sin(t)))
    key(tassel, f, rot=(0.05 * math.sin(2 * t), 0.25 + 0.08 * math.sin(t), 0))
    key(mouth, f, scl=(0.55, 1, 0.45))
    brow(f, tilt=-0.18)
    eyes(f, dx=-0.02, dz=0.012)
    arms(f, "confused", dR=(0, 0.06 * math.sin(6 * t), 0, 0.10 * math.sin(6 * t)))


def pose_stop(f, p, t):
    """Palm out toward the viewer + gentle head shake; schedule clash / warning."""
    env = math.sin(math.pi * p) ** 0.6
    key(root, f, loc=(0, 0, 0.01 * math.sin(t)), rot=(0, 0, 0), scl=(1, 1, 1))
    key(neck, f, loc=(0, 0, 0.95), rot=(0.02, 0, 0.14 * env * math.sin(4 * t)))
    key(ears["R"], f, rot=(0, 0, 0.12 * env * math.sin(4 * t + 0.6)))
    key(ears["L"], f, rot=(0, 0, 0.12 * env * math.sin(4 * t + 0.6)))
    key(trunk_piv, f, rot=(-0.10, 0, 0.04 * math.sin(2 * t)))
    key(tassel, f, rot=(0.05 * math.sin(2 * t), 0.18 * env * math.sin(4 * t - 0.8), 0))
    key(mouth, f, scl=(0.75, 1, 0.55))
    brow(f, tilt=-0.15)
    eyes(f)
    arms(f, "stop", dR=(0.04 * math.sin(4 * t), 0, 0, 0))


def pose_think(f, p, t):
    """Hand to chin, eyes up, slow nod; processing / thinking."""
    key(root, f, loc=(0, 0, 0.012 * math.sin(t)), rot=(0, 0, 0.02 * math.sin(t)), scl=(1, 1, 1))
    key(neck, f, loc=(0, 0, 0.95), rot=(-0.06 + 0.03 * math.sin(2 * t), -0.08, 0.04 * math.sin(t)))
    key(ears["R"], f, rot=(0, 0, 0.05 * math.sin(t - 1.2)))
    key(ears["L"], f, rot=(0, 0, -0.05 * math.sin(t - 0.7)))
    key(trunk_piv, f, rot=(0.03 * math.sin(2 * t), 0, 0.05 * math.sin(t - 0.6)))
    key(tassel, f, rot=(0.06 * math.sin(2 * t + 0.4), 0.12 * math.sin(t - 1.4), 0))
    key(mouth, f, scl=(0.6, 1, 0.5))
    brow(f, tilt=0.10)
    eyes(f, dx=0.015, dz=0.02)
    arms(f, "think", dR=(0, 0, 0, 0.06 * math.sin(2 * t)))


POSES = {"think": pose_think, "rest": pose_rest, "wave": pose_wave, "search": pose_search, "celebrate": pose_celebrate,
         "confused": pose_confused, "stop": pose_stop}


def pose(f):
    p = (f - 1) / N_FRAMES
    POSES[args.pose](f, p, TAU * p)


for f in range(1, N_FRAMES + 1):
    pose(f)



# ================================================================ INSPECTION
def wbox(name):
    o = bpy.data.objects[name]
    dg = bpy.context.evaluated_depsgraph_get()
    pts = [o.evaluated_get(dg).matrix_world @ Vector(c) for c in o.evaluated_get(dg).bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


def centre(name):
    lo, hi = wbox(name)
    return (lo + hi) / 2


def overlap(a, b):
    (al, ah), (bl, bh) = wbox(a), wbox(b)
    return all(al[i] < bh[i] and bl[i] < ah[i] for i in range(3))


def facts(fr):
    scene.frame_set(fr)
    bpy.context.view_layer.update()
    r = lambda v: [round(x, 3) for x in v]
    feet = min(wbox(f"foot{s}")[0].z for s in (-1, 1))
    head_lo, head_hi = wbox("head")
    out = {"frame": fr, "palmR": r(centre("palmR")), "fistL": r(centre("fistL")),
           "phone": r(centre("phone")), "head": r(centre("head")), "head_top": round(head_hi.z, 3),
           "feet_min_z": round(feet, 3),
           "palmR_hits": [n for n in ("head", "earoutL", "earoutR", "trunk_mesh", "cap_board", "mouth")
                          if overlap("palmR", n)],
           "phone_hits": [n for n in ("head", "earoutL", "trunk_mesh", "cap_board") if overlap("phone", n)]}
    print("FACT", out)


def solve(spec):
    """spec 'R:x,y,z[:dx,dy,dz]' -> shoulder xyz + elbow y putting the hand centre
    at x,y,z with the forearm pointing along dx,dy,dz (fingers follow the forearm)."""
    parts = spec.split(":")
    side = parts[0]
    tgt = Vector([float(v) for v in parts[1].split(",")])
    want = Vector([float(v) for v in parts[2].split(",")]).normalized() if len(parts) > 2 else None
    sp, ep, wp = (shoulderL, elbowL, wristL) if side == "L" else (shoulderR, elbowR, wristR)
    probe = "fistL" if side == "L" else "palmR"
    others = ["head", "torso", "belly", "trunk_mesh", "earoutL", "earoutR", "pack"]

    def err(v):
        sp.rotation_euler = (v[0], v[1], v[2])
        ep.rotation_euler = (0, v[3], 0)
        bpy.context.view_layer.update()
        e = (centre(probe) - tgt).length
        if want is not None:
            fa = (wp.matrix_world.translation - ep.matrix_world.translation).normalized()
            e += 0.35 * (1 - fa.dot(want))
        return e
    best = None
    g = [math.radians(d) for d in range(-150, 151, 25)]
    for sx in g:
        for sy in g:
            for sz in [math.radians(d) for d in (-60, -30, 0, 30, 60)]:
                for ey in [math.radians(d) for d in range(-120, 121, 30)]:
                    v = [sx, sy, sz, ey]
                    e = err(v)
                    if best is None or e < best[0]:
                        best = (e, v)
    v = best[1]
    step = math.radians(10)
    while step > math.radians(0.4):
        moved = False
        for i in range(4):
            for d in (step, -step):
                c = list(v); c[i] += d
                e = err(c)
                if e < best[0]:
                    best, v, moved = (e, c), c, True
        if not moved:
            step /= 2
    err(v)
    print("SOLVE", side, "err=%.3f" % best[0], "pos=", [round(x, 3) for x in centre(probe)],
          "base=((%.3f, %.3f, %.3f), %.3f)" % tuple(v),
          "hits:", [n for n in others if overlap(probe, n)])


if args.solve:
    solve(args.solve)
    sys.exit(0)
if args.inspect:
    for fr in [int(x) for x in args.frames.split(",")]:
        facts(fr)
    sys.exit(0)

if args.save_blend:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args.save_blend))

out = os.path.abspath(args.out)
os.makedirs(os.path.dirname(out) if args.mode == "still" else out, exist_ok=True)

if args.mode == "still":
    for fr in [int(x) for x in args.frames.split(",")]:
        scene.frame_set(fr)
        scene.render.filepath = f"{out}_{fr:03d}.png"
        bpy.ops.render.render(write_still=True)
else:
    scene.render.filepath = os.path.join(out, "f_")
    scene.render.use_overwrite = False      # resume: skip frames already on disk
    scene.render.use_placeholder = True     # lets parallel/resumed runs share a folder
    bpy.ops.render.render(animation=True)
print("MASCOT_DONE")
