"""The palms, which the lidar shows one by one."""

import math

import numpy as np
from scipy import ndimage as nd
from scipy.spatial import cKDTree

import arroyo
import arroyo_mocho
import cedar_grove
from grid import COLS, ROWS, cells


def find_palms(land):
    """Where each stands and how high it goes, with how far its head goes out and how far down.

    Then which points of the lidar are the leaves of all the rest, and how high those go in every square."""
    x, y, tall, leafy = land.x, land.y, land.tall, land.leafy
    flat = land.row * COLS + land.col
    canopy = np.zeros(ROWS * COLS, np.float32)
    np.maximum.at(canopy, flat[leafy], tall[leafy])
    canopy = canopy.reshape(ROWS, COLS)
    palms = []
    for a, b in cedar_grove.PALMS + arroyo.PALMS:
        r, c = cells(a, b)
        # Two of them stand under a big oak, so nothing over twenty metres is theirs
        heads = canopy[r - 3:r + 4, c - 3:c + 4]
        top = np.percentile(np.where(heads < 20.5, heads, 16), 90)
        palms.append((a, b, float(land.ground[r, c]), float(top)))
    palms += [(a, b, float(land.ground[cells(a, b)]), float(top)) for a, b, top in arroyo_mocho.PALMS]
    palm_tree = cKDTree(np.array(palms)[:, :2])
    print(len(palms), "palms, tops at", np.round(sorted(p[3] for p in palms), 1))
    near_palm, which = palm_tree.query(np.stack([x[leafy], y[leafy]], 1), distance_upper_bound=6.6)
    reach = np.array([p[3] for p in palms] + [0.0])[which]
    # Near the trunk all of it is palm. Further out only the ends of the fronds are, up at the top.
    kept = ~((tall[leafy] < reach + 0.9) & ((near_palm < 4.9) | (near_palm < 6.6) & (tall[leafy] > reach - 7)))
    # How far each head goes out, as the middle one of sixteen ways round it, for a tree on one side or the next
    # palm on another to make no difference, and how far down from its top there are fronds without a break
    heads = []
    for k, (a, b, _, high) in enumerate(palms):
        its = which == k
        down, out = high - tall[leafy][its], near_palm[its]
        way = ((np.arctan2(y[leafy][its] - b, x[leafy][its] - a) / math.pi + 1) * 8).astype(int) % 16
        ends = [np.quantile(out[some], 0.92) for some in ((way == j) & (down > 0.6) & (down < 4) for j in range(16)) if some.sum() > 8]
        wide = float(np.clip(np.median(ends), 3, 4.4)) if len(ends) > 5 else 3.8
        struck = np.histogram(down[(out > 1.1) & (out < 0.75 * wide)], np.arange(0, 9.1, 0.5))[0]
        ended = np.flatnonzero((struck < 0.06 * struck.max()) & (np.arange(len(struck)) > 5))
        deep = 0.5 * float(ended[0]) if len(ends) > 5 and len(ended) else 6.2
        heads.append(arroyo.PALM_HEADS.get((a, b), (wide, max(deep, 4.5))))
    print("Their heads go", np.round([wide for wide, _ in heads], 1), "out and", np.round([deep for _, deep in heads], 1), "down")
    # and nor is the head of a lamp a leaf
    for a, b, high, _ in arroyo.LAMPS:
        kept &= ~((np.hypot(x[leafy] - a, y[leafy] - b) < 1.6) & (tall[leafy] > high - 1.6))
    index = np.flatnonzero(leafy)[kept]
    canopy = np.zeros(ROWS * COLS, np.float32)
    np.maximum.at(canopy, flat[index], tall[index])
    canopy = nd.grey_closing(canopy.reshape(ROWS, COLS), 3)
    return palms, heads, index, canopy
