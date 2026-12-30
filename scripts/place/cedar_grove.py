"""Cedar Grove Community Church, from the lidar and the church's own photographs of it.

Its hall lies under one long ridge, which dips behind the front gable and then sweeps up to a spire over
the far wall. A lower wing crosses it on either side. The lobby stands at an angle to it, with a skylight on
its ridge and an open porch before its doors.
"""

import math

import numpy as np
import shapely
from scipy.spatial import cKDTree
from shapely import contains_xy
from shapely.geometry import LineString, Point, Polygon

from parts import Parts

# The board along the edge of a roof is this deep, and what is under the roof hangs level with its foot
FASCIA = 0.3
RIDGE = 122.0

# The lobby and the porch run along e, and n is across them
E, N = np.array([0.819, 0.574]), np.array([-0.574, 0.819])


def turned(e, n):
    return tuple(E * e + N * n)


# ---- The lines of the roof, in plan. The south side is the north side in a mirror wherever a tree hides it.


def mirrored(points):
    return [(x, 2 * RIDGE - y) for x, y in points]


LOBBY_END, LOBBY_RIDGE = 189.3, 33.3
# Where the ridge of the north wing runs into the lobby, and the valleys that come down from there
JOINT = (138.0, 136.15)
NOOK = (137.0, 134.1)
YARD = (149.4, 138.1)
RIM = [(131.3, 122), (131.7, 124.8), (132.5, 127.5), (133.3, 129.8), (134.2, 131.4)]
VALLEY = [(142.9, 122), (145.2, 128.2), (147.5, 133.2), (149.9, 135.2)]
VALLEY_SOUTH = [(142.9, 122), (143.7, 119.4), (144.3, 116), (145.2, 110.8)]
EAST = [(160.7, 122), (160.1, 125.6), (158.9, 129.0), (157.8, 132.6), (156.6, 137.1)]
EAST_SOUTH = [(160.7, 122), (160.3, 119.2), (159.3, 115.6), (157.8, 112), (156.3, 107.9)]
# In the middle of it all, and the part of the roof that is under the spire
HEART, UPSTAIRS = Point(146, 122), Point(157, 151)
SPIRE = Polygon([*VALLEY, *reversed(EAST), *EAST_SOUTH, *reversed(VALLEY_SOUTH)]).buffer(0.8)
# From the dip of the ridge out to the eaves, between the front and the wings
DIP = [(141.6, 122), (139.2, 124.9), (136.7, 128.0), (134.2, 131.4)]
STEP = 134.6

# ---- The walls, all the way round from the corner by the porch


WALLS = [
    turned(189.9, 33.6), turned(189.9, 31.1), (134.9, 130.8), (134.9, 127.6), (133.7, 127.0), (132.6, 122),
    (133.7, 117.0), (134.9, 116.4), (134.9, 111.4), (138.6, 108.8), (143.5, 108.5), (144.4, 111.8), (155.7, 108.7), (158.4, 115.7), (159.9, 122),
    (158.2, 128.8), (156.0, 136.1), (150.6, 134.5), (149.8, 137.4), turned(201.6, 28.1), turned(204.8, 28.1), turned(204.8, 39.1), turned(194.4, 39.1), turned(194.4, 38.1), turned(189.9, 38.1), turned(191.3, 37.9), turned(191.3, 33.7)]


# A small tree hangs over the corner of the south eaves, as far as this from its middle
TREE = (132.4, 114, 3.1)
# Clipped round bushes along the foot of the walls: where, how far across, and how high
SHRUBS = [
    (*turned(192.0, 39.0), 1.0, 0.7), (*turned(193.4, 39.0), 0.9, 0.6), (*turned(196.0, 40.3), 1.1, 0.8), (*turned(198.0, 40.4), 1.2, 0.9), (*turned(199.3, 40.6), 0.9, 0.7),
    (*turned(203.4, 40.6), 1.3, 1.1), (*turned(203.3, 42.0), 1.4, 1.3), (134.0, 128.6), (133.0, 125.7), (132.3, 124.0), (132.3, 120.0), (133.0, 118.3), (134.0, 115.3), (133.9, 113.4)]
SHRUBS = [(*s, 0.8, 0.7) if len(s) == 2 else s for s in SHRUBS]
# The big one that fills the nook beside the front
SHRUBS[7] = (134.1, 128.7, 1.9, 2.1)
SHRUBS[12] = (134.1, 115.2, 1.7, 1.9)
# The palms: a row either side of each drive, read off the lidar, where every head is a
# round top about eight metres across
PALMS = [
    (40.3, 194.5), (43.3, 188.3), (46.8, 182.8), (50.3, 177.8), (55.8, 169.6), (60.8, 162.8), (64.2, 157.7),
    (47.2, 201.9), (51.8, 195.3), (55.3, 190.2), (59.3, 184.7), (62.8, 179.2), (65.8, 173.4), (69.4, 168.8), (73.7, 164.5), (81.0, 159.5),
    (159.3, 202.7), (155.2, 197.3), (151.8, 191.2), (147.5, 185.8), (144.2, 180.3), (141.3, 175.6), (137.3, 170.3), (132.6, 164.3), (126.8, 160.3),
    (178.8, 206.4), (174.8, 200.3), (171.3, 192.8), (166.9, 189.2), (163.3, 184.2), (160.3, 179.2), (155.9, 173.2), (151.8, 166.7), (147.3, 161.3), (144.3, 155.8)]


class Facet:
    """One side of a roof, at the heights the lidar has for it. A flat one is a plane, and the rest are followed closely."""

    def __init__(self, points, outline, is_flat=False):
        self.shape = Polygon(outline).buffer(0)
        inside = points[contains_xy(self.shape.buffer(-0.12), *points[:, :2].T)]
        plane = self.fit(inside)
        # Whatever stands on the roof, or hangs over it, is no part of it
        for _ in range(6 if is_flat else 0):
            off = inside[:, 2] - inside[:, :2] @ plane[:2] - plane[2]
            plane = self.fit(inside[np.abs(off - np.median(off)) < 0.15])
        self.plane = plane if is_flat else None
        if not is_flat:
            tree = cKDTree(inside[:, :2])
            low = np.array([np.median(inside[near, 2]) for near in tree.query(inside[:, :2], 25)[1]])
            inside = inside[np.abs(inside[:, 2] - low) < 0.35]
        self.points, self.tree = inside, cKDTree(inside[:, :2])

    @staticmethod
    def fit(points, weight=None):
        design = np.c_[points[:, :2], np.ones(len(points))]
        w = np.ones(len(points)) if weight is None else np.sqrt(weight)
        return np.linalg.lstsq(design * w[:, None], points[:, 2] * w, rcond=None)[0]

    def __call__(self, x, y):
        if self.plane is not None:
            return float(self.plane @ (x, y, 1))
        far, near = self.tree.query((x, y), 160)
        here = self.points[near] - (x, y, 0)
        return float(self.fit(here, np.exp(-((far / max(0.45, far[40])) ** 2)))[2])


def along(line, share):
    """A point on a line, at some share of its length."""
    line = LineString(line)
    return line.interpolate(share, normalized=True).coords[0]


def raise_church(points, floor):
    """The triangles of the hall, the lobby and the porch, each with what it is of, and the ground they take up."""
    # Under that tree the other side of the roof serves, in a mirror
    a, b, reach = TREE
    clear = points[np.hypot(points[:, 0] - a, points[:, 1] - b) > reach]
    twin = points[np.hypot(points[:, 0] - a, points[:, 1] - (2 * RIDGE - b)) < reach]
    points = np.vstack([clear, np.c_[twin[:, 0], 2 * RIDGE - twin[:, 1], twin[:, 2:]]])
    out = Parts(floor)
    put, bar, pane = out.put, out.bar, out.pane

    def fascia(line, deep=FASCIA):
        for p, q in zip(line, line[1:]):
            put("trim", (p[0], p[1], p[2] - deep), (q[0], q[1], q[2] - deep), q, p)

    # ---- The roof of the hall

    facets = []

    def sheet(facet, rows, ridge=None):
        """Lays a roof over rows of points, in plan. Along the ridge it takes the height that both sides agree on."""
        high = [[(x, y, ridge(x) if ridge and abs(y - RIDGE) < 0.01 else facet(x, y)) for x, y in row] for row in rows]
        for one, two in zip(high, high[1:]):
            for i in range(len(one) - 1):
                put("roof", one[i], one[i + 1], two[i + 1], two[i])
        return high

    sides = []
    for flip in (False, True):
        m = mirrored if flip else list
        valley, east = (VALLEY_SOUTH, EAST_SOUTH) if flip else (VALLEY, EAST)
        slope = Facet(points, [*valley, *reversed(east)])
        front = Facet(points, m([(STEP + 0.1, 122), (141.6, 122), *DIP[1:3], (STEP + 0.1, 130.6)]))
        lower = Facet(points, m([*RIM, (STEP - 0.4, 131), (STEP - 0.4, 122)]))
        sides.append((m, valley, east, slope, front, lower))

    def crest(parts):
        """The ridge, from the heights either side of it."""
        return lambda x: sum(part(x, RIDGE + (0.02 if k == 0 else -0.02)) for k, part in enumerate(parts)) / 2

    main, brow, visor = (crest([side[k] for side in sides]) for k in (3, 4, 5))
    stations = [0, 0.13, 0.26, 0.39, 0.52, 0.63, 0.73, 0.82, 0.89, 0.95, 1]
    drops = [0, 0.05, 0.12, 0.2, 0.3, 0.42, 0.56, 0.72, 0.87, 1]
    for k, (m, valley, east, slope, front, lower) in enumerate(sides):
        # The long slope: rafters fan out from the ridge to the eaves
        foot = [valley[-1], east[-1]]
        rows = []
        for v in drops:
            left, right = along(valley, v), along(east, v)
            row = []
            for u in stations:
                top, low = (valley[0][0] + (east[0][0] - valley[0][0]) * u, RIDGE), along(foot, u)
                straight = np.array(top) * (1 - v) + np.array(low) * v
                ends = (np.array(left) - np.array(valley[0]) * (1 - v) - np.array(foot[0]) * v) * (1 - u) + (np.array(right) - np.array(east[0]) * (1 - v) - np.array(foot[1]) * v) * u
                row.append(tuple(straight + ends))
            rows.append(row)
        high = sheet(slope, rows, main)
        fascia([row[-1] for row in high])
        fascia(high[-1])
        facets.append((slope, slope.shape))
        # From the front gable back to the dip
        dip = m(DIP)
        columns = []
        for u in (0, 0.2, 0.42, 0.66, 0.86, 1):
            x = STEP + (141.6 - STEP) * u
            end = LineString([(x, 60), (x, 180)]).intersection(LineString(m([(141.6, 122), *DIP[1:]])))
            y = end.y if end.geom_type == "Point" else RIDGE
            columns.append([(x, RIDGE + (y - RIDGE) * v) for v in (0, 0.12, 0.26, 0.45, 0.7, 1)])
        columns[0] = [(134.25, RIDGE)] + [(STEP, y) for _, y in columns[0][1:]]
        brows = sheet(front, columns, brow)
        facets.append((front, front.shape))
        # The low roof before it, that comes to a point as well
        reach = [0, 1.0, 2.2, 3.6, 5.2, 7, 8.5]
        rim = LineString(m(RIM))
        rows = []
        for r in reach:
            y = RIDGE + (-r if k else r)
            x = rim.intersection(LineString([(120, y), (150, y)])).x
            rows.append([(x, y), ((x + STEP) / 2, y), (STEP, y)])
        rows.append([m(RIM)[-1]] * 3)
        lows = sheet(lower, rows, visor)
        fascia([row[0] for row in lows])
        facets.append((lower, lower.shape))
        # White boards between the two, and a black edge on the one above
        for (a, b), (c, d) in zip(zip(brows[0][:4], brows[0][1:4]), zip(lows[:3], lows[1:4])):
            at = lambda y: float(np.interp(abs(y - RIDGE), [abs(row[2][1] - RIDGE) for row in lows], [row[2][2] for row in lows]))
            put("wall", (STEP + 0.15, a[1], at(a[1]) - 0.05), (STEP + 0.15, b[1], at(b[1]) - 0.05), (STEP + 0.15, b[1], b[2]), (STEP + 0.15, a[1], a[2]))
        fascia(brows[0][:4], 0.24)

    # A strip of metal along the ridge, and the blade at the end of it
    for heights, xs in ((main, np.linspace(142.9, 160.7, 15)), (brow, np.linspace(134.3, 142.9, 6))):
        for a, b in zip(xs, xs[1:]):
            bar((a, RIDGE, heights(a) + 0.03), (b, RIDGE, heights(b) + 0.03), 0.24, 0.07, "pale")
    tip = main(160.7)
    for a, b in (((159.9, main(159.9)), (160.75, tip + 0.15)), ((160.75, tip + 0.15), (161.0, tip + 0.95))):
        bar((a[0], RIDGE, a[1]), (b[0], RIDGE, b[1]), 0.12, 0.3)
    # The ends of the beams that carry it
    bar((130.95, RIDGE, visor(131.3) - 0.3), (132.6, RIDGE, visor(132.6) - 0.3), 0.28, 0.42)
    bar((134.0, RIDGE, brow(STEP) - 0.28), (134.8, RIDGE, brow(STEP) - 0.28), 0.26, 0.36)

    # ---- The wings and the lobby, whose roofs are flat

    ridge_end = turned(LOBBY_END, LOBBY_RIDGE)
    flats = [
        # The north wing, to either side of its ridge
        [VALLEY[0], *VALLEY[1:], YARD, JOINT],
        [(141.6, 122), VALLEY[0], JOINT, NOOK, (136, 133.5), *reversed(DIP[1:])],
        # The south one
        [VALLEY_SOUTH[0], (138.4, 107.7), (144, 107.5), *reversed(VALLEY_SOUTH[1:])],
        [(141.6, 122), VALLEY_SOUTH[0], (138.4, 107.7), (136, 109.6), (134.3, 110.5), *reversed(mirrored(DIP[1:]))],
        # The lobby
        [ridge_end, turned(204.1, LOBBY_RIDGE), turned(204.1, 27.4), YARD, JOINT, NOOK],
        [ridge_end, turned(LOBBY_END, 39.0), turned(194.2, 39.0), turned(194.2, 40.2), turned(204.1, 40.2), turned(204.1, LOBBY_RIDGE)]]
    planes = [Facet(points, line, is_flat=True) for line in flats]
    # The heights where they meet each other, and the slopes of the hall
    known = {}
    for line, plane in zip(flats, planes):
        for p in line:
            known.setdefault((round(p[0], 2), round(p[1], 2)), []).append(plane(*p))
    known[142.9, 122.0] = [main(142.9)]
    known[141.6, 122.0] = [brow(141.6)]
    for side in sides:
        for p in side[1][1:]:
            known[round(p[0], 2), round(p[1], 2)] = [side[3](*p)]
        for p in side[0](DIP)[1:-1]:
            known[round(p[0], 2), round(p[1], 2)] = [side[4](*p)]
    for line, plane in zip(flats, planes):
        level = lambda p: float(np.mean(known[round(p[0], 2), round(p[1], 2)]))
        for tri in shapely.constrained_delaunay_triangles(Polygon(line)).geoms:
            put("roof", *((*p, level(p)) for p in list(tri.exterior.coords)[:3]))
        facets.append((plane, plane.shape))

    def level_edge(plane, *line):
        fascia([(*p, plane(*p)) for p in line])

    level_edge(planes[1], NOOK, (136, 133.5), RIM[-1])
    level_edge(planes[2], VALLEY_SOUTH[-1], (144, 107.5), (138.4, 107.7))
    level_edge(planes[3], (138.4, 107.7), (136, 109.6), (134.3, 110.5), mirrored(RIM)[-1])
    level_edge(planes[4], turned(204.1, 27.4), YARD)
    level_edge(planes[4], NOOK, ridge_end)
    level_edge(planes[5], ridge_end, turned(LOBBY_END, 39.0), turned(194.2, 39.0), turned(194.2, 40.2), turned(204.1, 40.2))

    # ---- The walls, and white boards under whatever hangs out past them

    def roof_over(x, y):
        spot = Point(x, y)
        facet = min(facets, key=lambda f: f[1].distance(spot))[0]
        return facet(x, y)

    def wall(a, b):
        steps = max(1, round(math.dist(a, b) / 1.1))
        line = [tuple(np.array(a) + (np.array(b) - np.array(a)) * t) for t in np.linspace(0, 1, steps + 1)]
        for p, q in zip(line, line[1:]):
            hp, hq = roof_over(*p) - 0.12, roof_over(*q) - 0.12
            put("wall", (*p, floor - 0.6), (*q, floor - 0.6), (*q, hq), (*p, hp))

    for a, b in zip(WALLS, WALLS[1:] + WALLS[:1]):
        wall(a, b)
    indoors = Polygon(WALLS).buffer(0)
    for facet, shape in facets:
        eaves = shape.difference(indoors.buffer(-0.05))
        for part in getattr(eaves, "geoms", [eaves]):
            if part.geom_type != "Polygon" or part.area < 0.2:
                continue
            for tri in shapely.constrained_delaunay_triangles(part.segmentize(1.6)).geoms:
                put("wall", *((x, y, facet(x, y) - FASCIA + 0.04) for x, y in list(tri.exterior.coords)[:3]))

    # ---- Glass

    def group(e, n, count, wide, low, high, gap=0.14, what="glass"):
        """Some windows side by side in the long wall of the lobby, going away from the porch."""
        for k in range(count):
            first = e + k * (wide + gap)
            pane(turned(first + wide, n), turned(first, n), low, high, what)

    group(191.4, 38.1, 2, 0.55, 0.75, 2.62, what="lit")
    group(194.9, 39.1, 4, 0.5, 0.62, 2.2, what="lit")
    group(199.1, 39.1, 2, 0.42, 0.3, 2.15)
    group(200.3, 39.1, 1, 0.85, 0.02, 2.12)
    # The doors, with a light on behind them
    n = 37.75
    for wide in (0.62, 0.88, 0.88, 0.88, 0.62):
        pane(turned(191.3, n), turned(191.3, n - wide + 0.07), 0.06, 2.55, "lit")
        n -= wide
    black = lambda p, h: (*p, floor + h)
    for h in (0.03, 2.62):
        bar(black(turned(191.24, 37.85), h), black(turned(191.24, 33.8), h), 0.1, 0.12)
    # Two by two beside them, tall ones to either side of the point at the front, and one by the porch
    for first in (33.3, 32.42):
        for low, high in ((0.75, 2.5), (2.68, 3.35)):
            pane(turned(189.9, first), turned(189.9, first - 0.75), low, high, "lit")
    front = np.array(WALLS[5])
    for corner in (WALLS[4], WALLS[6]):
        way = (np.array(corner) - front) / math.dist(corner, front)
        a, b = front + way * 0.3, front + way * 0.92
        pane(*((b, a) if corner[1] > RIDGE else (a, b)), 0.12, 2.5)

    # The skylight, a glass prism astride the ridge of the lobby
    low, high = floor + 4.2, floor + 5.45
    ends = (196.3, 200.6)
    for e in np.linspace(*ends, 8)[:-1]:
        wide = (ends[1] - ends[0]) / 7
        for n in (34.65, 32.15):
            put("sky", (*turned(e, n), low), (*turned(e + wide, n), low), (*turned(e + wide, 33.4), high), (*turned(e, 33.4), high))
    for e in ends:
        put("sky", (*turned(e, 34.65), low), (*turned(e, 32.15), low), (*turned(e, 33.4), high))
    for e in np.linspace(*ends, 8):
        for n in (34.67, 32.13):
            bar((*turned(e, n), low), (*turned(e, 33.4), high + 0.02), 0.06, 0.06, "pale")
    bar((*turned(ends[0], 34.7), low), (*turned(ends[1], 34.7), low), 0.12, 0.24)
    bar((*turned(ends[0], 33.4), high), (*turned(ends[1], 33.4), high), 0.1, 0.1, "pale")

    # ---- The porch: four round posts, two beams on them, and a roof on open trusses

    top, middle, slant = floor + 5.35, 35.9, 0.345
    under = lambda n: top - abs(n - middle) * slant
    first, last = 186.35, 191.7
    for edge in (39.0, 32.85):
        put("roof", (*turned(first, middle), top), (*turned(last, middle), top), (*turned(last, edge), under(edge)), (*turned(first, edge), under(edge)))
        put("wall", (*turned(first, middle), top - 0.2), (*turned(last, middle), top - 0.2), (*turned(last, edge), under(edge) - 0.2), (*turned(first, edge), under(edge) - 0.2))
        fascia([(*turned(first, middle), top + 0.02), (*turned(first, edge), under(edge) + 0.02), (*turned(last, edge), under(edge) + 0.02), (*turned(last, middle), top + 0.02)], 0.26)
        for e in np.arange(first + 0.55, last - 0.2, 0.62):
            bar((*turned(e, middle), top - 0.28), (*turned(e, edge), under(edge) - 0.28), 0.07, 0.16, "wall")
    porch = Polygon([turned(first, 39.0), turned(last, 39.0), turned(last, 32.85), turned(first, 32.85)])
    beam = floor + 3.62
    for n in (37.95, 33.9):
        for e in (187.15, 189.75):
            x, y = turned(e, n)
            around = [(x + 0.2 * math.cos(t), y + 0.2 * math.sin(t)) for t in np.arange(10) * math.tau / 10]
            for p, q in zip(around, around[1:] + around[:1]):
                put("trim", (*p, floor - 0.6), (*q, floor - 0.6), (*q, floor + 3.12), (*p, floor + 3.12))
            put("trim", *((*p, floor + 3.12) for p in around))
            bar((x, y, floor + 3.1), (x, y, beam), 0.09, 0.09)
        bar((*turned(186.5, n), beam), (*turned(191.2, n), beam), 0.2, 0.36)
    for e in (186.75, 189.0):
        tie = floor + 3.92
        bar((*turned(e, 38.75), tie), (*turned(e, 33.1), tie), 0.16, 0.26)
        for side in (1, -1):
            n = lambda off: middle + side * off
            bar((*turned(e, middle), top - 0.42), (*turned(e, n(2.85)), under(n(2.85)) - 0.42), 0.14, 0.24)
            bar((*turned(e, n(0.12)), tie), (*turned(e, n(0.95)), under(n(0.95)) - 0.5), 0.1, 0.13)
            bar((*turned(e, n(1.9)), tie), (*turned(e, n(1.05)), under(n(1.05)) - 0.5), 0.1, 0.13)
        bar((*turned(e, middle), tie), (*turned(e, middle), top - 0.5), 0.1, 0.12)

    # ---- The near end of the house of two floors behind, with a tall pair of windows high in its gable

    top, middle, slant, first, last = floor + 8.82, 34.95, 0.333, 203.9, 210.0
    for edge, side in ((43.1, 42.2), (27.4, 28.2)):
        put("roof", (*turned(first, middle), top), (*turned(last, middle), top), (*turned(last, edge), under(edge)), (*turned(first, edge), under(edge)))
        put("wall", (*turned(first, middle), top - 0.24), (*turned(205.2, middle), top - 0.24), (*turned(205.2, edge), under(edge) - 0.24), (*turned(first, edge), under(edge) - 0.24))
        put("wall", (*turned(205.2, side), under(side) - 0.24), (*turned(last, side), under(side) - 0.24), (*turned(last, edge), under(edge) - 0.24), (*turned(205.2, edge), under(edge) - 0.24))
        fascia([(*turned(first, middle), top + 0.02), (*turned(first, edge), under(edge) + 0.02), (*turned(last, edge), under(edge) + 0.02)], 0.28)
        put("wall", (*turned(204.8, middle), floor - 0.6), (*turned(204.8, side), floor - 0.6), (*turned(204.8, side), under(side) - 0.1), (*turned(204.8, middle), top - 0.1))
        put("wall", (*turned(204.8, side), floor - 0.6), (*turned(last, side), floor - 0.6), (*turned(last, side), under(side) - 0.1), (*turned(204.8, side), under(side) - 0.1))
    for n, wide, low, high in ((41.5, 0.72, 4.45, 6.1), (37.15, 0.64, 4.4, 7.2), (35.7, 0.64, 4.4, 7.2), (41.3, 0.75, 0.9, 2.5)):
        pane(turned(204.8, n), turned(204.8, n - wide), low, high)
    for e, wide, low, high in ((205.6, 0.5, 3.7, 6.0), (206.2, 0.5, 3.7, 6.0), (208.4, 0.6, 4.4, 5.8), (209.1, 0.6, 4.4, 5.8)):
        pane(turned(e + wide, 42.2), turned(e, 42.2), low, high)

    gable = Polygon([turned(first - 1, 45), turned(last, 45), turned(last, 26.5), turned(first - 1, 26.5)])
    taken = shapely.unary_union([porch.buffer(0.05), gable, indoors.buffer(0.02), *(shape.buffer(0.05) for _, shape in facets)]).buffer(0.1).buffer(-0.1)
    return out, taken
