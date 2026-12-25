"""The house across the street from the way into the church, as it stood in September of 2007.

It has two floors of tan plaster under a flat roof with a low wall round it, and behind that wall the top of an
older hipped roof, still red then. The north part stands forward, and in the corner beside it is a porch. Hedges
as high as a person, clipped flat, hide the yard to either side of the walk. The sizes are the lidar's.
"""

import numpy as np
from shapely.geometry import Point

from parts import Parts

HEART = Point(-5, 116)
# The front of each part, and where the one begins and the other ends, from south to north
FRONT, FORWARD = 1.65, 3.75
SOUTH, CORNER, NORTH = 108.95, 116.8, 122.0
BACK, FAR_BACK = -8.4, -15.6
# Over the ground: the floor, the tops of the two parts, and the roofs behind them
FLOOR, LOW_TOP, HIGH_TOP, ROOF = 0.48, 7.12, 7.4, 6.95
GROUND = 153.6

# Where, how far across and how high, and of what if not a green bush
SHRUBS = [
    # Against the house, and in the beds along the sidewalk
    (5.6, 113.0, 0.9, 1.0), (4.9, 118.0, 1.0, 2.5), (5.6, 123.4, 1.5, 1.8, "garden"),
    (12.6, 112.0, 1.9, 1.35), (13.2, 113.2, 1.4, 0.8), (13.5, 110.2, 1.3, 0.7, "coyoteBrush"), (12.4, 109.4, 1.5, 1.2, "pistache"), (13.4, 108.0, 1.2, 0.8, "garden"), (12.2, 107.2, 1.4, 1.1, "pistache"),
    (13.5, 106.2, 1.3, 0.7, "coyoteBrush"), (13.4, 104.6, 1.1, 0.7, "garden"), (12.6, 119.2, 1.6, 0.95, "coyoteBrush"), (12.9, 121.2, 2.1, 0.95), (13.3, 122.9, 1.3, 0.7, "coyoteBrush"), (12.4, 118.0, 1.0, 0.7, "garden"), (13.2, 124.8, 1.6, 0.9, "garden")]
# Along what line, how wide and how high
HEDGES = [
    ([(6.0, 113.1), (9.6, 113.1)], 1.0, 2.0), ([(9.7, 113.2), (9.7, 109.6)], 1.3, 2.05), ([(10.6, 109.2), (12.6, 105.0)], 1.0, 1.5),
    ([(6.0, 117.7), (9.4, 117.7)], 1.0, 1.95), ([(9.3, 118.0), (9.3, 125.8)], 1.3, 2.0), ([(13.2, 126.6), (4.4, 126.6)], 1.1, 1.65)]


def raise_house():
    """The triangles of the house, each with what it is of."""
    out = Parts(GROUND)
    z = lambda h: GROUND + h

    # ---- Walls, with a cap and a dark line under it

    def wall(a, b, top):
        a, b = np.array(a, float), np.array(b, float)
        run = (b - a) / np.linalg.norm(b - a)
        off = np.array([run[1], -run[0]])
        out.put("wall", (*a, z(-0.6)), (*b, z(-0.6)), (*b, z(top)), (*a, z(top)))
        for h, deep, wide, what in ((top, 0.13, 0.24, "wall"), (LOW_TOP - 0.57, 0.05, 0.05, "trim")):
            shift = off * (0.0 if what == "wall" else 0.02)
            out.bar((*(a + shift - run * 0.02), z(h)), (*(b + shift + run * 0.02), z(h)), wide, deep, what)

    south_part = [(BACK, 112.6), (BACK, SOUTH), (FRONT, SOUTH), (FRONT, CORNER)]
    north_part = [(FRONT, CORNER), (FORWARD, CORNER), (FORWARD, NORTH), (FAR_BACK, NORTH), (FAR_BACK, 112.6), (BACK, 112.6)]
    for line, top in ((south_part, LOW_TOP), (north_part, HIGH_TOP)):
        for a, b in zip(line, line[1:]):
            wall(a, b, top)
    # The higher part shows over the lower one all along
    out.put("wall", (FRONT, CORNER, z(ROOF - 0.2)), (FAR_BACK, CORNER, z(ROOF - 0.2)), (FAR_BACK, CORNER, z(HIGH_TOP)), (FRONT, CORNER, z(HIGH_TOP)))
    out.put("pale", *((x, y, z(ROOF)) for x, y in ((BACK, SOUTH), (FRONT, SOUTH), (FRONT, CORNER), (BACK, CORNER))))
    out.put("pale", *((x, y, z(ROOF)) for x, y in ((FAR_BACK, 112.6), (BACK, 112.6), (BACK, CORNER), (FAR_BACK, CORNER))))
    out.put("pale", *((x, y, z(ROOF + 0.1)) for x, y in ((FAR_BACK, CORNER), (FORWARD, CORNER), (FORWARD, NORTH), (FAR_BACK, NORTH))))

    # The hipped roof behind, and a chimney at the south end
    a, b, c, d = [(x, y, z(ROOF)) for x, y in ((-7.9, 109.9), (0.6, 109.9), (0.6, 116.7), (-7.9, 116.7))]
    west, east = (-4.9, 113.3, z(8.5)), (-2.4, 113.3, z(8.5))
    for side in ((a, b, east, west), (b, c, east), (c, d, west, east), (d, a, west)):
        out.put("roof", *side)
    out.block((-1.5, 108.75, z(-0.6)), (-0.7, 109.35, z(8.5)))

    # ---- Windows

    def facing_street(x, first, last, low, high, *rest, **more):
        out.window((x, first), (x, last), low, high, *rest, **more)

    facing_street(FRONT, 110.35, 112.15, 4.45, 5.95, (1, 1), up=1)
    facing_street(FRONT, 113.85, 116.5, 4.45, 5.95, (1, 1.25, 1), up=1, what="lit")
    facing_street(FRONT, 110.1, 112.8, 0.6, 2.85, (0.6, 1.2, 0.6), across=1, up=3, what="lit")
    # The tree hides what is in the north part, but for the corner of one window
    facing_street(FORWARD, 118.4, 121.0, 0.9, 2.75, (0.7, 1.2, 0.7), up=1)
    facing_street(FORWARD, 118.5, 120.9, 4.45, 5.95, (1, 1), up=1)
    # and those on the south side are a guess
    for first, low, high in ((-6.6, 4.45, 5.95), (-3.8, 4.45, 5.95), (-5.4, 0.9, 2.6)):
        out.window((first, SOUTH), (first + 1.5, SOUTH), low, high, (1, 1), up=1)

    # ---- The porch: a flat roof on square pillars, over the door, and four steps up to it

    first, last, edge = 113.3, CORNER, 4.15
    out.block((FRONT, first, z(3.0)), (edge, last, z(3.78)))
    for a, b in (((FRONT, first), (edge, first)), ((edge, first), (edge, last))):
        out.bar((*a, z(3.84)), (*b, z(3.84)), 0.2, 0.12, "wall")
    out.put("wall", *((x, y, z(2.98)) for x, y in ((FRONT, first), (edge, first), (edge, last), (FRONT, last))))
    for y in (first, last - 0.5):
        out.block((edge - 0.55, y, z(-0.4)), (edge - 0.03, y + 0.5, z(3.0)))
        out.block((edge - 0.62, y - 0.07, z(-0.4)), (edge + 0.9, y + 0.57, z(0.62)))
    out.block((FRONT, first, z(-0.4)), (edge + 0.2, last, z(FLOOR)), "slab")
    for k in range(3):
        out.block((edge, first + 0.55, z(-0.4)), (edge + 0.5 + 0.34 * k, last - 0.55, z(FLOOR - 0.12 * (k + 1))), "slab")
    # The door is of brown wood, and the windows beside it are dark
    out.pane((FRONT, 115.3), (FRONT, 116.3), FLOOR + 0.02, 2.55, "stain")
    facing_street(FRONT, 113.9, 115.0, FLOOR + 0.5, 2.5, (1, 1), up=1)
    return out
