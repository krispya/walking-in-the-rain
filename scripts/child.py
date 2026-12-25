"""Models the child: a boy of six in a teal jacket, old jeans and worn leather boots, with his
hands in his pockets.

The jacket is a Squall from the nineties, lined with fleece: a teal shell that blouses over a
knitted band at the hips, knitted cuffs, raglan sleeves, a hood that zips off with its lining turned
out round the face, and a zip up the front and on each pocket, all of them navy but the shell. It and
the jeans are cut a little large and left to hang by a cloth simulation, which is where their folds
come from. The head is from scripts/anatomy.obj.

Usage: /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P scripts/child.py [-- preview.png]
Writes scripts/raw/child/child.bin. After it run scripts/child-light.ts, which makes the one for phones,
and scripts/pack.ts, which packs both for the app.

Blender's z is up and the child faces +y. The game's y is up and the child faces -z.
"""

import math
import re
import struct
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

ROOT = Path(__file__).resolve().parent.parent
CONFIG = {
    name: float(value)
    for name, value in re.findall(r"export const (\w+) = ([\d.]+);", (ROOT / "src/body/config.ts").read_text())
}
HIP, HIP_WIDTH, ANKLE = CONFIG["HIP_HEIGHT"], CONFIG["HIP_WIDTH"], CONFIG["ANKLE"]
KNEE = HIP - CONFIG["THIGH"]
NECK = HIP + CONFIG["NECK"]
SHOULDER = Vector((CONFIG["SHOULDER_OUT"], 0, HIP + CONFIG["SHOULDER_UP"]))
UPPER_ARM, FOREARM, ARM_OUT, ARM_BACK, ELBOW, ELBOW_IN = (CONFIG[n] for n in ("UPPER_ARM", "FOREARM", "ARM_OUT", "ARM_BACK", "ELBOW", "ELBOW_IN"))

# In step with PARTS in src/body/traits.ts and CLOTHES in meshes/builder.ts
PARTS = ["trunk", "head", "leftArm", "rightArm", "leftForearm", "rightForearm", "leftThigh", "rightThigh", "leftShin", "rightShin", "leftBoot", "rightBoot"]
CLOTHES = ["jacket", "fleece", "seam", "zip", "label", "jeans", "boot", "sole", "skin", "hair", "white", "iris", "eye", "gleam", "thread", "knit"]

X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
TAU = 2 * math.pi


def smooth(low, high, x):
    t = min(1, max(0, (x - low) / (high - low)))
    return t * t * (3 - 2 * t)


def along(keys, x):
    """Eases between pairs of position and value. A value can be a tuple."""
    if x <= keys[0][0]:
        return keys[0][1]
    for (a, va), (b, vb) in zip(keys, keys[1:]):
        if x <= b:
            t = smooth(a, b, x)
            if isinstance(va, tuple):
                return tuple(p + (q - p) * t for p, q in zip(va, vb))
            return va + (vb - va) * t
    return keys[-1][1]


def spread(a, b, n):
    return [a + (b - a) * i / (n - 1) for i in range(n)]


# ---- Making and joining shapes


def link(name, mesh):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def make(name, verts, faces, face_out=True):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in verts], [], faces)
    if face_out:
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
    return link(name, mesh)


def lathe(name, rings, sides=32, closed=True):
    """Closes a skin over rings, each a function of the angle that gives a point."""
    verts = [Vector(ring(TAU * i / sides)) for ring in rings for i in range(sides)]
    faces = []
    for r in range(len(rings) - 1):
        for i in range(sides):
            j = (i + 1) % sides
            faces.append((r * sides + i, r * sides + j, (r + 1) * sides + j, (r + 1) * sides + i))
    if closed:
        faces.append(tuple(range(sides)))
        faces.append(tuple((len(rings) - 1) * sides + i for i in range(sides)))
    return make(name, verts, faces)


def oval(rx, ry, z, x=0.0, y=0.0):
    return lambda a: (x + rx * math.cos(a), y + ry * math.sin(a), z)


def ball(name, middle, radii, detail=24, turn=None):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=detail, v_segments=max(8, detail // 2), radius=1)
    mesh = bpy.data.meshes.new(name)
    bm.transform(Matrix.Translation(middle) @ (turn or Matrix()).to_4x4() @ Matrix.Diagonal((*radii, 1)))
    bm.to_mesh(mesh)
    bm.free()
    return link(name, mesh)


def tube(name, points, radius, sides=12, closed=False, flat=1.0, side=None):
    """Runs a tube along points. Side is the way its wider axis lies, flat how thin the other is."""
    verts, faces, n = [], [], len(points)
    for i, p in enumerate(points):
        ahead = points[(i + 1) % n] if closed or i < n - 1 else p
        behind = points[i - 1] if closed or i > 0 else p
        run = (ahead - behind).normalized()
        toward = side(i / max(1, n - 1)) if callable(side) else side or Vector((0.02, 1, 0.01))
        a = (toward - run * run.dot(toward)).normalized() if side else run.cross(toward).normalized()
        b = run.cross(a)
        r = radius(i / max(1, n - 1)) if callable(radius) else radius
        verts += [p + (a * math.cos(q) + b * math.sin(q) * flat) * r for q in (TAU * k / sides for k in range(sides))]
    for i in range(n if closed else n - 1):
        for k in range(sides):
            m, j = (k + 1) % sides, (i + 1) % n
            faces.append((i * sides + k, i * sides + m, j * sides + m, j * sides + k))
    if not closed:
        faces += [tuple(range(sides)), tuple((n - 1) * sides + k for k in range(sides))]
    return make(name, verts, faces)


def apply(obj, kind, **settings):
    modifier = obj.modifiers.new(kind, kind)
    for key, value in settings.items():
        setattr(modifier, key, value)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=modifier.name)


def fuse(name, objects, voxel, soften=2, keep=1.0):
    """Melts solids that overlap into one skin."""
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    if len(objects) > 1:
        bpy.ops.object.join()
    obj = objects[0]
    obj.name = name
    apply(obj, "REMESH", mode="VOXEL", voxel_size=voxel)
    if soften:
        apply(obj, "SMOOTH", factor=0.5, iterations=soften)
    if keep < 1:
        apply(obj, "DECIMATE", ratio=keep)
    return obj


def cut_away(obj, unwanted):
    """Opens a solid where its faces are not wanted, and drops what comes loose."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    gone = [f for f in bm.faces if unwanted(f.calc_center_median())]
    bmesh.ops.delete(bm, geom=gone, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()


def hang(obj, over, grow, pins, frames=70, stiff=18.0, bend=2.0, puff=0.0):
    """Lets cloth settle over solids. It is cut larger than its shape by grow, so it has to fold."""
    for solid in over:
        if not any(m.type == "COLLISION" for m in solid.modifiers):
            solid.modifiers.new("hit", "COLLISION")
            solid.collision.thickness_outer = 0.004
            solid.collision.cloth_friction = 12
    group = obj.vertex_groups.new(name="pin")
    for v in obj.data.vertices:
        weight = pins(v.co)
        if weight > 0:
            group.add([v.index], weight, "REPLACE")
    cloth = obj.modifiers.new("cloth", "CLOTH")
    s = cloth.settings
    s.quality, s.mass, s.air_damping = 9, 0.22, 2.0
    s.tension_stiffness = s.compression_stiffness = stiff
    s.shear_stiffness, s.bending_stiffness = stiff * 0.4, bend
    s.bending_damping, s.tension_damping, s.compression_damping = 2.0, 8.0, 8.0
    s.vertex_group_mass, s.pin_stiffness = "pin", 1.0
    s.shrink_min = -grow
    if puff:
        s.use_pressure, s.uniform_pressure_force = True, puff
    cloth.collision_settings.distance_min = 0.004
    cloth.collision_settings.collision_quality = 3
    cloth.point_cache.frame_start, cloth.point_cache.frame_end = 1, frames
    for frame in range(1, frames + 1):
        bpy.context.scene.frame_set(frame)
    settled = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    obj.modifiers.clear()
    obj.vertex_groups.clear()
    obj.data = settled
    bpy.context.scene.frame_set(1)


def thin(obj, keep):
    """Leaves out most of the triangles of a skin, but keeps the shading it had with all of them."""
    mesh = obj.data
    mesh.shade_smooth()
    near = KDTree(len(mesh.vertices))
    for v in mesh.vertices:
        near.insert(v.co, v.index)
    near.balance()
    normals = [v.normal.copy() for v in mesh.vertices]
    apply(obj, "DECIMATE", ratio=keep)
    shade = lambda p: normals[near.find(p)[1]]
    # A few slivers come out facing the wrong way, and are closed up
    for _ in range(12):
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bm.normal_update()
        wrong = [f for f in bm.faces if f.calc_area() < 1e-9 or f.normal.dot(shade(f.calc_center_median())) < 0.1]
        taken, short = set(), []
        for f in wrong:
            edge = min(f.edges, key=lambda e: e.calc_length())
            if not taken & set(edge.verts):
                taken |= {v for e in edge.verts for g in e.link_faces for v in g.verts}
                short.append(edge)
        if short:
            bmesh.ops.collapse(bm, edges=short)
        bm.to_mesh(obj.data)
        bm.free()
        if not short:
            break
    print(f"CHILD {obj.name}: {len(wrong)} faces still turned over")
    # Two sides of a tight fold are close together, so only what faces the same way is asked
    obj.data.shade_smooth()
    shades[obj.name] = [
        next((normals[i].copy() for _, i, _ in near.find_n(v.co, 12) if normals[i].dot(v.normal) > 0.5), v.normal.copy())
        for v in obj.data.vertices]
    obj.data.normals_split_custom_set_from_vertices(shades[obj.name])


def rims(obj):
    """The open edges of a skin, each as a loop of points."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    left = {e for e in bm.edges if e.is_boundary}
    loops = []
    while left:
        edge = left.pop()
        start, at = edge.verts
        loop = [start.co.copy(), at.co.copy()]
        while at is not start:
            step = next((e for e in at.link_edges if e in left), None)
            if step is None:
                break
            left.remove(step)
            at = step.other_vert(at)
            loop.append(at.co.copy())
        loops.append(loop[:-1])
    bm.free()
    return [loop for loop in loops if len(loop) > 20]


def even(loop, n, rounds=3):
    """Spaces a loop evenly and takes the steps out of it."""
    lengths = [0.0]
    for a, b in zip(loop, loop[1:] + loop[:1]):
        lengths.append(lengths[-1] + (b - a).length)
    out, k = [], 0
    for i in range(n):
        want = lengths[-1] * i / n
        while lengths[k + 1] < want:
            k += 1
        t = (want - lengths[k]) / max(1e-9, lengths[k + 1] - lengths[k])
        out.append(loop[k].lerp(loop[(k + 1) % len(loop)], t))
    for _ in range(rounds):
        out = [(out[i - 1] + out[i] * 2 + out[(i + 1) % n]) / 4 for i in range(n)]
    return out


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.gravity = (0, 0, -9.81)
shades = {}  # normals for the skins that have been thinned
pieces = []  # (object, cloth, weights, tint): weights gives (part, part, share of the first)


def add(obj, cloth, weights, tint=None):
    pieces.append((obj, cloth, weights, tint))
    return obj


only = lambda part: lambda p: (part, part, 1.0)
sided = lambda name, side: ("left" if side < 0 else "right") + name

# ---- What the clothes hang on: a plain dummy with a jumper on, never drawn


def to_blender(v):
    """From the game's axes, as src/body/bind.ts has them, to Blender's."""
    return Vector((v.x, -v.z, v.y))


def arm_ways(side):
    """The way the upper arm runs and the way the forearm does, with the hand in a pocket."""
    upper = Matrix.Rotation(side * ARM_OUT, 3, "Z") @ Matrix.Rotation(-ARM_BACK, 3, "X")
    lower = upper @ Matrix.Rotation(side * ELBOW_IN, 3, "Y") @ Matrix.Rotation(ELBOW, 3, "X")
    down = Vector((0, -1, 0))
    return to_blender(upper @ down), to_blender(lower @ down)


def arm_at(side, s):
    """A point down the middle of an arm, and the way the arm runs there. The elbow is rounded."""
    upper, lower = arm_ways(side)
    elbow = Vector((side * SHOULDER.x, 0, SHOULDER.z)) + upper * UPPER_ARM
    round = 0.034
    if abs(s - UPPER_ARM) < round:
        t = (s - UPPER_ARM + round) / (2 * round)
        a, b = elbow - upper * round, elbow + lower * round
        return a * (1 - t) ** 2 + elbow * 2 * t * (1 - t) + b * t * t, upper.lerp(lower, t).normalized()
    if s < UPPER_ARM:
        return elbow + upper * (s - UPPER_ARM), upper
    return elbow + lower * (s - UPPER_ARM), lower


def sleeve(name, side, keys, start, end, count, sides=28, wide=1.0):
    points = [arm_at(side, s)[0] for s in spread(start, end, count)]
    return tube(name, points, lambda t: along(keys, start + (end - start) * t), sides, side=lambda t: Y, flat=wide)


def fist_at(side):
    """Where a hand is, pushed down into its pocket past the wrist."""
    wrist, run = arm_at(side, UPPER_ARM + FOREARM)
    return wrist + run * 0.040 - Y * 0.016 - X * side * 0.006


TORSO = [
    (0.44, (0.132, 0.094)), (0.565, (0.131, 0.097)), (0.65, (0.108, 0.084)), (0.75, (0.100, 0.079)),
    (0.83, (0.106, 0.078)), (0.875, (0.096, 0.066)), (0.905, (0.074, 0.058)), (0.935, (0.054, 0.052)), (0.98, (0.050, 0.050))]
dummy = [lathe("chest", [oval(*along(TORSO, z), z, y=0.008) for z in spread(0.44, 0.98, 28)], 40)]
for side in (-1, 1):
    dummy.append(ball(f"joint{side}", (side * SHOULDER.x * 0.90, 0, SHOULDER.z), (0.040, 0.044, 0.038)))
dummy.append(ball("skull", (0, 0.032, 1.084), (0.091, 0.107, 0.105), 40))
dummy = fuse("dummy", dummy, 0.007, 3)
bones = {side: fuse(f"bones{side}", [
    ball(f"cap{side}", (side * SHOULDER.x * 0.96, 0, SHOULDER.z), (0.044, 0.046, 0.042)),
    sleeve(f"arm{side}", side, [(0, 0.041), (UPPER_ARM, 0.036), (0.29, 0.027), (0.36, 0.024)], 0, 0.36, 30)], 0.007, 3) for side in (-1, 1)}

# ---- The jacket, as it is cut: a shell to the hips that blouses over a knitted band

HEM = 0.512
BAND = 0.034
# Where the hood zips on
NECKLINE = 0.940
CUFF = UPPER_ARM + FOREARM - 0.006
CUT = [
    (HEM - 0.02, (0.122, 0.100)), (HEM + 0.003, (0.122, 0.100)), (HEM + 0.017, (0.139, 0.117)), (0.575, (0.143, 0.121)), (0.68, (0.126, 0.107)), (0.79, (0.121, 0.100)),
    (0.855, (0.117, 0.090)), (0.895, (0.097, 0.080)), (0.93, (0.078, 0.076)), (0.98, (0.078, 0.082))]


def boxy(rx, ry, z, y=0.0, corner=2.35):
    """Between an oval and a box, as cloth with side seams is."""
    def ring(a):
        c, s = math.cos(a), math.sin(a)
        r = (abs(c) ** corner + abs(s) ** corner) ** (-1 / corner)
        return (rx * r * c, y + ry * r * s, z)
    return ring


cut = [lathe("shell", [boxy(*along(CUT, z), z, 0.010) for z in spread(HEM - 0.02, 0.98, 40)], 72)]
# Three pieces: two flat sides, and a panel between them from the brow over to the nape
HOOD = Vector((0, 0.022, 1.078))
hood_rings = []
for k in range(1, 30):
    down = math.pi * k / 30
    level, high = math.sin(down), math.cos(down)
    def ring(a, level=level, high=high):
        c, s = math.cos(a), math.sin(a)
        square = (abs(c * level) ** 2.7 + abs(s * level) ** 2.2 + abs(high) ** 2.5) ** (-1 / 2.45)
        back = 1 + 0.10 * max(0, -s) * smooth(-0.6, 0.5, high)
        return HOOD + Vector((0.106 * square * level * c, 0.132 * back * square * level * s, 0.126 * square * high))
    hood_rings.append(ring)
cut.append(lathe("hood", hood_rings, 64))
jacket = fuse("jacket", cut, 0.0056, 4)


def on_arm(p):
    """How far down which arm a point is, and how far from its middle."""
    side = -1 if p.x < 0 else 1
    elbow, _ = arm_at(side, UPPER_ARM + 0.034)
    elbow -= arm_ways(side)[1] * 0.034
    top, wrist = arm_at(side, 0)[0], arm_at(side, UPPER_ARM + FOREARM)[0]
    best = None
    for a, b, start in ((top, elbow, 0), (elbow, wrist, UPPER_ARM)):
        run = b - a
        t = (p - a).dot(run) / run.dot(run)
        t = min(t, 1) if start == 0 else max(t, 0)
        away = (p - a - run * t).length
        if best is None or away < best[2]:
            best = (side, start + t * run.length, away)
    return best


def round_face(p):
    """How far out from the middle of the face a point is. The hood opens where this is 1."""
    z = p.z - 1.066
    return math.sqrt((p.x / 0.078) ** 2 + (z / (0.100 if z > 0 else 0.106)) ** 2)


cut_away(jacket, lambda p: p.z < HEM or (p.y > 0.03 and round_face(p) < 1))


PATCH = Vector((-0.062, 0, 0.792))


def held(p):
    """The band holds the hem in, and a cord the edge of the hood. The zip and the patch are stiff, and
    the cloth they are sewn to stays flat."""
    if p.y > 0.03 and p.z < 0.955:
        stiff = max(1 - smooth(0.008, 0.020, abs(p.x)), 1 - smooth(0.018, 0.034, max(abs(p.x - PATCH.x), abs(p.z - PATCH.z) * 1.5)))
        if stiff > 0 and p.z > HEM + 0.010:
            return 0.8 * stiff
    if p.y > 0.03 and p.z > 0.94 and round_face(p) < 1.14:
        return 0.8
    # It blouses over the band, and is stiff where the hood and the sleeves are sewn to it
    return max(1 - smooth(HEM + 0.010, HEM + 0.075, p.z), 0.6 * smooth(0.84, 0.87, p.z) * (1 - smooth(0.94, 0.97, p.z)))


hang(jacket, [dummy], 0.040, held, 80, 20, 8.0)
# The jeans are hung after this, and are not to rest on it
dummy.modifiers.clear()
# He is painted in flat planes, so it is the large folds that count
apply(jacket, "SMOOTH", factor=0.5, iterations=8)
edges = rims(jacket)
apply(jacket, "SUBSURF", levels=1)
fine = jacket.data.copy()
thin(jacket, 0.10)
skin_of = BVHTree.FromObject(link("fine", fine), bpy.context.evaluated_depsgraph_get())


def in_shell(p):
    """Below 1 inside the body of the jacket as it was cut, and above it outside."""
    rx, ry = along(CUT, p.z)
    return (abs(p.x / rx) ** 2.35 + abs((p.y - 0.010) / ry) ** 2.35) ** (1 / 2.35)


def jacket_weights(p):
    """The body and the hood. A pocket goes with the hand in it, and takes the cloth round it along."""
    if p.z > 0.90:
        return ("head", "trunk", smooth(0.915, 1.01, p.z))
    side = -1 if p.x < 0 else 1
    if p.z < HIP + 0.01:
        # The band gives a little to the leg that swings against it
        return (sided("Thigh", side), "trunk", 0.42 * (1 - smooth(HEM - 0.02, HIP + 0.01, p.z)) * smooth(0.0, 0.07, abs(p.x)))
    near = 1 - smooth(0.030, 0.095, (p - fist_at(side)).length)
    return (sided("Forearm", side), "trunk", near * smooth(HIP + 0.01, HIP + 0.04, p.z) * smooth(0.02, 0.06, p.y))


def sleeve_weights(p):
    side, s, _ = on_arm(p)
    if s < UPPER_ARM - 0.045:
        return (sided("Arm", side), "trunk", smooth(-0.045, 0.030, s))
    return (sided("Forearm", side), sided("Arm", side), smooth(UPPER_ARM - 0.045, UPPER_ARM + 0.045, s))


add(jacket, "jacket", jacket_weights)
front = jacket_weights

# Each sleeve is its own piece, so that there is a crease where it meets the body and daylight below
sleeves = {}
for side in (-1, 1):
    cloth = fuse(f"sleeve{side}", [
        sleeve(f"cut{side}", side, [(-0.01, 0.050), (0.05, 0.056), (UPPER_ARM, 0.051), (CUFF - 0.058, 0.046), (CUFF - 0.036, 0.034), (CUFF - 0.006, 0.030)], -0.01, CUFF - 0.006, 40, 40),
        # It runs up over the shoulder to the neck
        tube(f"top{side}", [Vector((side * x, 0.006, z)) for x, z in ((0.040, 0.898), (0.066, 0.892), (0.092, 0.884), (0.116, 0.872), (0.130, 0.856))],
             lambda t: along([(0, 0.034), (0.5, 0.045), (0.8, 0.050), (1, 0.050)], t), 28, side=Y, flat=0.86)], 0.0050, 6)
    # Sewn to the body at one end and gathered into the cuff at the other
    def sewn_in(p):
        _, s, _ = on_arm(p)
        return max(1 - smooth(0.90, 1.04, in_shell(p)), smooth(CUFF - 0.052, CUFF - 0.038, s))
    hang(cloth, [bones[side]], 0.050, sewn_in, 80, 18, 6.0)
    bones[side].modifiers.clear()
    apply(cloth, "SMOOTH", factor=0.5, iterations=8)
    # What is well inside the body is never seen
    cut_away(cloth, lambda p: in_shell(p) < 0.74 and p.z < 0.90)
    apply(cloth, "SUBSURF", levels=1)
    thin(cloth, 0.10)
    # The mark tells the shader to draw a line between it and the body
    sleeves[side] = add(cloth, "jacket", sleeve_weights, lambda p: 1.0)


def ribbed(name, ring, rows, ribs, deep=0.0013):
    """A knitted band: rows of a ring, each a function of the angle, with ribs standing out of it."""
    verts, faces, sides = [], [], ribs * 2
    for r, row in enumerate(rows):
        high = deep * math.sin(math.pi * r / (len(rows) - 1)) ** 0.5
        for i in range(sides):
            p, out = ring(row, TAU * i / sides)
            verts.append(p + out * (high if i % 2 else -high * 0.6))
    for r in range(len(rows) - 1):
        for i in range(sides):
            j = (i + 1) % sides
            faces.append((r * sides + i, r * sides + j, (r + 1) * sides + j, (r + 1) * sides + i))
    return make(name, verts, faces)


GIRTH = (0.129, 0.107)


def band_ring(t, a):
    """The band at the hem, from its top at 0 to its bottom at 1. It is fullest in the middle."""
    rx, ry = GIRTH
    # Its top edge turns in under the shell
    grow, t = (-0.014, 0) if t < 0 else (0.0028 + 0.0030 * math.sin(math.pi * t), t)
    p = Vector(boxy(rx + grow, ry + grow, HEM + 0.010 - (BAND + 0.010) * t, 0.010)(a))
    return p, Vector((p.x, p.y - 0.010, 0)).normalized()


band = add(ribbed("band", band_ring, [-1, *spread(0, 1, 7)], 64), "knit", jacket_weights)



def pocket(side):
    """The zip of a pocket: its middle, the way up it, and the way in from it, seen from the front."""
    up = Vector((-side * 0.42, 0, 1)).normalized()
    return arm_at(side, CUFF + 0.002)[0], up, Vector((-side * up.z, 0, side * up.x))


cuffs = {}
for side in (-1, 1):
    # Knitted, so it takes the shape of the wrist and has none of the folds of the sleeve. It goes
    # as far as the zip of the pocket, and just in
    def cuff_ring(t, q, side=side):
        start = CUFF - 0.042
        middle, run = arm_at(side, start)
        a = (Y - run * run.dot(Y)).normalized()
        out = a * math.cos(q) + run.cross(a) * math.sin(q)
        mouth, _, inner = pocket(side)
        p = middle + out * (0.0350 + 0.0020 * math.sin(math.pi * t))
        far = ((mouth - p).dot(inner) + 0.004) / run.dot(inner)
        return p + run * max(0.014, min(0.095, far)) * t, out
    cuffs[side] = add(ribbed(f"cuff{side}", cuff_ring, spread(0, 1, 9), 24, 0.0011), "knit", sleeve_weights)

# ---- What is sewn onto it, laid where a ray from outside meets the cloth


def bridged(depths, rounds):
    """Evens out how far off a line of points is, without sinking any of them into what is under it."""
    n = len(depths)
    out = [min(depths[max(0, i - 2):i + 3]) for i in range(n)] if rounds else depths
    for _ in range(rounds):
        out = [(out[max(0, i - 1)] + out[i] * 2 + out[min(n - 1, i + 1)]) / 4 for i in range(n)]
    return out


def laid(name, path, wide, up, toward, lift=0.003, columns=7, ends=True, on=None, stiff=0):
    """A strip of cloth with some thickness, whose edges are down against the jacket. A stiff one lies
    straight over the folds."""
    faces, starts, depths = [], [], []
    for c in range(columns):
        line = [p + up * (wide(r / (len(path) - 1)) if callable(wide) else wide) * (c / (columns - 1) - 0.5) - toward * 0.5 for r, p in enumerate(path)]
        hits = [(on or skin_of).ray_cast(start, toward) for start in line]
        if any(hit is None for hit, *_ in hits):
            raise RuntimeError(f"{name} misses the jacket")
        starts.append(line)
        depths.append(bridged([away for *_, away in hits], stiff))
    if stiff:
        # and level from side to side
        level = [min(row) for row in zip(*depths)]
        depths = [level] * columns
    verts = []
    for r in range(len(path)):
        for c in range(columns):
            edge = c in (0, columns - 1) or ends and r in (0, len(path) - 1)
            verts.append(starts[c][r] + toward * (depths[c][r] + (0.0025 if edge else -lift)))
    for r in range(len(path) - 1):
        for c in range(columns - 1):
            a = r * columns + c
            faces.append((a, a + 1, a + columns + 1, a + columns))
    obj = make(name, verts, faces, False)
    if sum((p.normal.dot(toward) for p in obj.data.polygons)) > 0:
        obj.data.flip_normals()
    return obj


def seam(name, starts, toward, thick=0.0016, lift=0.0, on=None, stiff=0):
    """A line of stitching or of zip, from rays that start outside."""
    met = []
    for p in starts:
        way = toward(p) if callable(toward) else toward
        hit, _, _, away = (on or skin_of).ray_cast(p - way * 0.5, way)
        if hit is not None:
            met.append((p - way * 0.5, way, away))
    # It ends where it would have to jump from one fold to another
    runs = [[]]
    for one in met:
        if runs[-1] and (one[0] + one[1] * one[2] - runs[-1][-1][0] - runs[-1][-1][1] * runs[-1][-1][2]).length > 0.011:
            runs.append([])
        runs[-1].append(one)
    met = max(runs, key=len)
    depths = bridged([away for *_, away in met], stiff)
    points = [start + way * (away - thick * 0.2 - lift) for (start, way, _), away in zip(met, depths)]
    return tube(name, points, thick, 6)


def both(*objects):
    """One thing to send rays at, out of several."""
    verts, faces = [], []
    for obj in objects:
        first = len(verts)
        verts += [v.co.copy() for v in obj.data.vertices]
        faces += [[first + i for i in p.vertices] for p in obj.data.polygons]
    return BVHTree.FromPolygons(verts, faces)


# The zip runs from the bottom of the band to the chin, with nothing over it
outside_of = both(bpy.data.objects["fine"], band)


def tuck(obj, middle, gap):
    """Pulls whatever would show through the jacket back inside it, toward a middle."""
    for v in obj.data.vertices:
        m = middle(v.co)
        way = v.co - m
        hit, _, _, away = outside_of.ray_cast(m, way.normalized())
        if hit is not None and away < way.length + gap:
            v.co = m + way.normalized() * max(0.01, away - gap)


zip_line = [Vector((0, 0, z)) for z in spread(HEM - BAND + 0.002, NECKLINE + 0.006, 80)]
add(laid("tape", zip_line, 0.017, X, -Y, 0.0022, 5, on=outside_of, stiff=12), "zip", front)
add(seam("teeth", zip_line, -Y, 0.0024, 0.0028, on=outside_of, stiff=12), "zip", front)
pull = outside_of.ray_cast(Vector((0, 0.5, NECKLINE - 0.004)), -Y)[0]
add(ball("slider", pull + Y * 0.004, (0.0050, 0.0034, 0.0066), 10), "zip", front)
add(ball("pull", pull + Y * 0.0058 - Z * 0.012, (0.0030, 0.0016, 0.0090), 10), "zip", front)
for side in (-1, 1):
    # A pocket each side, its zip undone and a hand in it: the cloth of it goes over the wrist from
    # the edge of the zip, and down to the jacket beyond the hand
    mouth, up, inner = pocket(side)
    HALF, DEEP, rows, columns = 0.056, 0.068, 37, 14
    over = both(bpy.data.objects["fine"], cuffs[side])
    front_of = lambda solid, p: (solid.ray_cast(Vector((p.x, 0.5, p.z)), -Y)[0] or p).y
    along_zip = [mouth + up * h for h in spread(HALF, -HALF, rows)]
    base = [front_of(skin_of, p) for p in along_zip]
    lip = [b + 0.0010 + (max(front_of(over, p - inner * 0.0015) + 0.0030, b) - b if 1 < r < rows - 2 else 0) for r, (p, b) in enumerate(zip(along_zip, base))]
    # Drawn tight, it goes straight from wherever it touches to the next
    lip = [max(lip[i] + (lip[j] - lip[i]) * (r - i) / max(1, j - i) for i in range(r + 1) for j in range(r, rows)) for r in range(rows)]
    for _ in range(3):
        lip = [(lip[max(0, r - 1)] + lip[r] * 2 + lip[min(rows - 1, r + 1)]) / 4 for r in range(rows)]
    # How far the cloth is held off the jacket: by the wrist at the zip, and by the hand beyond it
    proud = [y - b for y, b in zip(lip, base)]
    verts, faces = [None] * (rows * columns), []
    for k in range(columns):
        t = k / (columns - 1)
        for r, p in enumerate(along_zip):
            at = p + inner * DEEP * t * (0.6 + 0.4 * math.sin(math.pi * r / (rows - 1)))
            under = front_of(skin_of, at)
            sunk = k == columns - 1 or k and r in (0, rows - 1)
            y = under - 0.0015 if sunk else under + proud[r] * (1 - smooth(0.10, 1, t)) + 0.0014
            verts[r * columns + k] = Vector((at.x, y, at.z))
        # The further in, the rounder
        for _ in range(4):
            proud = [0.0 if r in (0, rows - 1) else (proud[r - 1] + proud[r] * 2 + proud[r + 1]) / 4 for r in range(rows)]
    for r in range(rows - 1):
        for k in range(columns - 1):
            i = r * columns + k
            faces.append((i, i + 1, i + columns + 1, i + columns))
    bag = make(f"bag{side}", verts, faces, False)
    if sum(f.normal.y for f in bag.data.polygons) < 0:
        bag.data.flip_normals()
    add(bag, "jacket", front)
    edge = [Vector((p.x, y + 0.0012, p.z)) for p, y in zip(along_zip, lip)]
    add(tube(f"innertape{side}", [p + inner * 0.0030 for p in edge], 0.0048, 8, flat=0.32, side=inner), "zip", front)
    add(tube(f"innerteeth{side}", [p + Y * 0.0008 for p in edge], 0.0018, 6), "zip", front)
    # The other edge lies behind the wrist, and between them is the lining
    behind = [p - inner * 0.011 * math.sin(math.pi * r / (rows - 1)) ** 0.7 for r, p in enumerate(along_zip)]
    add(laid(f"lining{side}", [p.lerp(q, 0.5) for p, q in zip(along_zip, behind)],
             lambda t: 0.001 + 0.012 * max(0.0, math.sin(math.pi * t)) ** 0.7, inner, -Y, 0.0010, 5), "fleece", front)
    add(laid(f"outertape{side}", behind, 0.0075, inner, -Y, 0.0024, 5, stiff=2), "zip", front)
    low = edge[-1]
    add(ball(f"slider{side}", low + Y * 0.0020, (0.0040, 0.0030, 0.0052), 10), "zip", front)
    add(ball(f"pull{side}", low + Y * 0.0030 - Z * 0.010, (0.0025, 0.0015, 0.0078), 10), "zip", front)
# The maker's patch on the left of the chest: dark, with a pale edge and a pale word
hits = [skin_of.ray_cast(PATCH + X * x + Z * z + Y * 0.5, -Y)[0] for x in spread(-0.019, 0.019, 7) for z in spread(-0.009, 0.009, 5)]
centre = sum(hits, Vector()) / len(hits)
across = lambda k: sum((h.y - centre.y) * (h[k] - centre[k]) for h in hits) / sum((h[k] - centre[k]) ** 2 for h in hits)
right, up = Vector((1, across(0), 0)).normalized(), Vector((0, across(2), 1)).normalized()
off = up.cross(right) * (1 if up.cross(right).y > 0 else -1)
proud = sorted((h - centre).dot(off) for h in hits)[-4]


def sewn(name, low, high, tall, lift, cloth):
    """A piece of the patch, flat, with its sides going down into the jacket."""
    corners = [centre + right * x + up * z for x, z in ((low, -tall / 2), (high, -tall / 2), (high, tall / 2), (low, tall / 2))]
    verts = [c + off * (proud + lift) for c in corners] + [c + off * (proud + lift) for c in corners] + [c - off * 0.004 for c in corners]
    add(make(name, verts, [(0, 1, 2, 3)] + [(4 + i, 4 + (i + 1) % 4, 8 + (i + 1) % 4, 8 + i) for i in range(4)]), cloth, front)


sewn("edge", -0.0205, 0.0205, 0.0205, 0.0008, "label")
sewn("patch", -0.0190, 0.0190, 0.0175, 0.0014, "zip")
# Two words. The wearer's left is the reader's right
for low, high in ((-0.0025, 0.0155), (-0.0155, -0.0055)):
    sewn("word", low, high, 0.0062, 0.0019, "label")

# The hood is in three pieces, from the brow over the crown and down to the neck
for side in (-1, 1):
    arc = [HOOD + Vector((side * 0.048, 0.2 * math.cos(q), 0.2 * math.sin(q))) for q in spread(1.2, 4.22, 90)]
    inward = lambda p, x=side * 0.048: (HOOD + Vector((x, 0, 0)) - p).normalized()
    add(seam(f"hoodseam{side}", arc, inward, 0.0016, stiff=1), "seam", front)
# It comes off by a zip that goes round the back of the neck
nape = [Vector((0.2 * math.cos(q), 0.01 + 0.2 * math.sin(q), NECKLINE)) for q in spread(math.pi * 1.0, math.pi * 2.0, 70)]
add(seam("hoodzip", nape, lambda p: (Vector((0, 0.01, NECKLINE)) - p).normalized(), 0.0026, stiff=8), "zip", front)
# Its lining is turned out round the face, thick and soft, no two folds of it alike
rim = even(max(edges, key=lambda loop: sum(p.z for p in loop) / len(loop)), 110)
folds = lambda t: 0.5 * math.sin(t * TAU * 23) + 0.3 * math.sin(t * TAU * 37 + 1.0) + 0.3 * math.sin(t * TAU * 11 + 2.0)
add(tube("fleece", rim, lambda t: 0.0120 * (1 + 0.05 * folds(t)), 14, True, 0.55, Y), "fleece", front)

# ---- The boots: worn leather, laced up the front, on a lugged sole

BOOT_TOP = 0.138
JEANS_HEM = 0.066


def struck(solid, start, way, lift=0.0):
    """Where a ray first meets a solid, held off it a little."""
    hit, normal, _, _ = solid.ray_cast(start, way)
    return None if hit is None else hit - way * lift


for side in (-1, 1):
    x = side * HIP_WIDTH
    thigh, shin, foot_part = sided("Thigh", side), sided("Shin", side), sided("Boot", side)
    out = Matrix.Translation((x, 0, 0)) @ Matrix.Rotation(-side * 0.10, 4, "Z")
    LAST = [(-0.064, (0.012, 0.030)), (-0.054, (0.030, 0.058)), (-0.030, (0.036, 0.088)), (0.010, (0.035, 0.100)), (0.045, (0.036, 0.072)),
            (0.076, (0.040, 0.054)), (0.102, (0.0385, 0.046)), (0.122, (0.030, 0.038)), (0.133, (0.012, 0.022))]
    def last_ring(y):
        w, h = along(LAST, y)
        def ring(a):
            c, s = math.cos(a), math.sin(a)
            z = 0.014 + h * max(0.0, s) ** 0.8 if s > 0 else 0.014 + 0.008 * s
            return (w * abs(c) ** 0.75 * (1 if c > 0 else -1) + 0.006 * smooth(0.05, 0.14, y) * -side, y, z)
        return ring
    foot = lathe(f"foot{side}", [last_ring(y) for y in spread(-0.064, 0.133, 40)], 32)
    shaft = lathe(f"shaft{side}", [oval(r, r * d, z, 0, y) for z, r, d, y in [
        (0.03, 0.034, 1.10, -0.014), (0.07, 0.034, 1.16, -0.010), (0.105, 0.0345, 1.16, -0.007), (BOOT_TOP - 0.004, 0.0375, 1.12, -0.004), (BOOT_TOP, 0.0365, 1.12, -0.004)]], 36)
    boot = fuse(f"boot{side}", [foot, shaft], 0.0040, 4)
    # Years of walking have creased it across the toes and slouched it at the ankle
    for v in boot.data.vertices:
        p = v.co.copy()
        toes = math.exp(-((p.y - 0.068) / 0.020) ** 2) * smooth(0.036, 0.056, p.z)
        ankle = math.exp(-((p.z - 0.100) / 0.022) ** 2) * smooth(0.045, 0.0, p.y)
        v.co += v.normal * (0.0017 * toes * math.sin(p.y * 480 + 14 * abs(p.x) + side) + 0.0020 * ankle * math.sin(p.z * 420 + p.y * 45 + side))
        v.co += v.normal * 0.0012 * noise.noise(p * 34 + Vector((side * 5, 0, 0)))
        # The toe is capped with a second piece
        v.co += v.normal * 0.0014 * smooth(0.0905, 0.0925, p.y + 5.5 * p.x * p.x)
        v.co.z = max(v.co.z, 0.013)
    boot.data.update()
    # What the jeans fall on is closed at the top and stands where the boot does
    under = link(f"under{side}", boot.data.copy())
    under.data.transform(out)
    under.hide_render = True
    cut_away(boot, lambda p: p.z > BOOT_TOP - 0.006)
    apply(boot, "DECIMATE", ratio=0.24)
    boot.data.transform(out)
    boot_of = BVHTree.FromObject(under, bpy.context.evaluated_depsgraph_get())
    with_boot = lambda p, f=foot_part, s=shin: (s, f, smooth(ANKLE, ANKLE + 0.055, p.z))
    add(boot, "boot", with_boot)
    collar = [out @ Vector(oval(0.0372, 0.0372 * 1.12, BOOT_TOP - 0.006 + 0.004 * math.sin(q), 0, -0.004)(q)) for q in spread(0, TAU, 37)[:-1]]
    add(tube(f"collar{side}", collar, 0.0048, 8, True), "boot", with_boot)

    # Laces go to and fro across the tongue
    down = Vector((0, -0.62, -0.78)).normalized()
    def on_tongue(across, t):
        """A point over the instep, from the toes at 0 to the top of the boot at 1."""
        at = Vector((across, 0.062 - 0.036 * t, 0.080 + 0.056 * t))
        start = out @ (at - down * 0.08)
        return struck(boot_of, start, (out.to_3x3() @ down).normalized(), 0.0012)
    rows = 5
    for row in range(rows):
        for hand in (-1, 1):
            a, b = row / rows, (row + 0.86) / rows
            path = [on_tongue(hand * 0.0135 * (1 - 2 * t), a + (b - a) * t) for t in spread(0, 1, 9)]
            path = [p for p in path if p is not None]
            if len(path) > 4:
                add(tube(f"lace{side}", path, 0.0017, 6), "thread", with_boot)

    band = lambda q, grow, z, side=side: (
        ((0.0375 + 0.0030 * smooth(-0.2, 0.7, math.sin(q)) + grow) * abs(math.cos(q)) ** 0.85 * (1 if math.cos(q) > 0 else -1)
         - side * 0.006 * smooth(0.0, 0.9, math.sin(q))), 0.0345 + (0.1030 + grow) * math.sin(q), z)
    welt = lathe(f"welt{side}", [lambda q, g=g, z=z: band(q, g, z) for g, z in ((-0.002, 0.009), (0.0025, 0.011), (0.0025, 0.018), (-0.003, 0.020))], 44)
    welt.data.transform(out)
    add(welt, "sole", only(foot_part))
    for low, high in ((-0.0690, -0.010), (0.040, 0.1385)):
        tread = lathe(f"tread{side}", [
            lambda q, g=g, z=z, low=low, high=high: (lambda p: (p[0], min(high + g, max(low - g, p[1])), z))(band(q, g, z))
            for g, z in ((-0.002, 0.0), (0.001, 0.002), (0.001, 0.011))], 44)
        tread.data.transform(out)
        add(tread, "sole", only(foot_part))

    # ---- The jeans: old ones, cut straight, turned up once and a little long, so that they fold on the boots
    leg = lathe(f"leg{side}", [oval(r, r * 1.05, z, x * k, 0.002) for z, r, k in [
        (0.09, 0.030, 1.0), (0.20, 0.036, 1.0), (0.26, 0.039, 1.0), (KNEE, 0.040, 1.0), (0.42, 0.050, 0.98), (0.50, 0.056, 0.93), (0.59, 0.058, 0.88)]], 28)
    WIDTH = [(JEANS_HEM, (0.0555, 1.0)), (0.16, (0.0540, 1.0)), (KNEE, (0.0555, 1.0)), (0.42, (0.061, 0.98)), (0.53, (0.069, 0.92)), (0.60, (0.066, 0.86))]
    def leg_ring(z):
        r, k = along(WIDTH, z)
        # The front of the hem rests on the laces, and hangs lower behind
        lift = 1 - smooth(JEANS_HEM, 0.20, z)
        return lambda a: (x * k + r * math.cos(a), 0.004 + r * 1.06 * math.sin(a) + 0.006 * lift, z + 0.042 * lift * smooth(-0.35, 1.0, math.sin(a)))
    cloth = lathe(f"jeans{side}", [leg_ring(z) for z in spread(JEANS_HEM, 0.60, 92)], 64, False)
    hang(cloth, [leg, under], 0.080, lambda p: smooth(0.450, 0.505, p.z), 70, 15, 4.0)
    apply(cloth, "SMOOTH", factor=0.5, iterations=6)
    # The jacket covers the rest, and there is nothing up there to show through it
    cut_away(cloth, lambda p: p.z > HEM + 0.052)
    apply(cloth, "SUBSURF", levels=1)
    denim_of = BVHTree.FromObject(cloth, bpy.context.evaluated_depsgraph_get())
    hem = even(min(rims(cloth), key=lambda loop: sum(p.z for p in loop) / len(loop)), 72)
    thin(cloth, 0.10)
    under_jacket = lambda obj: tuck(obj, lambda p: Vector((0, 0.008, p.z)), 0.007)
    under_jacket(cloth)
    def with_leg(p, t=thigh, s=shin, f=foot_part):
        if p.z > 0.20:
            return (t, s, smooth(KNEE - 0.045, KNEE + 0.045, p.z))
        # The hem rides on the boot, and goes some of the way with it
        return (s, f, 0.55 + 0.45 * smooth(0.04, 0.17, p.z))
    def faded(p, x=x):
        """Where years of wear and washing have taken the blue out: the thighs, the knees and the seams."""
        ahead = smooth(-0.01, 0.045, p.y)
        knee = math.exp(-((p.z - KNEE) / 0.045) ** 2) * math.exp(-((p.x - x) / 0.030) ** 2)
        thighs = smooth(KNEE, HEM, p.z) * math.exp(-((p.x - x) / 0.035) ** 2)
        calf = 0.30 * smooth(0.0, -0.05, p.y) * math.exp(-((p.z - 0.19) / 0.07) ** 2)
        return min(1, max(0, 0.16 + ahead * (0.75 * knee + 0.45 * thighs) + calf + 0.22 * noise.noise(p * 26)))
    add(cloth, "jeans", with_leg, faded)
    # The turn-up shows the pale side of the denim
    rows, faces = [], []
    middle = sum(hem, Vector()) / len(hem)
    for rise, lift in ((0.000, -0.001), (0.0, 0.0030), (0.006, 0.0042), (0.014, 0.0040), (0.021, 0.0034), (0.0235, 0.0020), (0.0225, -0.001)):
        for k, p in enumerate(hem):
            outward = Vector((p.x - middle.x, p.y - middle.y, 0)).normalized()
            high = rise * (1 + 0.10 * math.sin(k * TAU / 72 * 3 + side))
            on = struck(denim_of, Vector((p.x, p.y, p.z + max(high, 0.0015))) + outward * 0.05, -outward, lift)
            rows.append((on if on is not None else p) + Z * (min(0, high - 0.0015)))
    n = len(hem)
    for r in range(len(rows) // n - 1):
        for k in range(n):
            faces.append((r * n + k, r * n + (k + 1) % n, (r + 1) * n + (k + 1) % n, (r + 1) * n + k))
    turnup = make(f"turnup{side}", rows, faces)
    apply(turnup, "SMOOTH", factor=0.4, iterations=2)
    add(turnup, "jeans", with_leg, lambda p: 0.85)
    # The seam down the outside, felled and sewn twice
    outside = Vector((side, 0, 0))
    ridge = [struck(denim_of, Vector((x + side * 0.2, 0.002, z)), -outside, 0.0002) for z in spread(JEANS_HEM + 0.03, HEM - 0.004, 60)]
    ridge = tube(f"outseam{side}", [p for p in ridge if p is not None], 0.0017, 6)
    under_jacket(ridge)
    add(ridge, "jeans", with_leg, lambda p: 0.55)
    leg.hide_render = True

# ---- The head


def anatomy():
    """Reads scripts/anatomy.obj, turned to face the way Blender does and stood in boots."""
    joints, groups, points, name = {}, {}, [], ""
    turn = lambda x, y, z: Vector((-float(x), float(z), float(y) + 0.015))
    for line in (ROOT / "scripts/anatomy.obj").read_text().splitlines():
        kind, *rest = line.split()
        if line.startswith("# joint"):
            joints[rest[1]] = turn(*rest[2:])
        elif kind == "g":
            name = rest[0]
            groups[name] = ([], len(points), [])
        elif kind == "v":
            points.append(turn(*rest))
            groups[name][0].append(points[-1])
        elif kind == "f":
            groups[name][2].append([int(i) - 1 - groups[name][1] for i in rest])
    return joints, {name: (verts, faces) for name, (verts, _, faces) in groups.items()}


joints, shapes = anatomy()
PIVOT = Vector((0, 0.001, NECK))
HEAD_SIZE = 1.10
in_head = lambda p: PIVOT + (p - joints["neck"]) * HEAD_SIZE
# Eyes a little larger than life, lids and all
EYES = [in_head(Vector((s * abs(joints["l-eye"].x), joints["l-eye"].y, joints["l-eye"].z))) for s in (-1, 1)]
EYE_SIZE = 1.22


def widen(p):
    for eye in EYES:
        d = p - eye
        near = 1 - smooth(0.012, 0.042, math.sqrt(d.x**2 + d.z**2))
        p = p + Vector((d.x, d.y * 0.55, d.z)) * (EYE_SIZE - 1) * near * (1 if p.y > eye.y - 0.02 else 0)
    return p


verts, faces = shapes["head"]
face = make("face", [widen(in_head(p)) for p in verts], faces, False)
face_of = BVHTree.FromObject(face, bpy.context.evaluated_depsgraph_get())
# The hood hides the back of it
cut_away(face, lambda p: p.y < 0.012 or p.z < 0.945)
MOUTH = in_head(Vector((0, 0, joints["mouth"].z))).z


def flush(p):
    """Where the blood is near the skin: cheeks and nose out in the cold, and the lips."""
    cheek = sum(math.exp(-(((p.x - s * 0.047) / 0.019) ** 2 + ((p.z - MOUTH - 0.021) / 0.015) ** 2)) for s in (-1, 1))
    nose = math.exp(-((p.x / 0.013) ** 2 + ((p.z - MOUTH - 0.026) / 0.010) ** 2))
    lips = math.exp(-((p.x / 0.020) ** 4 + ((p.z - MOUTH + 0.001) / 0.0068) ** 4)) * smooth(0.115, 0.125, p.y)
    return min(1, 0.5 * cheek + 0.45 * nose + lips)


add(face, "skin", only("head"), flush)

verts, faces = shapes["eye"]
low = Vector([min(p[k] for p in verts) for k in range(3)])
high = Vector([max(p[k] for p in verts) for k in range(3)])
EYEBALL = (high - low).z / 2 * HEAD_SIZE * EYE_SIZE * 0.985
for eye, side in zip(EYES, (-1, 1)):
    # Rings round the way it looks, so that the iris has a clean edge
    gaze = Vector((side * 0.03, 1, -0.02)).to_track_quat("Z", "Y").to_matrix()
    def shell(name, start, end, grow, count):
        rings = [lambda a, q=q: eye + gaze @ (Vector((math.sin(q) * math.cos(a), math.sin(q) * math.sin(a), math.cos(q))) * (EYEBALL + grow))
                 for q in spread(max(start, 0.02), end, count)]
        return lathe(name, rings, 28)
    add(shell("white", 0, 1.5, 0, 14), "white", only("head"))
    add(shell("iris", 0, 0.50, 0.0004, 7), "iris", only("head"))
    add(shell("pupil", 0, 0.24, 0.0009, 5), "eye", only("head"))
    spark = eye + gaze @ (Vector((-0.17, 0.20, 0.965)).normalized() * (EYEBALL + 0.0012))
    add(ball("gleam", spark, (0.0021, 0.0010, 0.0024), 10), "gleam", only("head"))

verts, faces = shapes["lashes"]
for side in (-1, 1):
    lash = make("lashes", [widen(in_head(Vector((p.x * -side, p.y, p.z)))) + Vector((0, 0.0004, 0)) for p in verts], faces, False)
    cut_away(lash, lambda p: p.z < EYES[0].z - 0.002)
    add(lash, "eye", only("head"))

    # Strong brows, thick toward the nose
    brow = []
    for t in spread(0, 1, 14):
        at = Vector((side * (0.013 + 0.040 * t), 0.5, EYES[0].z + 0.0235 + 0.0085 * math.sin(math.pi * min(1, t * 0.8 + 0.12)) - 0.0055 * t * t))
        hit, normal, _, _ = face_of.ray_cast(at, -Y)
        brow.append(hit + normal * 0.0008)
    add(tube(f"brow{side}", brow, lambda t: 0.0040 * (1 - t) ** 0.5 * smooth(-0.12, 0.12, t) + 0.0009, 8, flat=0.42, side=lambda t: Z), "hair", only("head"))

# Hair in a few clean locks, blown to one side and wet at the ends
SKULL = PIVOT + Vector((0, 0.032, 0.122))
def over_brow(across, down, off):
    way = Vector((math.sin(across) * math.sin(down), math.cos(across) * math.sin(down), math.cos(down)))
    hit, normal, _, _ = face_of.ray_cast(SKULL + way * 0.4, -way)
    return (hit if hit is not None else SKULL + way * 0.09) + way * off
LOCKS = [(-0.95, -1.12, 1.62, 0.017), (-0.66, -0.88, 1.50, 0.020), (-0.36, -0.66, 1.36, 0.021), (-0.10, -0.40, 1.33, 0.021), (0.10, -0.12, 1.24, 0.019),
         (0.26, 0.24, 1.22, 0.019), (0.42, 0.62, 1.33, 0.021), (0.66, 0.90, 1.48, 0.020), (0.95, 1.12, 1.64, 0.017)]
for k, (start, end, fall, thick) in enumerate(LOCKS):
    path = [over_brow(start + (end - start) * t**1.4, 0.80 + (fall - 0.80) * t, 0.0070 + 0.004 * math.sin(math.pi * t) - 0.003 * t + 0.0016 * (k % 2)) for t in spread(0, 1, 16)]
    outward = lambda t, path=path: (path[min(15, int(t * 15))] - SKULL).cross(path[-1] - path[0])
    lock = tube(f"lock{k}", path, lambda t, r=thick: r * (1 - t**2.6) ** 0.8 * smooth(-0.35, 0.25, t) + 0.0008, 10, flat=0.34, side=outward)
    tuck(lock, lambda p: SKULL, 0.005)
    add(lock, "hair", only("head"))

# ---- Out to the game

everything, faces = [], []
for obj, *_ in pieces:
    obj.data.calc_loop_triangles()
    first = len(everything)
    everything += [v.co.copy() for v in obj.data.vertices]
    faces += [[first + i for i in tri.vertices] for tri in obj.data.loop_triangles]
solid = BVHTree.FromPolygons(everything, faces)
RAYS = [Vector((math.sqrt(1 - z * z) * math.cos(i * 2.39996), math.sqrt(1 - z * z) * math.sin(i * 2.39996), z))
        for i, z in ((i, 1 - (i + 0.5) / 48) for i in range(96))]


def openness(p, n):
    """How little of what a point faces is close by, from 0 to 1. Folds and seams come out dark."""
    seen = total = 0
    for ray in RAYS:
        facing = ray.dot(n)
        if facing < 0.08:
            continue
        total += facing
        hit, _, _, away = solid.ray_cast(p + n * 0.002, ray, 0.11)
        seen += facing * (1 if hit is None else (away / 0.11) ** 0.8)
    return seen / total if total else 1.0


vertices, indices, count = bytearray(), [], 0
low, high = Vector((9, 9, 9)), Vector((-9, -9, -9))
sizes = {}
for obj, cloth, weights, tint in pieces:
    mesh = obj.data
    if obj.name not in shades:
        mesh.shade_smooth()
    mesh.calc_loop_triangles()
    for v in mesh.vertices:
        first, second, share = weights(v.co)
        # A sliver left by a cut can be too thin to face anywhere
        n = shades[obj.name][v.index] if obj.name in shades else v.normal
        n = n if n.length > 0.5 else Z
        for k in range(3):
            low[k], high[k] = min(low[k], v.co[k]), max(high[k], v.co[k])
        # What it is made of is in the low four bits, and how flushed or faded it is in the high four
        made = CLOTHES.index(cloth) | round((tint(v.co) if tint else 0) * 15) << 4
        vertices += struct.pack(
            "<3f4h4B", v.co.x, v.co.z, -v.co.y, *(round(c * 32767) for c in (n.x, n.z, -n.y, openness(v.co, n))),
            PARTS.index(first), PARTS.index(second), round(share * 255), made)
    indices += [count + i for tri in mesh.loop_triangles for i in tri.vertices]
    count += len(mesh.vertices)
    sizes[cloth] = sizes.get(cloth, 0) + len(mesh.loop_triangles)
out = ROOT / "scripts/raw/child/child.bin"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_bytes(struct.pack("<2I", count, len(indices)) + bytes(vertices) + struct.pack(f"<{len(indices)}I", *indices))
print(f"CHILD {count} vertices, {len(indices) // 3} triangles, {out.stat().st_size // 1024} KB, from {tuple(round(c, 3) for c in low)} to {tuple(round(c, 3) for c in high)}")
print("CHILD", sizes)

# ---- A look at it, for whoever is changing it

if "--" in sys.argv:
    COLORS = dict(jacket=(0.03, 0.36, 0.31), fleece=(0.03, 0.045, 0.15), knit=(0.035, 0.05, 0.17), seam=(0.02, 0.26, 0.23), zip=(0.02, 0.03, 0.11), label=(0.85, 0.9, 0.92),
                  jeans=(0.16, 0.22, 0.34), boot=(0.24, 0.12, 0.06), sole=(0.06, 0.045, 0.04), skin=(0.78, 0.47, 0.32), hair=(0.12, 0.06, 0.035),
                  white=(0.85, 0.83, 0.8), iris=(0.20, 0.11, 0.05), eye=(0.02, 0.015, 0.02), gleam=(1, 1, 1), thread=(0.55, 0.42, 0.24))
    shown = {obj.name for obj, *_ in pieces}
    for obj in bpy.data.objects:
        obj.hide_render = obj.name not in shown
    for obj, cloth, *_ in pieces:
        material = bpy.data.materials.get(cloth) or bpy.data.materials.new(cloth)
        material.diffuse_color = (*COLORS[cloth], 1)
        obj.data.materials.clear()
        obj.data.materials.append(material)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    shading = scene.display.shading
    shading.light, shading.color_type = "STUDIO", "MATERIAL"
    shading.show_cavity, shading.show_shadows = True, True
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.exposure = 1.2
    scene.render.resolution_x = scene.render.resolution_y = 1000
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.data.type = "ORTHO"
    for name, d, z, size in (("back", (0.0, -1, 0.12), 0.61, 1.32), ("quarter", (-0.8, -0.8, 0.25), 0.61, 1.32), ("front", (0.35, 1, 0.06), 0.61, 1.32), ("face", (0.3, 1, 0.02), 1.04, 0.42),
                             ("above", (0.25, -1, 0.75), 0.80, 0.80), ("side", (1, 0.12, 0.1), 0.80, 0.80), ("chest", (0.5, 1, 0.3), 0.70, 0.56), ("nape", (-0.3, -1, 0.35), 1.03, 0.42)):
        d = Vector(d).normalized()
        camera.data.ortho_scale = size
        camera.location = Vector((0, 0, z)) + d * 5
        camera.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = sys.argv[-1].replace(".png", f"-{name}.png")
        bpy.ops.render.render(write_still=True)
