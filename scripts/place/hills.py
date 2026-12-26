"""Builds the hills round the valley, as they stand all the way round the walk.

Usage, with what build.py needs, from any folder:
  .venv/bin/python scripts/place/hills.py [look.png]
Writes scripts/raw/place/hills.bin. After it run scripts/pack.ts.

Nobody gets nearer to them on the walk, so they are one picture, taken from the middle of it: which
hill is seen in each direction, how far off, how the low sun falls on it, where an oak stands and where
mist would lie. Each column of the picture goes from the skyline down to the floor of the valley,
however high the skyline is there, so that no part of it is wasted on the sky.

These are rolling hills, and drawn taller than they are every gully in them would make a peak. So the
ground is smoothed first, the more the further off it is, until only the long curves are left.
"""

import math
import sys
from pathlib import Path
from urllib.parse import urlencode

import numpy as np
import tifffile
from PIL import Image
from scipy import ndimage as nd

sys.path.insert(0, str(Path(__file__).parent))
from survey import PHOTOS, SCALE, X0, Y0, cached, get  # noqa: E402

RAW = Path(__file__).resolve().parents[1] / "raw/place"
HEIGHTS = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?"
Image.MAX_IMAGE_PIXELS = None

# Squares round the walk, each coarser than the one inside it: metres from the middle to a side, and points
# along one
NESTS = ((9000, 2000), (30000, 2400), (75000, 2400))
EYE = (-20.0, 30.0)
EYE_HEIGHT = 1.6
# Where the picture begins and ends, clockwise from the north. Trees stand in front of the hills there all
# along the walk. In step with turn in shaders/sky.wgsl
SEAM = 30
# The picture, and how many times finer it is worked out
WIDE, TALL = 4096, 64
FINER = 2
# From past the houses to the far side of the Central Valley
NEAR, FAR = 1500.0, 74000.0
# In step with kilometers in shaders/sky.wgsl
FAR_STEPS = 6.3
# Which way the sun is, clockwise from the north. In step with TO_SUN in src/frontends/webgpu/sun.ts
SUN = math.atan2(0.81, 0.43)
# In life they are only one to three degrees high, and would be lost behind the grass. Whoever draws hills
# makes them too tall, and so are these. Those that stand at IN_LIFE are drawn at TALLEST, both as the tangent
# of the angle, and lower ones gain the more, the nearer EVENED is to nothing
TALLEST, IN_LIFE, EVENED = 0.125, 0.05, 0.38
# The sun is behind whoever looks west, and what is lit from there looks flat. So its light comes to those hills
# from so far round to the right, and less and less to those on either side
SWUNG, SWUNG_FOR = math.radians(62), math.radians(55)
# and from a little lower, for the hills to throw longer shadows on each other
LOW_SUN = math.radians(20)
# How much of the picture is in shade before any sun falls on it. In step with hillAt in shaders/sky.wgsl
SHADE = 0.3
# How much of the ground is taken together, as a part of how far off it is, for each time taller it is
# drawn, and the steps it is done in
SMOOTH = 0.0077
SMOOTHED = (20, 40, 80, 160, 320, 640, 1280)
# The radius of an oak that is 6 km off, as an angle: larger than life, as the hills are
OAK = 0.0031


def fetch(name, url, half, count, **more):
    side = half / SCALE
    query = dict(bbox=f"{X0 - side},{Y0 - side},{X0 + side},{Y0 + side}", bboxSR=3857, imageSR=3857,
                 size=f"{count},{count}", f="image", **more)
    return cached(name, lambda: get(url + urlencode(query)))


def smoothstep(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


class Nested:
    """A map that is finest round the walk."""

    def __init__(self, layers):
        self.layers = layers

    def __call__(self, x, y):
        x, y = np.broadcast_arrays(x, y)
        out = np.zeros(x.shape, np.float32)
        away = np.maximum(abs(x), abs(y))
        inner = 0
        for (half, _), layer in zip(NESTS, self.layers):
            here = (away >= inner) & ((away < half * 0.985) | (half == NESTS[-1][0]))
            size = layer.shape[0] / (2 * half)
            at = [(half - y[here]) * size - 0.5, (x[here] + half) * size - 0.5]
            out[here] = nd.map_coordinates(layer, at, order=1, mode="nearest")
            inner = half * 0.985
        return out


class Smoothed:
    """The height of the ground, as smooth as is asked for."""

    def __init__(self, layers):
        self.steps = [
            Nested([nd.gaussian_filter(layer, reach / (2 * half / count), mode="nearest")
                    for layer, (half, count) in zip(layers, NESTS)]) for reach in SMOOTHED]

    def __call__(self, x, y, reach):
        x, y, reach = np.broadcast_arrays(x, y, reach)
        step = np.clip(np.log2(reach / SMOOTHED[0]), 0, len(SMOOTHED) - 1.001)
        out = np.zeros(x.shape)
        for k in range(len(SMOOTHED)):
            share = np.clip(1 - abs(step - k), 0, 1)
            here = share > 0
            out[here] += share[here] * self.steps[k](x[here], y[here])
        return out


def read_heights():
    layers = []
    for half, count in NESTS:
        path = fetch(f"hills-{half}.tif", HEIGHTS, half, count, format="tiff", pixelType="F32",
                     interpolation="RSP_BilinearInterpolation")
        # The sea is left out of it
        layers.append(np.maximum(tifffile.imread(path), 0).astype(np.float32))
    return Smoothed(layers)


def read_oaks():
    """How much of the ground is under trees. From the air oaks are dark, and the grass is pale by summer."""
    layers = []
    for half, count in NESTS:
        # Infrared, red and green
        path = fetch(f"hills-{half}.jpg", PHOTOS, half, count, format="jpgpng", bandIds="3,0,1")
        near, red, green = np.moveaxis(np.asarray(Image.open(path).convert("RGB"), np.float32), 2, 0)
        alive = (near - red) / np.maximum(near + red, 1)
        layers.append(smoothstep(125, 75, 0.5 * (red + green)) * smoothstep(-0.05, 0.1, alive))
    return Nested(layers)


def look_round(heights, oaks):
    ground = float(heights(*map(np.array, EYE), 40))
    columns = WIDE * FINER
    turn = math.radians(SEAM) + (np.arange(columns) + 0.5) / columns * 2 * np.pi
    east, north = np.sin(turn)[:, None], np.cos(turn)[:, None]
    away = np.geomspace(NEAR, FAR, 2600)
    # The earth falls away, and the air bends the light part of the way after it
    fall = away**2 / (2 * 6371000) * 0.87

    def look(rise):
        """What can be seen at each distance is whatever is higher than all before it."""
        z = heights(EYE[0] + east * away, EYE[1] + north * away, away * SMOOTH * rise[:, None])
        return np.maximum.accumulate(np.maximum((z - ground - EYE_HEIGHT - fall) / away, 0), 1)

    # How many times taller each is drawn. It changes slowly on the way round, so that no hill leans
    life = nd.gaussian_filter1d(look(np.full(columns, TALLEST / IN_LIFE))[:, -1], columns / 30, mode="wrap")
    rise = TALLEST * (life / IN_LIFE) ** EVENED / life
    seen = look(rise)
    print(f"drawn {rise.min():.1f} to {rise.max():.1f} times taller than in life")
    skyline = seen[:, -1]

    rows = TALL * FINER
    distance = np.zeros((rows, columns))
    for r in range(rows):
        level = skyline * (1 - (r + 0.5) / rows)
        first = np.clip((seen >= level[:, None]).argmax(1), 1, len(away) - 1)
        i = np.arange(columns)
        before, after = seen[i, first - 1], seen[i, first]
        part = np.clip((level - before) / np.maximum(after - before, 1e-9), 0, 1)
        distance[r] = away[first - 1] + (away[first] - away[first - 1]) * part
    x, y = EYE[0] + east[:, 0] * distance, EYE[1] + north[:, 0] * distance

    smooth = distance * SMOOTH * rise
    # Where it lies among the ground about it, from the lowest to the highest
    z = heights(x, y, smooth)
    ring = [heights(x + np.cos(a) * r, y + np.sin(a) * r, smooth) for r in (smooth * 3, smooth * 6) for a in np.arange(12) * np.pi / 6]
    lowest, highest = np.minimum(np.min(ring, 0), z), np.maximum(np.max(ring, 0), z)
    mist = 1 - (z - lowest) / np.maximum(highest - lowest, 20)
    # Nearer than it looks there is nothing to see but that
    blank = smoothstep(NEAR * 1.5, NEAR, distance)
    mist = np.maximum(mist, blank)

    ground = Ground(heights, x, y, smooth, rise)
    light = light_up(ground, turn, mist)
    light += (SHADE + 0.1 - light) * blank
    oak = plant(ground, distance, skyline * rise, oaks(x, y), mist, blank)

    smaller = lambda a: a.reshape(TALL, FINER, WIDE, FINER).mean((1, 3))
    return [(skyline * rise).reshape(WIDE, FINER).mean(1)] + [
        smaller(light), smaller(np.log2(distance / 1000) / FAR_STEPS), oak, smaller(mist)]


class Ground:
    """The ground at every point of the picture, as many times taller as it is drawn."""

    def __init__(self, heights, x, y, smooth, rise):
        self.heights, self.x, self.y, self.smooth, self.rise = heights, x, y, smooth, rise

    def rises(self, angle, reach, fine):
        """How steeply it goes up or down from each point to one so far off, in a direction from the north."""
        there = self.heights(self.x + np.sin(angle) * reach, self.y + np.cos(angle) * reach, fine)
        return (there - self.heights(self.x, self.y, fine)) * self.rise / reach

    def facing(self, sun, part):
        """How squarely it faces the sun, with the folds in it as fine as a part of how smooth it is drawn."""
        fine = self.smooth * part
        x, y, r = self.x, self.y, fine / 2
        east = (self.heights(x + r, y, fine) - self.heights(x - r, y, fine)) / fine * self.rise
        north = (self.heights(x, y + r, fine) - self.heights(x, y - r, fine)) / fine * self.rise
        return np.clip((sun[2] - east * sun[0] - north * sun[1]) / np.sqrt(1 + east**2 + north**2), 0, 1)

    def open(self, part):
        """How much of the sky is over it, next to flat ground."""
        fine = self.smooth * part
        shut = 0
        for angle in np.arange(8) * np.pi / 4:
            steep = np.maximum(np.max([self.rises(angle, fine * k, fine) for k in (1.5, 3, 6)], 0), 0)
            shut = shut + steep / np.sqrt(1 + steep**2)
        return 1 - shut / 8


def light_up(ground, turn, mist):
    """The shade there is, darker in the hollows, up to SHADE, and what sun falls on it, from there to 1."""
    behind = (turn - SUN) % (2 * np.pi) - np.pi
    angle = SUN + SWUNG * np.exp(-((behind / SWUNG_FOR) ** 2))
    sun = np.sin(angle) * math.cos(LOW_SUN), np.cos(angle) * math.cos(LOW_SUN), math.sin(LOW_SUN)
    shadow = 1
    fine = ground.smooth * 0.65
    for k in range(12):
        steep = ground.rises(angle, fine * 1.6 * 1.38**k, fine)
        shadow = np.minimum(shadow, 1 - smoothstep(-0.1, 0.1, steep - math.tan(LOW_SUN)))
    # The whole roundness of a hill, and the folds down the side of it
    light = 0.55 * ground.facing(sun, 0.65) + 0.45 * ground.facing(sun, 0.34)
    # An eye makes the most of what light there is, the more the less it varies
    rows, columns = light.shape
    evened = lambda a: nd.gaussian_filter(a, (rows / 3, columns / 30), mode=("nearest", "wrap"))
    broad = evened(light)
    varies = np.sqrt(evened((light - broad) ** 2))
    folds = (light - broad) * np.clip(0.21 / np.maximum(varies, 0.01), 1.1, 2.8)
    light = np.clip(1.45 * np.minimum(broad, 0.46) + 1.5 * folds, 0, 1) * (0.25 + 0.75 * shadow)
    # It gets to the tops first, and to the foot of them last
    light *= 0.68 + 0.32 * smoothstep(0.95, 0.35, mist)
    return SHADE * smoothstep(0.62, 0.97, ground.open(0.5)) + (1 - SHADE) * light


def plant(ground, distance, skyline, oaks, mist, blank):
    """
    Oaks, one by one: how near each point is to the middle of one, where a half is the edge of it. The sun
    dries out the tops, and none grow there. They stand in the hollows down the sides, where the photographs
    have them, a few together and more of them on the hills close by.
    """
    rows, columns = distance.shape
    random = np.random.default_rng(7)
    count = 260000
    across, down = random.uniform(0, columns, count), random.uniform(0, rows, count)
    at = lambda layer: nd.map_coordinates(layer, [down, across], order=1, mode="nearest")
    top = np.interp(across, np.arange(columns), skyline)
    away = at(distance) / 1000
    size = OAK * (6 / away) ** 0.3 * random.uniform(0.7, 1.5, count)
    sides = smoothstep(0.34, 0.62, at(mist)) * smoothstep(1, 0.9, at(blank))
    hollow = smoothstep(0.93, 0.76, at(ground.open(0.25)))
    groves = nd.gaussian_filter(random.normal(size=(rows, columns)), (rows / 11, columns / 330), mode=("nearest", "wrap"))
    grove = smoothstep(0.2, 1.4, at(groves / groves.std()))
    seen = nd.gaussian_filter(oaks, (3, 5), mode=("nearest", "wrap"))
    cover = sides * (0.10 + 0.90 * hollow) * (0.25 + 0.75 * at(seen)) * (0.3 + 1.2 * grove)
    cover *= 0.16 + 0.26 * smoothstep(14, 4, away)
    keep = random.uniform(size=count) < cover * top * 2 * np.pi / count / (np.pi * size**2 * 0.8)

    out = np.zeros((TALL, WIDE))
    wide = 2 * np.pi / WIDE
    for x, y, r, high in zip(across[keep] / FINER, down[keep] / FINER, size[keep], top[keep] / TALL):
        i = np.arange(int(x - 2 * r / wide) - 1, int(x + 2 * r / wide) + 2)
        j = np.arange(max(0, int(y - 2 * r / high) - 1), min(TALL, int(y + 2 * r / high) + 2))
        # A little wider than it is tall
        far = np.hypot((i + 0.5 - x) * wide * 0.9, (j[:, None] + 0.5 - y) * high * 1.1) / r
        out[np.ix_(j, i % WIDE)] = np.maximum(out[np.ix_(j, i % WIDE)], 1 - far / 2)
    print(f"{keep.sum()} oaks")
    return np.maximum(out, 0)


def draw(path, skyline, *layers):
    """What the app is given, as tall as it is drawn there. It begins at SEAM and goes round clockwise."""
    across = WIDE / (2 * np.pi)
    tall = int(0.17 * across)
    up = (tall - np.arange(tall) - 0.5)[:, None] / across
    row = (1 - up / np.maximum(skyline, 1e-6)) * TALL
    at = np.clip(row, 0, TALL - 1).astype(int)
    pictures = [np.where(row >= 0, layer[at, np.arange(WIDE)], 1) for layer in layers]
    halves = [half for picture in pictures for half in np.split(picture, 2, 1)]
    Image.fromarray((np.clip(np.concatenate(halves), 0, 1) * 255).astype(np.uint8)).save(path)


if __name__ == "__main__":
    skyline, *layers = look_round(read_heights(), read_oaks())
    print(f"{math.degrees(skyline.min()):.1f} to {math.degrees(skyline.max()):.1f} degrees high, {(layers[2] > 0.5).mean():.1%} under trees")
    RAW.mkdir(parents=True, exist_ok=True)
    (RAW / "hills.bin").write_bytes(
        np.array([WIDE, TALL], np.uint32).tobytes() + b"".join(v.astype(np.float32).tobytes() for v in [skyline, *layers]))
    if len(sys.argv) > 1:
        draw(sys.argv[1], skyline, *layers)
