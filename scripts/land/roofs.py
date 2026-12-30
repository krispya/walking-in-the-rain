"""Raises a roof from the lidar that struck it: flat planes that meet at ridges, hips and valleys.

A house is turned to lie square before anything is measured, so that its eaves come out straight.
"""

import math

import numpy as np
import shapely
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from shapely import contains_xy
from shapely.affinity import rotate
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union

CELL = 0.2
# How far a roof hangs out past the wall, and how deep the board along its edge is
EAVES, FASCIA = 0.45, 0.2
# Two roofs further apart than this have a wall between them, and nearer they meet
STEP = 0.4


def fit(points):
    """The plane through some points, as a, b and c of z = ax + by + c."""
    design = np.c_[points[:, :2], np.ones(len(points))]
    return np.linalg.lstsq(design, points[:, 2], rcond=None)[0]


def planes_of(points):
    """Grows planes over the points, and gives each point the number of its own, or -1."""
    tree = cKDTree(points)
    near = tree.query(points, 14)[1]
    around = points[near] - points[near].mean(1, keepdims=True)
    spread, axes = np.linalg.eigh(np.einsum("nki,nkj->nij", around, around))
    normal = axes[..., 0] * np.sign(axes[..., 2, 0])[:, None]
    rough = np.sqrt(np.maximum(spread[:, 0], 0) / 14)
    label = np.full(len(points), -1)
    found = []
    for seed in np.argsort(rough):
        if label[seed] != -1 or rough[seed] > 0.05 or normal[seed, 2] < 0.5:
            continue
        mine, edge, up = [seed], [seed], normal[seed]
        plane = None
        label[seed] = len(found)
        grown = 24
        while edge:
            k = edge.pop()
            for j in near[k]:
                if label[j] != -1 or normal[j] @ up < 0.985 and rough[j] < 0.05:
                    continue
                if plane is None:
                    off = abs((points[j] - points[seed]) @ up)
                else:
                    off = abs(points[j, :2] @ plane[:2] + plane[2] - points[j, 2])
                if off > 0.11:
                    continue
                label[j] = len(found)
                mine.append(j)
                edge.append(j)
                if len(mine) >= grown:
                    plane = fit(points[mine])
                    up = np.array([-plane[0], -plane[1], 1]) / math.hypot(plane[0], plane[1], 1)
                    grown = int(grown * 1.6)
        if len(mine) < 110:
            label[mine] = -2
            continue
        found.append(fit(points[mine]))
    label[label < 0] = -1
    return merged(points, label, found)


def merged(points, label, planes):
    """Makes one plane of any two that are nearly the same where they are nearest."""
    while True:
        best = None
        for i in range(len(planes)):
            for j in range(i):
                if math.hypot(*(planes[i][:2] - planes[j][:2])) > 0.09:
                    continue
                a, b = points[label == i], points[label == j]
                away, k = cKDTree(a[:, :2]).query(b[:, :2])
                close = away < max(0.5, away.min() + 0.3)
                if away.min() > 1.2:
                    continue
                at = np.c_[b[close, :2], np.ones(close.sum())]
                gap = float(np.abs(at @ (planes[i] - planes[j])).mean())
                if gap < 0.14 and (best is None or gap < best[0]):
                    best = (gap, i, j)
        if best is None:
            break
        _, i, j = best
        label[label == i] = j
        label[label > i] -= 1
        planes = [p for k, p in enumerate(planes) if k != i]
        planes[j] = fit(points[label == j])
    # What is left over goes with the plane it is on, if it is on one
    for k in np.flatnonzero(label == -1):
        off = [abs(points[k, :2] @ p[:2] + p[2] - points[k, 2]) for p in planes]
        if off and min(off) < 0.08:
            label[k] = int(np.argmin(off))
    return label, planes


def pieces_of(points, label, count, footprint):
    """Divides the roof between its planes, as polygons that share their edges."""
    a, b, c, d = footprint.bounds
    a, b, c, d = a - 2, b - 2, c + 2, d + 2
    cols, rows = int((c - a) / CELL) + 1, int((d - b) / CELL) + 1
    at = ((points[:, 1] - b) / CELL).astype(int).clip(0, rows - 1) * cols + ((points[:, 0] - a) / CELL).astype(int).clip(0, cols - 1)
    hits = np.stack([np.bincount(at[label == k], minlength=rows * cols).reshape(rows, cols).astype(float) for k in range(count)])
    votes = np.stack([nd.gaussian_filter(h, 1.3) for h in hits])
    best = votes.argmax(0)
    # Everything here is in squares, so that corners stay corners
    square = lambda n: np.ones((2 * n + 1, 2 * n + 1), bool)
    covered = nd.uniform_filter(hits.sum(0), 3) > 0.6
    covered = nd.binary_closing(np.pad(covered, 12), square(5))[12:-12, 12:-12]
    covered = nd.binary_opening(covered, square(4))
    # A hole in it is a tree or a chimney, unless it is as large as a courtyard
    holes = nd.label(~covered)[0]
    for k, spot in enumerate(nd.find_objects(holes), 1):
        inside = holes[spot] == k
        if inside.sum() * CELL**2 < 5 and not (holes[[0, -1]] == k).any() and not (holes[:, [0, -1]] == k).any():
            covered[spot] |= inside
    parts = nd.label(covered)[0]
    keep = np.zeros_like(covered)
    for k, spot in enumerate(nd.find_objects(parts), 1):
        if (parts[spot] == k).sum() * CELL**2 > 6:
            keep[spot] |= parts[spot] == k
    covered = keep
    if not covered.any():
        return []
    known = votes.max(0) > 0.10
    best = best[tuple(nd.distance_transform_edt(~known, return_distances=False, return_indices=True))]
    best = np.where(covered, best, -1)
    # No scraps of one plane inside another
    for k in range(count):
        scraps = nd.label(best == k)[0]
        for i, spot in enumerate(nd.find_objects(scraps), 1):
            m = scraps[spot] == i
            if m.sum() * CELL**2 < 1.6:
                best[spot][m] = -2
    best = np.where(best == -2, best[tuple(nd.distance_transform_edt(best == -2, return_distances=False, return_indices=True))], best)
    best = np.where(covered, best, -1)
    shapes, owners = [], []
    for k in np.unique(best[best >= 0]):
        runs = []
        for r in range(rows):
            line = np.flatnonzero(np.diff(np.r_[0, best[r] == k, 0]))
            runs += [box(a + s * CELL, b + r * CELL, a + e * CELL, b + (r + 1) * CELL) for s, e in line.reshape(-1, 2)]
        whole = unary_union(runs)
        for part in getattr(whole, "geoms", [whole]):
            shapes.append(part)
            owners.append(int(k))
    simple = shapely.coverage_simplify(np.array(shapes, object), 0.62)
    return [(part, k) for shape, k in zip(simple, owners) for part in getattr(shape, "geoms", [shape]) if part.area > 0.3]


def raise_roof(points, footprint, floor, rng=None):
    """Triangles of a building, each with what it is of: a roof, a flat one, a wall or the board at the eaves.

    The points are the ones on it, in x, y and height, and the footprint is about where it stands.
    With rng it has windows too.
    """
    frame = footprint.minimum_rotated_rectangle
    corners = np.array(frame.exterior.coords)
    side = max(zip(corners, corners[1:]), key=lambda s: np.hypot(*(s[1] - s[0])))
    turn = math.atan2(*(side[1] - side[0])[::-1])
    middle = np.array(footprint.centroid.coords[0])
    if len(points) < 200:
        return []
    label, planes = planes_of(np.c_[points[:, :2] - middle, points[:, 2]])
    if not planes:
        return []
    # The way most of the roof runs is truer than an outline drawn from the air
    lean = np.zeros(2)
    for k, (gx, gy, _) in enumerate(planes):
        if math.hypot(gx, gy) > 0.08:
            way = 4 * math.atan2(gy, gx)
            lean += np.array([math.cos(way), math.sin(way)]) * (label == k).sum()
    if np.hypot(*lean) > 0.25 * len(points):
        turn = math.atan2(lean[1], lean[0]) / 4
    c, s = math.cos(-turn), math.sin(-turn)
    square = np.array([[c, -s], [s, c]])
    flat = (points[:, :2] - middle) @ square.T
    level = np.c_[flat, points[:, 2]]
    planes = [fit(level[label == k]) for k in range(len(planes))]
    shape = rotate(footprint, -turn, origin=tuple(middle), use_radians=True)
    shape = shapely.affinity.translate(shape, *-middle)
    pieces = pieces_of(level, label, len(planes), shape)
    if not pieces:
        return []
    around = [cKDTree(level[label == k][:, :2]) for k in range(len(planes))]
    struck = [level[label == k][:, 2] for k in range(len(planes))]

    def height(k, x, y):
        """How high a plane is, though never far from where it was struck: past its edge it may be going up still."""
        own = struck[k][around[k].query((x, y), 12)[1]]
        return float(np.clip(planes[k][0] * x + planes[k][1] * y + planes[k][2], own.min() - 0.25, own.max() + 0.25))

    # Where planes meet, one height for all of them
    meeting = {}
    for piece, k in pieces:
        for ring in (piece.exterior, *piece.interiors):
            for x, y in ring.coords[:-1]:
                meeting.setdefault((round(x, 3), round(y, 3)), set()).add(k)

    def at(k, x, y):
        own = height(k, x, y)
        near = [height(j, x, y) for j in meeting.get((round(x, 3), round(y, 3)), ())]
        near = [h for h in near if abs(h - own) < STEP]
        return sum(near) / len(near) if near else own

    out = []
    back = np.linalg.inv(square)

    def put(what, *corners):
        out.append((what, [(*(back @ np.array(p[:2]) + middle), float(p[2])) for p in corners]))

    for piece, k in pieces:
        gentle = math.hypot(planes[k][0], planes[k][1]) < 0.09
        for tri in shapely.constrained_delaunay_triangles(piece).geoms:
            ring = list(tri.exterior.coords)[:3]
            if not tri.exterior.is_ccw:
                ring.reverse()
            put("flat" if gentle else "roof", *((x, y, at(k, x, y)) for x, y in ring))

    outline = unary_union([piece.buffer(0.001) for piece, _ in pieces]).buffer(-0.001)
    # The board along every edge that is open to the air, and a wall where one roof stands over another
    edges = {}
    for piece, k in pieces:
        for ring in (piece.exterior, *piece.interiors):
            for p, q in zip(ring.coords, ring.coords[1:]):
                p, q = (round(p[0], 3), round(p[1], 3)), (round(q[0], 3), round(q[1], 3))
                edges.setdefault((min(p, q), max(p, q)), []).append(k)
    for (p, q), owners in edges.items():
        if len(owners) == 1:
            k = owners[0]
            hp, hq = at(k, *p), at(k, *q)
            put("trim", (*p, hp - FASCIA), (*q, hq - FASCIA), (*q, hq))
            put("trim", (*p, hp - FASCIA), (*q, hq), (*p, hp))
        elif len(owners) == 2:
            i, j = owners
            if (at(i, *p) + at(i, *q)) < (at(j, *p) + at(j, *q)):
                i, j = j, i
            tops, feet = (at(i, *p), at(i, *q)), (at(j, *p), at(j, *q))
            if max(tops[0] - feet[0], tops[1] - feet[1]) > STEP:
                put("wall", (*p, feet[0]), (*q, feet[1]), (*q, tops[1]))
                put("wall", (*p, feet[0]), (*q, tops[1]), (*p, tops[0]))

    # Walls up to the underside of whatever is over them
    small = outline.area < 45
    inner = outline.buffer(-(0.2 if small else EAVES), join_style=2)
    # A narrow neck between two wings is still indoors
    inner = inner.buffer(0.6, join_style=2).buffer(-0.6, join_style=2).intersection(outline.buffer(-0.08, join_style=2))
    for shape in getattr(inner, "geoms", [inner]):
        if shape.is_empty or shape.area < 3:
            continue
        # A step of a hand's breadth is in the measuring, and not in the wall
        shape = shape.simplify(0.35)
        for ring in (shape.exterior, *shape.interiors):
            for p, q in zip(ring.coords, ring.coords[1:]):
                line = LineString([p, q])
                if line.length < 0.05:
                    continue
                for piece, k in pieces:
                    over = line.intersection(piece)
                    for run in getattr(over, "geoms", [over]):
                        if run.geom_type != "LineString" or run.length < 0.02:
                            continue
                        a, b = run.coords[0], run.coords[-1]
                        ha, hb = height(k, *a) - 0.06, height(k, *b) - 0.06
                        put("wall", (*a, floor - 0.6), (*b, floor - 0.6), (*b, hb))
                        put("wall", (*a, floor - 0.6), (*b, hb), (*a, ha))
        if rng is None or small:
            continue
        around_it = shapely.geometry.polygon.orient(shape, 1.0).exterior.coords
        for p, q in zip(around_it, around_it[1:]):
            glaze(put, np.array(p), np.array(q), floor, lambda x, y: min(at(k, x, y) for piece, k in pieces if piece.distance(Point(x, y)) < 0.1), rng)
    return out


def glaze(put, a, b, floor, eaves, rng):
    """Windows at even distances along a wall that faces to the right of the way from a to b, on every floor."""
    length = math.dist(a, b)
    if length < 1.9:
        return
    run = (b - a) / length
    off = np.array([run[1], -run[0]])
    # Clear of the eaves at either end and in the middle, whatever roof comes down over it
    top = min(eaves(*(a + run * t - off * 0.05)) for t in np.linspace(0.1, length - 0.1, 5)) - floor
    many = max(1, int((length - 0.6) / 3.6))
    wide = min(1.6, length / many - 0.9)

    def sheet(what, first, last, low, high, out):
        p, q = a + run * first + off * out, a + run * last + off * out
        put(what, (*p, floor + low), (*q, floor + low), (*q, floor + high))
        put(what, (*p, floor + low), (*q, floor + high), (*p, floor + high))

    for low, high in ((0.95, 2.2), (3.75, 4.95)):
        if top < high + 0.2:
            break
        for k in range(many):
            middle = length * (k + 0.5) / many
            glass = "lit" if rng.random() < 0.4 else "glass"
            sheet("pale", middle - wide / 2 - 0.08, middle + wide / 2 + 0.08, low - 0.08, high + 0.08, 0.04)
            sheet(glass, middle - wide / 2, middle - 0.03, low, high, 0.075)
            sheet(glass, middle + 0.03, middle + wide / 2, low, high, 0.075)
