"""Which tree each bit of canopy belongs to, and of what kind that is.

The kind is told from its shape, its color from the air, how near the creek it is, and the trees people have
identified on foot. A sighting beats a guess, and what was looked at one by one beats that.
"""

import math

import numpy as np
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from skimage.feature import peak_local_max
from skimage.segmentation import watershed

import arroyo
import arroyo_mocho
import college
import survey
from grid import CELL, COLS, NORTH, ROWS, WEST, cells, drawn
from species import KNOWN


def tell_apart(canopy):
    """The number of the tree that is over each square, and which numbers those have that are known by their trunks, and the cypresses."""
    smooth = nd.gaussian_filter(canopy, 1.7)
    peaks = peak_local_max(smooth, min_distance=5, threshold_abs=1.0)
    marks = np.zeros((ROWS, COLS), int)
    marks[tuple(peaks.T)] = np.arange(1, len(peaks) + 1)
    label = watershed(-smooth, marks, mask=canopy > 0.5)
    # A low saddle between two tops makes them one crown
    parent = np.arange(len(peaks) + 1)

    def root(k):
        while parent[k] != k:
            parent[k] = parent[parent[k]]
            k = parent[k]
        return k

    saddles = {}
    for a, b, ha, hb in ((label[:-1], label[1:], smooth[:-1], smooth[1:]), (label[:, :-1], label[:, 1:], smooth[:, :-1], smooth[:, 1:])):
        m = (a != b) & (a > 0) & (b > 0)
        for i, j, h in zip(a[m], b[m], np.minimum(ha[m], hb[m])):
            key = (min(i, j), max(i, j))
            saddles[key] = max(saddles.get(key, 0), h)
    tops = np.r_[0, smooth[tuple(peaks.T)]]
    for (i, j), h in sorted(saddles.items(), key=lambda s: -s[1]):
        i, j = root(i), root(j)
        if i != j and min(tops[i], tops[j]) - h < 0.07 * min(tops[i], tops[j]) and np.hypot(*(peaks[i - 1] - peaks[j - 1])) * CELL < 6:
            i, j = (i, j) if tops[i] >= tops[j] else (j, i)
            parent[j] = i
    label = np.array([root(k) for k in range(len(parent))])[label]
    # A cypress is a spike, often in the middle of some wider crown, and gets a number after all the others
    for k, (a, b, wide, _) in enumerate(arroyo.CYPRESSES):
        r, c = cells(a, b)
        rr, cc = np.mgrid[r - 5:r + 6, c - 5:c + 6]
        round_it = np.hypot(rr - r, cc - c) * CELL <= wide
        label[rr[round_it], cc[round_it]] = np.where(canopy[rr[round_it], cc[round_it]] > 0.5, len(parent) + k, 0)

    # and of the crowns that are known by their trunks, so has each
    by_trunk = {}
    for shape, trunks in arroyo.BY_TRUNK:
        inside = np.bincount(label[drawn([shape])], minlength=label.max() + 1)
        its = np.isin(label, 1 + np.flatnonzero(inside[1 : len(parent)] > 0.5 * np.bincount(label.ravel(), minlength=len(parent))[1 : len(parent)]))
        r, c = np.nonzero(its)
        nearest = cKDTree([spot[1:3] for spot in trunks]).query(np.stack([WEST + (c + 0.5) * CELL, NORTH - (r + 0.5) * CELL], 1))[1]
        # They go by the numbers of what they are made of, or by some that nothing has, for all the others to keep theirs
        area = np.bincount(label[r, c])
        numbers = [int(k) for k in np.argsort(-area)[: len(trunks)] if area[k]]
        numbers += [int(k) for k in np.setdiff1d(np.arange(1, len(parent)), [*np.unique(label), *by_trunk])[: len(trunks) - len(numbers)]]
        label[r, c] = np.array(numbers)[nearest]
        by_trunk |= dict(zip(numbers, trunks))
    return label, by_trunk, {len(parent) + k: one for k, one in enumerate(arroyo.CYPRESSES)}


def name_trees(grove, palms, index, canopy, label, by_trunk, cypresses):
    """Puts every tree in the grove. Says where the ground is under one, and where it was only under one that is left out."""
    land, trees = grove.land, grove.trees
    tall, row, col, roof, green, bright = land.tall, land.row, land.col, land.roof, land.green, land.bright
    wild, park, church, mown, town = land.wild, land.park, land.church, land.mown, land.town
    palm_tree = cKDTree(np.array(palms)[:, :2])
    # The edge of a roof looks like leaves to the lidar, but all of it is at one height
    rim = nd.maximum_filter(roof, 5)
    struck_by = label[row[index], col[index]]
    crown_top = np.zeros(label.max() + 1)
    np.maximum.at(crown_top, struck_by, tall[index])
    level = np.bincount(struck_by, np.abs(tall[index] - crown_top[struck_by] + 0.3) < 0.4, len(crown_top)) / np.maximum(1, np.bincount(struck_by, minlength=len(crown_top)))
    # Where the ground is under a tree, and where it was only under one that is left out
    shading, bared = canopy > 2, np.zeros((ROWS, COLS), bool)
    # The fan palm is put back by hand, and what else is here was not here yet
    eaves = []
    left_out = cKDTree([*arroyo_mocho.GROWN_SINCE, arroyo_mocho.FAN_PALM[:2]])
    ids = np.unique(label[label > 0])
    slices = nd.find_objects(label)
    for k in ids:
        s = slices[k - 1]
        m = label[s] == k
        h = canopy[s][m]
        r, c = np.nonzero(m)
        w = np.maximum(h, 0.1) ** 2
        cx = WEST + (s[1].start + (c * w).sum() / w.sum() + 0.5) * CELL
        cy = NORTH - (s[0].start + (r * w).sum() / w.sum() + 0.5) * CELL
        H, area = float(np.percentile(h, 98)), len(h) * CELL**2
        if area < 0.8 or H < 0.7 or H < 4 and mown[cells(cx, cy)]:
            continue
        if H > 2.8 and left_out.query([cx, cy])[0] < 1:
            shading[s][m], bared[s][m] = False, True
            continue
        if area < 14 and min(math.hypot(cx - pole[0], cy - pole[1]) for pole in college.POLES) < 1.6:
            continue
        if H < 9 and (rim[s][m] > 0).mean() > 0.3 and level[k] > (0.45 if area < 25 else 0.6):
            eaves.append((round(cx), round(cy)))
            continue
        # What is left between two palms is the ends of their fronds
        if palm_tree.query([cx, cy])[0] < 7.2 and area < 16 and H > 3:
            continue
        R = math.sqrt(area / math.pi)
        rr, cc = cells(cx, cy)
        # How much of the crown is as wide near its top: little for a cone, most for a dome
        dome = float((h > 0.72 * H).mean())
        ndvi, light = float(np.median(green[s][m])), float(np.median(bright[s][m]))
        creek = float(land.from_creek[rr, cc])
        draw = (math.sin(cx * 12.9898 + cy * 78.233) * 43758.5453) % 1
        if k in by_trunk:
            name = by_trunk[k][0]
        elif k in cypresses:
            name = "cypress"
        elif church[rr, cc] and H > 13 and dome < 0.5:
            name = "cedar"
        elif H > 14 and dome < 0.42 and R < 0.24 * H and not wild[rr, cc]:
            name = "redwood"
        elif wild[rr, cc] or park[rr, cc]:
            if H < 3.4:
                name = "willow" if creek < 5 and draw < 0.7 else "muleFat" if creek < 14 and draw < 0.6 else "coyoteBrush" if draw < 0.9 else "elder"
            elif creek < 11:
                name = "willow" if H < 8 else "cottonwood" if draw < 0.5 else "sycamore" if draw < 0.85 else "walnut"
            elif ndvi < np.percentile(green[wild], 45) and H < 7:
                name = "buckeye" if draw < 0.4 else "elder" if draw < 0.6 else "valleyOak"
            else:
                name = "valleyOak" if light > 0.36 or H > 13 and draw < 0.6 else "liveOak"
        elif H < 2.8:
            name = "hedge"
        elif town[rr, cc]:
            name = "garden"
        else:
            name = "pistache" if draw < 0.14 else "liveOak" if draw < 0.34 and H > 6 else "garden"
        trees[int(k)] = dict(x=cx, y=cy, H=H, R=R, name=name, away=float(land.from_route[rr, cc]), seen=False)
    for name, p in survey.sightings():
        species = KNOWN.get(name)
        if not species:
            continue
        shrub = species in ("tamarisk", "elder")
        close = [(math.hypot(t["x"] - p[0], t["y"] - p[1]) - 0.5 * t["R"], k) for k, t in trees.items() if t["H"] > (1.2 if shrub else 3)]
        d, k = min(close)
        if d < 9 and not trees[k]["seen"]:
            trees[k].update(name=species, seen=True)
    # and what was looked at one by one beats that
    nearest_tree = lambda a, b: min((math.hypot(t["x"] - a, t["y"] - b), k) for k, t in trees.items() if t["name"] != "cypress" and k not in by_trunk and t["H"] > 2.8)
    by_the_creek = [(name, a, b) for name, spots in arroyo_mocho.KINDS.items() for a, b in spots]
    for name, a, b, *trunk in by_the_creek + arroyo.TREES:
        d, k = nearest_tree(a, b)
        if d > 4:
            print("no", name, "within 4 m of", (a, b), "but one at", round(d, 1))
            continue
        trees[k]["name"] = name
        if trunk:
            trees[k].update(x=float(trunk[0]), y=float(trunk[1]), set=True)
    for k, (name, a, b, *_) in by_trunk.items():
        trees[k].update(name=name, x=a, y=b, set=True)
    print(len(eaves), "were the edges of roofs")
    tally = {}
    for t in trees.values():
        if t["away"] < 60:
            tally[t["name"]] = tally.get(t["name"], 0) + 1
    print("Within 60 m:", tally, "and", sum(t["seen"] for t in trees.values()), "identified on foot")
    return shading, bared
