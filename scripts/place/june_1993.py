"""What grew along the creek on June 12, 1993, from the photograph taken from the air that morning.

The lidar has every tree as it was in 2021, and the lists in arroyo_mocho.py have what was cut down since
2010. In 1993 there was far less along the creek: most of the oaks were small or had not come up, and the
willows of 2012 were open gravel. Only the eucalyptus stood closer together. The photograph has leaves as
dark, and shadows too, which fall to the west of whatever casts them. Points are in meters to the east
and to the north, as in build.py.
"""

from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as nd
from shapely import contains_xy
from shapely.geometry import LineString, Polygon, box

import arroyo_mocho

PHOTO = Path(__file__).resolve().parents[2] / "references/aerial/1993-06-12-usgs-whole-walk.jpg"
# Where its corner is, by the edges of the roofs that were there then and still are, and how fine it is
CORNER, FINE = (-603.3, 329.0), 0.5
# Leaves and shadows are darker than this, of 255, and dry grass and gravel are lighter. The lawn is dark
# itself, so there it takes more.
DARK, DARK_ON_LAWN = 85, 60
# Brush throws no shadow to speak of, and is gray. What is as dark as this in the middle is a tree, however small.
SHADOW = 62
# The side of a crown toward the sun is as light as the grass, and the shadow is on the other side. So the
# middle of what is dark is this far to the west of the trunk, for each meter that the crown goes out.
CAST = 0.7
# This much of the ground is dark there if the crown went as far out then as it does now
FULL = 0.8

# The way from the park to the bridge, and the yards on either side. Past Peppertree Place there were about
# as many trees along the street in 1993 as there are now, and those are gone over one by one in arroyo.py.
REACH = box(-545, -140, 90, 45)
LAWN = arroyo_mocho.LAWN.union(box(-550, -140, -478, -96)).buffer(3)
# The water is as dark as leaves are
WATER = LineString([
    (-562, -12), (-552, -12), (-537, -16), (-522, -25), (-512, -32), (-502, -41), (-494, -51), (-486, -55.5), (-474, -54.5), (-466, -50), (-461, -41), (-454, -34),
    (-445, -28), (-434, -25.5), (-422, -23), (-407, -25), (-400, -30), (-392, -34), (-382, -36), (-362, -35.5), (-350, -36), (-342, -39.5), (-332, -40), (-317, -38),
    (-304, -36), (-296, -33.5), (-287, -30), (-277, -30), (-262, -32), (-252, -37), (-242, -41), (-232, -46), (-217, -53), (-202, -60), (-192, -65), (-180, -67),
    (-162, -68), (-142, -68.5), (-122, -68), (-102, -68), (-82, -68.5), (-62, -70), (-47, -71), (-32, -68), (-12, -63), (8, -57), (23, -53.5)]).buffer(4.2)
# The eucalyptus, all the way up to the back yards
GROVE = Polygon([(-138, -14), (-46, -10), (-41, -48), (-72, -48), (-108, -36), (-140, -32)])


class Photograph:
    """What was dark in it, for every half a meter from the corner given."""

    def __init__(self, west, north, shape):
        rows, columns = shape
        self.x, self.y = np.meshgrid(west + (np.arange(columns) + 0.5) * FINE, north - (np.arange(rows) + 0.5) * FINE)
        photo = nd.gaussian_filter(np.asarray(Image.open(PHOTO).convert("L")).astype(float), 1)
        c, r = round((west - CORNER[0]) / FINE), round((CORNER[1] - north) / FINE)
        self.light = photo[r : r + rows, c : c + columns]
        dark = nd.binary_opening(self.light < np.where(contains_xy(LAWN, self.x, self.y), DARK_ON_LAWN, DARK))
        self.dark = dark & ~contains_xy(WATER, self.x, self.y)

    def _round(self, x, y, wide):
        """The part of the grid round a point, and what of that is as close to it as this."""
        r, c = (self.y[0, 0] - y) / FINE, (x - self.x[0, 0]) / FINE
        out = wide / FINE + 1
        part = np.s_[max(0, int(r - out)) : max(0, int(r + out) + 2), max(0, int(c - out)) : max(0, int(c + out) + 2)]
        return part, np.hypot(self.x[part] - x, self.y[part] - y) < wide

    def crown(self, x, y, wide):
        """How much of the way out to its edge now a crown went then, and where its middle was."""
        part, close = self._round(x - CAST * wide, y, max(wide, 0.8))
        close &= self.dark[part]
        share = close.sum() * FINE**2 / (np.pi * max(wide, 0.8) ** 2)
        size = min(1.0, float(share / FULL) ** 0.5)
        if share < 0.12:
            return 0.0, (x, y)
        return size, (float(self.x[part][close].mean()) + CAST * wide * size, float(self.y[part][close].mean()))

    def others(self, where, crowns, least, most, apart=1.15):
        """What else was there: the middle of each, how far out it went and whether it was a tree, for all that
        is dark where it may be and that none of these crowns or their shadows account for."""
        rest = self.dark & where
        for x, y, wide in crowns:
            for west in (0, 0.35, CAST):
                part, close = self._round(x - west * wide, y, 1.15 * wide + 0.3)
                rest[part] &= ~close
        rest = nd.binary_opening(rest)
        found = []
        while True:
            deep = nd.distance_transform_edt(rest) * FINE
            r, c = np.unravel_index(deep.argmax(), deep.shape)
            if deep[r, c] + 0.25 < least:
                return found
            wide = float(min(most, deep[r, c] + 0.25))
            x, y = float(self.x[r, c]), float(self.y[r, c])
            part, close = self._round(x, y, max(wide, 1))
            found.append((x + CAST * wide, y, wide, bool(self.light[part][close].min() < SHADOW)))
            part, close = self._round(x, y, apart * wide)
            rest[part] &= ~close
