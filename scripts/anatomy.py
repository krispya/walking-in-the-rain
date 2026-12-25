"""Works out the head, the hands and the joints of a child of six, for scripts/child.py to dress.

Usage: /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P scripts/anatomy.py
Writes scripts/anatomy.obj, in metres, with y up and the child facing +z.

The shapes come from MakeHuman (makehumancommunity.org), whose mesh and targets are in the public
domain under CC0. Nothing is taken of the body but the head and the hands. The rest is clothes.
"""

from pathlib import Path
from urllib.request import urlopen

import numpy as np

SOURCE = "https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/"
STATURE = 1.14
# MakeHuman's ages are one year for a baby and ten for a child
CHILD = (6.0 - 1) / 9


def lines(path):
    with urlopen(SOURCE + path) as file:
        return file.read().decode().splitlines()


points, faces, group = [], {}, ""
for line in lines("3dobjs/base.obj"):
    kind, *rest = line.split() or [""]
    if kind == "v":
        points.append([float(c) for c in rest])
    elif kind == "g":
        group = rest[0]
    elif kind == "f":
        faces.setdefault(group, []).append([int(c.split("/")[0]) - 1 for c in rest])
points = np.array(points)

# Even parts of everyone there is a target for, girls and boys alike
targets = {}
for sex in ("male", "female"):
    for age, share in (("baby", 1 - CHILD), ("child", CHILD)):
        targets[f"universal-{sex}-{age}-averagemuscle-averageweight"] = share / 2
        for people in ("african", "asian", "caucasian"):
            targets[f"{people}-{sex}-{age}"] = share / 6
for name, share in targets.items():
    for line in lines(f"targets/macrodetails/{name}.target"):
        if line and line[0] != "#":
            index, *offset = line.split()
            points[int(index)] += np.array([float(c) for c in offset]) * share

body = np.unique(np.concatenate([np.ravel(f) for f in faces["body"]]))
floor, crown = points[body, 1].min(), points[body, 1].max()
points = (points - [0, floor, 0]) * (STATURE / (crown - floor))
joint = lambda name: points[np.unique(np.ravel(faces[f"joint-{name}"]))].mean(axis=0)

JOINTS = ["neck", "head", "l-shoulder", "l-elbow", "l-hand", "l-finger-2-1", "l-finger-3-1", "l-finger-5-1", "l-upper-leg", "l-knee", "l-ankle", "l-eye", "mouth", "l-toe-2-4"]
out = ["# A child of six: head, hands and joints. Made by scripts/anatomy.py from MakeHuman (CC0)."]
for name in JOINTS:
    out.append(f"# joint {name} " + " ".join(f"{c:.5f}" for c in joint(name)))

neck = joint("neck")[1]
wrist = joint("l-hand")
arm = wrist - joint("l-elbow")
arm /= np.linalg.norm(arm)


def in_hand(p):
    return np.linalg.norm(p - wrist) < 0.17 and (p - wrist).dot(arm) > -0.03


pieces = {
    "head": [f for f in faces["body"] if all(points[i, 1] > neck - 0.03 and abs(points[i, 0]) < 0.13 for i in f)],
    "hand": [f for f in faces["body"] if all(in_hand(points[i]) for i in f)],
    "eye": faces["helper-l-eye"],
    "lashes": faces["helper-l-eyelashes-1"] + faces["helper-l-eyelashes-2"],
}
count = 0
for name, chosen in pieces.items():
    used = np.unique(np.concatenate([np.ravel(f) for f in chosen]))
    renamed = {old: count + new + 1 for new, old in enumerate(used)}
    out.append(f"g {name}")
    out += ["v " + " ".join(f"{c:.5f}" for c in points[i]) for i in used]
    out += ["f " + " ".join(str(renamed[i]) for i in f) for f in chosen]
    count += len(used)
    print(name, len(used), "points", points[used].min(axis=0).round(3), points[used].max(axis=0).round(3))
Path(__file__).with_name("anatomy.obj").write_text("\n".join(out) + "\n")
print("\n".join(line for line in out if line.startswith("# joint")))
