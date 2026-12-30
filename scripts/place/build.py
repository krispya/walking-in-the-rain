"""Builds the walk from the surveys: the ground, what covers it, and every tree, house and fence.

Usage, from any folder:
  python3 -m venv .venv && .venv/bin/pip install numpy scipy pillow scikit-image shapely "laspy[lazrs]"
  .venv/bin/python scripts/place/build.py [map.png]
Writes public/assets/place and scripts/raw/place. After it run scripts/pack.ts, which packs the second
into the first, for src/place/load.ts and src/frontends/webgpu/maps.ts to read.

The crowns of the trees are the lidar itself: a clump of leaves goes wherever it struck foliage. The
kind of each tree is told from its shape, its color from the air, how near the creek it is, and the
trees people have identified on foot. A sighting beats a guess.
"""

import json
import math
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from scipy.spatial import Delaunay, cKDTree
from shapely import STRtree, contains_xy, intersects, linestrings, prepare
from shapely import points as points_at
from shapely.geometry import LineString, MultiPoint, Point, Polygon, box
from shapely.ops import linemerge, unary_union
from skimage.feature import peak_local_max
from skimage.measure import find_contours
from skimage.segmentation import watershed

sys.path.insert(0, str(Path(__file__).parent))
import arroyo  # noqa: E402
import arroyo_mocho  # noqa: E402
import cedar_grove  # noqa: E402
import college  # noqa: E402
import flat_top  # noqa: E402
import june_1993  # noqa: E402
import peppertree  # noqa: E402
import portraits  # noqa: E402
import roofs  # noqa: E402
import survey  # noqa: E402
import west_side  # noqa: E402
import wires  # noqa: E402
import wood as growth  # noqa: E402
from parts import Parts  # noqa: E402

OUT = Path(__file__).resolve().parents[2] / "public/assets/place"
OUT.mkdir(parents=True, exist_ok=True)
# What scripts/pack.ts packs for the app
RAW = Path(__file__).resolve().parents[1] / "raw/place"
RAW.mkdir(parents=True, exist_ok=True)
WEST, EAST, SOUTH, NORTH = survey.AREA
CELL = 0.5
COLS, ROWS = int((EAST - WEST) / CELL), int((NORTH - SOUTH) / CELL)
rng = np.random.default_rng(7)
# Numbers of its own for whatever stands somewhere, so that nothing else changes when it does
own_numbers = lambda *where: np.random.default_rng([int(abs(v) * 100) for v in where])

# In step with SPECIES in src/place/species.ts
SPECIES = ["liveOak", "valleyOak", "sycamore", "cottonwood", "willow", "buckeye", "walnut", "cedar", "redwood",
           "garden", "pistache", "coyoteBrush", "muleFat", "tamarisk", "elder", "hedge", "cypress", "sheoak",
           "eucalyptus", "elm", "fanPalm", "weeds", "pole", "wire", "birch", "maple", "pine"]
KIND = {name: i for i, name in enumerate(SPECIES)}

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


def cells(x, y):
    return ((NORTH - np.asarray(y)) / CELL).astype(int).clip(0, ROWS - 1), ((np.asarray(x) - WEST) / CELL).astype(int).clip(0, COLS - 1)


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


def drawn(shapes, big=4):
    """Which cells some shapes cover."""
    image = Image.new("L", (COLS * big, ROWS * big))
    pen = ImageDraw.Draw(image)
    for shape in shapes:
        for part in getattr(shape, "geoms", [shape]):
            if part.is_empty:
                continue
            # A dot of the picture is named by its middle
            pen.polygon([((a - WEST) / CELL * big - 0.5, (NORTH - b) / CELL * big - 0.5) for a, b in part.exterior.coords], fill=255)
            for hole in part.interiors:
                pen.polygon([((a - WEST) / CELL * big - 0.5, (NORTH - b) / CELL * big - 0.5) for a, b in hole.coords], fill=0)
    return np.asarray(image.resize((COLS, ROWS), Image.BOX)) > 127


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
plant = up & (leafy[row, col] > 0.22) & (~solid[row, col] | over_roof) & (from_route[row, col] < 230)
# No leaves grow on the spire of the church
plant &= ~contains_xy(cedar_grove.SPIRE, x, y)
for shape, below in arroyo.CLEARED:
    plant &= ~((tall < below) & contains_xy(shape, x, y))
# nor on wires, and the poles that carry them
high = np.flatnonzero(plant & (tall > 3))
aloft = points[high, :3].astype(float)
line = np.vstack(college.wires(0.4))
on_line = cKDTree(line).query(aloft, distance_upper_bound=0.6)[0] < 0.6
on_line |= cKDTree([pole[:2] for pole in college.POLES]).query(aloft[:, :2], distance_upper_bound=1.5)[0] < 0.45
plant[high[on_line | wires.strung(aloft)]] = False
# nor on fences, nor on whatever is as flat as a roof
fences = unary_union([LineString(line) for line in (BACK_FENCE, *SIDE_FENCES, *arroyo.FENCES)]).buffer(0.45)
prepare(fences)
low = np.flatnonzero(plant & (tall < 2.4) & (from_route[row, col] < 60))
plant[low[contains_xy(fences, x[low], y[low])]] = False
by_house = np.flatnonzero(plant & (tall > 1.9) & (tall < 9) & (from_route[row, col] < 120) & (nd.distance_transform_edt(~solid) * CELL < 7)[row, col])
spots = points[by_house, :3].astype(float)
for some in np.array_split(np.arange(len(spots)), max(1, len(spots) // 100000)):
    around = spots[cKDTree(spots).query(spots[some], 14)[1]]
    around -= around.mean(1, keepdims=True)
    spread, axes = np.linalg.eigh(np.einsum("nki,nkj->nij", around, around) / 14)
    plant[by_house[some[(spread[:, 0] < 0.035**2) & (np.abs(axes[:, 2, 0]) > 0.75) & (spread[:, 1] > 0.01)]]] = False
# The palms at the church: a row either side of each drive, read off the lidar, where every head is a
# round top about eight metres across
PALMS = [
    (40.3, 194.5), (43.3, 188.3), (46.8, 182.8), (50.3, 177.8), (55.8, 169.6), (60.8, 162.8), (64.2, 157.7),
    (47.2, 201.9), (51.8, 195.3), (55.3, 190.2), (59.3, 184.7), (62.8, 179.2), (65.8, 173.4), (69.4, 168.8), (73.7, 164.5), (81.0, 159.5),
    (159.3, 202.7), (155.2, 197.3), (151.8, 191.2), (147.5, 185.8), (144.2, 180.3), (141.3, 175.6), (137.3, 170.3), (132.6, 164.3), (126.8, 160.3),
    (178.8, 206.4), (174.8, 200.3), (171.3, 192.8), (166.9, 189.2), (163.3, 184.2), (160.3, 179.2), (155.9, 173.2), (151.8, 166.7), (147.3, 161.3), (144.3, 155.8),
    *arroyo.PALMS]
canopy = np.zeros(ROWS * COLS, np.float32)
np.maximum.at(canopy, flat[plant], tall[plant])
canopy = canopy.reshape(ROWS, COLS)
palms = []
for a, b in PALMS:
    r, c = cells(a, b)
    # Two of them stand under a big oak, so nothing over twenty metres is theirs
    heads = canopy[r - 3:r + 4, c - 3:c + 4]
    top = np.percentile(np.where(heads < 20.5, heads, 16), 90)
    palms.append((a, b, float(ground[r, c]), float(top)))
palms += [(a, b, float(ground[cells(a, b)]), float(top)) for a, b, top in arroyo_mocho.PALMS]
palm_tree = cKDTree(np.array(palms)[:, :2])
print(len(palms), "palms, tops at", np.round(sorted(p[3] for p in palms), 1))
near_palm, which = palm_tree.query(np.stack([x[plant], y[plant]], 1), distance_upper_bound=6.6)
reach = np.array([p[3] for p in palms] + [0.0])[which]
# Near the trunk all of it is palm. Further out only the ends of the fronds are, up at the top.
kept = ~((tall[plant] < reach + 0.9) & ((near_palm < 4.9) | (near_palm < 6.6) & (tall[plant] > reach - 7)))
# How far each head goes out, as the middle one of sixteen ways round it, for a tree on one side or the next
# palm on another to make no difference, and how far down from its top there are fronds without a break
heads = []
for k, (a, b, _, high) in enumerate(palms):
    its = which == k
    down, out = high - tall[plant][its], near_palm[its]
    way = ((np.arctan2(y[plant][its] - b, x[plant][its] - a) / math.pi + 1) * 8).astype(int) % 16
    ends = [np.quantile(out[some], 0.92) for some in ((way == j) & (down > 0.6) & (down < 4) for j in range(16)) if some.sum() > 8]
    wide = float(np.clip(np.median(ends), 3, 4.4)) if len(ends) > 5 else 3.8
    struck = np.histogram(down[(out > 1.1) & (out < 0.75 * wide)], np.arange(0, 9.1, 0.5))[0]
    ended = np.flatnonzero((struck < 0.06 * struck.max()) & (np.arange(len(struck)) > 5))
    deep = 0.5 * float(ended[0]) if len(ends) > 5 and len(ended) else 6.2
    heads.append(arroyo.PALM_HEADS.get((a, b), (wide, max(deep, 4.5))))
print("Their heads go", np.round([wide for wide, _ in heads], 1), "out and", np.round([deep for _, deep in heads], 1), "down")
# and nor is the head of a lamp a leaf
for a, b, high, _ in arroyo.LAMPS:
    kept &= ~((np.hypot(x[plant] - a, y[plant] - b) < 1.6) & (tall[plant] > high - 1.6))
index = np.flatnonzero(plant)[kept]
canopy = np.zeros(ROWS * COLS, np.float32)
np.maximum.at(canopy, flat[index], tall[index])
canopy = nd.grey_closing(canopy.reshape(ROWS, COLS), 3)

# ---- Which tree each bit of canopy belongs to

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

bright = rgb.mean(-1)
seen = [(name, p) for name, p in survey.sightings()]
KNOWN = {"Quercus agrifolia": "liveOak", "Quercus lobata": "valleyOak", "Platanus racemosa": "sycamore", "Platanus": "sycamore",
         "Populus fremontii": "cottonwood", "Juglans hindsii": "walnut", "Salix": "willow", "Salix laevigata": "willow",
         "Tamarix": "tamarisk", "Tamarix parviflora": "tamarisk", "Tamarix ramosissima": "tamarisk", "Sambucus cerulea": "elder",
         "Sambucus nigra": "elder", "Aesculus californica": "buckeye"}
trees = {}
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
# Points along each side of the creek that the public walks, not somebody's yard
wild = drawn([Polygon([(-560, -100), (-380, -100), (-343, -100), (-185, -98), (-106, -102), (40, -72), (29, -21), (-196, -20), (-334, -2), (-560, 60)]),
              Polygon([(29, -21), (40, -80), (290, -80), (290, -40), (120, -30)])])
park = drawn([Polygon([(-560, -99), (-345, -99), (-345, -230), (-560, -230)])])
church = drawn([Polygon([(36, 100), (36, 210), (185, 212), (200, 100), (70, 86)])])
mown = drawn([Polygon(p).buffer(0) for p in MOWN])
town = drawn([arroyo.TOWN])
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
    creek = float(from_creek[rr, cc])
    draw = (math.sin(cx * 12.9898 + cy * 78.233) * 43758.5453) % 1
    if k in by_trunk:
        name = by_trunk[k][0]
    elif k >= len(parent):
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
    trees[int(k)] = dict(x=cx, y=cy, H=H, R=R, name=name, away=float(from_route[rr, cc]), seen=False)
for name, p in seen:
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

# ---- Clumps of leaves, where the lidar struck them

clumps = []
for near_edge, far_edge, size in ((0, 40, 0.8), (40, 95, 1.35), (95, 230, 2.7)):
    zone = index[(from_route[row[index], col[index]] >= near_edge) & (from_route[row[index], col[index]] < far_edge)]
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
    clumps.append(np.c_[px, py, ph + ground[r, c], normal, np.exp(-0.28 * np.maximum(0, above[shown] - size)), np.full(len(px), size), belongs, ph])
# A cypress is too thin for the lidar to have struck much of it, so its leaves go round it by hand
spires = np.array([k for k, t in trees.items() if t["name"] == "cypress"])
clumps = [c[~np.isin(c[:, 8], spires)] for c in clumps]
for k in spires:
    a, b, wide, high = arroyo.CYPRESSES[k - len(parent)]
    t, base = trees[k], float(height_at(a, b))
    t.update(x=a, y=b, H=high or t["H"])
    for up_it in np.arange(0.5, t["H"], 0.42):
        # Widest a third of the way up, and drawn out to a point
        share = up_it / t["H"]
        out = wide * 0.8 * min(1, 0.55 + 1.4 * share) * (1 - share**2.2) + 0.08
        for turn in rng.random() * 6.283 + np.arange(5) * 1.257:
            way_out = np.array([math.cos(turn), math.sin(turn)])
            clumps.append(np.array([[*(np.array([a, b]) + way_out * out * 0.62), base + up_it + rng.normal(0, 0.12), *(way_out * 0.93), 0.35, 0.92, 0.8, k, up_it]]))

# Where a tree can come out of the ground, with some of it all round
unpaved = ~drawn([paved.buffer(0.5)]) & ~solid
FLAT_ON = ("hedge", "weeds", "fanPalm")
astray = [spot[:3] for spot in arroyo.PLANTED + [spot for _, trunks in arroyo.BY_TRUNK for spot in trunks] if contains_xy(paved, *spot[1:3])]
assert not astray, f"these were put on a street or a walk by hand, and have no hole in it: {astray}"


def rooted(tree, reach):
    """Whether there is a place for the trunk of a tree. One that is over a street or a walk goes to the nearest ground beside it.

    The laser has the crown, and its middle is only a guess at where the trunk is: a tree that leans out
    from a yard has its middle over the asphalt. No tree grows out of that. Those that did stand in a street
    are on the islands in arroyo.py."""
    if tree["name"] in FLAT_ON or tree["H"] < 2.8 or not contains_xy(paved, tree["x"], tree["y"]):
        return True
    (r, c), out = cells(tree["x"], tree["y"]), int(reach / CELL) + 1
    r0, c0 = max(0, r - out), max(0, c - out)
    rr, cc = np.nonzero(unpaved[r0 : r + out + 1, c0 : c + out + 1])
    a, b = WEST + (cc + c0 + 0.5) * CELL, NORTH - (rr + r0 + 0.5) * CELL
    away = np.hypot(a - tree["x"], b - tree["y"])
    if not len(away) or away.min() > reach:
        return False
    tree["x"], tree["y"] = float(a[away.argmin()]), float(b[away.argmin()])
    return True


def plant_one(name, a, b, high, wide):
    """A tree or a bush that the lidar did not strike: its number, and how high the ground is under it."""
    k = max(trees) + 1
    trees[k] = dict(x=a, y=b, H=high, R=wide, name=name, away=float(LineString(route).distance(Point(a, b))), seen=True, planted=True)
    return k, float(height_at(a, b))


def bush(a, b, wide, high, *name):
    """Leaves all through a bush that nobody clips."""
    k, base = plant_one(name[0] if name else "hedge", a, b, high, wide / 2)
    rows = max(3, round(high / 0.42))
    for up_it in (np.arange(rows) + 0.5) / rows:
        share = math.sqrt(1 - ((up_it - 0.45) / 0.6) ** 2)
        around = max(3, round(5.5 * wide * share))
        for turn in rng.random() * 6.283 + np.arange(around) * 6.283 / around:
            way_out = np.array([math.cos(turn), math.sin(turn)]) * share * 0.8
            clumps.append(np.array([[*(np.array([a, b]) + way_out * wide * 0.36), base + up_it * high, *way_out, 0.3 + up_it * 0.5, 0.92, 0.62, k, up_it * high]]))


def clipped(a, b, wide, high, foot):
    """One that is clipped close has leaves only on the outside, and may stand on a bare stem."""
    k, base = plant_one("hedge", a, b, high, wide / 2)
    ball = high - foot
    many = round(10 * wide * (wide + ball))
    for i in range(many):
        # Evenly all over the ball
        rise, turn = 1 - 2 * (i + 0.5) / many, i * 2.39996
        out = math.sqrt(1 - rise * rise)
        way_out = np.array([math.cos(turn) * out, math.sin(turn) * out])
        h = foot + ball / 2 * (1 + rise * 0.9)
        clumps.append(np.array([[*(np.array([a, b]) + way_out * (wide / 2 - 0.16)), base + h, *way_out, rise, 0.6 + 0.35 * h / high, 0.5, k, h]]))


# Nor did it tell the bushes in the yards from the ground they stand on
CLIPPED = west_side.CLIPPED + peppertree.CLIPPED
for one in cedar_grove.SHRUBS + flat_top.SHRUBS + west_side.SHRUBS + peppertree.SHRUBS:
    bush(*one)
for one in CLIPPED:
    clipped(*one)
# A hedge has leaves on its two sides, its ends and its flat top, and is dark within
HEDGES = flat_top.HEDGES + west_side.HEDGES + peppertree.HEDGES
for line, wide, high in HEDGES:
    line = LineString(line)
    k, _ = plant_one("hedge", *line.interpolate(0.5, normalized=True).coords[0], high, wide / 2)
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
            at = middle + side * out + along * rng.normal(0, 0.07)
            facing = side * lean + (along * (0.9 if s > line.length / 2 else -0.9) if is_end else 0)
            clumps.append(np.array([[*at, float(height_at(*at)) + h + rng.normal(0, 0.025), *facing, rise, 0.55 + 0.4 * h / high, 0.56, k, h]]))
clumps = np.concatenate(clumps)



def grown_to(leaves, foot, low, high, wide, rng):
    """The leaves of a tree as they were when it was smaller, or larger, than the lidar has it: from how high to how high, and how far out.

    They are as close together as they were, so there are fewer of them, or more."""
    up = leaves[:, 9]
    had = np.percentile(up, 1), np.percentile(up, 99), np.percentile(np.hypot(*(leaves[:, :2] - foot).T), 95)
    low, high, wide = (was if now is None else now for was, now in zip(had, (low, high, wide)))
    taller, wider = (high - low) / (had[1] - had[0]), wide / had[2]
    many = np.arange(round(len(leaves) * taller * wider))
    leaves = leaves[rng.permutation(len(leaves))[many % len(leaves)]]
    leaves[:, :2] = foot + (leaves[:, :2] - foot) * wider
    rise = low + (leaves[:, 9] - had[0]) * taller - leaves[:, 9]
    # Those that are there twice are beside themselves
    aside = rng.normal(0, 0.45, (len(leaves), 3)) * leaves[:, 7:8] * (many >= len(up))[:, None]
    leaves[:, :3] += aside + np.c_[np.zeros((len(leaves), 2)), rise]
    leaves[:, 9] += aside[:, 2] + rise
    return leaves


for k, tree in trees.items():
    was_seen = portraits.crown((tree["x"], tree["y"]), float(height_at(tree["x"], tree["y"])))
    is_its = clumps[:, 8] == k
    if was_seen and tree["H"] > 4 and is_its.any():
        its = grown_to(clumps[is_its], np.array([tree["x"], tree["y"]]), *was_seen, own_numbers(tree["x"], tree["y"], tree["H"]))
        print(tree["name"], "of", round(tree["H"], 1), "m was", np.round(its[:, 9].max(), 1), "m high, with", is_its.sum(), "clumps, now", len(its))
        tree.update(as_seen=True, H=float(its[:, 9].max()) + 0.3, R=float(np.percentile(np.hypot(*(its[:, :2] - [tree["x"], tree["y"]]).T), 90)))
        clumps = np.vstack([clumps[~is_its], its])
# What was cut down looked like whichever tree of its kind is most like it now
struck_trees, many = [k for k, t in trees.items() if not t.get("planted")], np.bincount(clumps[:, 8].astype(int), minlength=max(trees) + 1)
# and one bush has the shape of another, whatever they are
BUSHES = ("willow", "muleFat", "coyoteBrush", "elder")
then = june_1993.Photograph(WEST, NORTH, (ROWS, COLS))
in_thicket = [(name, *bush) for name, bushes in arroyo_mocho.THICKET.items() for bush in bushes if then.crown(*bush[:2], bush[3])[0] > 0.75]
struck, as_struck = clumps, {k: dict(trees[k]) for k in struck_trees}


def after_its_kind(name, a, b, high, wide, rng=None):
    """Plants one, with the leaves of whichever is most like it."""
    rng = rng or own_numbers(a, b, high)
    k, base = plant_one(name, a, b, high, wide)
    if high < 7 and name not in (*BUSHES, "liveOak", "valleyOak"):
        # A young tree is a ball of leaves, a little ragged, on a bare stem
        many_ = round(6.5 * wide * high * 0.62)
        rise, turn = 1 - 2 * (np.arange(many_) + 0.5) / many_, np.arange(many_) * 2.39996 + rng.random() * 6.283
        way_out = np.stack([np.cos(turn) * np.sqrt(1 - rise**2), np.sin(turn) * np.sqrt(1 - rise**2), rise], 1)
        deep = 0.62 + 0.4 * rng.random((many_, 1)) ** 0.6
        p = np.array([a, b, base + 0.64 * high]) + way_out * deep * [wide - 0.3, wide - 0.3, 0.34 * high]
        column = np.ones(many_)
        return np.c_[p, way_out * 0.92, 0.65 + 0.3 * rise, column * 0.8, column * k, p[:, 2] - base]
    alike = lambda t: abs(math.log(t["H"] / high)) + 0.6 * abs(math.log(t["R"] / t["H"] * high / wide)) + 0.004 * abs(t["away"] - trees[k]["away"])
    kin = BUSHES if name in BUSHES else (name,)
    model = min((j for j in struck_trees if as_struck[j]["name"] in kin and many[j] > min(9 * high * wide, max(many[i] for i in struck_trees if as_struck[i]["name"] in kin) - 1)), key=lambda j: alike(as_struck[j]))
    leaves, tree = struck[struck[:, 8] == model].copy(), as_struck[model]
    heart, turn = np.median(leaves[:, :2], 0), rng.random() * 6.283
    turned = np.array([[math.cos(turn), -math.sin(turn)], [math.sin(turn), math.cos(turn)]])
    out = (leaves[:, :2] - heart) @ turned.T
    leaves[:, :2] = np.array([a, b]) + out * wide / np.percentile(np.hypot(*out.T), 90)
    leaves[:, 2] = base + (leaves[:, 2] - height_at(tree["x"], tree["y"])) * high / tree["H"]
    leaves[:, 3:5] = leaves[:, 3:5] @ turned.T
    leaves[:, 8], leaves[:, 9] = k, leaves[:, 9] * high / tree["H"]
    if trees[k]["away"] > 20 and leaves[0, 7] < 1:
        # Fewer and larger ones, where nobody comes close
        leaves = leaves[rng.random(len(leaves)) < 0.5]
        leaves[:, 7] *= 1.35
    return leaves


planted = [clumps] + [after_its_kind(*one, None if portraits.portrait(one[1:3], 0) else rng) for one in arroyo.PLANTED + in_thicket]
print(len(planted) - 1, "after others of their kind,", sum(len(p) for p in planted[1:]), "clumps")


def tuft(k, base, at, wide, size, tall=0.75):
    """Leaves all round the end of a branch."""
    count = max(5, round(5.5 * (wide / size) ** 2))
    rise = 1 - 2 * (np.arange(count) + 0.5) / count
    turn = np.arange(count) * 2.39996 + rng.random() * 6.283
    way_out = np.stack([np.cos(turn) * np.sqrt(1 - rise**2), np.sin(turn) * np.sqrt(1 - rise**2), rise], 1)
    p = at + way_out * [1, 1, tall] * wide * (0.62 + 0.3 * rng.random((count, 1)))
    column = np.ones(count)
    return np.c_[p, way_out * 0.92, 0.62 + 0.3 * rise, column * size, column * k, p[:, 2] - base]


# A eucalyptus is a bare trunk that parts in two or three on the way up, with its leaves in tufts at the
# ends of thin boughs and the sky between them
grove = contains_xy(june_1993.GROVE, then.x, then.y)
gums = arroyo_mocho.GUMS + [(a, b, rng.uniform(24, 29), wide) for a, b, wide, _ in then.others(grove, [(a, b, wide) for a, b, _, wide in arroyo_mocho.GUMS], 2.0, 4.4)]
for a, b, high, wide in gums:
    k, base = plant_one("eucalyptus", a, b, high, wide)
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
    trees[k]["gum"] = (foot, crotch, stems, boughs)
    planted += [tuft(k, base, end, rng.uniform(1.2, 2.0), 1.35) for _, end in boughs]

# The fans of a fan palm are drawn as the fronds of the others are, so only its trunk is grown here
fan_palms = [palm for palm in [arroyo_mocho.FAN_PALM] if then.crown(*palm[:2], palm[3])[0]]
for palm in fan_palms:
    plant_one("fanPalm", *palm)

# Dead weeds, in drifts
for patch in arroyo_mocho.WEEDS:
    west, south, east, north = patch.bounds
    k, _ = plant_one("weeds", *patch.centroid.coords[0], 1.5, 0)
    a, b = np.meshgrid(np.arange(west, east, 0.95), np.arange(south, north, 0.95))
    a, b = (v.ravel() + rng.uniform(-0.45, 0.45, v.size) for v in (a, b))
    drift = 0.5 + 0.27 * np.sin(a * 0.41 + 1.7 * np.sin(b * 0.23)) + 0.27 * np.sin(b * 0.52 + 1.3 * np.sin(a * 0.19))
    r, c = cells(a, b)
    grows = contains_xy(patch, a, b) & (drift > 0.4) & (canopy[r, c] < 3) & (from_creek[r, c] > 4)
    a, b, drift = a[grows], b[grows], drift[grows]
    size = 0.62 + 0.4 * drift + rng.uniform(-0.12, 0.12, len(a))
    column = np.ones(len(a))
    planted.append(np.c_[a, b, height_at(a, b) + 0.42 * size, column * 0, column * 0, column, 0.8 * column, size, k * column, 0.42 * size])
# and the bushes on the islands, which come last for all the others to keep their numbers
clumps = []
for one in peppertree.ON_ISLAND:
    bush(*one)
for one in peppertree.CLIPPED_ON_ISLAND:
    clipped(*one)
planted += clumps
shading |= drawn([Point(a, b).buffer(0.8 * wide) for a, b, _, wide in gums + [bush for _, *bush in in_thicket if bush[2] > 3]])
clumps = np.concatenate(planted)
clumps = clumps[np.isin(clumps[:, 8], list(trees))]
# Whoever looks after the path keeps it clear for people to walk under
way = np.concatenate([np.linspace(a, b, 5)[:-1] for a, b in zip(route[:-1], route[1:])])
way_tree = cKDTree(way)
# How high the path is, which between the ends of the footbridge is not the ground
landings = [float(height_at(*p)) for p in FOOTBRIDGE]
arch = lambda t: landings[0] + (landings[1] - landings[0]) * t + CAMBER * 4 * t * (1 - t)
across = (FOOTBRIDGE[0][1] - way[:, 1]) / (FOOTBRIDGE[0][1] - FOOTBRIDGE[1][1])
on_bridge = (across > 0) & (across < 1) & (np.abs(way[:, 0] - 31) < 7)
way_high = np.where(on_bridge, arch(across), height_at(way[:, 0], way[:, 1]))


# The room that whoever goes by has: so far to each side of the middle of the path, and so high over it
ROOM, HEADROOM = 2.1, 3.1


def cleared(clumps):
    """Without what would be in the way of whoever goes by."""
    off, k = way_tree.query(clumps[:, :2])
    clumps = clumps[(off > ROOM) | (clumps[:, 2] > way_high[k] + HEADROOM) | (clumps[:, 2] < way_high[k] - 0.8)]
    # Cars too, on the road
    r, c = cells(clumps[:, 0], clumps[:, 1])
    by_hand = [k for k, t in trees.items() if t.get("planted")]
    clumps = clumps[~curb[r, c] | (clumps[:, 9] > 3.4) | np.isin(clumps[:, 8], by_hand)]
    # What the laser struck of the garden wall is no bush, and those right behind it would come through it
    for line, high in arroyo_mocho.WALL:
        clumps = clumps[~(contains_xy(LineString(line).buffer(1.1), clumps[:, 0], clumps[:, 1]) & (clumps[:, 9] < high + 0.3))]
    return clumps


clumps = cleared(clumps)
print(len(clumps), "clumps of leaves")

# ---- The wood that holds them up

limbs = []


def beside(p, reach):
    """Moves a point off the path, to one side, if it is on it."""
    away, k = way_tree.query(p[:2])
    if away >= reach:
        return p
    out = np.array(p, float)
    out[:2] = way[k] + (out[:2] - way[k]) / max(away, 0.05) * reach
    return out


def over(p):
    """Lifts a branch that crosses the path over the heads of the people on it.

    That is where no leaves are left, so none of the wood that goes to leaves is lifted off them. Toward
    the edge it is lifted less, and what is under the boards of the footbridge stays there."""
    away, k = way_tree.query(p[:2])
    if away < ROOM and p[2] > way_high[k] - 0.3:
        p[2] = max(p[2], way_high[k] + HEADROOM * min(1, (ROOM - away) / 0.6))
    return p


def unit(v):
    return np.asarray(v, float) / max(np.linalg.norm(v), 1e-6)


def bow(a, middle, b, wide, tree, pieces=5):
    """A branch that bends: from its foot, through the middle, to its end, and tapering all the way."""
    straight, gap = (a + b) / 2, np.linalg.norm(b - a)
    aside = middle - straight
    # No bough bends back on itself
    pull = straight + 2 * aside * min(1, 0.22 * gap / max(np.linalg.norm(aside), 1e-6))
    t = np.linspace(0, 1, pieces + 1)[:, None]
    line = (1 - t) ** 2 * a + 2 * t * (1 - t) * pull + t * t * b
    # One that crosses the path rises to it slowly, and as slowly comes down past it
    rise = np.array([over(p.copy())[2] - p[2] for p in line])
    if rise.max() > 0:
        line[1:, 2] += growth.rising(line, rise, 0.45)[1:]
    girth = np.interp(t[:, 0], np.linspace(0, 1, len(wide)), wide)
    for i in range(pieces):
        limbs.append((line[i], line[i + 1], girth[i], girth[i + 1], tree))
    return line


# How the boughs of whatever has a single trunk leave it. For each meter out, how much lower down the
# trunk than its end a bough begins, how far it arches over the straight way, how thick a trunk is for
# its height, how much of the trunk is bare, and how many boughs there are to a meter of it
SPIRES = dict(cedar=(-0.06, 0.13, 0.021, 0.12, 1.5), redwood=(-0.1, 0.06, 0.021, 0.15, 1.6), cypress=(0, 0, 0.016, 0, 0),
              # and its boughs climb out of the trunk
              pine=(0.28, -0.05, 0.019, 0.24, 1.7))


def grow_spire(tree, crown, foot):
    """A trunk that goes all the way up, and boughs that come off it on every side."""
    H, (lift, arch, stout, bare, many) = tree["H"], SPIRES[tree["name"]]
    # It wanders a little on the way up, unless it is known how, and spreads where it goes into the ground
    known = tree.get("known")
    steps = np.unique(np.r_[0, 0.35, 0.9, np.arange(2.2, H * 0.97, 1.6 if known else 2.4), H * 0.97])
    sway = nd.gaussian_filter1d(rng.normal(0, 0.012 * H, (len(steps), 2)), 1.6, axis=0) * np.minimum(1, steps / 4)[:, None] * (0 if known else 1)
    if "lean" in tree:
        sway += axis_of(tree, steps)
    stem = foot + np.c_[sway, steps]
    girth = stout * H * (1 - steps / H) ** 0.85 + 0.012 + 0.45 * stout * H * np.exp(-steps / 0.45)
    if known and known["radius"] is not None:
        # As thick as it was seen to be, and above that it thins to nothing at the top
        end = known["trunk"][-1, 2]
        girth = np.where(steps <= end, np.interp(steps, known["trunk"][:, 2], known["radius"]), known["radius"][-1] * ((H - steps) / (H - end)).clip(0, 1) ** 0.85)
        girth = np.maximum(girth, 0.012 + 0.004 * (H - steps))
    limbs.append((foot - [0, 0, 0.4], stem[0], girth[0] * 1.15, girth[0], tree))
    for i in range(len(steps) - 1):
        limbs.append((stem[i], stem[i + 1], girth[i], girth[i + 1], tree))
    if tree["away"] > 100 or not many or len(crown) < 6:
        return
    on_stem = lambda h: np.array([np.interp(h, steps, stem[:, k]) for k in range(3)])
    out = np.hypot(*(crown[:, :2] - np.array([np.interp(crown[:, 2] - foot[2], steps, stem[:, k]) for k in (0, 1)]).T).T)
    # What is far outside the rest was struck on some other tree
    left = out < 1.25 * np.percentile(out, 88)
    low = max(bare * H, np.percentile(crown[:, 2], 3) - foot[2])
    began = []
    for _ in range(int(many * H)):
        if left.sum() < 4:
            break
        # Toward whichever of the leaves that are not on a bough yet is about the furthest out
        k = rng.choice(np.flatnonzero(left)[np.argsort(-out[left])[: max(1, left.sum() // 7)]])
        end, reach = crown[k], max(out[k], 0.4)
        h = end[2] - foot[2] - lift * reach + rng.normal(0, 0.25)
        # No two of them leave from one place: those that would start too low are strung out over the first of the crown
        if h < low:
            h = low + 0.16 * H * rng.random()
        h = min(h, H * 0.94)
        for _ in range(8):
            if all(abs(h - other) > 0.22 for other in began):
                break
            h = min(h + 0.23, H * 0.95)
        began.append(h)
        a = on_stem(h)
        gap = np.linalg.norm(end - a)
        if a[2] - end[2] > (0.4 if gap > 2 else 0.6) * gap:
            # It would hang straight down
            left &= np.linalg.norm(crown - end, axis=1) > 0.8
            continue
        # Over the path it starts from higher up the trunk too
        need = max(over(p.copy())[2] - p[2] for p in a + (end - a) * np.linspace(0, 1, 6)[:, None])
        a = on_stem(min(h + 0.8 * need, H * 0.95))
        middle = (a + end) / 2 + [0, 0, arch * gap] + rng.normal(0, 0.07 * gap, 3) * [1, 1, 0.5]
        thick = min(0.02 + 0.0125 * gap, 0.5 * float(np.interp(h, steps, girth)))
        line = bow(a, middle, np.array(end), (thick, thick * 0.62, 0.012), tree)
        # and whatever is close by is on side shoots of it
        away_, at = cKDTree(line).query(crown)
        mine = left & (away_ < (1.0 + 0.12 * gap))
        shoots = np.flatnonzero(mine & (away_ > 0.35))
        for j in rng.permutation(shoots)[: int(2 + 1.4 * gap)]:
            # They leave it one after another, each some way back from what it reaches for
            t = np.clip(at[j] / (len(line) - 1) - 0.4 * rng.random() - 0.08, 0.15, 0.92) * (len(line) - 1)
            start = line[int(t)] + (line[int(t) + 1] - line[int(t)]) * (t % 1)
            gap_ = np.linalg.norm(crown[j] - start)
            # None of them hang straight down
            if gap_ > 2.4 or start[2] - crown[j, 2] > 0.6 * gap_:
                continue
            bow(start, (start + crown[j]) / 2 + [0, 0, 0.10 * gap_] + rng.normal(0, 0.06 * gap_, 3), crown[j], (min(thick * 0.4, 0.034), 0.007), tree, 3)
        left &= ~mine


def grow_gum(tree):
    """The trunk of a eucalyptus, what it parts into, and the boughs out to the tufts."""
    foot, crotch, stems, boughs = tree["gum"]
    stout = 0.013 * tree["H"]
    limbs.append((foot - [0, 0, 0.4], foot + [0, 0, 0.9], stout * 1.5, stout * 1.08, tree))
    bow(foot + [0, 0, 0.9], (foot + crotch) / 2, crotch, (stout * 1.08, stout * 0.86), tree, 4)
    for stem in stems:
        girth = np.linspace(stout * 0.86 / math.sqrt(len(stems)) ** 0.7, 0.03, len(stem))
        for i in range(len(stem) - 1):
            limbs.append((stem[i], stem[i + 1], girth[i], girth[i + 1], tree))
    for start, end in boughs:
        if start is not None:
            gap = np.linalg.norm(end - start)
            bow(start, (start + end) / 2 - [0, 0, 0.12 * gap], end, (0.03 + 0.012 * gap, 0.015), tree, 3)


def grow(tree, crown):
    """Runs branches from the foot of a tree to the middle of each part of its crown."""
    tree["x"], tree["y"] = beside(np.array([tree["x"], tree["y"]]), 2.7)
    if not tree.get("set"):
        rooted(tree, tree["R"] + 1)
    foot = foot_of(tree)
    name, H, tree["foot"], known = tree["name"], tree["H"], foot, tree.get("known")
    if name in SPIRES:
        grow_spire(tree, crown, foot)
        return
    if name == "fanPalm":
        steps = np.r_[-0.3, 0.2, 0.6, np.linspace(1.5, H - tree["R"] + 0.25, 7)]
        stem = foot + np.c_[0.05 * np.sin(steps * 0.3), 0.04 * np.sin(steps * 0.21), steps]
        # Thick where it goes into the ground, and again where the feet of old leaves are still on it
        girth = 0.165 + 0.15 * np.exp(-steps.clip(0) / 0.6) + 0.06 * (steps > H - tree["R"] - 1.2)
        for i in range(len(steps) - 1):
            limbs.append((stem[i], stem[i + 1], girth[i], girth[i + 1], tree))
        return
    if "gum" in tree:
        grow_gum(tree)
        return
    # The further from the walk, the longer the steps and the fewer the twigs
    stride, finest = (1, 0.019) if tree["away"] < 45 else (1.7, 0.042) if tree["away"] < 80 else (2.6, 0.085)
    step = max(min(0.45, 0.15 * H), 0.045 * H + 0.08) * stride
    # The stems of a bush are no thicker than the twigs of a tree
    finest = min(finest, 0.0045 * H) if tree["away"] < 45 else finest
    if not known and name in growth.WANDERS and H > 7:
        known = growth.wandering(name, H, np.median(crown[:, :2], 0) - foot[:2], rng)
    if known:
        tree["traced"] = growth.traced(foot, known)
    limbs.extend((*length, tree) for length in growth.colonize(foot, crown, name, H, step, finest, rng, over, known))


def hold(tree, crown, mine):
    """Runs a bough to whatever leaves are far from all the wood of their tree, and says which are too few to be worth one."""
    kept = np.ones(len(crown), bool)
    t = np.linspace(0, 1, 6)[:, None]
    wood = np.vstack([a + (b - a) * t for a, b, *_ in mine])
    runs = np.vstack([np.repeat(unit(b - a)[None], len(t), 0) for a, b, *_ in mine])
    for _ in range(40):
        gap, at = cKDTree(wood).query(crown)
        # Leaves hold on to one another over a step or so. See twigs.ts.
        held = gap < 1.7
        groups = growth.groups(crown, 1.5)
        loose = np.flatnonzero(kept & ~np.isin(groups, np.unique(groups[held])))
        far = loose if len(loose) else np.flatnonzero(kept & (gap > 2.9))
        if not len(far):
            break
        near_by = np.flatnonzero(kept & (np.linalg.norm(crown - crown[far[gap[far].argmax()]], axis=1) < 2.2))
        k = near_by[np.argmin(np.linalg.norm(crown[near_by] - crown[near_by].mean(0), axis=1))]
        if len(near_by) < 5 or gap[k] > 7:
            kept[near_by if len(near_by) < 5 else far[groups[far] == groups[k]] if len(loose) else near_by] = False
            continue
        # From where it goes on much as the wood there does, and does not turn back
        b = over(growth.drawn_in(crown[k], tree["foot"], tree["name"], tree["H"]))
        there = b - wood
        far = np.linalg.norm(there, axis=1)
        a = wood[np.argmin(far * (1.7 - (there * runs).sum(1) / np.maximum(far, 1e-6)) + 0.5 * (there[:, 2] < -0.6 * far) * far)]
        reach = np.linalg.norm(b - a)
        thick = 0.012 + 0.009 * reach
        line = bow(a, (a + b) / 2 + [0, 0, 0.10 * reach] + rng.normal(0, 0.05 * reach, 3), b, (thick, thick * 0.6, 0.008), tree, 4)
        ways = np.array([unit(v) for v in np.diff(line, axis=0)])
        wood = np.vstack([wood, line, (line[1:] + line[:-1]) / 2])
        runs = np.vstack([runs, ways[:1], ways, ways])
    return kept


# What stands under a tree, or against it, was taken for some of it. It is a bush or a tree of its own.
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
        if wild[rr, cc] or park[rr, cc]:
            name = "willow" if from_creek[rr, cc] < 9 else "elder" if H > 2.6 else "coyoteBrush"
        else:
            name = "garden" if H > 2.8 else "hedge"
        R = float(np.percentile(np.hypot(*(clumps[its, :2] - [cx, cy]).T), 90)) + 0.4
        trees[newest] = dict(x=float(cx), y=float(cy), H=H, R=R, name=name, away=float(from_route[rr, cc]), seen=False)
        clumps[its, 8] = newest
        parted.append(newest)
        newest += 1
clumps = clumps[clumps[:, 8] > 0]
# and a thin slice of a crown is some of the one next to it
slices, many = 0, np.bincount(clumps[:, 8].astype(int), minlength=newest)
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
clumps = clumps[~np.isin(clumps[:, 8], few)]
print(len(parted), "plants stood under others, and", slices, "were slices")
# Of those that nobody has seen the foot of, some would come up through a street
standing, moved, nowhere = set(np.unique(clumps[:, 8]).astype(int)), 0, []
for k in sorted(standing):
    tree = trees[k]
    if tree.get("planted") or tree.get("set"):
        continue
    was = tree["x"], tree["y"]
    if not rooted(tree, tree["R"] + 1):
        nowhere.append(k)
    moved += was != (tree["x"], tree["y"])
clumps = clumps[~np.isin(clumps[:, 8], nowhere)]
print(moved, "trunks were over a street or a walk and went to the ground beside it, and", len(nowhere), "had none near")

# ---- Back to June of 1993, along the creek


def under(clumps):
    """The ground that has leaves over it, higher than a person."""
    leaves = np.zeros((ROWS, COLS), bool)
    leaves[cells(*clumps[clumps[:, 9] > 2, :2].T)] = True
    return nd.binary_dilation(leaves, iterations=2)


was_under = under(clumps)
gone, smaller, drop, anew = 0, 0, np.zeros(len(clumps), bool), []
for k, tree in trees.items():
    here = np.array([tree["x"], tree["y"]])
    if tree.get("planted") or tree.get("as_seen") or tree["name"] in ("cypress", "sheoak", *growth.SPIRES) or not june_1993.REACH.contains(Point(here)):
        continue
    its = np.flatnonzero(clumps[:, 8] == k)
    size, there = then.crown(*here, tree["R"])
    if from_creek[cells(*here)] < 4:
        # Brush, at least. What is dark at the edge of the water may be the water.
        size, there = max(size, min(1, 2.6 / tree["H"])), here
    elif tree.get("set"):
        size, there = max(size, 0.6), here
    high, wide = tree["H"] * size, tree["R"] * size
    natural, by_water = (wild | park)[cells(*here)], from_creek[cells(*here)] < 12
    if high < 1.2:
        drop[its] = True
        gone += 1
    elif natural and high < 7 and (size < 0.7 or len(its) * size**1.6 < 9 * high * wide):
        # Some few leaves of a large tree do not make a small one, so it is like another that is as small
        name = tree["name"] if tree["name"] in (*BUSHES, "liveOak", "valleyOak") else "willow" if by_water else "valleyOak"
        anew.append((name, *there, high, max(wide, 0.4 * high)))
        drop[its] = True
        smaller += 1
    elif size < 0.93:
        # The same tree, only smaller. Its leaves are no smaller, so there are fewer.
        clumps[its, :2] = there + (clumps[its, :2] - here) * size
        clumps[its, 9] *= size
        clumps[its, 2] = height_at(*clumps[its, :2].T) + clumps[its, 9]
        drop[its] = own_numbers(*here, tree["H"]).random(len(its)) > size**1.6
        tree.update(x=float(there[0]), y=float(there[1]), H=high, R=wide)
        smaller += 1
# Of what is as large as it was, some was hardly struck at all, and would be a few leaves on poles
struck_now = np.bincount(clumps[~drop, 8].astype(int), minlength=max(trees) + 1)
for k in np.flatnonzero(struck_now):
    tree = trees[k]
    r, c = cells(tree["x"], tree["y"])
    if tree.get("planted") or tree["away"] > 45 or not (wild | park)[r, c] or not 1.2 < tree["H"] < 5 or struck_now[k] > 5 * tree["H"] * tree["R"] and struck_now[k] > 12:
        continue
    drop[clumps[:, 8] == k] = True
    if struck_now[k] > 4:
        anew.append((tree["name"] if tree["name"] in (*BUSHES, "liveOak", "valleyOak") else "willow", tree["x"], tree["y"], tree["H"], max(tree["R"], 0.4 * tree["H"])))
clumps = np.concatenate([clumps[~drop], *(after_its_kind(*one) for one in anew)])
# and what stood there then and does not now: young trees, and brush
room = (wild | park) & unpaved & (from_route < 70) & (from_route > 1.4) & (from_creek > 3) & (roof == 0) & ~grove & contains_xy(june_1993.REACH, then.x, then.y)
standing = np.unique(clumps[:, 8]).astype(int)
young, saplings = [], 0
for a, b, wide, is_tree in then.others(room, [(trees[k]["x"], trees[k]["y"], trees[k]["R"]) for k in standing], 1.1, 3.4):
    r, c = cells(a, b)
    draw = (math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1
    if from_route[r, c] < 1 + 0.5 * wide:
        continue
    if is_tree:
        # The smaller, the taller for its width
        name, high = "willow" if from_creek[r, c] < 12 else "liveOak" if draw < 0.6 else "valleyOak", 1.7 * wide + 1.2
    else:
        name, high = "muleFat" if from_creek[r, c] < 14 else "coyoteBrush" if draw < 0.7 else "elder", 1.35 * min(wide, 2)
    young.append(after_its_kind(name, a, b, high, wide))
    saplings += is_tree
clumps = cleared(np.concatenate([clumps, *young]))
# A tree does not reach over the path for a few leaves that hang low on the other side: that is a bare bough
feet = np.array([[trees[int(k)]["x"], trees[int(k)]["y"]] for k in clumps[:, 8]])
over_there = intersects(linestrings(np.stack([feet, clumps[:, :2]], 1)), LineString(route))
clumps = clumps[~(over_there & (clumps[:, 9] < 3.6))]


def stands(clumps):
    """The same leaves, with none on a plant that is further from its foot than a plant of its kind goes.

    The crowns are as the laser found them, and where two touch, some of one was taken for the other: a
    strip of low leaves far out to one side, which a bough would have to go a long way for. Of a tree,
    such leaves stand on their own if they come down near the ground, and are left out if they hang in the
    air. A thicket is as many bushes as it takes, each on its own stems. A hedge stays as it was clipped."""
    clumps = clumps[np.argsort(clumps[:, 8], kind="stable")]
    keep, apart, dropped = np.ones(len(clumps), bool), 0, 0
    turn = [(int(k), np.arange(a, a + n)) for k, a, n in zip(*np.unique(clumps[:, 8], return_index=True, return_counts=True))]
    while turn:
        k, its = turn.pop()
        tree = trees[k]
        if tree["name"] in ("fanPalm", "cypress", "weeds", "hedge") or "gum" in tree:
            continue
        foot = beside(np.array([tree["x"], tree["y"]]), 2.7)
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
            name = tree["name"] if many or tree["name"] == "cedar" and top > 6 else ("willow" if from_creek[r, c] < 9 else "elder" if top > 2.6 else "coyoteBrush") if wild[r, c] or park[r, c] else "garden" if top > 2.8 else "hedge"
            # It comes up where its leaves are thickest
            wide = float(growth.outmost(name, top, top))
            near = cKDTree(clumps[group, :2])
            thickest = group[np.argmax(near.query_ball_point(clumps[group, :2], 0.8 * wide, return_length=True))]
            heart = clumps[group[near.query_ball_point(clumps[thickest, :2], 0.8 * wide)]]
            new = max(trees) + 1
            trees[new] = dict(tree, x=float(heart[:, 0].mean()), y=float(heart[:, 1].mean()), H=float(np.percentile(heart[:, 9], 96)) + 0.3, R=min(tree["R"], wide), name=name)
            trees[new].pop("set", None)
            if not rooted(trees[new], wide):
                del trees[new]
                keep[group] = False
                dropped += len(group)
                continue
            clumps[group, 8] = new
            turn.append((new, group))
            apart += 1
    print(apart, "plants stand apart from what they were taken for, and", dropped, "clumps hung too far out")
    return clumps[keep]


clumps = stands(clumps)


def foot_of(tree):
    return np.array([tree["x"], tree["y"], float(height_at(tree["x"], tree["y"]))])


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


# Some trees are known one by one, from a photograph. See portraits.py
known_trees = {}
for k, tree in trees.items():
    is_its = clumps[:, 8] == k
    if not is_its.any() or tree["name"] == "cypress":
        continue
    tree["foot"] = foot_of(tree)
    # and not whatever bush is at the foot of it
    tree["known"] = portraits.portrait((tree["x"], tree["y"]), tree["foot"][2], clumps[is_its, :3] - tree["foot"]) if tree["H"] > 4 else None
    if tree["known"]:
        known_trees[k] = tree
    if tree["name"] in growth.SPIRES:
        tree["lean"] = leaning(tree, clumps[is_its, :3])
lost = [one["at"] for one in portraits.PORTRAITS if all(math.dist(one["at"], (t["x"], t["y"])) > 0.8 for t in trees.values() if t["H"] > 4 and "foot" in t)]
assert not lost, f"these are in portraits.py, and no tree with leaves stands there: {lost}, but {[(t['name'], round(t['x'], 1), round(t['y'], 1), t['H']) for t in trees.values() if min(math.dist(spot, (t['x'], t['y'])) for spot in lost) < 6]}"


def tipped(leaves, tree):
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
    return cleared(np.vstack([leaves[(roof[r, c] == 0) | (leaves[:, 9] > roof[r, c] + 1)], tip]))


for k, tree in trees.items():
    is_its = clumps[:, 8] == k
    if tree["name"] == "cedar" and tree["H"] > 8 and is_its.sum() > 20:
        clumps = np.vstack([clumps[~is_its], tipped(clumps[is_its], tree)])
# Where several go up to a point close together the laser has them as one hill. Each is as slim as it was
for k, (*_, slope) in ((k, spot) for k, spot in by_trunk.items() if len(spot) > 3):
    is_its = clumps[:, 8] == k
    off = clumps[:, :2] - trees[k]["foot"][:2] - axis_of(trees[k], clumps[:, 9])
    clumps = clumps[~is_its | (np.hypot(*off.T) < 0.7 + slope * (clumps[is_its, 9].max() - clumps[:, 9]))]
# and the she-oaks in the open are not one heap of leaves but many plumes
for k, tree in trees.items():
    if tree["name"] == "sheoak" and min(math.dist((tree["x"], tree["y"]), spot) for spot in arroyo.OPEN) < 0.5:
        is_its = clumps[:, 8] == k
        clumps = np.vstack([clumps[~is_its], cleared(growth.plumes(clumps[is_its], np.random.default_rng(k)))])


def leaved(k, tree):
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


for k, tree in known_trees.items():
    if tree["known"]["thin"]:
        off = cKDTree(growth.traced(tree["foot"], tree["known"])).query(clumps[:, :3])[0]
        clumps = clumps[(clumps[:, 8] != k) | (clumps[:, 9] < tree["known"]["thin"] * tree["H"]) | (off < 0.75)]
clumps = np.vstack([clumps, *(some for k, tree in known_trees.items() for some in leaved(k, tree))])
now_under = under(clumps)
taken_away = was_under & ~now_under
shading = shading & ~nd.binary_dilation(taken_away) | now_under
print("In 1993", gone, "were not there,", smaller, "were smaller, and", saplings, "young trees and", len(young) - saplings, "bushes stood there that do not now")

order = np.argsort(clumps[:, 8], kind="stable")
clumps = clumps[order]
starts = np.searchsorted(clumps[:, 8], sorted(trees))
ends = np.searchsorted(clumps[:, 8], sorted(trees), side="right")
kept = np.ones(len(clumps), bool)
everything_else = rng
for (k, tree), a, b in zip(sorted(trees.items()), starts, ends):
    tree["clumps"] = b - a
    # Numbers of its own, for no other tree to grow differently when one does
    rng = own_numbers(tree["x"], tree["y"], tree["H"])
    # From close by it shows that a bush too has branches, and that they come up from one place
    if (b > a or tree["name"] == "fanPalm") and tree["away"] < 170 and (tree["H"] > 2.6 or tree["H"] > 1.1 and tree["away"] < 45 and tree["name"] not in ("hedge", "weeds", "cypress")):
        before = len(limbs)
        grow(tree, clumps[a:b, :3])
        if b > a and tree["away"] < 45 and len(limbs) > before and tree["name"] != "cypress":
            kept[a:b] = hold(tree, clumps[a:b, :3], limbs[before:])
rng = everything_else
in_the_way = [(t["name"], *np.round(t["foot"][:2], 1)) for t in trees.values() if "foot" in t and t["name"] not in FLAT_ON and t["H"] > 2.8 and contains_xy(paved, *t["foot"][:2])]
assert not in_the_way, f"these grow out of a street or a walk: {in_the_way}"
limbs = growth.bend(limbs, over)
held = np.flatnonzero(kept)
limbs, lost = growth.trim(limbs, clumps[held, :3], np.array([id(trees[int(k)]) for k in clumps[held, 8]]))
kept[held[lost]] = False
# and none of it is further out than its plant goes, whatever it reached for or however it bent
held = np.flatnonzero(kept)
limbs, lost = growth.confine(limbs, clumps[held, :3], np.array([id(trees[int(k)]) for k in clumps[held, 8]]))
kept[held[lost]] = False
assert not growth.strays(limbs), "some wood is further out than its plant may go"
# What was traced in a photograph is still as it was traced, but for the very tip
for tree in known_trees.values():
    its = np.vstack([a + (b - a) * np.linspace(0, 1, 24)[:, None] for a, b, *_, whose in limbs if whose is tree])
    line = growth.traced(tree["foot"], tree["known"])
    off = cKDTree(its).query(line[line[:, 2] < tree["foot"][2] + 0.96 * tree["H"]])[0].max()
    print("the", tree["name"], "at", (round(float(tree["x"]), 1), round(float(tree["y"]), 1)), "is as it was traced to within", round(off, 2), "m")
    assert off < 0.4, "a tree in portraits.py did not grow as it was traced"
for a, b, top, arms in college.POLES:
    foot = np.array([a, b, float(height_at(a, b))])
    pole = dict(name="pole")
    limbs.append((foot - [0, 0, 0.4], np.array([a, b, top]), 0.17, 0.11, pole))
    limbs += [(np.array([a, b - 1.35, h]), np.array([a, b + 1.35, h]), 0.06, 0.06, pole) for h in arms]
for k, line in enumerate(college.wires()):
    limbs += [(p, q, 0.012 if k < 3 else 0.016, 0.012 if k < 3 else 0.016, dict(name="wire")) for p, q in zip(line, line[1:])]
print(len(limbs), "limbs, and", (~kept).sum(), "clumps that nothing held")
clumps = clumps[kept]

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


def packed(x, y, h):
    return (np.round((np.asarray(x) - WEST) * 64).clip(0, 65535).astype(np.uint16),
            np.round((np.asarray(h) - 140) * 256).clip(0, 65535).astype(np.uint16),
            np.round((NORTH - np.asarray(y)) * 64).clip(0, 65535).astype(np.uint16))


# Clumps go in blocks of ground, so that what is out of sight can be left out
BLOCK = 32
block = ((clumps[:, 0] - WEST) // BLOCK).astype(int) + ((NORTH - clumps[:, 1]) // BLOCK).astype(int) * math.ceil((EAST - WEST) / BLOCK)
kinds = np.array([KIND[trees[int(k)]["name"]] for k in clumps[:, 8]])
order = np.lexsort((rng.random(len(clumps)), block))
clumps, block, kinds = clumps[order], block[order], kinds[order]
record = np.zeros(len(clumps), np.dtype([("p", "<u2", 3), ("kind", "u1"), ("size", "u1"), ("n", "i1", 3), ("open", "u1"), ("tree", "u1"), ("up", "u1"), ("spare", "u1", 2)]))
px, ph, pz = packed(*clumps[:, :3].T)
record["p"] = np.stack([px, ph, pz], 1)
record["kind"], record["size"] = kinds, np.round(clumps[:, 7] * 50)
record["n"] = np.round(np.stack([clumps[:, 3], clumps[:, 5], -clumps[:, 4]], 1) * 127)
record["open"] = np.round(clumps[:, 6] * 255)
record["tree"] = clumps[:, 8].astype(int) * 37 % 256
record["up"] = np.round((clumps[:, 9] / np.array([trees[int(k)]["H"] for k in clumps[:, 8]])).clip(0, 1) * 255)
(RAW / "leaves.bin").write_bytes(record.tobytes())
leaf_blocks = [(int(b), int(s), int(n)) for b, s, n in zip(*np.unique(block, return_index=True, return_counts=True))]

wood = np.zeros(len(limbs), np.dtype([("a", "<u2", 3), ("ra", "<u2"), ("b", "<u2", 3), ("rb", "<u2"), ("kind", "u1"), ("tree", "u1"), ("spare", "u1", 2)]))
for end, radius, slot, girth in ((0, 2, "a", "ra"), (1, 3, "b", "rb")):
    p = np.array([l[end] for l in limbs])
    wood[slot] = np.stack(packed(*p.T), 1)
    wood[girth] = np.round(np.array([l[radius] for l in limbs]) * 8192).clip(0, 65535)
wood["kind"] = [KIND[l[4]["name"]] for l in limbs]
# The same number as its leaves have, for the twigs to tell whose they are
number = {id(tree): k * 37 % 256 for k, tree in trees.items()}
wood["tree"] = [number.get(id(l[4]), 0) for l in limbs]
middle = np.array([(l[0] + l[1]) / 2 for l in limbs])
block = ((middle[:, 0] - WEST) // BLOCK).astype(int) + ((NORTH - middle[:, 1]) // BLOCK).astype(int) * math.ceil((EAST - WEST) / BLOCK)
# In the order they grew, for most go on from the one before. See limbs.ts.
order = np.argsort(block, kind="stable")
wood, block = wood[order], block[order]
(RAW / "limbs.bin").write_bytes(wood.tobytes())
limb_blocks = [(int(b), int(s), int(n)) for b, s, n in zip(*np.unique(block, return_index=True, return_counts=True))]

shell = np.zeros(len(triangles) * 3, np.dtype([("p", "<u2", 3), ("what", "u1"), ("tint", "u1")]))
corners = np.array([c for t in triangles for c in t[0]])
shell["p"] = np.stack(packed(*corners.T), 1)
shell["what"] = np.repeat([t[1] for t in triangles], 3)
shell["tint"] = np.repeat([t[2] for t in triangles], 3)
(RAW / "houses.bin").write_bytes(shell.tobytes())

shaded = nd.gaussian_filter((shading | drawn(arroyo.MULCH)).astype(np.float32), 1.6)
# Crowns reach a little further in the photograph than in the lidar, and make lawn of the dry ground by the creek
rims = nd.binary_dilation((canopy > 2) & (wild | park), iterations=3) | nd.binary_dilation(bared, iterations=6)
fair = (ceiling < 0.5) & (canopy < 0.5) & (bright > 0.30) & ~solid & ~rims
# Nor do the shadows count of those that are left out
fair &= (bright > 0.45) | ~nd.binary_dilation(taken_away, iterations=12)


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
    palms=[(*game(a, b, g), round(h, 2), round(wide, 1), round(deep, 1)) for (a, b, g, h), (wide, deep) in zip(palms, heads) if (a, b, h) not in arroyo_mocho.PALMS],
    fanPalms=[(*game(a, b, height_at(a, b)), high) for a, b, high, _ in fan_palms],
    tanks=[(*game(a, b, g), round(r, 2), round(h, 2)) for a, b, g, r, h in tanks],
    trunks=[(round(float(t["x"]), 2), round(-float(t["y"]), 2), round(0.016 * t["H"] + 0.04, 2)) for t in trees.values() if t["H"] > 5 and (t["away"] < 76 or 28 < t["x"] < 188 and 80 < t["y"] < 216) and (t["clumps"] or t["name"] == "fanPalm")],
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
    for t in trees.values():
        a, b = at(t["x"], t["y"])
        r = t["R"] * 4
        pen.ellipse((a - r, b - r, a + r, b + r), fill=COLORS[t["name"]], outline=(255, 255, 255) if t["seen"] else (20, 30, 20), width=3 if t["seen"] else 1)
    for a, b, *_ in palms:
        a, b = at(a, b)
        pen.ellipse((a - 14, b - 14, a + 14, b + 14), outline=(0, 255, 120), width=4)
    for _, line in fence_rows:
        pen.line([at(*p) for p in line], fill=(160, 90, 40), width=4)
    pen.line([at(*p) for p in route], fill=(255, 30, 30), width=3)
    image.save(sys.argv[1])
