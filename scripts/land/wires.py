"""Wires on poles. The laser strikes them as it strikes leaves, in lines with nothing round them."""

import hashlib

import numpy as np
from scipy.spatial import cKDTree

import survey

CELL = 0.25


def strung(points):
    """Which of some points are on a wire. It takes a while, so what was found is kept."""
    kept = survey.CACHE / f"wires-{hashlib.sha1(np.ascontiguousarray(points[::997]).tobytes()).hexdigest()[:12]}.npy"
    if not kept.exists():
        np.save(kept, np.packbits(look(points)))
    return np.unpackbits(np.load(kept))[: len(points)].astype(bool)


def look(points):
    corner = points.min(0)
    cell = np.floor((points - corner) / CELL).astype(np.int64)
    size = cell.max(0) + 1
    _, first = np.unique(np.ravel_multi_index(cell.T, size), return_index=True)
    # A wire has little round it, so most of what is in the crowns can be passed over at once
    coarse = cell[first] // 4
    keys, back, many = np.unique(np.ravel_multi_index(coarse.T, size // 4 + 1), return_inverse=True, return_counts=True)
    where = np.stack(np.unravel_index(keys, size // 4 + 1), 1)
    wide = cKDTree(where)
    crowded = np.array([many[near].sum() for near in wide.query_ball_point(where, 1.8)]) > 80
    spots = points[first[~crowded[back.ravel()]]]
    tree = cKDTree(spots)
    count = tree.query_ball_point(spots, 1.25, return_length=True)
    straight, way = np.zeros(len(spots), bool), np.zeros((len(spots), 3))
    for k in np.flatnonzero((count >= 5) & (count <= 26)):
        off = spots[tree.query_ball_point(spots[k], 1.25)]
        off = off - off.mean(0)
        spread, axes = np.linalg.eigh(off.T @ off / len(off))
        if spread[2] > 0.25 and spread[1] < 0.016 and abs(axes[2, 2]) < 0.35:
            straight[k], way[k] = True, axes[:, 2]
    some = np.flatnonzero(straight)
    if not len(some):
        return np.zeros(len(points), bool)
    others = cKDTree(spots[some])
    on_wire = []
    for k in some:
        off = spots[some[others.query_ball_point(spots[k], 6)]] - spots[k]
        along = off @ way[k]
        close = np.linalg.norm(off - along[:, None] * way[k], axis=1) < 0.35
        if close.sum() >= 14 and np.ptp(along[close]) > 5:
            on_wire.append(k)
    found = np.zeros(len(points), bool)
    if not on_wire:
        return found
    # and whatever else is right beside it, or goes on from it into a crown
    spots, way = spots[on_wire], way[on_wire]
    line = np.vstack([spots + way * t for t in np.arange(-3, 3.1, 0.3)])
    found[cKDTree(line).query(points, distance_upper_bound=0.4)[0] < 0.4] = True
    print(len(on_wire), "steps of wire, and", found.sum(), "points struck on them")
    return found
