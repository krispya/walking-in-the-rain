"""Which leaves belong to which plant, where the lidar has several as one or one as several."""

import numpy as np
from scipy.spatial import cKDTree

import wood as growth
from grid import cells
from species import BUSHES


def part_under(grove, clumps):
    """What stands under a tree, or against it, was taken for some of it. It is a bush or a tree of its own."""
    land, trees = grove.land, grove.trees
    order = np.argsort(clumps[:, 8], kind="stable")
    clumps = clumps[order]
    newest, parted = max(trees) + 1, []
    for a, b in zip(np.searchsorted(clumps[:, 8], sorted(trees)), np.searchsorted(clumps[:, 8], sorted(trees), side="right")):
        if b - a < 24:
            continue
        tree = trees[int(clumps[a, 8])]
        if tree.get("planted") or "gum" in tree:
            continue
        own = growth.split(clumps[a:b, :3], clumps[a:b, 9], clumps[a, 7], tree["name"], tree["H"])
        rest = a + np.flatnonzero(~own)
        if not len(rest):
            continue
        mine = clumps[a:b][own]
        tree["R"] = min(tree["R"], float(np.percentile(np.hypot(*(mine[:, :2] - mine[:, :2].mean(0)).T), 92)) + 0.4)
        if not tree.get("set"):
            tree["x"], tree["y"] = (float(v) for v in np.average(mine[:, :2], axis=0, weights=mine[:, 9]))
        parts = growth.groups(clumps[rest, :3], 1.9 * clumps[a, 7])
        for k in np.unique(parts):
            its = rest[parts == k]
            cx, cy = clumps[its, :2].mean(0)
            H, rr, cc = float(np.percentile(clumps[its, 9], 96)) + 0.3, *cells(cx, cy)
            # A few leaves in the air are no plant, and what is all at one height is the edge of a roof
            flat_ = np.ptp(np.percentile(clumps[its, 9], (10, 90))) < 0.35 * clumps[a, 7] and len(its) > 9 and H > 2.2
            if flat_ or len(its) < 5 and clumps[its, 9].min() > 1.1:
                clumps[its, 8] = 0
                continue
            if land.wild[rr, cc] or land.park[rr, cc]:
                name = "willow" if land.from_creek[rr, cc] < 9 else "elder" if H > 2.6 else "coyoteBrush"
            else:
                name = "garden" if H > 2.8 else "hedge"
            R = float(np.percentile(np.hypot(*(clumps[its, :2] - [cx, cy]).T), 90)) + 0.4
            trees[newest] = dict(x=float(cx), y=float(cy), H=H, R=R, name=name, away=float(land.from_route[rr, cc]), seen=False)
            clumps[its, 8] = newest
            parted.append(newest)
            newest += 1
    return clumps[clumps[:, 8] > 0], len(parted)


def join_slices(grove, clumps):
    """A thin slice of a crown is some of the one next to it."""
    trees = grove.trees
    slices, many = 0, np.bincount(clumps[:, 8].astype(int), minlength=max(trees) + 1)
    for k, tree in list(trees.items()):
        if not (0 < many[k] < 90 and tree["H"] > 5.5 and tree["R"] < 0.26 * tree["H"]) or tree.get("planted") or tree.get("set") or tree["seen"] or tree["name"] in ("cypress", "sheoak", *growth.SPIRES):
            continue
        its = np.flatnonzero(clumps[:, 8] == k)
        close = np.flatnonzero((np.abs(clumps[:, 0] - tree["x"]) < 9) & (np.abs(clumps[:, 1] - tree["y"]) < 9) & (clumps[:, 8] != k) & (many[clumps[:, 8].astype(int)] > 2 * many[k]))
        gap, at = cKDTree(clumps[close, :3]).query(clumps[its, :3]) if len(close) else (np.array([99.0]), None)
        if gap.min() < 2.2:
            clumps[its, 8] = np.bincount(clumps[close[at[gap < 2.6]], 8].astype(int)).argmax()
        elif clumps[its, 9].min() > 0.3 * tree["H"]:
            clumps[its, 8] = 0
        else:
            continue
        slices += 1
    clumps = clumps[clumps[:, 8] > 0]
    few = [k for k, tree in trees.items() if tree["H"] > 2.5 and 0 < (clumps[:, 8] == k).sum() < 7]
    return clumps[~np.isin(clumps[:, 8], few)], slices


def root_all(grove, clumps):
    """Of those that nobody has seen the foot of, some would come up through a street."""
    trees = grove.trees
    standing, moved, nowhere = set(np.unique(clumps[:, 8]).astype(int)), 0, []
    for k in sorted(standing):
        tree = trees[k]
        if tree.get("planted") or tree.get("set"):
            continue
        was = tree["x"], tree["y"]
        if not grove.rooted(tree, tree["R"] + 1):
            nowhere.append(k)
        moved += was != (tree["x"], tree["y"])
    print(moved, "trunks were over a street or a walk and went to the ground beside it, and", len(nowhere), "had none near")
    return clumps[~np.isin(clumps[:, 8], nowhere)]


def part_beside(grove, clumps):
    """The same leaves, with none on a plant that is further from its foot than a plant of its kind goes.

    The crowns are as the laser found them, and where two touch, some of one was taken for the other: a
    strip of low leaves far out to one side, which a bough would have to go a long way for. Of a tree,
    such leaves stand on their own if they come down near the ground, and are left out if they hang in the
    air. A thicket is as many bushes as it takes, each on its own stems. A hedge stays as it was clipped."""
    land, trees = grove.land, grove.trees
    clumps = clumps[np.argsort(clumps[:, 8], kind="stable")]
    keep, apart, dropped = np.ones(len(clumps), bool), 0, 0
    turn = [(int(k), np.arange(a, a + n)) for k, a, n in zip(*np.unique(clumps[:, 8], return_index=True, return_counts=True))]
    while turn:
        k, its = turn.pop()
        tree = trees[k]
        if tree["name"] in ("fanPalm", "cypress", "weeds", "hedge") or "gum" in tree:
            continue
        foot = grove.beside(np.array([tree["x"], tree["y"]]), 2.7)
        out = np.hypot(*(clumps[its, :2] - foot).T) > growth.outmost(tree["name"], tree["H"], clumps[its, 9]) + growth.HANG
        if not out.any():
            continue
        many = tree["name"] in (*BUSHES, "buckeye", "tamarisk")
        rest = its[out]
        parts = growth.groups(clumps[rest, :3], 1.9 * clumps[rest[0], 7])
        for part in np.unique(parts):
            group = rest[parts == part]
            top = float(np.percentile(clumps[group, 9], 96)) + 0.3
            if not many and (len(group) < 12 or clumps[group, 9].min() > 0.45 * top or top < 1.2):
                keep[group] = False
                dropped += len(group)
                continue
            if many and len(group) < 5:
                continue
            r, c = cells(*clumps[group, :2].mean(0))
            # Beside a cedar that is another cedar, for they were planted together
            name = tree["name"] if many or tree["name"] == "cedar" and top > 6 else ("willow" if land.from_creek[r, c] < 9 else "elder" if top > 2.6 else "coyoteBrush") if land.wild[r, c] or land.park[r, c] else "garden" if top > 2.8 else "hedge"
            # It comes up where its leaves are thickest
            wide = float(growth.outmost(name, top, top))
            near = cKDTree(clumps[group, :2])
            thickest = group[np.argmax(near.query_ball_point(clumps[group, :2], 0.8 * wide, return_length=True))]
            heart = clumps[group[near.query_ball_point(clumps[thickest, :2], 0.8 * wide)]]
            new = max(trees) + 1
            trees[new] = dict(tree, x=float(heart[:, 0].mean()), y=float(heart[:, 1].mean()), H=float(np.percentile(heart[:, 9], 96)) + 0.3, R=min(tree["R"], wide), name=name)
            trees[new].pop("set", None)
            if not grove.rooted(trees[new], wide):
                del trees[new]
                keep[group] = False
                dropped += len(group)
                continue
            clumps[group, 8] = new
            turn.append((new, group))
            apart += 1
    print(apart, "plants stand apart from what they were taken for, and", dropped, "clumps hung too far out")
    return clumps[keep]
