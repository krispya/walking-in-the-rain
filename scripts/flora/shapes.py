"""The shapes that some trees are known by: those in a photograph, the tips of the cedars, and the plumes of the she-oaks."""

import math

import numpy as np
from scipy.spatial import cKDTree

import arroyo
import portraits
import wood as growth
from grid import cells, own_numbers


def leaning(tree, leaves):
    """How far to the east and to the north of its foot the top of a tree that goes up to a point is.

    That is where its highest leaves were struck. No trunk leans by more than one in sixteen, so whatever is
    further off than that is something else."""
    high = leaves[:, 2] - tree["foot"][2]
    off = np.median(leaves[high > 0.9 * high.max(), :2], 0) - tree["foot"][:2]
    return off * min(1, 0.06 * tree["H"] / max(np.hypot(*off), 1e-6))


def axis_of(tree, h):
    """Where the middle of the trunk of one of those is at some heights, from its foot: as it was traced, as far as that goes, and from there to its top."""
    h, H = np.asarray(h, float), tree["H"]
    if not tree["known"]:
        # It stands upright, and leans the more the higher
        return tree["lean"] * ((h / H).clip(0, 1) ** 1.6)[..., None]
    line = tree["known"]["trunk"]
    end = line[-1]
    traced_ = np.stack([np.interp(h, line[:, 2], line[:, k]) for k in (0, 1)], -1)
    return traced_ + (tree["lean"] - end[:2]) * (((h - end[2]) / max(H - end[2], 1)).clip(0, 1) ** 1.3)[..., None]


def look_up(grove, clumps):
    """Some trees are known one by one, from a photograph. See portraits.py"""
    trees, known_trees = grove.trees, {}
    for k, tree in trees.items():
        is_its = clumps[:, 8] == k
        if not is_its.any() or tree["name"] == "cypress":
            continue
        tree["foot"] = grove.foot_of(tree)
        # and not whatever bush is at the foot of it
        tree["known"] = portraits.portrait((tree["x"], tree["y"]), tree["foot"][2], clumps[is_its, :3] - tree["foot"]) if tree["H"] > 4 else None
        if tree["known"]:
            known_trees[k] = tree
        if tree["name"] in growth.SPIRES:
            tree["lean"] = leaning(tree, clumps[is_its, :3])
    lost = [one["at"] for one in portraits.PORTRAITS if all(math.dist(one["at"], (t["x"], t["y"])) > 0.8 for t in trees.values() if t["H"] > 4 and "foot" in t)]
    assert not lost, f"these are in portraits.py, and no tree with leaves stands there: {lost}, but {[(t['name'], round(t['x'], 1), round(t['y'], 1), t['H']) for t in trees.values() if min(math.dist(spot, (t['x'], t['y'])) for spot in lost) < 6]}"
    return known_trees


def tipped(grove, leaves, tree):
    """The leaves of a deodar cedar: a long thin tip, and from the foot of it one even slope out to its widest boughs, in level tiers.

    That is how it is known from far off. The laser hardly strikes a tip that is thin, and an old cedar loses it
    and goes flat, as those by the church had by 2021. How long it was is from a photograph where one shows it."""
    own, H = own_numbers(*tree["foot"][:2], 3), tree["H"]
    long = own.uniform(0.17, 0.23) * min(H, 19)
    top, under = portraits.leader((tree["x"], tree["y"]), tree["foot"][2]) or (H + 0.3 * long, H - 0.7 * long)
    tree.update(H=top, lean=tree["lean"] * 0.7)
    leaves = leaves[leaves[:, 9] < under]
    off = leaves[:, :2] - tree["foot"][:2] - axis_of(tree, leaves[:, 9])
    out, turn = np.hypot(*off.T), np.arctan2(off[:, 1], off[:, 0])
    # How far out it goes on each side. A side that was in the shade of another tree is shorter, but not by as much as the laser has it
    sides = np.arange(24) * math.pi / 12
    wide = np.array([np.percentile(near, 95) if len(near := out[np.cos(turn - side) > 0.92]) > 5 else 0 for side in sides])
    wide = np.minimum(np.maximum(wide, np.median(wide)) * 0.5 + wide * 0.5, portraits.reach((tree["x"], tree["y"])) or np.inf)
    wide = np.convolve(np.r_[wide[-2:], wide, wide[:2]], [0.1, 0.2, 0.4, 0.2, 0.1], "valid")
    low, apart = np.percentile(leaves[:, 9], 3), own.uniform(1.25, 1.5)
    # It is at its widest at its lowest boughs, so the slope is one straight line from the tip to there
    shoulder, own_turn = 0.3 * (top - under), own.uniform(0, 6.283)

    def edge(turn, h):
        """Where its outline is. No two boughs are quite as long as each other."""
        full = np.interp(turn, sides, wide, period=2 * math.pi)
        return (shoulder + np.maximum(full - shoulder, 0) * np.clip((under - h) / (0.88 * (under - low)), 0, 1)) * (1 + 0.06 * np.sin(3 * turn + 2.4 * np.round(h / apart) + own_turn))

    was = np.array([np.percentile(near, 95) if len(near := out[(np.cos(turn - t) > 0.88) & (np.abs(leaves[:, 9] - h) < 0.9)]) > 5 else max(near, default=o) for t, h, o in zip(turn, leaves[:, 9], out)])
    more = np.clip(edge(turn, leaves[:, 9]) / np.maximum(was, 0.3), 0.3, 1.5)
    more = np.minimum(more, 1.04 * edge(turn, leaves[:, 9]) / np.maximum(out, 0.05))
    leaves[:, :2] += off * (more - 1)[:, None]
    leaves = leaves[own.random(len(leaves)) < more**0.7]
    # Boughs end at that line all the way round, also where the laser had few of them
    size = np.median(leaves[:, 7])
    for h in np.arange(under - 0.5, max(low, 0.2 * H), -0.55 * apart):
        around = 2 * math.pi * float(edge(sides, h).mean())
        for t in (np.arange(max(5, round(around / 1.0))) + own.random()) * 2 * math.pi / max(5, round(around / 1.0)):
            for far in (0.96, 0.66):
                way_out = np.array([math.cos(t), math.sin(t)])
                at = np.array([*(tree["foot"][:2] + axis_of(tree, h) + way_out * far * own.uniform(0.94, 1.04) * float(edge(t, h))), tree["foot"][2] + h + own.normal(0, 0.12)])
                if np.linalg.norm(leaves[:, :3] - at, axis=1).min() > 0.85:
                    leaves = np.vstack([leaves, [*at, *(way_out * 0.85), 0.5, 0.75, size, leaves[0, 8], at[2] - tree["foot"][2]]])
    off = leaves[:, :2] - tree["foot"][:2] - axis_of(tree, leaves[:, 9])
    out, turn = np.hypot(*off.T), np.arctan2(off[:, 1], off[:, 0])
    tier = (leaves[:, 9] + 0.18 * out + 0.3 * np.sin(2 * turn + own.uniform(0, 6.283)) + 0.2 * np.sin(5 * turn)) / apart
    nearer = -0.8 * apart * (tier - np.round(tier))
    leaves[:, 5] *= 0.4
    leaves[:, 2] += nearer
    leaves[:, 9] += nearer
    # What went up to its tier with that is not to stand out of the slope
    leaves[:, :2] += off * (np.minimum(1, 1.02 * edge(turn, leaves[:, 9]) / np.maximum(out, 0.05)) - 1)[:, None]
    tip = []
    for n, h in enumerate(np.arange(under - 0.4, top - 0.2, 0.36)):
        # Short level shoots all round it, in whorls with a gap between them. It gets wider faster toward its foot
        down = (top - h) / (top - under)
        far_out = 0.05 + (top - under) * (0.09 * down + 0.19 * down**2)
        many = 3 if far_out < 0.3 else 4 if far_out < 0.6 else 6
        for k in range(many):
            way = n * 2.39996 + k * 6.283 / many + own.normal(0, 0.25)
            way_out = np.array([math.cos(way), math.sin(way)])
            far = far_out * own.uniform(0.45, 0.85)
            at = tree["foot"][:2] + axis_of(tree, h) + way_out * far
            tip.append([*at, tree["foot"][2] + h - 0.1 * far, *(way_out * 0.8), 0.6, 0.95, min(0.22 + 0.36 * far_out, 0.5), leaves[0, 8], h - 0.1 * far])
    tip.append([*(tree["foot"][:2] + axis_of(tree, top)), tree["foot"][2] + top - 0.12, 0, 0, 1, 1, 0.24, leaves[0, 8], top - 0.12])
    # None of it is in a house, or in the way
    r, c = cells(leaves[:, 0], leaves[:, 1])
    return grove.cleared(np.vstack([leaves[(grove.land.roof[r, c] == 0) | (leaves[:, 9] > grove.land.roof[r, c] + 1)], tip]))


def leaved(clumps, k, tree):
    """Leaves for the boughs that a photograph shows and the lidar has nothing on, as they are elsewhere on that tree, and for the shoots on its trunk."""
    its, more = clumps[clumps[:, 8] == k], []
    near, rng = cKDTree(its[:, :3]), own_numbers(*tree["foot"][:2])
    trunk = tree["known"]["trunk"]
    for line in tree["known"]["boughs"] + [trunk] * (tree["name"] not in growth.SPIRES):
        along = np.r_[0, np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))]
        for s in np.arange(along[-1], (0.8 if line is trunk else 0.4) * along[-1], -1.3):
            at = tree["foot"] + [np.interp(s, along, line[:, i]) for i in range(3)]
            gap, one = near.query(at)
            if gap < (0.6 if s == along[-1] else 1.1):
                continue
            # What is round some place in the crown, brought here
            some = its[near.query_ball_point(its[one, :3], 1.25)].copy()
            by = at + [0, 0, 0.15] - some[:, :3].mean(0)
            some[:, :3] += by
            some[:, 9] += by[2]
            more.append(some)
    for h, out in tree["known"]["tufts"]:
        many = round(16 * out)
        turn, rise = rng.uniform(0, 2 * np.pi, many), rng.uniform(-0.5, 0.5, many)
        way_out = np.c_[np.cos(turn), np.sin(turn)]
        at = tree["foot"][:2] + [np.interp(h, trunk[:, 2], trunk[:, i]) for i in (0, 1)] + way_out * (out * rng.uniform(0.5, 0.8, many))[:, None]
        more.append(np.c_[at, tree["foot"][2] + h + rise * out, way_out * 0.9, rise, np.full(many, 0.7), np.full(many, 0.45), np.full(many, k), h + rise * out])
    return more


def shaped(grove, clumps, known_trees, by_trunk):
    """All the leaves, with those of these trees where they are to be."""
    trees = grove.trees
    for k, tree in trees.items():
        is_its = clumps[:, 8] == k
        if tree["name"] == "cedar" and tree["H"] > 8 and is_its.sum() > 20:
            clumps = np.vstack([clumps[~is_its], tipped(grove, clumps[is_its], tree)])
    # Where several go up to a point close together the laser has them as one hill. Each is as slim as it was
    for k, (*_, slope) in ((k, spot) for k, spot in by_trunk.items() if len(spot) > 3):
        is_its = clumps[:, 8] == k
        off = clumps[:, :2] - trees[k]["foot"][:2] - axis_of(trees[k], clumps[:, 9])
        clumps = clumps[~is_its | (np.hypot(*off.T) < 0.7 + slope * (clumps[is_its, 9].max() - clumps[:, 9]))]
    # and the she-oaks in the open are not one heap of leaves but many plumes
    for k, tree in trees.items():
        if tree["name"] == "sheoak" and min(math.dist((tree["x"], tree["y"]), spot) for spot in arroyo.OPEN) < 0.5:
            is_its = clumps[:, 8] == k
            clumps = np.vstack([clumps[~is_its], grove.cleared(growth.plumes(clumps[is_its], np.random.default_rng(k)))])
    for k, tree in known_trees.items():
        if tree["known"]["thin"]:
            off = cKDTree(growth.traced(tree["foot"], tree["known"])).query(clumps[:, :3])[0]
            clumps = clumps[(clumps[:, 8] != k) | (clumps[:, 9] < tree["known"]["thin"] * tree["H"]) | (off < 0.75)]
    return np.vstack([clumps, *(some for k, tree in known_trees.items() for some in leaved(clumps, k, tree))])
