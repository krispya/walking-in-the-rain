"""Arroyo Road, South L Street and the grounds of the church, as they were measured by hand.

The street map has these only as lines, and calls the road in to the church a footpath. This was read
off the lidar, whose brightness tells asphalt from concrete, off photographs from the air, and for the
church lot off a picture the church took over it from a drone, which is newer than both.

It is set back in time as far as anything can tell how it was: the yards and houses to September of 2007, and
the trees to photographs from the air of June 1993 and of 2010, before most of the cedars were cut down.

Everything is in the metres of survey.py, x to the east and y to the north. The photographs from the
air lie 1.2 m to the west of the lidar, and that has been put right here.
"""

import numpy as np
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union

# From the north to the south: how far north, then the edge of the asphalt on the west, the white line
# there, the yellow one in the middle, the white line on the east, and the curb
STREET = np.array([
    (222, 17.0, 19.5, 24.7, 29.7, 34.0), (152, 17.0, 19.5, 24.7, 29.7, 34.0), (137, 17.0, 20.9, 24.7, 29.7, 34.0), (100, 17.0, 20.9, 24.7, 29.7, 34.0), (60, 17.5, 20.9, 24.8, 29.7, 34.0), (45, 17.8, 20.9, 24.9, 29.7, 34.2),
    (32, 18.2, 21.5, 25.4, 29.9, 34.3), (24, 18.8, 22.2, 26.0, 30.3, 34.6), (16, 19.7, 23.2, 27.1, 31.2, 35.1), (8, 20.9, 24.6, 28.6, 32.7, 36.4),
    (2, 22.0, 25.9, 30.0, 34.2, 38.0), (-4, 23.4, 27.2, 31.4, 36.0, 40.2), (-10, 25.4, 28.9, 33.2, 38.3, 43.2), (-16, 28.2, 31.1, 35.3, 40.8, 46.3),
    (-22, 31.0, 34.3, 38.5, 43.8, 49.6), (-26.5, 32.6, 36.0, 40.7, 46.7, 51.0), (-38, 38.4, 42.2, 47.1, 52.9, 57.5), (-54.5, 46.7, 50.4, 56.3, 61.7, 66.7),
    (-68.5, 53.8, 58.6, 63.8, 69.0, 73.0), (-80, 59.5, 63.4, 67.8, 73.2, 76.7), (-99, 64.2, 67.5, 71.4, 76.8, 78.6)])
NORTH_END, SOUTH_END = STREET[0, 0], STREET[-1, 0]
# Where the street goes over the creek
BRIDGE = (-26.5, -68.5)


def across(column, y):
    """How far east something runs along the street, at some distance to the north."""
    return np.interp(y, STREET[::-1, 0], STREET[::-1, column])


def along(column, first, last, step=3.0, out=0.0):
    """A line that runs along the street, from one place to another."""
    steps = max(2, round(abs(first - last) / step) + 1)
    return [(float(across(column, y)) + out, float(y)) for y in np.linspace(first, last, steps)]


def strip(points, wide):
    return LineString(points).buffer(wide / 2, cap_style=2, join_style=2)


# ---- Peppertree Place, which opens wide on to the street

NORTH_CORNER = [(34.0, 76), (34.2, 72), (35.2, 69.2), (37.2, 67.4), (40, 66.6), (46, 65.6), (54, 64.0), (60, 61.6), (66, 58.6), (72, 54.6)]
SOUTH_CORNER = [(34.2, 41), (34.6, 45), (35.6, 48), (38, 50.2), (42, 51), (49, 50.8), (55, 48.6), (60, 45.6), (66, 41.4), (72, 37.6)]


def island(a, b, wide, wider=None):
    """The outline of an island in a street, round at either end, from the middle of one to that of the other."""
    ends = [Point(p).buffer(r, quad_segs=5) for p, r in ((a, wide), (b, wider or wide))]
    return [(round(x, 2), round(y, 2)) for x, y in ends[0].union(ends[1]).convex_hull.exterior.coords[:-1]]


# Trees do stand in the middle of this street, each on an island with a curb round it. The lidar has the
# islands fifteen centimeters over the asphalt, and the concrete of their edges brighter. The first parts the
# ways in and out of the mouth, under a tall she-oak that is in two of the pictures from 2007. The next has
# a lamp, a clipped bush and a tree on it in the one from 2011, and is wider at the end of the bush. The last
# is in the turning circle, and has a rim of concrete as wide as a walk.
MOUTH, TEAR = island((37.65, 57.25), (47.2, 56.35), 0.95), island((78.75, 41.3), (82.75, 39.6), 0.95, 1.4)
CIRCLE = island((113.5, 33.0), (113.5, 28.2), 3.0)
MEDIANS = [MOUTH, TEAR, CIRCLE]

# ---- The church: a road in from the street, the lot, and a drive between the palms to College Avenue

NORTH_CURB = [(34.1, 127.2), (35.0, 126.0), (36.5, 125.4), (50, 125.4), (58, 125.6), (66.6, 126.2), (70.6, 130.8), (70.9, 153)]
SOUTH_CURB = [(34.1, 117.0), (35.0, 118.0), (36.5, 118.4), (50, 118.5), (58, 119), (66.8, 120.0), (70.8, 115), (71.3, 101), (74, 97)]
LOT_NORTH = [(72.5, 153.6), (85, 153), (95, 152.5), (105, 152), (116, 151.9), (121, 154)]
LOT_SOUTH = [(74, 97), (88, 86.5), (100, 84.8), (130, 84), (150, 84)]
WALK_CURB = [(138.5, 154), (136, 148.5), (131.5, 143.5), (129.3, 139), (128.8, 134), (128.6, 117), (129.1, 111.6), (131.2, 109.3)]
WALK_CURB_EAST = [(131.2, 109.3), (150, 103.8)]
WALK_INNER = [(150, 108.5), (136, 112.5), (134, 118), (134, 140), (140, 147), (141.5, 153)]
DRIVE_WEST = [(121, 154), (126, 156.5), (131, 160.5), (136, 165.5), (141, 171.5), (147, 179.5), (153, 187), (159, 194.5), (165, 202), (168, 206.5), (169, 209.5)]
DRIVE_EAST = [(138.5, 154), (142, 160), (147, 167.5), (152, 175), (158, 184), (164, 192.5), (169, 200.5), (173.5, 207), (176, 209.5)]
ISLANDS = [
    [(77.6, 139), (80.4, 138.5), (78.2, 135)],
    [(119.2, 129.8), (124, 132.5), (124.3, 137.5), (122.3, 138.7)],
    [(118.6, 123.4), (121.8, 123.2), (124.4, 118), (123.8, 115)],
    [(121, 98.5), (124.5, 98.5), (124.3, 105), (122, 105)]]


def well(x, y, side=2.4, turned=40):
    """A square cut in the asphalt round a tree, set cornerwise to the rows of stalls."""
    return [(round(x + side * 0.7071 * float(np.cos(np.radians(turned + 90 * k))), 2), round(y + side * 0.7071 * float(np.sin(np.radians(turned + 90 * k))), 2))
            for k in range(4)]


# No tree of the lot grows out of the asphalt. Each has a well with a curb round it and bare earth inside:
# a square where two rows of stalls meet, and a wedge at the west end of a row. They are in the pictures
# from the air of 2023 and of now, after most of the trees had gone.
WELLS = [well(102.6, 135.1), well(100.2, 118.9), well(101.2, 103.3, 2.8),
         [(78.3, 124.3), (76.6, 118.6), (80.9, 119.6)], [(80.8, 104.0), (85.8, 102.8), (86.4, 99.8), (82.4, 98.8)]]
# and one tree comes up through the sidewalk across the street, where a square was left out of it
CUTS = [well(17.5, 28.6, 1.1, 45)]
# The asphalt between two gutters of concrete
WAY_IN = Polygon([(32, 119.7), (36.5, 119.7), (50, 119.8), (58, 120.3), (67.5, 121.3), (71.5, 116), (73, 116), (73, 130), (71, 130),
                  (66.5, 124.9), (58, 124.3), (50, 124.1), (36.5, 124.1), (32, 124.1)])
CHURCH_ROAD = Polygon([*NORTH_CURB, *reversed(SOUTH_CURB)]).buffer(0)
LOT = unary_union([
    Polygon([(70.9, 131.2), (70.9, 153.2), *LOT_NORTH, *WALK_CURB, *WALK_CURB_EAST[1:], *reversed(LOT_SOUTH), (71.3, 101), (70.8, 115), (72, 122)]).buffer(0),
    Polygon([*DRIVE_WEST, *reversed(DRIVE_EAST)]).buffer(0)]).difference(unary_union([Polygon(p) for p in ISLANDS + WELLS]))

# ---- What each part of the ground is

ASPHALT = [
    Polygon(along(1, NORTH_END, BRIDGE[0] - 4) + along(5, BRIDGE[0] - 1, NORTH_END)).buffer(0),
    Polygon(along(1, BRIDGE[1] + 1, SOUTH_END) + along(5, SOUTH_END, BRIDGE[1] + 1)).buffer(0),
    Polygon([*NORTH_CORNER, *reversed(SOUTH_CORNER), (33, 41), (33, 76)]).buffer(0),
    # The lane beside the house across the way
    Polygon([(-15, 50.2), (17.8, 50.2), (17.8, 54.2), (-15, 54.2)]),
    WAY_IN, LOT]
CONCRETE = [
    # Along the east side: against the curb, and wider past the corner
    *[Polygon([(34, a), (35.45, a), (35.45, b), (34, b)]) for a, b in ((76, 118), (126, 209))],
    LineString(NORTH_CORNER).buffer(1.5, single_sided=True, join_style=2),
    LineString([(x + 0.95, y) for x, y in along(5, 41, BRIDGE[0] + 1)]).buffer(0.95, cap_style=2),
    LineString(SOUTH_CORNER[:5]).buffer(-1.8, single_sided=True, join_style=2),
    # Along the west: behind a strip of grass, then up to the road, and down to the footbridge
    Polygon([(14.2, 62), (17, 62), (17, 92), (15.7, 93), (15.7, 207), (14.2, 207)]),
    Polygon([(14.2, 62), (17, 62), (17.7, 54.2), (17.8, 50), (18.1, 33), (18.7, 24), (19.6, 16), (16.6, 14), (15.6, 24), (14.8, 33), (14.6, 50), (14.2, 54)]),
    # The way in between the two brick walls
    strip([(20.6, 10.7), (13, 11.9)], 2.9),
    # Driveways and doorsteps
    Polygon([(17, 97.8), (2.5, 97.3), (0, 98.8), (-3.3, 98.4), (-3.3, 108.9), (7.2, 108), (10.3, 108.4), (13.4, 103), (17, 102)]), Polygon([(4, 114), (17, 114), (17, 116.8), (4, 116.8)]),
    Polygon([(15.4, 66.5), (9, 67), (5.5, 70), (3.8, 75), (3.6, 82), (5, 86), (9, 88.5), (15.4, 89)]).difference(
        Polygon([(13.6, 70), (10, 70.5), (7.5, 73), (6.5, 79), (7.5, 84), (10, 86), (13.6, 86)])),
    Polygon([(54.2, 63.5), (58.8, 62), (59.5, 87), (54.2, 87)]), Polygon([(62, 43), (71, 37.5), (71, 22), (62, 27)]),
    Polygon([(69.6, 66.9), (76.6, 65.2), (74.2, 55.8), (68.4, 59.4)]), Polygon([(52.4, 41.2), (57.6, 41.2), (58.4, 46.5), (52.6, 49.8)]),
    # The church: its gutters, its walk, and the lane between the old palms
    CHURCH_ROAD.difference(box(70, 80, 80, 160)),
    Polygon([*WALK_CURB, *WALK_CURB_EAST[1:], *WALK_INNER]).buffer(0), strip([(x + 0.75, y - 0.3) for x, y in DRIVE_EAST], 1.4),
    strip([(41.6, 200.4), (42.2, 199), (72.4, 153.4)], 2.8)]
# and what lies on an island
RIMS = [Polygon(CIRCLE).difference(Polygon(CIRCLE).buffer(-0.95))]
# Bare dirt between the wall and the road, on the way down to the footbridge
DIRT = [Polygon([(17.1, 13.2), (19.6, 14.6), (20.8, 8), (21.9, 2), (23.3, -4), (25.3, -10), (26.6, -13), (24.2, -13.5), (22.2, -8.5), (20.9, -5), (19.9, -1), (18.8, 4), (18, 9)])]
# Where all that is known by hand, and the street map is not asked
MEASURED = unary_union([box(12.5, -30, 72, 207.5), box(34, 84, 200, 206), Polygon(along(1, BRIDGE[1] + 3, SOUTH_END, out=-3) + along(5, SOUTH_END, BRIDGE[1] + 3, out=3))])
# What somebody waters and mows
LAWNS = [
    Polygon([(35.5, 126), (66.6, 126.6), (70.6, 131), (70.9, 154), *LOT_NORTH, *DRIVE_WEST[1:-1], (35.5, 208)]).buffer(0),
    Polygon([(35.5, 98), (71, 98), (70.8, 115), (66.8, 119.8), (35.5, 118.2)]),
    Polygon([(139, 154), (176, 208), (190, 208), (190, 180), (160, 160)]),
    Polygon([(35.5, 70), (54, 65.5), (54, 78), (44, 78), (35.5, 97)]),
    # In front of the ranch and the house with the pickets, and then across the street
    Polygon([(36.4, 10), (35.6, 30), (35.4, 44), (38, 49.4), (44, 50), (49, 49), (49, 41), (41, 41), (41, 12)]), Polygon([(60.5, 65), (68, 61.5), (69.5, 68), (66, 75), (61.5, 76)]),
    Polygon([(8, 14), (14.6, 14), (13.4, 44), (7, 44)]), box(4.9, 127.2, 14.2, 146)]
YARDS = [box(-40, -8, 13, 206), Polygon([(35.5, 67), (150, 20), (150, 80), (70, 97), (35.5, 97)]).buffer(0), Polygon([(38, 48), (76, 34), (60, 8), (62, -26), (54, -26), (43, -4)])]

# Beds with bark or bare earth in them
MULCH = [
    box(4.3, 104.6, 14.1, 113.7), box(4.3, 117, 14.1, 126.2), box(35.6, 77.6, 38, 96.5), Polygon([(37, 45.4), (39, 49.6), (45, 50.4), (49, 49.4), (49, 45), (42, 43.6)]),
    Polygon([(13.8, 76.5), (15.4, 76.5), (15.4, 89), (12.6, 86), (9, 86), (9, 82), (13, 80.2)]), box(11, 90, 14.1, 96.5),
    *[Polygon(p) for p in WELLS + CUTS + [MOUTH, TEAR]], Polygon(CIRCLE).buffer(-0.95)]

# ---- Paint on the road: its color, how wide, how long each dash is and how far it is to the next, and where

PAINT = [
    ("white", 0.12, None, along(2, NORTH_END, SOUTH_END)),
    *[("yellow", 0.1, None, along(3, NORTH_END, SOUTH_END, out=side)) for side in (-0.13, 0.13)],
    ("white", 0.12, None, along(4, 204.5, 183)), ("white", 0.12, (1.1, 3.7), along(4, 182, 127)), ("white", 0.12, None, along(4, 122, 78)),
    ("white", 0.12, (1.1, 3.7), along(4, 43, BRIDGE[0] + 1)), ("white", 0.12, None, along(4, BRIDGE[0], -88)),
    # Turning lanes and the crossing at College Avenue
    ("white", 0.12, None, [(27.4, 204.5), (27.4, 181)]), ("white", 0.3, None, [(20.9, 205.2), (33.4, 205.2)]),
    *[("white", 0.3, None, [(17.2, y), (33.8, y)]) for y in (207.4, 210.4)],
    # The gutters of the islands in Peppertree, which are of concrete and lie level with the asphalt
    *[("concrete", 0.42, None, [*Polygon(p).buffer(0.29).exterior.coords]) for p in (MOUTH, TEAR)],
    # Round the corner into Peppertree
    ("white", 0.12, None, [(38.6 - 3.2 * float(np.cos(t)), 58.5 + 7.5 * float(np.sin(t))) for t in np.linspace(0, np.pi / 2, 14)])]


def stalls(first, last, lines, low, high, lean):
    """Lines side by side that slant across a row, and lean so far from the low end to the high one."""
    return [("white", 0.1, None, [(float(x) - lean / 2, low), (float(x) + lean / 2, high)]) for x in np.linspace(first, last, lines)]


def hatched(corners, count):
    """An outline with bars across it, where nobody is to park."""
    a, b, c = (np.array(p) for p in corners)
    bars = [("white", 0.1, None, [tuple(a + (c - a) * t), tuple(b + (c - b) * t)]) for t in np.linspace(0.15, 0.85, count)]
    return [("white", 0.1, None, [*corners, corners[0]]), *bars]


PAINT += [
    # The row under the palms, two rows back to back, two more, and one along the far side
    *stalls(80.1, 108.5, 10, 146.2, 152.4, -3.4), *hatched([(109.8, 152.1), (113.3, 152.0), (113.1, 146.2)], 5),
    ("white", 0.1, None, [(80.6, 136.6), (120, 134.6)]), *stalls(82.3, 116.5, 12, 130.2, 141.2, 6.0),
    *hatched([(78.2, 134.8), (81.6, 134.7), (79.5, 131.8)], 3),
    ("white", 0.1, None, [(78.5, 119.6), (118.4, 118.0)]), *stalls(81.2, 119.2, 13, 112, 124.2, -7.0),
    ("white", 0.1, None, [(83, 103.8), (121, 102.4)]), *stalls(86, 118.5, 11, 98, 109, 6.0),
    # Blue, by the door
    *[("blue", 0.1, None, [(x, 108.9 - (x - 131.6) * 0.293), (x + 1.2, 103.6 - (x - 131.6) * 0.293)]) for x in np.arange(131.6, 149, 1.65)],
    # The curbs in front of it are painted too, and nobody is to stop by them
    ("yellow", 0.5, None, [(131.6, 109.6), (149.8, 104.25)])]


def round_the_wells(paint):
    """The same lines, each ending where it comes to a well or an island and going on past it."""
    wells = unary_union([Polygon(p).buffer(0.2) for p in ISLANDS + WELLS])
    out = []
    for color, wide, dashes, line in paint:
        left = LineString(line).difference(wells)
        out += [(color, wide, dashes, [(float(x), float(y)) for x, y in part.coords]) for part in getattr(left, "geoms", [left]) if part.length > 0.3]
    return out


PAINT = round_the_wells(PAINT)
# Where each arrow on the ground is, and which way it points: the way a compass would, but from the east
ARROWS = [(64.4, 123.6, 180), (64.6, 121.7, 0), (114, 144.5, 180), (114.5, 126.7, 180), (80.6, 128.7, 0), (122.8, 109.2, 165), (77.2, 100.8, -58)]

# ---- Low curbs that stand up from the asphalt. The church has painted most of its own red.

CURBS = [
    ("red", NORTH_CURB[2:6] + [(70.4, 130.6)]), ("plain", [(70.7, 131.2), (70.9, 153.2), *LOT_NORTH]), ("red", SOUTH_CURB[2:6] + [(70.7, 115.2)]), ("plain", SOUTH_CURB[6:]),
    ("red", WALK_CURB), ("plain", [(74, 97), *LOT_SOUTH[1:]]), ("plain", DRIVE_WEST[1:-1]), ("plain", DRIVE_EAST[1:-1]),
    *[("red" if k else "plain", [*p, p[0]]) for k, p in enumerate(ISLANDS)],
    *[("plain", [*p, p[0]]) for p in WELLS + MEDIANS],
    ("plain", along(5, 204, 128)), ("plain", along(5, 114, 75)),
    # The corners between these are ramps
    ("plain", [(36.4, 68.1), *NORTH_CORNER[3:]]), ("plain", [(36.7, 49.0), *SOUTH_CORNER[3:]]), ("plain", along(5, 41, BRIDGE[0] + 1))]

# ---- What stands beside it

# Boards as high as a person, between the yards of Peppertree Place and the church
FENCES = [
    [(61.5, 30), (54, 11)], [(42.4, 97.5), (58, 97.5)], [(61, 97.5), (70, 97.5)], [(60.8, 95), (58.5, 66)], [(39.1, 78.6), (42.2, 78.6)]]
# Lamps on black poles in the lot, and one over the street: where, how high, and which way its arm goes
# A lantern on a black post, on the second island of Peppertree Place: where, and how high
LANTERNS = [(78.75, 41.35, 5.2)]
LAMPS = [(120.9, 133.2, 7.0, None), (79.2, 137.2, 7.0, None), (122.2, 101.6, 7.0, None), (17.2, 58, 8.6, 0)]

# ---- Trees

# Canary Island date palms that are not in the rows
# How far out the heads of some went in 2007 and how far down from the top, by the photographs, for they were
# cut back before the lidar was flown. The first still had its old fronds on.
PALM_HEADS = {(41.5, 45.2): (4.2, 8.5), (48, 48): (4.0, 7.2), (40.4, 22.4): (3.9, 6.7)}
PALMS = [(67, 152.5), (70, 139.7), (69.2, 133.3), (70.5, 110.5), (69.2, 103.3), (68.2, 90.8), (77.2, 90.7), (41.5, 45.2), (48, 48), (40.4, 22.4), (60, 64.5), (-7.5, 99)]
# Where nothing stood that is lower than so many meters: the lidar has what has been planted there since
CLEARED = [
    (box(5, 13, 16.6, 44.5), 2.4), (Polygon([(35, 14), (41, 14), (41, 45), (35, 46)]), 5), (box(35.2, 77.5, 41.8, 86.5), 3), (box(35.2, 86.5, 42.4, 101), 30),
    # The bush on the island is put back by hand, and the tree over it had no boughs so low. Nor did the she-oak
    # on the corner hang over the house, or anything hide the feet of the birches
    (box(74.6, 36.6, 86.4, 47.4), 3.3), (box(35.2, 80.8, 50, 96), 30), (box(69.4, 30.6, 76.9, 38.2), 2.6),
    # and only low bushes stood in front of the pines
    (box(78.2, 27.8, 84.2, 34.4), 30),
    (box(4.3, 98, 14.8, 126.6), 30), (box(5.2, 78.6, 16, 90), 30), (box(9.3, 134.6, 19.6, 149), 30), (box(4.9, 134, 9.3, 149), 3), (box(76, 97, 126, 142), 30)]
# Trees that have been cut down since, by their crowns in the photographs: what, where, how high and how far
# out they went. Those of the lot had only just been planted.
PLANTED = [
    ("cedar", 94, 195, 13, 5.2), ("cedar", 109, 200, 12, 4.8), ("cedar", 77.5, 202, 11, 4.2), ("cedar", 71.5, 192, 10, 3.6), ("cedar", 98, 178.5, 11, 4.0), ("cedar", 121, 203.5, 10, 3.6),
    ("pistache", 78.6, 137.6, 4.4, 1.5), ("pistache", 102.6, 135.1, 5.0, 1.8), ("pistache", 122.4, 133.6, 4.2, 1.5), ("pistache", 79.8, 120.0, 4.6, 1.7), ("pistache", 100.2, 118.9, 4.8, 1.8),
    ("pistache", 121.2, 119.2, 4.6, 1.7), ("pistache", 82.0, 102.8, 4.2, 1.5), ("pistache", 101.2, 103.3, 5.0, 1.9), ("pistache", 123.2, 102.2, 4.4, 1.5),
    # Across the street: two with red leaves and a green one before the tan house, a dark one on the lawn
    # north of it, one before the tiled house, and one in the sidewalk by the iron gate
    ("pistache", 6.6, 110.6, 6.1, 2.2), ("pistache", 11.9, 124.4, 6.2, 2.3), ("garden", 9.0, 120.4, 6.6, 2.3), ("redwood", 11.2, 139.3, 10, 3.3), ("garden", 10.3, 83.7, 5.7, 2.1), ("garden", 17.5, 28.6, 8.2, 2.5),
    # and the birch further up the drive
    ("birch", 75.8, 29.0, 11.0, 2.3)]
# Crowns that the lidar has in pieces, or several as one, by the trunks that hold them up. Whatever lies mostly
# in the first belongs to whichever of the trunks is nearest: what each is, and where it comes out of the ground.
# The last number is for those that go up to a point: how much wider each is for every meter down from it.
BY_TRUNK = [
    # The she-oak on the corner, and the one on the island in the mouth of Peppertree, each with one stout trunk
    # that both pictures of 2007 have there
    (Polygon([(31.5, 66), (46.5, 65), (47.5, 78), (44, 84), (32, 83)]), [("sheoak", 37.3, 74.8)]),
    (box(39, 51.4, 52, 64), [("sheoak", 45.9, 56.5)]),
    # On the other two islands
    (box(74.6, 36.6, 86.4, 47.4), [("maple", 80.05, 40.85)]), (box(108.6, 25.6, 117.6, 36.2), [("garden", 113.4, 30.8)]),
    # White birches by the drive behind the ranch, and the four pines that stand over everything beyond them
    (box(69.4, 30.6, 76.9, 38.2), [("birch", 74.3, 34.3)]), (Polygon([(87, 11), (104, 11), (104, 25), (99, 31), (87, 31)]), [("pine", 94.1, 23.2, 0.21), ("pine", 97.7, 22.6, 0.21), ("pine", 97.3, 19.6, 0.21), ("pine", 92.8, 18.4, 0.21)]),
    # By the drive to the church: one at the corner of the street, and one on either side whose crowns meet over it
    (box(28.5, 119, 40.4, 134), [("cedar", 37.5, 126.8)]), (Polygon([(47, 115.8), (60.6, 115.8), (60.6, 129), (55, 130.6), (47, 130.6)]), [("cedar", 56.6, 126.6), ("cedar", 56.2, 117.3)])]
# What each of the rest is, by its shape in the lidar and its color from the air, with where its trunk
# comes out of the ground if that could be seen
TREES = [
    # Deodar cedars, in tiers, in front of the church and round it
    ("cedar", 44.0, 126.6), ("cedar", 51.8, 113.5), ("cedar", 46.3, 107.1), ("cedar", 66.9, 117.8, 63.2, 117.3),
    ("cedar", 65.2, 125.8, 63.4, 126.9), ("cedar", 49.4, 159.9), ("cedar", 55.1, 153.6), ("cedar", 62.8, 198.5), ("cedar", 143.3, 197.1), ("cedar", 127.0, 191.0), ("cedar", 128.5, 176.6),
    ("cedar", 116.5, 166.4), ("cedar", 160.0, 101.4), ("cedar", 170.8, 106.8), ("cedar", 185.3, 105.3), ("cedar", 88.6, 85.2),
    # and more of them across the street
    ("cedar", 8.0, 182.4), ("cedar", -13.0, 197.5), ("cedar", 9.0, 165.4),
    # She-oaks: tall, fine and drooping, on pale trunks
    ("sheoak", 59.3, 132.7, 60, 133), ("sheoak", 53.1, 98.7), ("sheoak", 63.6, 108.4, 64.2, 111),
    # and behind the brick wall
    ("sheoak", 16.7, -1.2, 16.9, -0.4),
    ("redwood", 10.6, 45.8), ("redwood", 121.3, 78.8), ("redwood", 11.4, 203.4), ("redwood", -20.2, 23.2),
    ("liveOak", 47.1, 10.9), ("liveOak", 40.8, 4.5), ("liveOak", 53.1, 1.9), ("liveOak", 20.0, -21.2), ("liveOak", 23.1, -13.2), ("liveOak", 11.1, 152.8),
    ("liveOak", -4.0, 156.0), ("valleyOak", 32.9, -35.0), ("valleyOak", 199.1, 138.9), ("valleyOak", 199.4, 128.7), ("valleyOak", 177.0, 72.5),
    ("garden", 2.2, 58.4), ("garden", 13.7, 74.8), ("pistache", 57, 47), ("cedar", 89.7, 167.7), ("cedar", 87.1, 188.9), ("cedar", 76.8, 176.4),
    # Behind the house across from the church, and beside it, brown at this time of year
    ("valleyOak", -17.0, 106.5), ("valleyOak", -9.0, 107.0), ("valleyOak", 8.0, 131.0)]
# She-oaks that stand in the open, with the sky between their plumes, by their trunks. Those by the church are close and dark.
OPEN = [(37.3, 74.8), (45.9, 56.5), (16.9, -0.4)]
# Italian cypresses, thin and close together round one house and a tall pair by another: where,
# how wide, and how high if they were higher than what is left of them
CYPRESSES = [(x, y, 1.0, None) for x, y in (
    (-8.3, 44), (-10.5, 41.8), (-13.2, 37.6), (-19.5, 33.4), (-20.5, 30.5), (-9, 33.5), (-10.5, 25.7), (6.5, 47), (6.9, 42.7), (6.7, 39.2), (6.2, 35.5), (6.4, 33.3),
    (8.5, 30.6), (7.4, 28.1), (6.6, 24.8), (6.3, 22.1), (3.4, 21.2), (3.2, 19.4), (2.8, 17.6), (2.4, 14.6))] + [(4.2, 47.9, 1.2, 17), (7, 45, 1.2, 16), (1.8, 86.7, 1.8, 18.5), (1.9, 83, 1.8, 18.5)]
# The part of town where the kind of a tree is never left to chance
TOWN = box(-60, -30, 215, 208)

# ---- Houses

# The color of the roof and of the walls of each, by its middle. The walls of those the photographs from
# the air do not show are a guess.
HOUSES = [
    (146, 127, "grey", "white"), (157, 151, "grey", "white"), (177, 136, "grey", "white"), (181, 90, "grey", "white"),
    (50, 85, "grey", "siding"), (72, 78, "grey", "siding"), (49, 33, "brown", "clay"), (71, 15, "brown", "tan"), (-10, 79, "red", "cream"), (-5, 116, "red", "taupe"), (-6, 135, "grey", "slate"),
    (-3, 26, "tan", "siding"), (-9, -7, "tan", "tan"), (170, 175, "red", "tan"), (187, 195, "light", "white")]
