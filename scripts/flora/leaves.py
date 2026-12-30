"""Clumps of leaves: where the lidar struck them, and on what it did not tell from the ground, or that was not there for it to strike."""

import math

import numpy as np
from scipy import ndimage as nd
from shapely import contains_xy
from shapely.geometry import LineString

import cedar_grove
import flat_top
import peppertree
import west_side
from grid import EAST, NORTH, SOUTH, WEST, cells

# The bushes in the yards that are clipped close, and the hedges
CLIPPED = west_side.CLIPPED + peppertree.CLIPPED
HEDGES = flat_top.HEDGES + west_side.HEDGES + peppertree.HEDGES


def struck_leaves(grove, index, label, cypresses):
    """Where the lidar struck them, and round the cypresses."""
    land, trees, rng = grove.land, grove.trees, grove.rng
    x, y, tall, row, col = land.x, land.y, land.tall, land.row, land.col
    clumps = []
    for near_edge, far_edge, size in ((0, 40, 0.8), (40, 95, 1.35), (95, 230, 2.7)):
        zone = index[(land.from_route[row[index], col[index]] >= near_edge) & (land.from_route[row[index], col[index]] < far_edge)]
        i, j, k = ((x[zone] - WEST) / size).astype(int), ((y[zone] - SOUTH) / size).astype(int), (tall[zone] / size).astype(int)
        shape = (int((EAST - WEST) / size) + 2, int((NORTH - SOUTH) / size) + 2, int(46 / size) + 2)
        key = np.ravel_multi_index((i, j, k), shape)
        n = np.bincount(key, minlength=np.prod(shape))
        full = (n >= 3).reshape(shape)
        dense = nd.gaussian_filter(full.astype(np.float32), 1.6)
        # Nothing shows of what is packed in on every side
        shown = full & ~nd.binary_erosion(full, iterations=1)
        # and a speck with nothing round it is a wire or a bird
        shown &= nd.uniform_filter(full.astype(np.float32), 3) > 3.5 / 27
        above = np.cumsum(nd.gaussian_filter(full.astype(np.float32), (1.6, 1.6, 0.6))[..., ::-1], -1)[..., ::-1] * size
        slope = np.gradient(dense)
        cell = np.argwhere(shown)
        keys = np.ravel_multi_index(cell.T, shape)
        mean = lambda v: (np.bincount(key, v[zone], np.prod(shape)) / np.maximum(n, 1))[keys]
        px, py, ph = mean(x), mean(y), mean(tall)
        normal = -np.stack([g[shown] for g in slope], 1)
        normal /= np.linalg.norm(normal, axis=1)[:, None] + 1e-6
        r, c = cells(px, py)
        belongs = label[r, c]
        clumps.append(np.c_[px, py, ph + land.ground[r, c], normal, np.exp(-0.28 * np.maximum(0, above[shown] - size)), np.full(len(px), size), belongs, ph])
    # A cypress is too thin for the lidar to have struck much of it, so its leaves go round it by hand
    spires = np.array([k for k, t in trees.items() if t["name"] == "cypress"])
    clumps = [c[~np.isin(c[:, 8], spires)] for c in clumps]
    for k in spires:
        a, b, wide, high = cypresses[k]
        t, base = trees[k], float(land.height_at(a, b))
        t.update(x=a, y=b, H=high or t["H"])
        for up_it in np.arange(0.5, t["H"], 0.42):
            # Widest a third of the way up, and drawn out to a point
            share = up_it / t["H"]
            out = wide * 0.8 * min(1, 0.55 + 1.4 * share) * (1 - share**2.2) + 0.08
            for turn in rng.random() * 6.283 + np.arange(5) * 1.257:
                way_out = np.array([math.cos(turn), math.sin(turn)])
                clumps.append(np.array([[*(np.array([a, b]) + way_out * out * 0.62), base + up_it + rng.normal(0, 0.12), *(way_out * 0.93), 0.35, 0.92, 0.8, k, up_it]]))
    return clumps


def bush(grove, a, b, wide, high, *name):
    """Leaves all through a bush that nobody clips."""
    leaves = []
    k, base = grove.plant_one(name[0] if name else "hedge", a, b, high, wide / 2)
    rows = max(3, round(high / 0.42))
    for up_it in (np.arange(rows) + 0.5) / rows:
        share = math.sqrt(1 - ((up_it - 0.45) / 0.6) ** 2)
        around = max(3, round(5.5 * wide * share))
        for turn in grove.rng.random() * 6.283 + np.arange(around) * 6.283 / around:
            way_out = np.array([math.cos(turn), math.sin(turn)]) * share * 0.8
            leaves.append(np.array([[*(np.array([a, b]) + way_out * wide * 0.36), base + up_it * high, *way_out, 0.3 + up_it * 0.5, 0.92, 0.62, k, up_it * high]]))
    return leaves


def clipped(grove, a, b, wide, high, foot):
    """One that is clipped close has leaves only on the outside, and may stand on a bare stem."""
    leaves = []
    k, base = grove.plant_one("hedge", a, b, high, wide / 2)
    ball = high - foot
    many = round(10 * wide * (wide + ball))
    for i in range(many):
        # Evenly all over the ball
        rise, turn = 1 - 2 * (i + 0.5) / many, i * 2.39996
        out = math.sqrt(1 - rise * rise)
        way_out = np.array([math.cos(turn) * out, math.sin(turn) * out])
        h = foot + ball / 2 * (1 + rise * 0.9)
        leaves.append(np.array([[*(np.array([a, b]) + way_out * (wide / 2 - 0.16)), base + h, *way_out, rise, 0.6 + 0.35 * h / high, 0.5, k, h]]))
    return leaves


def hedge(grove, line, wide, high):
    """A hedge has leaves on its two sides, its ends and its flat top, and is dark within."""
    leaves = []
    line = LineString(line)
    k, _ = grove.plant_one("hedge", *line.interpolate(0.5, normalized=True).coords[0], high, wide / 2)
    run = max(2, round(line.length / 0.4))
    rows = max(2, round(high / 0.42))
    for s in (np.arange(run) + 0.5) / run * line.length:
        ahead, here = (np.array(line.interpolate(t).coords[0]) for t in (min(s + 0.2, line.length), max(s - 0.2, 0)))
        along = (ahead - here) / np.linalg.norm(ahead - here)
        side = np.array([-along[1], along[0]])
        middle = (ahead + here) / 2
        is_end = s < 0.4 or s > line.length - 0.4
        spots = [(hand * (wide / 2 - 0.12), (j + 0.5) / rows * (high - 0.1), hand * 0.95, 0.3) for hand in (-1, 1) for j in range(rows)]
        spots += [(out, high - 0.12, out * 0.3, 0.95) for out in np.linspace(-wide / 2 + 0.2, wide / 2 - 0.2, max(2, round(wide / 0.42)))]
        spots += [(out, h, 0, 0.3) for out in np.linspace(-wide / 2 + 0.3, wide / 2 - 0.3, 2) for h in np.arange(0.2, high - 0.3, 0.45) if is_end]
        for out, h, lean, rise in spots:
            at = middle + side * out + along * grove.rng.normal(0, 0.07)
            facing = side * lean + (along * (0.9 if s > line.length / 2 else -0.9) if is_end else 0)
            leaves.append(np.array([[*at, float(grove.land.height_at(*at)) + h + grove.rng.normal(0, 0.025), *facing, rise, 0.55 + 0.4 * h / high, 0.56, k, h]]))
    return leaves


def yard_leaves(grove):
    """The laser did not tell the bushes in the yards from the ground they stand on."""
    leaves = []
    for one in cedar_grove.SHRUBS + flat_top.SHRUBS + west_side.SHRUBS + peppertree.SHRUBS:
        leaves += bush(grove, *one)
    for one in CLIPPED:
        leaves += clipped(grove, *one)
    for one in HEDGES:
        leaves += hedge(grove, *one)
    return leaves


def island_leaves(grove):
    """The bushes on the islands."""
    leaves = []
    for one in peppertree.ON_ISLAND:
        leaves += bush(grove, *one)
    for one in peppertree.CLIPPED_ON_ISLAND:
        leaves += clipped(grove, *one)
    return leaves


def tuft(rng, k, base, at, wide, size, tall=0.75):
    """Leaves all round the end of a branch."""
    count = max(5, round(5.5 * (wide / size) ** 2))
    rise = 1 - 2 * (np.arange(count) + 0.5) / count
    turn = np.arange(count) * 2.39996 + rng.random() * 6.283
    way_out = np.stack([np.cos(turn) * np.sqrt(1 - rise**2), np.sin(turn) * np.sqrt(1 - rise**2), rise], 1)
    p = at + way_out * [1, 1, tall] * wide * (0.62 + 0.3 * rng.random((count, 1)))
    column = np.ones(count)
    return np.c_[p, way_out * 0.92, 0.62 + 0.3 * rise, column * size, column * k, p[:, 2] - base]


def gum(grove, a, b, high, wide):
    """A eucalyptus: a bare trunk that parts in two or three on the way up, with its leaves in tufts at the ends of thin boughs and the sky between them."""
    rng = grove.rng
    k, base = grove.plant_one("eucalyptus", a, b, high, wide)
    foot = np.array([a, b, base])
    parting = high * rng.uniform(0.28, 0.5)
    lean = rng.normal(0, 0.03 * high, 2)
    crotch = foot + [*(lean * 0.5), parting]
    first, stems, boughs = rng.random() * 6.283, [], []
    for i in range(count := rng.choice([1, 2, 2, 2, 3])):
        turn = first + i * 6.283 / count + rng.normal(0, 0.3)
        way = np.array([math.cos(turn), math.sin(turn)])
        top = foot + [*(lean + way * wide * (0.45 if count > 1 else 0.1)), high * rng.uniform(0.86, 0.96)]
        t = np.linspace(0, 1, 6)[:, None]
        # Apart at first, and then straight up
        middle = (crotch + top) / 2 + [*(way * 0.12 * wide), 0]
        stem = (1 - t) ** 2 * crotch + 2 * t * (1 - t) * middle + t * t * top
        stems.append(stem)
        boughs.append((None, top))
        for h in np.arange(0.12 if count > 1 else 0.3, 0.97, 1.9 / (high - parting)):
            start = np.array([np.interp(h, t[:, 0], stem[:, j]) for j in range(3)])
            turn = turn + 2.4 + rng.normal(0, 0.4)
            reach = wide * rng.uniform(0.35, 0.72) * (1 - 0.45 * h)
            boughs.append((start, start + [math.cos(turn) * reach, math.sin(turn) * reach, reach * rng.uniform(0.5, 1.1)]))
    grove.trees[k]["gum"] = (foot, crotch, stems, boughs)
    return [tuft(rng, k, base, end, rng.uniform(1.2, 2.0), 1.35) for _, end in boughs]


def weeds(grove, patch, canopy):
    """Dead weeds, in drifts."""
    land, rng = grove.land, grove.rng
    west, south, east, north = patch.bounds
    k, _ = grove.plant_one("weeds", *patch.centroid.coords[0], 1.5, 0)
    a, b = np.meshgrid(np.arange(west, east, 0.95), np.arange(south, north, 0.95))
    a, b = (v.ravel() + rng.uniform(-0.45, 0.45, v.size) for v in (a, b))
    drift = 0.5 + 0.27 * np.sin(a * 0.41 + 1.7 * np.sin(b * 0.23)) + 0.27 * np.sin(b * 0.52 + 1.3 * np.sin(a * 0.19))
    r, c = cells(a, b)
    grows = contains_xy(patch, a, b) & (drift > 0.4) & (canopy[r, c] < 3) & (land.from_creek[r, c] > 4)
    a, b, drift = a[grows], b[grows], drift[grows]
    size = 0.62 + 0.4 * drift + rng.uniform(-0.12, 0.12, len(a))
    column = np.ones(len(a))
    return np.c_[a, b, land.height_at(a, b) + 0.42 * size, column * 0, column * 0, column, 0.8 * column, size, k * column, 0.42 * size]
