"""Models the hydrant at the corner of Peppertree Place.

It is the kind that California has, with water all the way up the barrel: a big outlet toward the street
and a smaller one to the side, each under a cap, and across from each the nut that opens it. How it is
proportioned is from a picture taken from the street in September of 2007, in which its paint has faded
to pink, with a pale ring under a dark top.

Usage: /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P scripts/hydrant.py [-- preview.png]
Writes scripts/raw/street/hydrant.bin. After it run scripts/pack.ts, which packs it for the app.

Blender's x is east, y north and z up, from the pavement it stands on. The game's y is up and its z south.
"""

import math
import struct
import sys
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parent.parent
TAU = math.tau
UP, STREET, SIDE = Vector((0, 0, 1)), Vector((-1, 0, 0)), Vector((0, -1, 0))
# In step with CASTIRON in land.wgsl
STUFF = ["paint", "pale", "dark", "nut"]


def rounded(profile, steps=2):
    """Takes the edge off the corners that have a third number, which is how much."""
    out = []
    for i, (height, radius, *edge) in enumerate(profile):
        if not edge or i in (0, len(profile) - 1):
            out.append((height, radius))
            continue
        here = Vector((height, radius))
        before, after = (Vector(profile[k][:2]) - here for k in (i - 1, i + 1))
        a, b = (here + way.normalized() * min(edge[0], way.length * 0.45) for way in (before, after))
        for k in range(steps + 1):
            t = k / steps
            out.append(tuple(a * (1 - t) ** 2 + here * 2 * t * (1 - t) + b * t * t))
    return out


def turned(name, profile, sides, foot=Vector(), axis=UP, stuff="paint"):
    """Turns a profile, of distances along an axis and out from it, into something round, closed at its far end."""
    across = UP.cross(axis).normalized() if abs(axis.dot(UP)) < 0.9 else Vector((1, 0, 0))
    over = axis.cross(across)
    verts = [foot + axis * h + (across * math.cos(TAU * i / sides) + over * math.sin(TAU * i / sides)) * r for h, r in profile for i in range(sides)]
    faces = [(r * sides + i, r * sides + (i + 1) % sides, (r + 1) * sides + (i + 1) % sides, (r + 1) * sides + i) for r in range(len(profile) - 1) for i in range(sides)]
    faces.append(tuple((len(profile) - 1) * sides + i for i in range(sides)))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in verts], [], faces)
    mesh.shade_smooth()
    # A nut keeps its edges. What is round has none.
    mesh.set_sharp_from_angle(angle=math.radians(44))
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.modifiers.new("even", "WEIGHTED_NORMAL").keep_sharp = True
    pieces.append((obj, stuff))


pieces = []
for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj)

# ---- The barrel: two plates bolted together at the foot, a straight pipe, and a wider head

BODY = 0.115
turned("foot", rounded([(-0.03, 0.142), (0.026, 0.142, 0.006), (0.026, 0.120)]), 20)
turned("barrel", rounded([(0.022, 0.134), (0.032, 0.146, 0.004), (0.060, 0.146, 0.008), (0.064, 0.122, 0.010), (0.098, 0.108, 0.02), (0.20, 0.102), (0.30, 0.101), (0.375, 0.102, 0.03),
                          (0.415, BODY, 0.03), (0.47, BODY), (0.53, BODY), (0.59, BODY), (0.648, BODY - 0.002), (0.67, BODY + 0.004)]), 20)
turned("ring", rounded([(0.655, 0.112), (0.660, 0.137, 0.010), (0.706, 0.137, 0.014), (0.711, 0.094)]), 20, stuff="pale")
turned("top", rounded([(0.700, 0.096), (0.716, 0.098, 0.006), (0.739, 0.088), (0.757, 0.064), (0.767, 0.033), (0.769, 0.018)]), 20, stuff="dark")
for k in range(8):
    turn = TAU * (k + 0.5) / 8
    at = Vector((math.cos(turn) * 0.133, math.sin(turn) * 0.133, 0))
    turned(f"bolt{k}", [(0.055, 0.0125), (0.076, 0.0125)], 6, at, stuff="nut")

# ---- What comes out of the sides

for name, way, high, wide in (("big", STREET, 0.555, 0.066), ("small", SIDE, 0.435, 0.042)):
    level = Vector((0, 0, high))
    # A neck that swells out of the barrel, and a cap screwed over the end of it with a five-sided nut to turn it by
    turned(name, rounded([(0.080, wide * 1.32), (0.112, wide * 1.12, 0.01), (0.122, wide, 0.01), (0.142, wide), (0.150, wide)]), 16, level, way)
    turned(name + "cap", rounded([(0.136, wide), (0.138, wide * 1.17, 0.004), (0.176, wide * 1.17, 0.010), (0.184, wide * 0.80, 0.006), (0.187, wide * 0.34)]), 16, level, way, "pale" if name == "big" else "paint")
    turned(name + "nut", [(0.182, 0.0195), (0.212, 0.0165)], 5, level, way, "nut")
    # Across from it the packing round its stem, and the nut
    turned(name + "stem", rounded([(0.080, wide * 1.0), (0.118, wide * 0.86, 0.008), (0.132, wide * 0.80, 0.008), (0.136, wide * 0.46, 0.006), (0.152, wide * 0.42, 0.006), (0.155, wide * 0.2)]), 12, level, -way)
    turned(name + "stemnut", [(0.150, 0.0165), (0.184, 0.0140)], 5, level, -way, "nut")

# ---- Out to the game

bpy.context.view_layer.update()
seen = bpy.context.evaluated_depsgraph_get()
meshes = [(obj.evaluated_get(seen).to_mesh(), stuff) for obj, stuff in pieces]
everything, faces = [], []
for mesh, _ in meshes:
    mesh.calc_loop_triangles()
    first = len(everything)
    everything += [v.co.copy() for v in mesh.vertices]
    faces += [[first + i for i in tri.vertices] for tri in mesh.loop_triangles]
# The pavement keeps the light from below off it
first = len(everything)
everything += [Vector((x, y, 0)) for x, y in ((-2, -2), (2, -2), (2, 2), (-2, 2))]
faces.append([first, first + 1, first + 2, first + 3])
solid = BVHTree.FromPolygons(everything, faces)
RAYS = [Vector((math.sqrt(1 - z * z) * math.cos(i * 2.39996), math.sqrt(1 - z * z) * math.sin(i * 2.39996), z)) for i, z in ((i, 1 - (i + 0.5) / 128) for i in range(256))]


def openness(p, n):
    """How little of what a point faces is close by, from 0 to 1. Seams come out dark."""
    found = total = 0
    for ray in RAYS:
        facing = ray.dot(n)
        if facing < 0.06:
            continue
        total += facing
        hit, _, _, away = solid.ray_cast(p + n * 0.0015, ray, 0.16)
        found += facing * (1 if hit is None else (away / 0.16) ** 0.7)
    return found / total


vertices, indices, places = bytearray(), [], {}
for mesh, stuff in meshes:
    for tri in mesh.loop_triangles:
        for corner, i in zip(tri.loops, tri.vertices):
            p, n = mesh.vertices[i].co, mesh.corner_normals[corner].vector
            key = (stuff, *(round(c, 5) for c in p), *(round(c, 2) for c in n))
            if key not in places:
                places[key] = len(places)
                vertices += struct.pack("<8f", p.x, p.z, -p.y, n.x, n.z, -n.y, openness(p, n), STUFF.index(stuff))
            indices.append(places[key])
out = ROOT / "scripts/raw/street/hydrant.bin"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_bytes(struct.pack("<2I", len(places), len(indices)) + bytes(vertices) + struct.pack(f"<{len(indices)}I", *indices))
print(f"HYDRANT {len(places)} vertices, {len(indices) // 3} triangles")

# ---- A look at it, for whoever is changing it

if "--" in sys.argv:
    COLORS = dict(paint=(0.62, 0.32, 0.27), pale=(0.72, 0.52, 0.45), dark=(0.03, 0.03, 0.035), nut=(0.42, 0.22, 0.18))
    for obj, stuff in pieces:
        material = bpy.data.materials.get(stuff) or bpy.data.materials.new(stuff)
        material.diffuse_color = (*COLORS[stuff], 1)
        obj.data.materials.append(material)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    shading = scene.display.shading
    shading.light, shading.color_type = "STUDIO", "MATERIAL"
    shading.show_cavity, shading.show_shadows = True, True
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x, scene.render.resolution_y = 700, 1000
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.data.type, camera.data.ortho_scale = "ORTHO", 0.95
    for name, d in (("street", (-1, -0.5, 0.25)), ("walk", (-0.25, -1, 0.35)), ("back", (0.8, 0.7, 0.3))):
        d = Vector(d).normalized()
        camera.location = Vector((0, 0, 0.38)) + d * 5
        camera.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = sys.argv[-1].replace(".png", f"-{name}.png")
        bpy.ops.render.render(write_still=True)
