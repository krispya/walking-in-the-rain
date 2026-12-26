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
from shapely import STRtree, contains_xy, prepare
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
import flat_top  # noqa: E402
import peppertree  # noqa: E402
import roofs  # noqa: E402
import survey  # noqa: E402
import west_side  # noqa: E402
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

# In step with SPECIES in src/place/species.ts
SPECIES = ["liveOak", "valleyOak", "sycamore", "cottonwood", "willow", "buckeye", "walnut", "cedar", "redwood",
           "garden", "pistache", "coyoteBrush", "muleFat", "tamarisk", "elder", "hedge", "cypress", "sheoak",
           "eucalyptus", "elm", "fanPalm", "weeds"]
KIND = {name: i for i, name in enumerate(SPECIES)}

# The walk, along the ways on the street map, moved onto the middle of the track in the photograph
ROUTE = [
    (-472, -81.5), (-460, -80.3), (-440, -76.5), (-422, -74.8), (-405, -76.5), (-392, -80.5), (-379, -84), (-350, -85.6),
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
SIDE_FENCES = [[(20.4, -84), (23.4, -91), (22.4, -99)], [(27, -97.6), (31.6, -88.4)]]
# White rails along the top of the bank, from the end of the footbridge to the road
RAILS = [(29.0, -35.3), (30.9, -30), (31.4, -25.6)]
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
        trails.append(line.buffer(1.0))
for i, t, p in ways:
    if t.get("amenity") == "parking" and len(p) > 3 and near(p, 200):
        roads.append(beyond(Polygon(p).buffer(0)))
roads += arroyo.ASPHALT
walks += arroyo.CONCRETE
# The track is wide enough for a truck as far as the trees, and then a path
for a, b in zip(route[:395], route[1:396]):
    trails.append(LineString([a, b]).buffer(1.75 - 0.65 * min(1, max(0, (a[0] + 330) / 40))))
for a, b in zip(route[395:], route[396:]):
    if a[1] < -30 and not FOOTBRIDGE[0][1] < a[1] < FOOTBRIDGE[1][1]:
        trails.append(LineString([a, b]).buffer(0.95))
trails += arroyo.DIRT
roads = unary_union(roads)
walks = unary_union(walks).difference(roads)
trails = unary_union(trails).difference(unary_union([roads, walks]))
curb, walk, trail = drawn([roads]), drawn([walks]), drawn([trails])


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

bright = rgb.mean(-1)
seen = [(name, p) for name, p in survey.sightings()]
KNOWN = {"Quercus agrifolia": "liveOak", "Quercus lobata": "valleyOak", "Platanus racemosa": "sycamore", "Platanus": "sycamore",
         "Populus fremontii": "cottonwood", "Juglans hindsii": "walnut", "Salix": "willow", "Salix laevigata": "willow",
         "Tamarix": "tamarisk", "Tamarix parviflora": "tamarisk", "Tamarix ramosissima": "tamarisk", "Sambucus cerulea": "elder",
         "Sambucus nigra": "elder", "Aesculus californica": "buckeye"}
trees = {}
# Where the ground is under a tree, and where it was only under one that is left out
shading, bared = canopy > 2, np.zeros((ROWS, COLS), bool)
# The fan palm is put back by hand, and what else is here was not here yet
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
    if k >= len(parent):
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
nearest_tree = lambda a, b: min((math.hypot(t["x"] - a, t["y"] - b), k) for k, t in trees.items() if t["name"] != "cypress" and t["H"] > 2.8)
by_the_creek = [(name, a, b) for name, spots in arroyo_mocho.KINDS.items() for a, b in spots]
for name, a, b, *trunk in by_the_creek + arroyo.TREES:
    d, k = nearest_tree(a, b)
    if d > 4:
        print("no", name, "within 4 m of", (a, b), "but one at", round(d, 1))
        continue
    trees[k]["name"] = name
    if trunk:
        trees[k].update(x=float(trunk[0]), y=float(trunk[1]))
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
def plant_one(name, a, b, high, wide):
    """A tree or a bush that the lidar did not strike: its number, and how high the ground is under it."""
    k = max(trees) + 1
    trees[k] = dict(x=a, y=b, H=high, R=wide, name=name, away=float(LineString(route).distance(Point(a, b))), seen=True, planted=True)
    return k, float(height_at(a, b))


# Nor did it tell the clipped bushes in the yards from the ground they stand on
CLIPPED = west_side.CLIPPED + peppertree.CLIPPED
for a, b, wide, high, *name in cedar_grove.SHRUBS + flat_top.SHRUBS + west_side.SHRUBS + peppertree.SHRUBS:
    k, base = plant_one(name[0] if name else "hedge", a, b, high, wide / 2)
    rows = max(3, round(high / 0.42))
    for up_it in (np.arange(rows) + 0.5) / rows:
        share = math.sqrt(1 - ((up_it - 0.45) / 0.6) ** 2)
        around = max(3, round(5.5 * wide * share))
        for turn in rng.random() * 6.283 + np.arange(around) * 6.283 / around:
            way_out = np.array([math.cos(turn), math.sin(turn)]) * share * 0.8
            clumps.append(np.array([[*(np.array([a, b]) + way_out * wide * 0.36), base + up_it * high, *way_out, 0.3 + up_it * 0.5, 0.92, 0.62, k, up_it * high]]))
# Those that are clipped close have leaves only on the outside, and some stand on bare stems
for a, b, wide, high, foot in CLIPPED:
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
# What was cut down looked like whichever tree of its kind is most like it now
struck_trees, many = [k for k, t in trees.items() if not t.get("planted")], np.bincount(clumps[:, 8].astype(int), minlength=max(trees) + 1)
# and one bush has the shape of another, whatever they are
BUSHES = ("willow", "muleFat", "coyoteBrush", "elder")
in_thicket = [(name, *bush) for name, bushes in arroyo_mocho.THICKET.items() for bush in bushes]
planted = [clumps]
for name, a, b, high, wide in arroyo.PLANTED + in_thicket:
    k, base = plant_one(name, a, b, high, wide)
    alike = lambda t: abs(math.log(t["H"] / high)) + 0.6 * abs(math.log(t["R"] / t["H"] * high / wide)) + 0.004 * abs(t["away"] - trees[k]["away"])
    kin = BUSHES if name in BUSHES else (name,)
    model = min((j for j in struck_trees if trees[j]["name"] in kin and many[j] > 9 * high * wide), key=lambda j: alike(trees[j]))
    leaves, tree = clumps[clumps[:, 8] == model].copy(), trees[model]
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
    planted.append(leaves)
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
for a, b, high, wide in arroyo_mocho.GUMS:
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

# The leaves of a fan palm go every way from one point
a, b, high, wide = arroyo_mocho.FAN_PALM
k, base = plant_one("fanPalm", a, b, high, wide)
planted += [tuft(k, base, np.array([a, b, base + high - wide]), wide * 1.05, 0.8, 0.9), tuft(k, base, np.array([a, b, base + high - wide * 0.9]), wide * 0.6, 0.8, 0.9)]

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
shading |= drawn([Point(a, b).buffer(0.8 * wide) for a, b, _, wide in arroyo_mocho.GUMS + [bush for bushes in arroyo_mocho.THICKET.values() for bush in bushes if bush[2] > 3]])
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
off, k = way_tree.query(clumps[:, :2])
clumps = clumps[(off > 2.1) | (clumps[:, 2] > way_high[k] + 3.1) | (clumps[:, 2] < way_high[k] - 0.8)]
# and so do the cars that go by
r, c = cells(clumps[:, 0], clumps[:, 1])
clumps = clumps[~curb[r, c] | (clumps[:, 9] > 3.4)]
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
    """Lifts a branch that crosses the path over the heads of the people on it."""
    away, k = way_tree.query(p[:2])
    if away < 2.4 and p[2] > way_high[k] - 1.5:
        p[2] = max(p[2], way_high[k] + 3.2)
    return p


def bow(a, middle, b, wide, tree, pieces=5):
    """A branch that bends: from its foot, through the middle, to its end, and tapering all the way."""
    pull = 2 * middle - (a + b) / 2
    t = np.linspace(0, 1, pieces + 1)[:, None]
    line = (1 - t) ** 2 * a + 2 * t * (1 - t) * pull + t * t * b
    girth = np.interp(t[:, 0], np.linspace(0, 1, len(wide)), wide)
    for i in range(pieces):
        limbs.append((line[i], line[i + 1], girth[i], girth[i + 1], tree))
    return line


# How the boughs of whatever has a single trunk leave it. For each meter out, how much lower down the
# trunk than its end a bough begins, how far it arches over the straight way, how thick a trunk is for
# its height, how much of the trunk is bare, and how many boughs there are to a meter of it
SPIRES = dict(cedar=(-0.06, 0.13, 0.021, 0.12, 1.5), redwood=(-0.1, 0.06, 0.021, 0.15, 1.6), sheoak=(0.75, 0.10, 0.013, 0.2, 1.3), cypress=(0, 0, 0.016, 0, 0))


def grow_spire(tree, crown, foot):
    """A trunk that goes all the way up, and boughs that come off it on every side."""
    H, (lift, arch, stout, bare, many) = tree["H"], SPIRES[tree["name"]]
    # It wanders a little on the way up, and spreads where it goes into the ground
    steps = np.unique(np.r_[0, 0.35, 0.9, np.arange(2.2, H * 0.97, 2.4), H * 0.97])
    sway = nd.gaussian_filter1d(rng.normal(0, 0.012 * H, (len(steps), 2)), 1.6, axis=0) * np.minimum(1, steps / 4)[:, None]
    stem = foot + np.c_[sway, steps]
    girth = stout * H * (1 - steps / H) ** 0.85 + 0.012 + 0.45 * stout * H * np.exp(-steps / 0.45)
    limbs.append((foot - [0, 0, 0.4], stem[0], girth[0] * 1.15, girth[0], tree))
    for i in range(len(steps) - 1):
        limbs.append((stem[i], stem[i + 1], girth[i], girth[i + 1], tree))
    if tree["away"] > 100 or not many or len(crown) < 6:
        return
    on_stem = lambda h: np.array([np.interp(h, steps, stem[:, k]) for k in range(3)])
    out = np.hypot(*(crown - foot)[:, :2].T)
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
        middle = (a + end) / 2 + [0, 0, arch * gap] + rng.normal(0, 0.07 * gap, 3) * [1, 1, 0.5]
        thick = min(0.02 + 0.0125 * gap, 0.5 * float(np.interp(h, steps, girth)))
        line = bow(a, over(middle), over(np.array(end)), (thick, thick * 0.62, 0.012), tree)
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
    foot = np.array([tree["x"], tree["y"], float(height_at(tree["x"], tree["y"]))])
    name, H = tree["name"], tree["H"]
    if name in SPIRES:
        grow_spire(tree, crown, foot)
        return
    if name == "fanPalm":
        steps = np.linspace(0, H - tree["R"], 9)
        stem = foot + np.c_[0.10 * np.sin(steps * 0.3), 0.06 * steps**1.2 * 0.2, steps]
        girth = 0.15 + 0.16 * np.exp(-steps / 0.7)
        for i in range(len(steps) - 1):
            limbs.append((stem[i], stem[i + 1], girth[i], girth[i + 1], tree))
        return
    if "gum" in tree:
        grow_gum(tree)
        return
    if len(crown) < 4:
        return
    many = int(np.clip(len(crown) / 16, 3, 26)) if tree["away"] < 100 else 3
    goals = crown[rng.choice(len(crown), many, replace=False)]
    for _ in range(6):
        nearest = cKDTree(goals).query(crown)[1]
        goals = np.array([crown[nearest == g].mean(0) if (nearest == g).any() else goals[g] for g in range(many)])
    shrubby = name in ("willow", "elder", "buckeye", "tamarisk") or H < 5
    lowest = np.percentile(crown[:, 2], 8) - foot[2]
    fork = max(0.15 if shrubby else 0.9, min(lowest * 0.9, H * (0.12 if shrubby else 0.30)))
    lean = (crown.mean(0) - foot)[:2] * 0.25
    nodes = [foot - [0, 0, 0.3], beside(foot + [*lean, fork], 2.5)]
    above, length = [None, 0], [0.0, fork]
    for goal in goals[np.argsort(np.linalg.norm(goals - nodes[1], axis=1))]:
        inner = nodes[1:]
        k = 1 + int(np.argmin([np.linalg.norm(goal - p) + 0.45 * l + (4 if goal[2] < p[2] - 1 else 0) for p, l in zip(inner, length[1:])]))
        gap = np.linalg.norm(goal - nodes[k])
        # Up first, and then over
        bend = nodes[k] * 0.52 + goal * 0.48 + [0, 0, 0.11 * gap] + rng.normal(0, 0.05 * gap, 3)
        nodes += [over(bend), over(goal)]
        above += [k, len(nodes) - 2]
        length += [length[k] + gap / 2, length[k] + gap]
    area = np.zeros(len(nodes))
    parents = set(above)
    for k in range(len(nodes) - 1, 0, -1):
        if k not in parents:
            area[k] = 0.02**2
        area[above[k]] += area[k]
    girth = np.sqrt(area)
    girth *= (0.019 * H + 0.03 if not shrubby else 0.011 * H + 0.02) / girth[1]
    limbs.append((nodes[0], nodes[1], girth[0] * 1.25, girth[1], tree))
    for k in range(2, len(nodes), 2):
        # A curve from where it leaves, through the bend, to its end
        a, middle, b = nodes[above[k]], nodes[k], nodes[k + 1]
        pull = 2 * middle - (a + b) / 2
        curve_at = [(1 - t) ** 2 * a + 2 * t * (1 - t) * pull + t * t * b for t in np.linspace(0, 1, 7)]
        wide = np.interp(np.linspace(0, 1, 7), (0, 0.5, 1), (girth[above[k]] * 0.92, girth[k] * 0.8, girth[k + 1] * (0.8 if k + 1 in parents else 0.2)))
        for i in range(6):
            limbs.append((curve_at[i], curve_at[i + 1], wide[i], wide[i + 1], tree))


order = np.argsort(clumps[:, 8], kind="stable")
clumps = clumps[order]
starts = np.searchsorted(clumps[:, 8], sorted(trees))
ends = np.searchsorted(clumps[:, 8], sorted(trees), side="right")
for (k, tree), a, b in zip(sorted(trees.items()), starts, ends):
    tree["clumps"] = b - a
    if b > a and tree["H"] > 2.6 and tree["away"] < 170:
        grow(tree, clumps[a:b, :3])
print(len(limbs), "limbs")

# ---- Fences

boards = [curve(line, 2.6) if len(line) > 4 else np.array(line, float) for line in (BACK_FENCE, *SIDE_FENCES)]
boards += [np.array(LineString(line).segmentize(2.6).coords) for line in arroyo.FENCES]
fence_rows = [("board", line) for line in boards] + [("rail", np.array(RAILS, float))]

# ---- Houses

triangles = []
# In step with HOUSE_KINDS in structures.ts
ROOF, WALL, FLAT, TRIM, PLANKS, GLASS, LIT, SKY, PALE, STAIN, SLAB, BRICK, IRON, HEDGE, TIN = range(15)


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
         "stain": STAIN, "slab": SLAB, "brick": BRICK, "iron": IRON, "hedge": HEDGE, "tin": TIN}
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
    own = int(rng.integers(0, 64))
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
for a, b, wide, high, foot in CLIPPED:
    yard.ball(a, b, wide - 0.44, high - 0.2, foot + 0.2 if foot else 0, height_at)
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
wood["tree"] = rng.integers(0, 256, len(limbs))
middle = np.array([(l[0] + l[1]) / 2 for l in limbs])
block = ((middle[:, 0] - WEST) // BLOCK).astype(int) + ((NORTH - middle[:, 1]) // BLOCK).astype(int) * math.ceil((EAST - WEST) / BLOCK)
# The thickest first in each block, so that from far off the twigs at the end can be left out
order = np.lexsort((-wood["ra"].astype(int), block))
wood = wood[order]
(RAW / "limbs.bin").write_bytes(wood.tobytes())
limb_blocks = [(int(b), int(s), int(n)) for b, s, n in zip(*np.unique(block[order], return_index=True, return_counts=True))]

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


def filled(image, fair=fair):
    """Paints over what stands on the ground with the ground round about."""
    out, trust = np.zeros_like(image), np.zeros(fair.shape + (1,), np.float32)
    for sigma, share in ((1.2, 1.0), (5, 0.05), (18, 0.003), (60, 1e-4)):
        w = nd.gaussian_filter(fair.astype(np.float32), sigma)[..., None]
        out += share * np.stack([nd.gaussian_filter(image[..., k] * fair, sigma) for k in range(image.shape[-1])], -1)
        trust += share * w
    return out / np.maximum(trust, 1e-9)


tone = filled(((rgb - 0.14) / 0.60).clip(0, 1))
lush = filled(green[..., None])[..., 0]
lush = ((lush - 0.02) / 0.26).clip(0, 1)
lush = np.maximum(lush, nd.gaussian_filter(np.maximum(0.9 * drawn(arroyo.LAWNS), 0.6 * drawn(arroyo.YARDS)), 1.5))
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
    hydrants=on_map(peppertree.HYDRANTS),
    creek=[(*game(a, b, h), round(float(w), 2)) for (a, b), h, w in zip(stream, water, half)],
    traffic=on_map(through),
    fences=[dict(kind=kind, points=[game(a, b, height_at(a, b)) for a, b in line]) for kind, line in fence_rows],
    palms=[(*game(a, b, g), round(h, 2)) for a, b, g, h in palms],
    tanks=[(*game(a, b, g), round(r, 2), round(h, 2)) for a, b, g, r, h in tanks],
    trunks=[(round(float(t["x"]), 2), round(-float(t["y"]), 2), round(0.016 * t["H"] + 0.04, 2)) for t in trees.values() if t["H"] > 5 and t["away"] < 76 and t["clumps"]],
    leaves=leaf_blocks, limbs=limb_blocks), separators=(",", ":")))
print({p.name: f"{p.stat().st_size // 1024} KB" for p in sorted(OUT.iterdir())})

if len(sys.argv) > 1:
    # A map of all of it, to check by eye
    COLORS = dict(liveOak=(40, 90, 50), valleyOak=(150, 140, 50), sycamore=(220, 170, 60), cottonwood=(250, 210, 40), willow=(150, 200, 90), buckeye=(170, 110, 70),
                  walnut=(200, 200, 80), cedar=(20, 110, 110), redwood=(110, 50, 40), garden=(90, 150, 80), pistache=(230, 80, 40), coyoteBrush=(110, 130, 90),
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
