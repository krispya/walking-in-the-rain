"""Builds the walk from the surveys: the ground, what covers it, and every tree, house and fence.

Usage, from any folder:
  python3 -m venv .venv && .venv/bin/pip install numpy scipy pillow scikit-image shapely "laspy[lazrs]"
  .venv/bin/python scripts/build.py [map.png]
Writes public/assets/place and scripts/raw/place. After it run scripts/pack.ts, which packs the second
into the first, for src/place/load.ts, src/flora/load.ts and src/frontends/webgpu/maps.ts to read.

What is built and laid is in scripts/place, and what grows on that in scripts/flora.
"""

import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from scipy.spatial import Delaunay, cKDTree
from shapely import STRtree, contains_xy, prepare
from shapely import points as points_at
from shapely.geometry import LineString, MultiPoint, Point, Polygon, box
from shapely.ops import linemerge, unary_union
from skimage.measure import find_contours

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE / "place"), str(HERE / "flora")]
import arroyo  # noqa: E402
import arroyo_mocho  # noqa: E402
import cedar_grove  # noqa: E402
import college  # noqa: E402
import flat_top  # noqa: E402
import peppertree  # noqa: E402
import roofs  # noqa: E402
import survey  # noqa: E402
import west_side  # noqa: E402
import wires  # noqa: E402
from grid import BLOCK, CELL, COLS, EAST, NORTH, ROWS, SOUTH, WEST, Land, cells, drawn, packed  # noqa: E402
from leaves import CLIPPED, HEDGES  # noqa: E402
from parts import Parts  # noqa: E402
from planting import plant  # noqa: E402
from records import trunks, write_leaves, write_limbs  # noqa: E402

OUT = HERE.parent / "public/assets/place"
OUT.mkdir(parents=True, exist_ok=True)
# What scripts/pack.ts packs for the app
RAW = HERE / "raw/place"
RAW.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(7)

# The walk, along the ways on the street map, moved onto the middle of the track in the photograph. It
# starts in the park, on the path that goes round the lawn and drops three meters to the creek.
ROUTE = [
    (-462.6, -123.2), (-467.2, -120.4), (-470.9, -117.2), (-473.6, -113.4), (-475.2, -109), (-475.9, -104), (-476.2, -99), (-477.2, -94.4), (-477.7, -90),
    (-477, -86.2), (-474.4, -83.2), (-469.6, -81.5), (-460, -80.3), (-440, -76.5), (-422, -74.8), (-405, -76.5), (-392, -80.5), (-379, -84), (-350, -85.6),
    (-317, -86.6), (-297, -90), (-278, -93.5), (-250, -92.8), (-222, -91), (-200, -89.5), (-178, -89.5), (-160, -92),
    (-140, -94), (-120, -94), (-100, -91.5), (-82, -85.8), (-60, -83.5), (-40, -81), (-25, -77.5), (-12.5, -74.8),
    (5, -71.3), (17.2, -69.6), (25, -73), (31.5, -77), (34.9, -75.4), (35.3, -70.5), (34.4, -64), (32.7, -56.7), (31, -49.4), (29.3, -42),
    (27.6, -34.7), (26.2, -30), (25.6, -26.5), (26.2, -22.5), (26.6, -17), (25.8, -12.2), (28.4, -10.2), (37, -7.2), (41.2, -4.0),
    (40.0, 0.5), (37.8, 7), (36.3, 14), (35.7, 22), (35.3, 30), (35.2, 42), (34.9, 58), (34.9, 70), (34.75, 78), (34.75, 111), (35.4, 116.5), (38.5, 120.2),
    (46, 121.0), (58, 121.5), (67, 122.3), (76, 126.2), (88, 131), (108, 141), (125.7, 150.5), (147, 178.5), (169.0, 207.0)]


# The footbridge, from one end to the other as the lidar has it, how wide it is and how far it rises between
FOOTBRIDGE = [(34.36, -63.95), (27.56, -34.74)]
FOOTBRIDGE_WIDTH, CAMBER = 2.6, 0.55
# The back fences, which the lidar shows as rows of points as high as a person: round the water tank,
# and then from lot to lot as far as the last garage
BACK_FENCE = [
    (-400, -119.8), (-393, -114), (-389, -109), (-386.2, -102.5), (-383.5, -97), (-381, -95.3), (-378.5, -95), (-372.5, -95.4), (-352, -98.4),
    (-336, -100.2), (-319, -101.1), (-302, -101.6), (-290.8, -101.8), (-270, -101.2), (-242, -100), (-226.8, -99.8), (-205, -100), (-199, -102.2), (-187.5, -101.6),
    (-184, -108), (-180, -111.2), (-160, -110.8), (-143, -110.3), (-138, -109.6), (-117, -108.8), (-101, -107.3), (-93.5, -104.5), (-83, -101), (-71, -98), (-57, -93.5),
    (-46, -90.3), (-34, -87), (-20.5, -82.8), (-9, -79.7), (-3.5, -77.8), (3, -76.2), (12.6, -74.6), (13.6, -77)]
SIDE_FENCES = [[(20.4, -84), (23.4, -91), (22.4, -99)], [(27, -97.6), (31.6, -88.4)],
               # and round the yard inside the bend of the walk from the footbridge to the road. The lidar has
               # it as high as a person, and the photographs of 2016, 2022 and 2026 as a dark line
               [(31.6, -88.4), (34.8, -84.9), (40.6, -82.3), (45.9, -79.9), (49.6, -80.6), (52.4, -83.6), (53.6, -88), (55.6, -92.5), (57, -98), (58.5, -103)]]
# White rails from the end of the footbridge: along the top of the bank to the road, and round the island
# between the ways up and down. A photograph of 2005 has the first, and the one of 2010 the other.
RAILS = [[(28.95, -34.2), (29.25, -32), (29.6, -29), (30.2, -26.8), (30.7, -25.4)],
         [(26.1, -34.7), (25.4, -34.6), (24.6, -33.2), (23.6, -31.4), (21.9, -29.9), (19.6, -30.2), (18.2, -31), (17.4, -32.3), (17, -33.6)]]
# Brush that has gone since the lidar was flown: the photographs show mown bank here, down to the creek
MOWN = [[(-176, -87), (-176, -72.5), (-90, -72.5), (-62, -73), (-62, -82), (-90, -87.5), (-120, -92.5), (-150, -92)],
        [(-62, -82), (-62, -73), (-20, -68), (14, -60), (14, -68.6), (-20, -75), (-40, -80)]]


def curve(points, step):
    """Rounds the corners off a line and spaces it evenly."""
    p = np.array(points, float)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for a, b, c, d in zip(p, p[1:], p[2:], p[3:]):
        for t in np.linspace(0, 1, 24, endpoint=False):
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3))
    out = np.array(out + [p[-2]])
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(out, axis=0).T))]
    at = np.arange(0, s[-1], step)
    return np.stack([np.interp(at, s, out[:, k]) for k in (0, 1)], 1)


route = curve(ROUTE, 1.0)
print(f"The walk is {len(route)} m")
on_route = np.zeros((ROWS, COLS), bool)
on_route[cells(*route.T)] = True
from_route = nd.distance_transform_edt(~on_route) * CELL

# ---- The ground

points = np.asarray(survey.lidar())
x, y, z, kind, _, returns = points.T
row, col = cells(x, y)
flat = row * COLS + col
bare = np.isin(kind, (2, 9))
count = np.bincount(flat[bare], minlength=ROWS * COLS)
ground = np.where(count, np.bincount(flat[bare], z[bare], ROWS * COLS) / np.maximum(count, 1), np.nan).reshape(ROWS, COLS)
hidden = np.isnan(ground)
ground = ground[tuple(nd.distance_transform_edt(hidden, return_distances=False, return_indices=True))]
ground = np.where(hidden, nd.gaussian_filter(ground, 3), nd.gaussian_filter(ground, 0.8))
height_at = lambda x, y: ground[cells(x, y)]

ways = survey.ways()
near = lambda line, limit: from_route[cells(*np.array(line).T)].min() < limit
buildings = [(i, t, Polygon(p).buffer(0)) for i, t, p in ways if "building" in t and len(p) > 3]
buildings = [(i, t, p) for i, t, p in buildings if p.geom_type == "Polygon" and near(p.exterior.coords, 230) and
             WEST < p.centroid.x < EAST and SOUTH < p.centroid.y < NORTH]


# ---- What is on the ground

named = lambda name: [p for _, t, p in ways if t.get("name") == name and "highway" in t]
WIDTHS = {"Arroyo Road": 14.6, "South L Street": 14.6, "College Avenue": 12.5, "Robertson Park Road": 9}
beyond = lambda shape: shape.difference(arroyo.MEASURED)
roads, walks, trails = [], [], []
for i, t, p in ways:
    way = t.get("highway")
    if not way or len(p) < 2 or not near(p, 260):
        continue
    line = LineString(p)
    if way in ("residential", "tertiary", "secondary", "unclassified"):
        if t.get("bridge"):
            continue
        wide = WIDTHS.get(t.get("name"), 10.6)
        roads.append(beyond(line.buffer(wide / 2)))
        if way == "residential":
            walks.append(beyond(line.buffer(wide / 2 + 1.5)))
    elif way == "service":
        roads.append(beyond(line.buffer(2.9)))
    elif t.get("footway") == "crossing":
        continue
    elif t.get("bridge"):
        continue
    elif way == "cycleway":
        roads.append(line.buffer(1.45))
    elif way == "footway":
        walks.append(beyond(line.buffer(0.85)))
    elif way == "path":
        trails.append(line.difference(arroyo_mocho.RETRACED).buffer(1.0))
for i, t, p in ways:
    if t.get("amenity") == "parking" and len(p) > 3 and near(p, 200):
        roads.append(beyond(Polygon(p).buffer(0)))
paths = lambda lines: [LineString(curve(line, 1.0)).buffer(half) for half, line in lines]
poured = [shape.intersection(arroyo_mocho.POURED) for shape in roads]
roads = [shape.difference(arroyo_mocho.POURED) for shape in roads] + arroyo.ASPHALT + paths(arroyo_mocho.PAVED_PATHS)
walks += arroyo.CONCRETE + poured + paths(arroyo_mocho.POURED_PATHS)
# From the park it is a path. The track is wide enough for a truck as far as the trees, and then a path again.
joins, parts = (int(np.hypot(*(route - at).T).argmin()) for at in ((-472, -82.2), (-81, -85.6)))
for a, b in zip(route[:joins], route[1:]):
    trails.append(LineString([a, b]).buffer(0.78))
for a, b in zip(route[joins:parts], route[joins + 1:]):
    trails.append(LineString([a, b]).buffer(1.75 - 0.65 * min(1, max(0, (a[0] + 330) / 40))))
trails += paths(arroyo_mocho.PARK_PATHS)
for a, b in zip(route[parts:], route[parts + 1:]):
    if a[1] < -30 and not FOOTBRIDGE[0][1] < a[1] < FOOTBRIDGE[1][1]:
        trails.append(LineString([a, b]).buffer(0.95))
trails += arroyo.DIRT
# Whatever stands in a street is on an island, and what comes up through a walk has a hole in it to do so
beds = unary_union([Polygon(p) for p in arroyo.MEDIANS + arroyo.CUTS])
roads = unary_union(roads).difference(beds)
walks = unary_union([unary_union(walks).difference(unary_union([roads, beds])), *arroyo.RIMS])
trails = unary_union(trails).difference(unary_union([roads, walks]))
curb, walk, trail = drawn([roads]), drawn([walks]), drawn([trails])
paved = unary_union([roads, walks])
prepare(paved)


def edge(mask, shape=None, reach=4.0):
    """How far each cell is inside the edge of a mask, or outside it, as a byte. Near a shape it is exact."""
    inside = nd.gaussian_filter(nd.distance_transform_edt(mask) - nd.distance_transform_edt(~mask), 0.8) * CELL
    if shape:
        close = np.abs(inside) < 1.5
        rr, cc = np.nonzero(close)
        px, py = WEST + (cc + 0.5) * CELL, NORTH - (rr + 0.5) * CELL
        rings = [ring for part in getattr(shape, "geoms", [shape]) for ring in (part.exterior, *part.interiors)]
        sides = [LineString(pair) for ring in rings for pair in zip(ring.coords, ring.coords[1:])]
        away = np.full(len(px), 9.0)
        (at, _), away_at = STRtree(sides).query_nearest(points_at(px, py), return_distance=True, all_matches=False)
        away[at] = away_at
        prepare(shape)
        inside[close] = np.where(contains_xy(shape, px, py), away, -away)
    return ((inside / reach * 0.5 + 0.5).clip(0, 1) * 255).astype(np.uint8)


# The creek, moved from where the map has it down into the lowest of the bed
stream = np.array(next(p for i, t, p in ways if t.get("name") == "Arroyo Mocho" and t.get("waterway")))
stream = stream[(stream[:, 0] > WEST + 4) & (stream[:, 0] < EAST - 4) & (stream[:, 1] > SOUTH) & (stream[:, 1] < NORTH)]
stream = curve(stream, 2.0)
low = nd.gaussian_filter(ground, 2)
for _ in range(6):
    run = np.gradient(nd.gaussian_filter1d(stream, 3, axis=0), axis=0)
    side = np.stack([-run[:, 1], run[:, 0]], 1) / np.hypot(*run.T)[:, None]
    tries = np.arange(-9, 9.1, 0.75)
    cost = np.stack([low[cells(*(stream + side * t).T)] + 0.004 * t * t for t in tries], 1)
    stream = nd.gaussian_filter1d(stream + side * tries[cost.argmin(1)][:, None] * 0.7, 2.2, axis=0)
if stream[0, 0] < stream[-1, 0]:
    stream = stream[::-1]
bed = np.minimum.accumulate(nd.gaussian_filter1d(low[cells(*stream.T)], 6))
flow = 1.7 + 0.9 * nd.gaussian_filter1d(rng.standard_normal(len(stream)), 5) * 3
flow = flow.clip(1.2, 3.4)
from_creek = nd.distance_transform_edt(~drawn([LineString(stream[max(0, k - 1):k + 2]).buffer(flow[k] + 2.6) for k in range(1, len(stream) - 1)])) * CELL
# After rain it fills the lowest of its bed from side to side, and leaves the gravel bars dry
water = bed + 0.34
yy, xx = np.mgrid[0:ROWS, 0:COLS]
away, at = cKDTree(stream).query(np.stack([WEST + (xx.ravel() + 0.5) * CELL, NORTH - (yy.ravel() + 0.5) * CELL], 1), distance_upper_bound=24)
above_water = np.where(away < 24, ground.ravel() - np.r_[water, 0][at], 99).reshape(ROWS, COLS)
channel = nd.binary_opening(above_water < 0.5, iterations=2)
run = np.gradient(nd.gaussian_filter1d(stream, 3, axis=0), axis=0)
side = np.stack([-run[:, 1], run[:, 0]], 1) / np.hypot(*run.T)[:, None]
reaches = np.arange(1, 13.1, 0.5)
dry = np.stack([np.stack([height_at(*(stream + side * hand * t).T) > water + 0.04 for t in reaches], 1) for hand in (-1, 1)])
half = nd.gaussian_filter1d(nd.maximum_filter1d(np.where(dry.any(2), reaches[dry.argmax(2)], reaches[-1]).max(0), 3), 1.5) + 0.8
print("The creek is", np.round(np.percentile(half, (5, 50, 95)), 1), "m to either side")

# ---- What color it is

rgb = np.asarray(Image.open(survey.photo("rgb", "0,1,2")).convert("RGB")).astype(np.float32) / 255
nir = np.asarray(Image.open(survey.photo("nir", "3,0,1")).convert("RGB")).astype(np.float32) / 255
left, top = int((WEST - survey.PHOTO[0]) / CELL), int((survey.PHOTO[3] - NORTH) / CELL)
rgb, nir = (a[top:top + ROWS, left:left + COLS] for a in (rgb, nir))
green = (nir[..., 0] - nir[..., 1]) / (nir[..., 0] + nir[..., 1] + 1e-3)

# How thickly grass stands. In March it is green wherever it grows, and what is still brown is bare.
# Straw, which is yellower than earth, tells nearly as well at the end of May, in a photograph that
# anybody may use. The weights are a fit to three springs of others, over the open ground by the creek.
# It lies half a metre to the west of the lidar.
dry, dry_nir = (np.roll(np.asarray(Image.open(survey.dry_photo(name, bands)).convert("RGB")).astype(np.float32) / 255, 1, 1)
                [top:top + ROWS, left:left + COLS] for name, bands in (("dry-rgb", "1,2,3"), ("dry-nir", "4,1,2")))
sward = (5.09 * (dry_nir[..., 0] - dry_nir[..., 1]) / (dry_nir[..., 0] + dry_nir[..., 1] + 1e-3)
         + 17.44 * (dry[..., 0] - dry[..., 2]) / (dry.sum(-1) + 1e-3) + 2.95 * dry.mean(-1) - 3.28)

# ---- What stands on it

tall = z - ground[row, col]
TANKS = [Polygon(p).centroid for _, t, p in ways if t.get("man_made") == "storage_tank"]
solid = drawn([p.buffer(0.9) for _, _, p in buildings])
up = (kind == 1) & (tall > 0.45) & (tall < 45)
leafy = np.bincount(flat[up], returns[up] > 1, ROWS * COLS).reshape(ROWS, COLS)
total = np.bincount(flat[up], minlength=ROWS * COLS).reshape(ROWS, COLS)
leafy = nd.gaussian_filter(leafy, 1.4) / (nd.gaussian_filter(total.astype(float), 1.4) + 0.05)
roof = np.zeros((ROWS, COLS), np.float32)
shells = []
for i, t, p in buildings:
    a, b, c, d = p.bounds
    r0, c0 = cells(a, d)
    r1, c1 = cells(c, b)
    yy, xx = np.mgrid[r0:r1 + 1, c0:c1 + 1]
    inside = contains_xy(p, WEST + (xx + 0.5) * CELL, NORTH - (yy + 0.5) * CELL)
    shells.append((p, yy[inside], xx[inside]))
ceiling = np.full(ROWS * COLS, 0, np.float32)
np.maximum.at(ceiling, flat[up], tall[up])
ceiling = ceiling.reshape(ROWS, COLS)
# Not every roof is on the street map, the church's for one. A roof is level, high and lets nothing through.
steep = np.hypot(*np.gradient(nd.median_filter(ceiling, 3), CELL))
missing = (ceiling > 2.3) & (ceiling < 11) & (leafy < 0.12) & (steep < 0.9) & ~solid & (from_route < 110)
# In the yards along the walk even a shed counts. Elsewhere a small one is as likely to be a hedge.
yards = drawn([Polygon([*BACK_FENCE, (24, -90), (20, -130), (-330, -130), (-400, -122)]).buffer(0)])
missing = nd.binary_opening(missing, iterations=3) | nd.binary_opening((ceiling > 1.9) & (ceiling < 11) & (leafy < 0.1) & (steep < 0.9) & ~solid & yards, iterations=2)
pieces = nd.label(missing)[0]
for part, spot in enumerate(nd.find_objects(pieces), 1):
    spots = pieces[spot] == part
    if spots.sum() * CELL**2 < (7 if yards[spot][spots].mean() > 0.5 else 45):
        continue
    rim = max(find_contours(np.pad(nd.binary_fill_holes(nd.binary_dilation(np.pad(spots, 3), iterations=2)), 1).astype(float), 0.5), key=len)
    p = Polygon([(WEST + (c + spot[1].start - 4 + 0.5) * CELL, NORTH - (r + spot[0].start - 4 + 0.5) * CELL) for r, c in rim]).buffer(0).simplify(0.9)
    if p.geom_type != "Polygon" or any(math.hypot(p.centroid.x - c.x, p.centroid.y - c.y) < 24 for c in TANKS):
        continue
    a, b, c, d = p.bounds
    r0, c0 = cells(a, d)
    r1, c1 = cells(c, b)
    yy, xx = np.mgrid[r0:r1 + 1, c0:c1 + 1]
    inside = contains_xy(p, WEST + (xx + 0.5) * CELL, NORTH - (yy + 0.5) * CELL)
    shells.append((p, yy[inside], xx[inside]))
    buildings.append((0, {}, p))
    print("a roof of", round(p.area), "m2 at", round(p.centroid.x), round(p.centroid.y))
solid = drawn([p.buffer(0.9) for _, _, p in buildings])
for p, yy, xx in shells:
    if len(yy):
        grown = (slice(max(0, yy.min() - 2), yy.max() + 3), slice(max(0, xx.min() - 2), xx.max() + 3))
        roof[grown] = np.maximum(roof[grown], np.percentile(ceiling[yy, xx], 70))
over_roof = tall > roof[row, col] + 1.3
leafy_points = up & (leafy[row, col] > 0.22) & (~solid[row, col] | over_roof) & (from_route[row, col] < 230)
# No leaves grow on the spire of the church
leafy_points &= ~contains_xy(cedar_grove.SPIRE, x, y)
for shape, below in arroyo.CLEARED:
    leafy_points &= ~((tall < below) & contains_xy(shape, x, y))
# nor on wires, and the poles that carry them
high = np.flatnonzero(leafy_points & (tall > 3))
aloft = points[high, :3].astype(float)
line = np.vstack(college.wires(0.4))
on_line = cKDTree(line).query(aloft, distance_upper_bound=0.6)[0] < 0.6
on_line |= cKDTree([pole[:2] for pole in college.POLES]).query(aloft[:, :2], distance_upper_bound=1.5)[0] < 0.45
leafy_points[high[on_line | wires.strung(aloft)]] = False
# nor on fences, nor on whatever is as flat as a roof
fences = unary_union([LineString(line) for line in (BACK_FENCE, *SIDE_FENCES, *arroyo.FENCES)]).buffer(0.45)
prepare(fences)
low = np.flatnonzero(leafy_points & (tall < 2.4) & (from_route[row, col] < 60))
leafy_points[low[contains_xy(fences, x[low], y[low])]] = False
by_house = np.flatnonzero(leafy_points & (tall > 1.9) & (tall < 9) & (from_route[row, col] < 120) & (nd.distance_transform_edt(~solid) * CELL < 7)[row, col])
spots = points[by_house, :3].astype(float)
for some in np.array_split(np.arange(len(spots)), max(1, len(spots) // 100000)):
    around = spots[cKDTree(spots).query(spots[some], 14)[1]]
    around -= around.mean(1, keepdims=True)
    spread, axes = np.linalg.eigh(np.einsum("nki,nkj->nij", around, around) / 14)
    leafy_points[by_house[some[(spread[:, 0] < 0.035**2) & (np.abs(axes[:, 2, 0]) > 0.75) & (spread[:, 1] > 0.01)]]] = False

# ---- What grows on it

bright = rgb.mean(-1)
# Points along each side of the creek that the public walks, not somebody's yard
wild = drawn([Polygon([(-560, -100), (-380, -100), (-343, -100), (-185, -98), (-106, -102), (40, -72), (29, -21), (-196, -20), (-334, -2), (-560, 60)]),
              Polygon([(29, -21), (40, -80), (290, -80), (290, -40), (120, -30)])])
park = drawn([Polygon([(-560, -99), (-345, -99), (-345, -230), (-560, -230)])])
church = drawn([Polygon([(36, 100), (36, 210), (185, 212), (200, 100), (70, 86)])])
mown = drawn([Polygon(p).buffer(0) for p in MOWN])
town = drawn([arroyo.TOWN])
# The walk, four points to the meter, and how high the path is, which between the ends of the footbridge is not the ground
way = np.concatenate([np.linspace(a, b, 5)[:-1] for a, b in zip(route[:-1], route[1:])])
landings = [float(height_at(*p)) for p in FOOTBRIDGE]
arch = lambda t: landings[0] + (landings[1] - landings[0]) * t + CAMBER * 4 * t * (1 - t)
across = (FOOTBRIDGE[0][1] - way[:, 1]) / (FOOTBRIDGE[0][1] - FOOTBRIDGE[1][1])
on_bridge = (across > 0) & (across < 1) & (np.abs(way[:, 0] - 31) < 7)
way_high = np.where(on_bridge, arch(across), height_at(way[:, 0], way[:, 1]))

land = Land(x=x, y=y, tall=tall, row=row, col=col, leafy=leafy_points, ground=ground, roof=roof, solid=solid, curb=curb, green=green, bright=bright,
            from_route=from_route, from_creek=from_creek, wild=wild, park=park, church=church, town=town, mown=mown, paved=paved,
            route=route, way=way, way_high=way_high)
planting = plant(land, rng)

# ---- Poles, and the wires between them, which are drawn as limbs are

for a, b, top, arms in college.POLES:
    foot = np.array([a, b, float(height_at(a, b))])
    pole = dict(name="pole")
    planting.limbs.append((foot - [0, 0, 0.4], np.array([a, b, top]), 0.17, 0.11, pole))
    planting.limbs += [(np.array([a, b - 1.35, h]), np.array([a, b + 1.35, h]), 0.06, 0.06, pole) for h in arms]
for k, line in enumerate(college.wires()):
    planting.limbs += [(p, q, 0.012 if k < 3 else 0.016, 0.012 if k < 3 else 0.016, dict(name="wire")) for p, q in zip(line, line[1:])]
print(len(planting.limbs), "limbs, and", planting.loose, "clumps that nothing held")

# ---- Fences

boards = [curve(line, 2.6) if len(line) > 4 else np.array(line, float) for line in (BACK_FENCE, *SIDE_FENCES)]
boards += [np.array(LineString(line).segmentize(2.6).coords) for line in arroyo.FENCES]
fence_rows = [("board", line) for line in boards] + [("rail", curve(line, 2.4)) for line in RAILS]

# ---- Houses

triangles = []
# In step with HOUSE_KINDS in structures.ts
ROOF, WALL, FLAT, TRIM, PLANKS, GLASS, LIT, SKY, PALE, STAIN, SLAB, BRICK, IRON, HEDGE, TIN, BLOCKS = range(16)


def put(corners, what, tint):
    triangles.append((corners, what, tint))


def raise_house(polygon, yy, xx, tint):
    """Walls to the eaves and a hipped roof over them, at the heights that were measured."""
    if len(yy) < 24:
        return
    tops_ = ceiling[yy, xx]
    tops_ = tops_[tops_ > 1.6]
    if len(tops_) < 20:
        return
    eave, ridge = np.percentile(tops_, 12), np.percentile(tops_, 90)
    is_shed = polygon.area < 45
    eave = float(np.clip(eave, 1.9 if is_shed else 2.2, 7.5))
    ridge = float(np.clip(ridge, eave, eave + 4.5))
    floor = float(np.percentile(ground[yy, xx], 30))
    polygon = polygon.simplify(0.35)
    wall = np.array(polygon.exterior.coords)[:-1]
    if polygon.exterior.is_ccw:
        wall = wall[::-1]
    base = floor - 0.6
    flat_roof = ridge - eave < 0.75
    if flat_roof:
        eave = ridge
    for a, b in zip(wall, np.roll(wall, -1, 0)):
        lo_a, lo_b, hi_a, hi_b = (*a, base), (*b, base), (*a, floor + eave), (*b, floor + eave)
        put((lo_a, lo_b, hi_b), PLANKS if is_shed else WALL, tint)
        put((lo_a, hi_b, hi_a), PLANKS if is_shed else WALL, tint)
    outline = polygon.buffer(0.2 if is_shed else 0.45, join_style=2).simplify(0.2)
    if outline.geom_type != "Polygon":
        return
    ring = np.array(outline.exterior.coords)[:-1]
    border = []
    for a, b in zip(ring, np.roll(ring, -1, 0)):
        n = max(1, round(np.hypot(*(b - a)) / 1.6))
        border += [a + (b - a) * t for t in np.arange(n) / n]
    border = np.array(border)
    a, b, c, d = outline.bounds
    gx, gy = np.meshgrid(np.arange(a, c, 0.4), np.arange(b, d, 0.4))
    m = contains_xy(outline, gx, gy)
    far = np.zeros(gx.shape)
    far[m] = [outline.exterior.distance(Point(p)) for p in zip(gx[m], gy[m])]
    deepest = far.max()
    # The ridges and hips are where the edges are equally far away on two sides
    crest = m & (far >= nd.maximum_filter(far, 3) - 0.06) & (far > 0.35 * deepest)
    inner = np.stack([gx[crest], gy[crest]], 1)[::2]
    everyone = np.vstack([border, inner]) if len(inner) else border
    rise = np.r_[np.zeros(len(border)), far[crest][::2] / deepest * (ridge - eave)] if len(inner) else np.zeros(len(border))
    if flat_roof:
        rise[:] = 0
    mesh = Delaunay(everyone, qhull_options="QJ")
    middle = everyone[mesh.simplices].mean(1)
    for tri in mesh.simplices[contains_xy(outline, *middle.T)]:
        put([(*everyone[k], floor + eave + rise[k]) for k in tri], FLAT if flat_roof else ROOF, tint)
    for p, q in zip(ring, np.roll(ring, -1, 0)):
        e = floor + eave
        put(((*p, e - 0.2), (*q, e - 0.2), (*q, e)), TRIM, tint)
        put(((*p, e - 0.2), (*q, e), (*p, e)), TRIM, tint)


PARTS = {"roof": ROOF, "flat": FLAT, "wall": WALL, "trim": TRIM, "glass": GLASS, "lit": LIT, "sky": SKY, "pale": PALE,
         "stain": STAIN, "slab": SLAB, "brick": BRICK, "iron": IRON, "hedge": HEDGE, "tin": TIN, "blocks": BLOCKS}
# In step with the roofs and walls in land.wgsl
ROOFS = ["light", "brown", "red", "grey", "tan", "black"]
WALLS = ["cream", "clay", "mist", "white", "tan", "siding", "taupe", "slate"]
on_house = (tall > 1.9) & (tall < 14) & (points[:, 4] == returns)
struck = np.stack([x[on_house], y[on_house], z[on_house]], 1).astype(float)


# What was built by hand, by a point inside each
BY_HAND = [
    (flat_top.HEART, flat_top.raise_house), (west_side.LONG, west_side.raise_long_house), (west_side.TILED, west_side.raise_tiled_house), (west_side.BOARDED, west_side.raise_boarded_house),
    (peppertree.WHITE, peppertree.raise_white_house), (peppertree.PICKET, peppertree.raise_picket_house), (peppertree.RANCH, peppertree.raise_ranch)]
BY_HAND = [(heart, parts, MultiPoint([c[:2] for _, corners in parts for c in corners]).convex_hull) for heart, parts in ((heart, make()) for heart, make in BY_HAND)]


def on(shape):
    """The points of the lidar that are over a shape."""
    a, b, c, d = shape.bounds
    q = struck[(struck[:, 0] > a) & (struck[:, 0] < c) & (struck[:, 1] > b) & (struck[:, 1] < d)]
    return q[contains_xy(shape, q[:, 0], q[:, 1])]


for p, yy, xx in shells:
    color = np.median(rgb[yy, xx], 0) if len(yy) else np.array([0.5, 0.5, 0.5])
    warm, light = float(color[0] - color[2]), float(color.mean())
    roofing = "light" if light > 0.62 else "red" if warm > 0.10 else "brown" if warm > 0.035 else "grey"
    # By where it stands, so that it keeps its colors whatever else is built
    own = int(abs(p.centroid.x * 13 + p.centroid.y * 29)) % 64
    walling = ["cream", "tan", "tan", "mist"][own % 4]
    middle = p.centroid
    for a, b, *known in arroyo.HOUSES:
        if math.hypot(middle.x - a, middle.y - b) < 3:
            roofing, walling = known
    # The roof in the first three bits, the walls in the next three, and then a number of its own
    tint = ROOFS.index(roofing) * 32 + WALLS.index(walling) * 4 + own // 4 % 3
    parts = []
    by_hand = [made for heart, made, _ in BY_HAND if p.contains(heart)]
    if by_hand:
        parts = by_hand[0]
        tint |= 3
    elif any(outline.contains(middle) for _, _, outline in BY_HAND):
        # Some piece of one of those, which the map has apart from it
        print("left out a roof of", round(p.area), "m2 at", round(middle.x), round(middle.y))
        continue
    elif arroyo.TOWN.contains(middle) and len(yy):
        floor = float(np.percentile(ground[yy, xx], 30))
        if p.contains(cedar_grove.HEART) or p.contains(cedar_grove.UPSTAIRS):
            made, taken = cedar_grove.raise_church(on(cedar_grove.HEART.buffer(48)), 155.9)
            parts = made if p.contains(cedar_grove.HEART) else []
            # Its own windows are where they really are, so none are to be made up for it
            tint |= 3
            rest = p.buffer(1.4).difference(taken).buffer(-0.7).buffer(0.7)
            rest = [part for part in getattr(rest, "geoms", [rest]) if part.area > 9]
            print("Besides the church there are", [(round(part.centroid.x), round(part.centroid.y), round(part.area)) for part in rest])
            for part in rest:
                parts += roofs.raise_roof(on(part), part, floor)
        else:
            parts = roofs.raise_roof(on(p.buffer(1.4)), p, floor, rng)
            tint |= 3
    for what, corners in parts:
        put(corners, PLANKS if what == "wall" and p.area < 45 else PARTS[what], tint)
    if not parts:
        raise_house(p, yy, xx, tint)
# and what is in their yards
yard = Parts(0)
for line, wide, high in HEDGES:
    yard.masonry(line, high - 0.2, height_at, wide - 0.35, "hedge", 1.6)
for a, b, wide, high, foot in CLIPPED + peppertree.CLIPPED_ON_ISLAND:
    yard.ball(a, b, wide - 0.44, high - 0.2, foot + 0.2 if foot else 0, height_at)
for line, high in arroyo_mocho.WALL:
    yard.masonry(line, high, height_at, 0.2, "blocks", 3.2)
    # with a course of flat ones on top
    for a, b in zip(line, line[1:]):
        count = max(1, round(math.dist(a, b) / 3.2))
        ends = [tuple(np.array(a) + (np.array(b) - a) * k / count) for k in range(count + 1)]
        for p, q in zip(ends, ends[1:]):
            top = (float(height_at(*p)) + float(height_at(*q))) / 2 + high
            yard.bar((*p, top + 0.02), (*q, top + 0.02), 0.27, 0.06, "slab")
a, b = arroyo_mocho.BARRIER
for t in np.linspace(0, 1, 4):
    x_, y_ = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
    yard.block((x_ - 0.08, y_ - 0.08, float(height_at(x_, y_)) - 0.3), (x_ + 0.08, y_ + 0.08, float(height_at(x_, y_)) + 0.95), "stain")
for h in (0.45, 0.8):
    yard.bar((*a, float(height_at(*a)) + h), (*b, float(height_at(*b)) + h), 0.05, 0.2, "pale")
for lay in (west_side.build_wall, west_side.lay_tiled_yard, west_side.lay_boarded_yard, peppertree.lay_picket_yard, peppertree.lay_ranch_yard, peppertree.lay_corner):
    yard += lay(height_at)
for what, corners in yard:
    put(corners, PARTS[what], 3)
print(len(triangles), "triangles of houses, and", len(yard), "of them in the yards")
tanks = []
for i, t, p in ways:
    if t.get("man_made") == "storage_tank":
        c = Polygon(p).centroid
        r = math.sqrt(Polygon(p).area / math.pi)
        rr, cc = cells(c.x, c.y)
        tanks.append((c.x, c.y, float(ground[rr, cc]), r, float(np.median(ceiling[rr - 12:rr + 13, cc - 12:cc + 13]))))
print("tanks", np.round(tanks, 1).tolist())

# ---- Bridges: the road, and the footbridge next to it

decks = []
foot = [(*(np.array(FOOTBRIDGE[0]) * (1 - t) + np.array(FOOTBRIDGE[1]) * t), arch(t)) for t in np.linspace(0, 1, 11)]
decks.append(dict(kind="foot", width=FOOTBRIDGE_WIDTH, points=foot))
deck = kind == 17
line = np.array([(42.3, -25.5), (47.7, -36), (54.1, -48), (60.4, -60), (65.4, -69.5)])
tree17 = cKDTree(np.stack([x[deck | bare], y[deck | bare]], 1))
zs = z[deck | bare]
levels = [float(np.percentile(zs[tree17.query_ball_point(p, 1.6)], 85)) for p in line]
decks.append(dict(kind="road", width=19.4, walks=(0.5, 2.3), points=[(*map(float, p), h) for p, h in zip(line, levels)]))
print("decks", [[round(float(p[2]), 2) for p in d["points"]] for d in decks])

# Every line painted on a street. The ones the street map knows are twice yellow down the middle, and
# white beside either bicycle lane.
paint = list(arroyo.PAINT)
for name in ("Arroyo Road", "South L Street", "College Avenue"):
    for p in named(name):
        if not near(p, 200):
            continue
        line = LineString(p).intersection(box(WEST + 2, SOUTH + 2, EAST - 2, NORTH - 2))
        if name != "College Avenue":
            line = line.difference(box(-60, arroyo.SOUTH_END, 120, arroyo.NORTH_END))
        lane = WIDTHS[name] / 2 - 1.7
        for part in getattr(line, "geoms", [line]):
            if part.length < 4:
                continue
            for color, wide, out in (("yellow", 0.1, -0.13), ("yellow", 0.1, 0.13), ("white", 0.12, -lane), ("white", 0.12, lane)):
                paint.append((color, wide, None, list(part.offset_curve(out).coords)))

# The street that cars are seen on, all in one line from the north to the south
ends_of = [LineString(p) for name in ("South L Street", "Arroyo Road") for p in named(name)]
through = linemerge(ends_of)
through = max(getattr(through, "geoms", [through]), key=lambda line: line.length)
through = np.array(through.coords)[::1 if through.coords[0][1] > through.coords[-1][1] else -1]
# Halfway between the lanes, which on the stretch that was measured is a step east of the yellow line
through = np.vstack([through[through[:, 1] > arroyo.NORTH_END + 8], arroyo.along(3, arroyo.NORTH_END, arroyo.SOUTH_END, step=8, out=0.3),
                     through[through[:, 1] < arroyo.SOUTH_END - 8]])
through = nd.gaussian_filter1d(curve(through, 2.0), 3, axis=0)
through = through[(through[:, 1] > SOUTH + 3) & (through[:, 1] < NORTH - 3)][::2]
print("Cars go", len(through) * 4, "m from", np.round(through[0]), "to", np.round(through[-1]))

# ---- Out to the game: x to the east, y up from BASE, and z to the south

BASE = 150.0
game = lambda x, y, h: (round(float(x), 3), round(float(h) - BASE, 3), round(-float(y), 3))
# Every other cell, centred on whole metres
grid_x, grid_y = np.arange(WEST, EAST + 1), np.arange(NORTH, SOUTH - 1, -1)
sample = nd.map_coordinates(ground, np.meshgrid((NORTH - grid_y) / CELL - 0.5, (grid_x - WEST) / CELL - 0.5, indexing="ij"), order=1, mode="nearest")
(RAW / "ground.bin").write_bytes(((sample - 140) * 1000).clip(0, 65535).astype("<u2").tobytes())


leaf_blocks = write_leaves(planting, RAW / "leaves.bin", rng)
limb_blocks = write_limbs(planting, RAW / "limbs.bin")

shell = np.zeros(len(triangles) * 3, np.dtype([("p", "<u2", 3), ("what", "u1"), ("tint", "u1")]))
corners = np.array([c for t in triangles for c in t[0]])
shell["p"] = np.stack(packed(*corners.T), 1)
shell["what"] = np.repeat([t[1] for t in triangles], 3)
shell["tint"] = np.repeat([t[2] for t in triangles], 3)
(RAW / "houses.bin").write_bytes(shell.tobytes())

shaded = nd.gaussian_filter((planting.shading | drawn(arroyo.MULCH)).astype(np.float32), 1.6)
# Crowns reach a little further in the photograph than in the lidar, and make lawn of the dry ground by the creek
rims = nd.binary_dilation((planting.canopy > 2) & (wild | park), iterations=3) | nd.binary_dilation(planting.bared, iterations=6)
fair = (ceiling < 0.5) & (planting.canopy < 0.5) & (bright > 0.30) & ~solid & ~rims
# Nor do the shadows count of those that are left out
fair &= (bright > 0.45) | ~nd.binary_dilation(planting.taken_away, iterations=12)


def filled(image, fair=fair):
    """Paints over what stands on the ground with the ground round about."""
    out, trust = np.zeros_like(image), np.zeros(fair.shape + (1,), np.float32)
    for sigma, share in ((1.2, 1.0), (5, 0.05), (18, 0.003), (60, 1e-4)):
        w = nd.gaussian_filter(fair.astype(np.float32), sigma)[..., None]
        out += share * np.stack([nd.gaussian_filter(image[..., k] * fair, sigma) for k in range(image.shape[-1])], -1)
        trust += share * w
    return out / np.maximum(trust, 1e-9)


tone = filled(((rgb - 0.14) / 0.60).clip(0, 1))
# Green between two trees that stand close by the creek is more of their leaves, and no lawn
lush = filled(green[..., None], fair & (nd.binary_opening(fair, iterations=2) | ~(wild | park)))[..., 0]
lush = ((lush - 0.02) / 0.26).clip(0, 1)
lush = np.maximum(lush, nd.gaussian_filter(np.maximum(0.9 * drawn([*arroyo.LAWNS, arroyo_mocho.LAWN]), 0.6 * drawn(arroyo.YARDS)), 1.5))
# A photograph sees no grass on a path, nor how it is right beside one
grows = fair & ~nd.binary_dilation(trail | curb | walk, iterations=2)
sward = ((filled(sward[..., None], grows)[..., 0] + 0.9) / 1.65).clip(0, 1)
(RAW / "cover.bin").write_bytes(np.stack([edge(trail, trails), edge(curb, roads), edge(walk, walks), edge(channel)], -1).astype(np.uint8).tobytes())
# These change slowly, so a point for every metre will do
halved = lambda image: image.reshape(image.shape[0] // 2, 2, -1, 2).mean((1, 3))
(RAW / "damp.bin").write_bytes(np.round(np.stack([halved(lush), halved(shaded), halved(sward)], -1) * 255).clip(0, 255).astype(np.uint8).tobytes())
Image.fromarray(np.round(tone * 255).astype(np.uint8)).save(OUT / "tone.webp", quality=88, method=6)

on_map = lambda line: [(round(float(a), 2), round(-float(b), 2)) for a, b in line]
(OUT / "place.json").write_text(json.dumps(dict(
    area=dict(west=WEST, north=-NORTH, columns=len(grid_x), rows=len(grid_y), block=BLOCK),
    route=on_map(route),
    decks=[dict(kind=d["kind"], width=d["width"], walks=d.get("walks"), points=[game(a, b, h) for a, b, h in d["points"]]) for d in decks],
    paint=[dict(color=color, width=wide, points=on_map(line), **(dict(dash=dash) if dash else {})) for color, wide, dash, line in paint],
    arrows=[(a, -b, round(math.radians(turn), 3)) for a, b, turn in arroyo.ARROWS],
    curbs=[dict(isRed=color == "red", points=on_map(line)) for color, line in arroyo.CURBS],
    agaves=[(a, -b, wide) for a, b, wide in peppertree.AGAVES],
    lamps=[(a, -b, high, arm) for a, b, high, arm in arroyo.LAMPS],
    lanterns=[(a, -b, high) for a, b, high in arroyo.LANTERNS],
    hydrants=on_map(peppertree.HYDRANTS),
    creek=[(*game(a, b, h), round(float(w), 2)) for (a, b), h, w in zip(stream, water, half)],
    traffic=on_map(through),
    fences=[dict(kind=kind, points=[game(a, b, height_at(a, b)) for a, b in line]) for kind, line in fence_rows],
    palms=[(*game(a, b, g), round(h, 2), round(wide, 1), round(deep, 1)) for (a, b, g, h), (wide, deep) in zip(planting.palms, planting.heads) if (a, b, h) not in arroyo_mocho.PALMS],
    fanPalms=[(*game(a, b, height_at(a, b)), high) for a, b, high, _ in planting.fan_palms],
    tanks=[(*game(a, b, g), round(r, 2), round(h, 2)) for a, b, g, r, h in tanks],
    trunks=trunks(planting),
    leaves=leaf_blocks, limbs=limb_blocks), separators=(",", ":")))
print({p.name: f"{p.stat().st_size // 1024} KB" for p in sorted(OUT.iterdir())})

if len(sys.argv) > 1:
    # A map of all of it, to check by eye
    COLORS = dict(liveOak=(40, 90, 50), valleyOak=(150, 140, 50), sycamore=(220, 170, 60), cottonwood=(250, 210, 40), willow=(150, 200, 90), buckeye=(170, 110, 70),
                  walnut=(200, 200, 80), cedar=(20, 110, 110), redwood=(110, 50, 40), pine=(80, 80, 40), birch=(230, 230, 220), maple=(190, 210, 90), garden=(90, 150, 80), pistache=(230, 80, 40), coyoteBrush=(110, 130, 90),
                  muleFat=(130, 170, 120), tamarisk=(200, 140, 160), elder=(120, 120, 180), hedge=(60, 130, 90), cypress=(0, 70, 40), sheoak=(130, 120, 60),
                  eucalyptus=(150, 170, 190), elm=(210, 220, 60), fanPalm=(0, 255, 120), weeds=(190, 160, 110))
    view = (tone * 255).astype(np.uint8)
    view[trail] = (235, 225, 200)
    view[curb] = (90, 95, 105)
    view[walk] = (205, 205, 205)
    view[solid] = (190, 120, 100)
    image = Image.fromarray(view).resize((COLS * 2, ROWS * 2))
    pen = ImageDraw.Draw(image)
    at = lambda x, y: ((x - WEST) * 4, (NORTH - y) * 4)
    pen.line([at(*p) for p in stream], fill=(40, 120, 230), width=9)
    for t in planting.trees.values():
        a, b = at(t["x"], t["y"])
        r = t["R"] * 4
        pen.ellipse((a - r, b - r, a + r, b + r), fill=COLORS[t["name"]], outline=(255, 255, 255) if t["seen"] else (20, 30, 20), width=3 if t["seen"] else 1)
    for a, b, *_ in planting.palms:
        a, b = at(a, b)
        pen.ellipse((a - 14, b - 14, a + 14, b + 14), outline=(0, 255, 120), width=4)
    for _, line in fence_rows:
        pen.line([at(*p) for p in line], fill=(160, 90, 40), width=4)
    pen.line([at(*p) for p in route], fill=(255, 30, 30), width=3)
    image.save(sys.argv[1])
