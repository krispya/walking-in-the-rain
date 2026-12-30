"""What grew along the creek on June 12, 1993, from the photograph taken from the air that morning, and how all of it is taken back to then.

The lidar has every tree as it was in 2021, and the lists in arroyo_mocho.py have what was cut down since
2010. In 1993 there was far less along the creek: most of the oaks were small or had not come up, and the
willows of 2012 were open gravel. Only the eucalyptus stood closer together. The photograph has leaves as
dark, and shadows too, which fall to the west of whatever casts them. Points are in meters to the east
and to the north, as in build.py.
"""

import math
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as nd
from shapely import contains_xy
from shapely.geometry import LineString, Point, Polygon, box

import arroyo_mocho
import wood as growth
from grid import cells, own_numbers
from species import BUSHES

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


def go_back(grove, kin, then, gums, clumps):
    """Everything along the creek as it was then: smaller, or not there, and what stood there that does not now. The eucalyptus are left as they are."""
    land, trees = grove.land, grove.trees
    natural_ground = land.wild | land.park
    gone, smaller, drop, anew = 0, 0, np.zeros(len(clumps), bool), []
    for k, tree in trees.items():
        here = np.array([tree["x"], tree["y"]])
        if tree.get("planted") or tree.get("as_seen") or tree["name"] in ("cypress", "sheoak", *growth.SPIRES) or not REACH.contains(Point(here)):
            continue
        its = np.flatnonzero(clumps[:, 8] == k)
        size, there = then.crown(*here, tree["R"])
        if land.from_creek[cells(*here)] < 4:
            # Brush, at least. What is dark at the edge of the water may be the water.
            size, there = max(size, min(1, 2.6 / tree["H"])), here
        elif tree.get("set"):
            size, there = max(size, 0.6), here
        high, wide = tree["H"] * size, tree["R"] * size
        natural, by_water = natural_ground[cells(*here)], land.from_creek[cells(*here)] < 12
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
            clumps[its, 2] = land.height_at(*clumps[its, :2].T) + clumps[its, 9]
            drop[its] = own_numbers(*here, tree["H"]).random(len(its)) > size**1.6
            tree.update(x=float(there[0]), y=float(there[1]), H=high, R=wide)
            smaller += 1
    # Of what is as large as it was, some was hardly struck at all, and would be a few leaves on poles
    struck_now = np.bincount(clumps[~drop, 8].astype(int), minlength=max(trees) + 1)
    for k in np.flatnonzero(struck_now):
        tree = trees[k]
        r, c = cells(tree["x"], tree["y"])
        if tree.get("planted") or tree["away"] > 45 or not natural_ground[r, c] or not 1.2 < tree["H"] < 5 or struck_now[k] > 5 * tree["H"] * tree["R"] and struck_now[k] > 12:
            continue
        drop[clumps[:, 8] == k] = True
        if struck_now[k] > 4:
            anew.append((tree["name"] if tree["name"] in (*BUSHES, "liveOak", "valleyOak") else "willow", tree["x"], tree["y"], tree["H"], max(tree["R"], 0.4 * tree["H"])))
    clumps = np.concatenate([clumps[~drop], *(kin.like(*one) for one in anew)])
    # and what stood there then and does not now: young trees, and brush
    room = natural_ground & grove.unpaved & (land.from_route < 70) & (land.from_route > 1.4) & (land.from_creek > 3) & (land.roof == 0) & ~gums & contains_xy(REACH, then.x, then.y)
    standing = np.unique(clumps[:, 8]).astype(int)
    young, saplings = [], 0
    for a, b, wide, is_tree in then.others(room, [(trees[k]["x"], trees[k]["y"], trees[k]["R"]) for k in standing], 1.1, 3.4):
        r, c = cells(a, b)
        draw = (math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1
        if land.from_route[r, c] < 1 + 0.5 * wide:
            continue
        if is_tree:
            # The smaller, the taller for its width
            name, high = "willow" if land.from_creek[r, c] < 12 else "liveOak" if draw < 0.6 else "valleyOak", 1.7 * wide + 1.2
        else:
            name, high = "muleFat" if land.from_creek[r, c] < 14 else "coyoteBrush" if draw < 0.7 else "elder", 1.35 * min(wide, 2)
        young.append(kin.like(name, a, b, high, wide))
        saplings += is_tree
    clumps = grove.cleared(np.concatenate([clumps, *young]))
    print("In 1993", gone, "were not there,", smaller, "were smaller, and", saplings, "young trees and", len(young) - saplings, "bushes stood there that do not now")
    return clumps
