"""What single trees look like, as far as a photograph or the lidar shows it.

Whatever is written down here is built as it is. All the rest of a tree, and every tree that is not here,
is grown. To add one, find it in a photograph and trace its trunk from the ground up, in pixels, with how
thick it is where that shows, and those of its boughs that stand out. For a photograph that is not here yet,
give the pixels of some things whose places are known, and which way it looks by its compass: where it was
taken from follows. Run this file by itself to see how well that fits, and how high and how far out each
trace comes to in meters.

One photograph does not say what comes toward it and what goes away. So the same tree in two of them is
better than in one, and otherwise boughs go to where there are leaves for them, and trunks wander as much
that way as they are seen to do across it.
"""

import math

import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.optimize import least_squares
from scipy.spatial import cKDTree

# ---- Where the photographs were taken from. The points are things that the lidar has: corners of roofs, trunks,
# a lantern. Either number of a pixel may be missing. The heights are above the sea, as in build.py.

PHOTOS = dict(
    corner=dict(size=(2216, 1344), near=(18, 74, 156.1), looks=29, points=[
        ((1692, 1035), (37.3, 74.8, 154.1)), ((824, 725), (41.5, 94.3, 160.7)), ((1280, 678), (41.5, 81.95, 160.85)),
        ((858, None), (41.9, 93.9, 157)), ((1268, None), (41.9, 82.4, 160)), ((1022, 518), (41.1, 88.35, 165.35)),
        ((60, None), (37.5, 126.8, 156)), ((268, None), (44.0, 126.6, 156))]),
    ranch=dict(size=(2190, 1324), near=(20, 38, 156.3), looks=-5, points=[
        ((1467, 752), (40.4, 29.6, 159.4)), ((1257, 774), (49.85, 30.75, 160.25)), ((800, 857), (40.75, 41.55, 157.35)), ((1745, 870), (40.4, 23.9, 157.36)),
        ((838, None), (41.3, 41.1, 156)), ((1822, None), (40.4, 22.4, 160)), ((100, None), (45.9, 56.5, 157))]),
    court=dict(size=(2212, 1330), near=(62, 53, 157.3), looks=-66, points=[
        ((356, 1030), (78.75, 41.35, 155.17)), ((377, 703), (78.75, 41.35, 160.37)), ((1567, 935), (62.3, 41.0, 156.89)), ((1552, 983), (62.6, 41.0, 156.54)),
        ((906, 1000), (74.3, 34.3, 155.1)), ((636, None), (94.1, 23.2, 158)), ((752, None), (92.8, 18.4, 158))]))
# How long the lens is, in pixels. They were all taken with the same one.
LENS = 1153

# ---- The trees, by where they come out of the ground. A trace is of pixels from the bottom to the top, and of
# how thick the wood is there if that can be seen. `tufts` are shoots on a bare trunk: where, and how far out.
# `crown` is for a tree that was not as large in the photograph as the lidar has it: how far its leaves go to the
# left, up, to the right and down, as far as those edges are in the picture. It is that large, whatever stood there in 1993.
# `reach` is how far out from its foot it went at the most, in meters, by photographs from the air, if that was less than in the lidar.
# `leader` is how high the thin tip of a cedar ends and where it comes out of the rest, by how far down the picture both are.
# `thin` is how far up, for its height, there is sky between its boughs, with leaves only along what was traced.

PORTRAITS = [
    # The she-oak on the corner. It leans a little to the south, and parts in two halfway up. A heavy bough goes out low on
    # either side
    dict(at=(37.3, 74.8), trunk=dict(corner=[
        (1693, 1030, 83), (1692, 990, 70), (1692, 940, 68), (1692, 850, 63), (1691, 790, 60), (1688, 740, 50), (1687, 690, 46), (1685, 640, 44), (1684, 590, 44), (1685, 540, 44),
        (1687, 500, 38), (1690, 470, 34), (1693, 380, 27), (1693, 300, 20), (1700, 240, 16), (1707, 200, 13)]),
        boughs=[("corner", [(1672, 565), (1650, 532), (1634, 500), (1625, 475), (1616, 436), (1601, 410), (1575, 390), (1545, 370), (1525, 350)]),
                ("corner", [(1700, 748), (1740, 738), (1790, 725), (1840, 703), (1880, 680), (1930, 640), (1965, 605)]),
                ("corner", [(1668, 645), (1620, 622), (1570, 597), (1520, 568), (1460, 540), (1400, 520), (1340, 505)])],
        tufts=[("corner", 1692, 893, 52)]),
    # The one on the island. It is upright as far as the first leaves and turns to the street from there
    dict(at=(45.9, 56.5), trunk=dict(ranch=[(100, 885, 31), (101, 850, 30), (110, 815, 29), (117, 780, 30), (125, 740, 30), (127, 700, 30), (125, 650, 28), (120, 600, 26), (112, 550, 24)])),
    # The maple by the lantern, which parts in two as high as a person reaches, with long boughs out over the street
    dict(at=(80.05, 40.85), crown=("court", 0, 405, 655, None), trunk=dict(court=[
        (349, 1025, 24), (350, 920, 20), (348, 845, 20), (342, 808, 15), (335, 760, 14), (322, 728, 13), (315, 680, 12), (310, 630, 10), (302, 570, 9), (300, 520, 7), (300, 470, 5)]),
        boughs=[("court", [(356, 835), (374, 805), (388, 775), (399, 740), (405, 700), (410, 645), (425, 585), (440, 540)]),
                ("court", [(322, 745), (300, 735), (270, 718), (240, 695), (210, 683), (165, 668), (90, 650), (30, 615)]),
                ("court", [(297, 733), (280, 695), (260, 668), (235, 630), (200, 600), (165, 565)])]),
    # The birches by the drive, white all the way down. The near one comes up as two trunks, which show at their feet and
    # again where the leaves are thin
    dict(at=(74.3, 34.3), crown=("court", 795, 535, 1030, 940), thin=0.5, trunk=dict(court=[
        (903, 1000, 8), (903, 960, 7), (906, 900, 7), (911, 820, 7), (917, 770, 6), (918, 700, 5), (918, 640, 4), (916, 560, 2)]),
        boughs=[("court", [(907, 995), (913, 980), (916, 940), (920, 890), (927, 840), (935, 790), (945, 730), (958, 685), (966, 640), (968, 590)]),
                ("court", [(913, 760), (904, 720), (893, 680), (884, 630), (878, 585), (874, 550)]),
                ("court", [(912, 800), (900, 770), (884, 740), (866, 715), (850, 705), (838, 712)]),
                ("court", [(884, 640), (868, 625), (856, 600), (847, 575)])]),
    dict(at=(75.8, 29.0), thin=0.5, trunk=dict(court=[(990, 967, 6), (990, 920, 5), (991, 890, 5), (993, 850, 5), (998, 780, 4), (1000, 700, 4), (999, 620, 3), (997, 560, 2), (995, 520, 1)]),
        boughs=[("court", [(1000, 720), (1008, 680), (1020, 640), (1032, 610), (1046, 600), (1054, 612)]),
                ("court", [(996, 800), (1012, 760), (1034, 720), (1056, 695), (1072, 688)]),
                ("court", [(999, 680), (990, 640), (982, 610), (975, 585)])]),
    # The two cedars by the drive to the church. Their tips were long and thin then. By 2021 the lidar has them flat.
    # The first went out 4.5 m in June of 1993 and 6.5 m in 2010, and by 2021 it hung 8 m out, over half of the lane.
    # This is between the first two
    dict(at=(37.5, 126.8), reach=5.5, leader=("corner", 575, 662)),
    dict(at=(44.0, 126.6), leader=("corner", 624, 688)),
    # The pines behind the ranch
    dict(at=(97.7, 22.6), trunk=dict(court=[(557, 915, 14), (560, 850, 13), (562, 790, 13), (566, 750, 12)])),
    dict(at=(94.1, 23.2), trunk=dict(court=[(636, 920, 17), (636, 830, 16), (637, 800, 15)])),
    dict(at=(97.3, 19.6), trunk=dict(court=[(677, 930, 15), (677, 845, 14), (676, 770, 13), (676, 720, 12), (678, 670, 12), (682, 635, 11), (684, 480, 8), (690, 245, 1)])),
    dict(at=(92.8, 18.4), trunk=dict(court=[(752, 915, 19), (752, 870, 16), (756, 835, 15), (757, 770, 14), (760, 740, 13), (764, 680, 12), (765, 650, 11), (775, 445, 1)]))]


def axes(turn, tilt, roll):
    """Ahead, right and up for whoever looks some way: how far round from the east, how far up, and how far over."""
    a, b, c = np.radians((turn, tilt, roll))
    ahead = np.array([math.cos(a) * math.cos(b), math.sin(a) * math.cos(b), math.sin(b)])
    right = np.array([math.sin(a), -math.cos(a), 0])
    up = np.cross(right, ahead)
    return ahead, right * math.cos(c) + up * math.sin(c), up * math.cos(c) - right * math.sin(c)


def seen(camera, size, places):
    """The pixels at which places are in a photograph."""
    ahead, right, up = axes(*camera[3:])
    off = np.atleast_2d(places) - camera[:3]
    far = off @ ahead
    return np.c_[size[0] / 2 + LENS * (off @ right) / far, size[1] / 2 - LENS * (off @ up) / far]


def _solve(photo):
    pixels = np.array([pixel for pixel, _ in photo["points"]], float)
    places = np.array([place for _, place in photo["points"]], float)
    known = np.isfinite(pixels)

    def miss(camera):
        gaps = (seen(camera, photo["size"], places) - pixels)[known]
        # It stands on a car, looks where the compass says, and is level
        return np.r_[gaps / 8, (camera[2] - photo["near"][2]) / 0.3, (camera[3] - photo["looks"]) / 4, camera[5]]

    found = least_squares(miss, [*photo["near"], photo["looks"], 11, 0], loss="soft_l1", x_scale=[1, 1, 0.3, 2, 2, 1]).x
    return np.round(found, 3), np.where(known, np.abs(seen(found, photo["size"], places) - pixels), np.nan)


CAMERAS = {name: _solve(photo)[0] for name, photo in PHOTOS.items()}


def _across(name, foot):
    """The way that is to the right in a photograph at some tree, and how far away the tree is."""
    away = np.asarray(foot[:2]) - CAMERAS[name][:2]
    far = float(np.hypot(*away))
    return np.array([away[1], -away[0]]) / far, far


def lay(name, trace, foot):
    """A trace as meters to the right of the foot of the tree, meters above it, and how thick: as if it all stood no nearer and no further off."""
    camera, (width, height) = CAMERAS[name], PHOTOS[name]["size"]
    ahead, right, up = axes(*camera[3:])
    across, far = _across(name, foot)
    facing = np.array([-across[1], across[0], 0])
    trace = np.array([(*point, 0)[:3] for point in trace], float)
    rays = ahead + ((trace[:, :1] - width / 2) * right - (trace[:, 1:2] - height / 2) * up) / LENS
    reach = (np.array(foot) - camera[:3]) @ facing / (rays @ facing)
    hit = camera[:3] + rays * reach[:, None] - foot
    return np.c_[hit[:, :2] @ across, hit[:, 2], trace[:, 2] * reach / LENS]


def pushed(line, eye, depth):
    """The same places in a photograph taken from `eye`, but each so many meters further off."""
    return eye + (line - eye) * (1 + depth / math.hypot(*eye[:2]))[:, None]


def _settled(line, eye, begins, leaves, side):
    """A bough that was traced as if it were neither nearer nor further off than its trunk, turned to where it has leaves.

    It `begins` so much further off than that. With no leaves anywhere near it, it goes a little to whichever
    `side`, or a tree would be as flat as its photograph."""
    along = np.r_[0, np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))]
    turns = [pushed(line, eye, begins + slope * along) for slope in np.linspace(-1.1, 1.1, 23)]
    if len(leaves):
        near, outer = cKDTree(leaves), along >= 0.4 * along[-1]
        bare = np.array([np.minimum(near.query(turn[outer])[0], 3).mean() for turn in turns])
    else:
        bare = np.zeros(len(turns))
    return turns[int(np.argmin(bare + 0.3 * np.abs(np.linspace(-1.1, 1.1, 23) - 0.35 * side)))]


def _found(at):
    return next((p for p in PORTRAITS if math.dist(p["at"], at) < 0.8), None)


def crown(at, ground):
    """How far above its foot the leaves of a tree were in a photograph, at the least and at the most, and how far out from
    it: each of them nothing if that does not show, and nothing at all if nobody has looked."""
    one = _found(at)
    if not one or "crown" not in one:
        return None
    name, left, top, right, bottom = one["crown"]
    foot = np.array([*one["at"], ground])
    middle = seen(CAMERAS[name], PHOTOS[name]["size"], foot)[0, 0]
    up = [None if y is None else float(lay(name, [(middle, y)], foot)[0, 1]) for y in (bottom, top)]
    out = [abs(float(lay(name, [(x, top)], foot)[0, 0])) for x in (left, right) if x is not None]
    return *up, (sum(out) / len(out) if out else None)


def reach(at):
    """How far out from its foot a tree went at the most, in meters, or nothing."""
    return (_found(at) or {}).get("reach")


def leader(at, ground):
    """How far above its foot the tip of a cedar ended and where it came out of the rest, or nothing."""
    one = _found(at)
    if not one or "leader" not in one:
        return None
    name, *rows = one["leader"]
    foot = np.array([*one["at"], ground])
    middle = seen(CAMERAS[name], PHOTOS[name]["size"], foot)[0, 0]
    return tuple(float(lay(name, [(middle, y)], foot)[0, 1]) for y in rows)


def portrait(at, ground, leaves=()):
    """What is known of the tree that stands there, in meters from its foot, or nothing. So are its `leaves`.

    Its trunk, as places (east, north, up) half a meter apart, its radius at each of them or nothing where it
    does not show, its boughs in the same way, and its tufts."""
    one = _found(at)
    if not one or "trunk" not in one:
        return None
    foot = np.array([*one["at"], ground])
    views, shifts = [], {}
    for name, trace in one["trunk"].items():
        line = lay(name, trace, foot)
        # Where the ground is hidden the lowest that is seen is right over the foot. The rest goes by that
        shifts[name] = line[0, 0]
        line[:, 0] -= line[0, 0]
        if line[0, 1] < 0.6:
            line[:, 1] = np.maximum(line[:, 1] - line[0, 1], 0)
        views.append((_across(name, foot)[0], line))
    top = max(line[-1, 1] for _, line in views)
    up = np.linspace(0, top, max(3, round(top / 0.5) + 1))
    sums, most = np.zeros((len(up), 2)), np.zeros((len(up), 2, 2))
    for across, line in views:
        there = np.interp(up, line[:, 1], line[:, 0])
        weight = np.where(up <= line[-1, 1] + 0.01, 1.0, 0.02)
        sums += (there * weight)[:, None] * across
        most += weight[:, None, None] * np.outer(across, across)
    # With one view it is all across, and with two it is where they meet
    off = np.einsum("nij,nj->ni", np.linalg.pinv(most, rcond=0.03, hermitian=True), sums)
    if len(views) == 1:
        rng = np.random.default_rng([int(abs(v) * 100) for v in one["at"]])
        across, line = views[0]
        lean = off @ across
        straight = np.linspace(0, lean[-1], len(up))
        wander = gaussian_filter1d(rng.normal(0, 1, len(up)), 4) * np.minimum(1, up / 3)
        off += (wander / max(np.abs(wander).max(), 1e-6) * max(0.012 * top, np.abs(lean - straight).max()))[:, None] * np.array([-across[1], across[0]])
    off = gaussian_filter1d(off, 1.2, axis=0, mode="nearest")
    off -= off[0]
    across, line = views[0]
    thick = np.where(line[:, 2] > 0, line[:, 2] / 2, np.nan)
    radius = np.interp(up, line[:, 1], thick) if np.isfinite(thick).all() else None
    trunk, boughs = np.c_[off, up], []
    for n, (name, trace) in enumerate(one.get("boughs", ())):
        (across, far), eye = _across(name, foot), CAMERAS[name][:3] - foot
        line = lay(name, trace, foot)
        line = np.c_[(line[:, :1] - shifts.get(name, 0)) * across, line[:, 1]]
        # It comes out of whatever wood is behind the first of it, from a little further down if it was traced from the side of that
        wood = np.vstack([trunk, *boughs])
        aside = np.linalg.norm(seen(CAMERAS[name], PHOTOS[name]["size"], foot + wood) - seen(CAMERAS[name], PHOTOS[name]["size"], foot + line[:1]), axis=1) * far / LENS
        start = int(aside.argmin())
        line = _settled(line, eye, float(wood[start, :2] @ -eye[:2]) / far, leaves, 1 if n % 2 else -1)
        if aside[start] > 0.15 and start not in np.cumsum([0, len(trunk), *map(len, boughs)]):
            start -= 1
        boughs.append(np.vstack([wood[start], line if aside[start] > 0.15 else line[1:]]))
    tufts = []
    for name, x, y, wide in one.get("tufts", ()):
        line = lay(name, [(x, y, 2 * wide)], foot)[0]
        tufts.append((float(line[1]), float(line[2] / 2)))
    return dict(trunk=trunk, radius=radius, boughs=boughs, tufts=tufts, thin=one.get("thin"))


if __name__ == "__main__":
    for name, photo in PHOTOS.items():
        camera, gaps = _solve(photo)
        print(f"{name}: at {camera[:3].round(1)}, looks {camera[3]:.1f} round and {camera[4]:.1f} up, and is off by", gaps.round().tolist(), "pixels")
    for one in PORTRAITS:
        if "leader" in one:
            print(one["at"], "tip from {1:.1f} to {0:.1f} m up".format(*leader(one["at"], 154.2)))
        shape = portrait(one["at"], 154.5)
        if not shape:
            continue
        x, y, high = shape["trunk"][-1]
        print(one["at"], f"trunk traced for {high:.1f} m, and {math.hypot(x, y):.1f} m over by then;", "thick at breast height" if shape["radius"] is not None else "", None if shape["radius"] is None else round(2 * float(np.interp(1.3, shape["trunk"][:, 2], shape["radius"])), 2),
              "" if "crown" not in one else f"; leaves from, to and out to {crown(one['at'], 154.9)}", "; boughs", [f"{line[0, 2]:.1f} to {line[-1, 2]:.1f} m up, {np.hypot(*line[-1, :2]):.1f} out" for line in shape["boughs"]], "tufts", np.round(shape["tufts"], 1).tolist())
