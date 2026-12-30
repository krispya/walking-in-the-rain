"""The houses on the west side of the street, as they stood in September of 2007.

The sizes are the lidar's, which struck the same roofs in 2021. The fronts and the yards are from pictures
taken from the street in 2007, and the walks and drives from a photograph from the air of June 1993.
From the south: a brick wall that two yards share, a long white house with dormers behind the north half of it,
a house with a red tile roof and a round drive, and a house of gray boards on the far side of the flat-topped one.
"""

import numpy as np
from shapely.geometry import Point

from parts import Parts

# ---- The long white house: a high middle, a lower part to either side, and a garage at the north end

LONG = Point(-3, 26)
LONG_BASE = 154.02


def raise_long_house():
    out = Parts(LONG_BASE, (-3, 28), -8)
    # Each part has its ridge from the south to the north, so that its left is the west
    out.gable((1, -5.2), (1, 5.2), 6.0, 6.0, 9.85, (6.13, 6.13), past=(0.3, 0.3))
    out.gable((-0.2, -14.3), (-0.2, -5.2), 5.4, 6.7, 7.7, (6.1, 4.15), past=(0.3, 0))
    out.gable((1.3, 5.2), (1.3, 13.2), 3.5, 5.6, 7.25, (5.15, 4.35), past=(0, 0.3))
    out.gable((2.6, 13.2), (2.6, 17.2), 4.4, 4.0, 4.95, (2.85, 2.95), past=(0, 0.3))
    for v, front, low, top in [(v, 6.75, 7.0, 7.75) for v in (-4.0, -1.35, 1.3, 3.95)] + [(v, 5.0, 5.75, 6.4) for v in (-12.5, -9.7, -6.9, 7.2, 10.8)]:
        out.dormer((front, v), (front - 3.2, v), 1.25, low, top)
    # The porch before the middle, on white posts
    out.block((7.0, -4.3, LONG_BASE + 4.75), (9.6, 4.5, LONG_BASE + 5.05), "pale")
    for v in (-4.0, -1.3, 1.5, 4.2):
        out.block((9.2, v - 0.14, LONG_BASE - 0.3), (9.48, v + 0.14, LONG_BASE + 4.8), "pale")
    out.block((7.0, -4.3, LONG_BASE - 0.3), (9.6, 4.5, LONG_BASE + 0.32), "brick")

    def east(u, middle, wide, low, high, **more):
        out.window((u, middle - wide / 2), (u, middle + wide / 2), low, high, **more)

    for v in (-3.2, 3.4):
        east(7.0, v, 1.5, 0.95, 2.7, up=2, across=2, what="lit")
    out.pane((7.0, -0.35), (7.0, 0.65), 0.3, 2.45, "stain")
    for v in (-0.55, 0.85):
        east(7.0, v, 0.3, 0.4, 2.45, up=3)
    for v in (-13.0, -10.9, -8.7, -6.6):
        east(6.5, v, 0.95, 0.95, 2.6, up=1, what="lit" if v == -8.7 else "glass")
    for v in (6.8, 9.1, 11.6):
        east(6.9, v, 0.95, 0.95, 2.6, up=1)
    out.garage((6.6, 14.0), (6.6, 16.6), 2.2)
    return out


# ---- The wall along both yards, of brick with a pillar every few steps, and a clipped hedge behind it

WALL = [(13.75, 44.2), (14.0, 38.1), (14.25, 34.5), (14.5, 30.8), (14.75, 27.2)], [(14.9, 25.6), (15.35, 21.1), (16.1, 16.8), (16.9, 12.9)]
SOUTH_WALL = [(17.7, 9.8), (18.3, 6.1), (18.9, 2.5), (19.45, -0.5)], [(19.7, -1.9), (20.7, -5.6), (21.9, -9.2)]
# Where the rail along the road begins and ends, but for where people cross
RAILS = [[(23.35, -2.2), (24.7, -8.2)], [(27.1, -14.4), (30.6, -21.8), (32.3, -26.2)]]


def build_wall(height_at):
    out = Parts(0)
    for line in (*WALL, *SOUTH_WALL):
        out.masonry(line, 0.93, height_at)
        for x, y in line:
            out.pillar(x, y, 1.32, height_at)
    # The iron gate, and the brick walk in from it
    out.bars((14.77, 26.98), (14.88, 25.82), 1.25, height_at)
    out.paving([(16.2, 26.6), (12, 26.4), (6.6, 26.6)], 1.25, height_at)
    # A steel rail on posts, bent to a W, where the road goes up to the bridge
    for line in RAILS:
        for a, b in zip(line, line[1:]):
            a, b = np.array(a), np.array(b)
            count = max(1, round(np.linalg.norm(b - a) / 1.9))
            for k in range(count):
                p, q = (a + (b - a) * (k + t) / count for t in (0, 1))
                low, far = float(height_at(*p)), float(height_at(*q))
                out.block((p[0] - 0.07, p[1] - 0.07, low - 0.3), (p[0] + 0.07, p[1] + 0.07, low + 0.72), "stain")
                run = (b - a) / np.linalg.norm(b - a)
                side = np.array([run[1], -run[0]])
                for h, away in ((0.44, 0.09), (0.56, 0.09), (0.68, 0.09)):
                    out.bar((*(p + side * away), low + h), (*(q + side * away), far + h), 0.05, 0.1, "tin")
    # What the road is called, brown, over two white plates
    x, y = 21.3, -5.8
    low = float(height_at(x, y))
    out.bar((x, y, low - 0.2), (x, y, low + 3.0), 0.06, 0.06, "pale")
    out.block((x + 0.03, y - 0.3, low + 2.35), (x + 0.06, y + 0.3, low + 2.8), "stain")
    for h in (1.55, 1.95):
        out.block((x + 0.03, y - 0.23, low + h), (x + 0.06, y + 0.23, low + h + 0.34), "pale")
    return out


# ---- The house with the red tile roof: a high part across the north, and a low wing forward of it to the south

TILED = Point(-10, 79)
TILED_BASE = 153.66


def raise_tiled_house():
    out = Parts(TILED_BASE)
    out.gable((-16.2, 84.5), (1.1, 84.5), 3.5, 3.2, 7.8, (6.4, 6.5))
    out.gable((-11.6, 83.4), (-2.2, 83.4), 2.0, 4.9, 8.35, (7.6, 6.45))
    # Ridges from the south to the north
    out.gable((-5.6, 64.8), (-5.6, 79), 6.0, 3.5, 4.9, (2.75, 3.65), past=(0.4, 0))
    out.gable((-20.4, 84.5), (-16.2, 84.5), 3.0, 2.6, 5.2, (4.1, 4.2), past=(0.3, 0))
    out.block((-6.3, 70.4, TILED_BASE + 3), (-5.4, 71.2, TILED_BASE + 6.6), "brick")

    x = -2.1
    out.window((x, 73.4), (x, 74.7), 0.9, 2.35, (1, 1), what="lit")
    for y in (73.05, 74.8):
        out.pane((x, y), (x, y + 0.28), 0.85, 2.4, "stain", 0.06)
    # A fan of iron on the wall between the windows, where something once climbed
    for k in range(7):
        lean = (k - 3) * 0.17
        out.bar((x + 0.08, 75.75 + lean * 0.7, TILED_BASE + 0.8), (x + 0.08, 75.75 + lean * 1.4, TILED_BASE + 1.95), 0.02, 0.02, "iron")
    for h in (1.2, 1.7):
        out.bar((x + 0.08, 75.1, TILED_BASE + h), (x + 0.08, 76.4, TILED_BASE + h), 0.02, 0.02, "iron")
    out.window((x, 76.7), (x, 78.4), 0.45, 2.4, (1, 1), what="lit")
    out.window((1.1, 83.5), (1.1, 85.6), 4.2, 5.5, (1, 1), up=1)
    out.window((1.1, 83.5), (1.1, 85.6), 0.9, 2.3, (1, 1), up=1)
    # The door is in the corner between the two, where the brick walk ends
    out.pane((-1.6, 81.3), (-0.5, 81.3), 0.2, 2.35, "stain")
    for a in (-10.4, -7.6, -4.8):
        out.window((a, 78.5), (a + 1.3, 78.5), 5.0, 6.1, (1, 1))
    return out


def lay_tiled_yard(height_at):
    out = Parts(0)
    out.paving([(15.6, 81.1), (7, 81.0), (-0.4, 80.6)], 1.3, height_at)
    return out


# ---- The house of gray boards: one steep roof across, one back from it, and a glazed porch along the front

BOARDED = Point(-6, 135)
BOARDED_BASE = 153.57


def raise_boarded_house():
    out = Parts(BOARDED_BASE)
    out.gable((-9.2, 134.6), (1.1, 134.6), 4.6, 4.6, 9.0, (6.2, 6.2))
    out.gable((-6.1, 134.6), (-6.1, 144.0), 3.2, 3.4, 8.2, (6.35, 6.25), past=(0, 0.4))
    # The porch leans on it
    out.slope((5.2, 129.8, 3.2), (5.2, 139.8, 3.2), (1.1, 139.8, 4.2), (1.1, 129.8, 4.2))
    out.wall([(1.1, 130.1), (4.85, 130.1), (4.85, 139.5), (1.1, 139.5)], 3.25)
    for y in (130.1, 139.5):
        out.up((4.85, y, 3.2), (1.1, y, 3.2), (1.1, y, 4.15), what="wall")
    out.block((-4.6, 129.35, BOARDED_BASE - 0.5), (-3.8, 130.0, BOARDED_BASE + 9.9), "brick")
    # A bay beside the hedge, then the door
    out.block((4.85, 130.6, BOARDED_BASE - 0.4), (5.35, 133.5, BOARDED_BASE + 0.85))
    out.block((4.85, 130.6, BOARDED_BASE + 2.4), (5.4, 133.5, BOARDED_BASE + 2.55), "pale")
    out.window((5.35, 130.7), (5.35, 133.4), 0.9, 2.4, (0.7, 1.4, 0.7), what="lit")
    out.window((4.85, 134.4), (4.85, 136.4), 0.9, 2.3, (1, 1), up=1)
    out.pane((4.85, 137.3), (4.85, 138.25), 0.1, 2.2, "stain")
    for y in (131.6, 134.0, 136.4):
        out.window((1.1, y), (1.1, y + 1.1), 4.6, 5.9, up=1, what="lit" if y == 136.4 else "glass")
    for x in (-7.8, -1.6):
        out.window((x, 130.0), (x + 1.1, 130.0), 4.3, 5.6, up=1)
    return out


def lay_boarded_yard(height_at):
    out = Parts(0)
    out.paving([(14.1, 144.6), (11, 145.2), (8, 144.9), (5.8, 143.3), (5.2, 140.4), (5.2, 138.0)], 1.15, height_at)
    return out


# ---- What is planted in front: where, how far across and how high, and of what if not a green bush

SHRUBS = [
    # Beside the brick walk to the tiled house
    (15.5, 80.0, 0.7, 0.45), (13.0, 78.4, 1.3, 1.0), (15.2, 82.5, 0.9, 0.55), (15.1, 83.6, 0.8, 0.5),
    (14.6, 85.0, 2.3, 1.05), (14.1, 86.6, 2.5, 1.1), (15.2, 87.6, 1.9, 0.8), (11.6, 84.6, 2.0, 1.0), (10.2, 79.2, 1.5, 0.9),
    # and roses on the other side of the drive
    (13.6, 91.0, 1.2, 1.1, "garden"), (12.2, 92.4, 1.4, 1.3, "garden"), (13.8, 93.6, 1.3, 1.0, "pistache"), (12.4, 95.4, 1.5, 1.4, "garden")]
# Clipped round: the same, and how far up it begins where it stands on bare stems
CLIPPED = [
    (6.1, 23.7, 1.5, 1.2, 0.0), (6.8, 29.6, 1.6, 1.3, 0.0), (6.4, 21.2, 1.0, 0.9, 0.0), (7.0, 32.4, 1.1, 0.9, 0.0), (14.9, 79.3, 1.6, 1.2, 0.0), (14.7, 77.6, 1.5, 1.05, 0.0), (13.9, 83.7, 1.6, 1.45, 0.0)]
# Clipped flat: along what line, how wide and how high
HEDGES = [
    ([(12.85, 43.6), (13.2, 38), (13.5, 33), (13.8, 27.7)], 1.3, 1.38), ([(14.1, 25.2), (14.5, 21), (15.2, 16.8), (15.9, 13.4)], 1.3, 1.38),
    ([(10.6, 27.8), (9.8, 33), (8.6, 38)], 0.9, 0.85), ([(10.2, 25.0), (7.6, 22.4), (5.4, 20.2)], 0.9, 0.85),
    ([(5.6, 19.6), (4.4, 14.4)], 0.8, 0.8), ([(-1.35, 72.2), (-1.35, 79.0)], 0.9, 1.05)]
