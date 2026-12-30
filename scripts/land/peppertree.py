"""The houses at the corners of Peppertree Place, as they stood in September of 2007 and April of 2011.

The sizes are the lidar's, and the fronts and the yards are from pictures taken from the street. In June of
1993 only the brown ranch on the south corner was there: across from it was still an open field.
"""

import numpy as np
from shapely.geometry import Point

from parts import Parts

# ---- The white house on the north corner, with a chimney up its west wall and a room set askew over the porch

WHITE = Point(50, 85)
WHITE_BASE = 154.4


def raise_white_house():
    out = Parts(WHITE_BASE)
    z = lambda h: WHITE_BASE + h
    # Ridges from the west to the east, so that the left is the north
    out.gable((41.9, 88.0), (53.4, 88.0), 5.9, 5.6, 10.1, (6.45, 6.6))
    out.gable((53.4, 89.8), (58.4, 89.8), 4.7, 4.1, 9.3, (6.35, 6.7), past=(0, 0.4))
    out.gable((42.4, 79.3), (50.8, 79.3), 3.1, 3.3, 4.85, (3.4, 3.3), past=(0.4, 0))
    # and one from the south to the north, whose west side comes down lower over the porch
    out.gable((50.8, 72.9), (50.8, 80), 3.4, 3.7, 4.85, (3.8, 3.7), past=(0.4, 0))
    out.slope((41.9, 72.4, 2.72), (41.9, 76.2, 2.72), (47.4, 76.2, 3.75), (47.4, 72.4, 3.75))
    for y in (72.4, 76.0):
        out.up((41.9, y, 2.55), (47.4, y, 2.95), (47.4, y, 3.75), (41.9, y, 2.72), what="trim")
    # The chimney is boarded like the wall behind it
    out.block((41.1, 88.35, z(-0.5)), (41.95, 89.95, z(10.75)))
    out.block((41.02, 88.27, z(10.75)), (42.0, 90.03, z(10.95)), "pale")

    west = lambda x, high, low: ((x, high), (x, low))
    out.window(*west(41.9, 92.7, 91.2), 5.25, 5.95, (1, 1))
    out.window(*west(41.9, 87.4, 86.1), 5.85, 6.4, (1, 1))
    out.window(*west(41.9, 84.4, 83.5), 4.95, 6.35)
    out.window(*west(41.9, 87.6, 85.8), 0.95, 2.4, (1, 1), what="lit")
    out.window(*west(42.4, 82.0, 80.7), 2.35, 2.8, (1, 1))
    out.window(*west(42.4, 79.4, 78.0), 0.95, 2.1, (1, 1))

    # The room over the porch looks out to the corner through a window with a round top
    room = Parts(WHITE_BASE, (46.5, 77.9), 45)
    room.gable((0, 0), (8, 0), 2.8, 2.8, 8.3, (6.28, 6.28), past=(0.4, 0))
    room.window((0, 1.3), (0, -1.3), 4.0, 5.35, (0.7, 1.2, 0.7), up=0)
    arch = [(-0.05, 1.3 * np.cos(t), 5.45 + 0.78 * np.sin(t)) for t in np.linspace(0, np.pi, 9)]
    room.up(*arch, what="glass")
    for a, b in zip(arch, arch[1:]):
        room.bar((a[0], a[1], z(a[2])), (b[0], b[1], z(b[2])), 0.1, 0.12, "pale")
    for t in (np.pi / 3, 2 * np.pi / 3):
        room.bar((-0.06, 0, z(5.45)), (-0.06, 1.3 * np.cos(t), z(5.45 + 0.78 * np.sin(t))), 0.04, 0.05, "pale")
    out += room

    # The porch: a floor of boards, white posts, and a railing on the side to the street
    out.block((42.5, 72.9, z(-0.4)), (47.4, 76.0, z(0.32)), "pale")
    for x, y in ((42.7, 73.1), (42.7, 75.8), (45.0, 73.1), (47.2, 73.1)):
        out.block((x - 0.08, y - 0.08, z(0.3)), (x + 0.08, y + 0.08, z(2.95)), "pale")
    for h in (0.5, 1.2):
        out.bar((42.7, 73.1, z(h)), (42.7, 75.8, z(h)), 0.06, 0.06, "pale")
        out.bar((45.0, 73.1, z(h)), (47.2, 73.1, z(h)), 0.06, 0.06, "pale")
    for t in np.arange(0.15, 2.7, 0.15):
        out.bar((42.7, 73.1 + t, z(0.5)), (42.7, 73.1 + t, z(1.2)), 0.03, 0.03, "pale")
    for t in np.arange(0.15, 2.2, 0.15):
        out.bar((45.0 + t, 73.1, z(0.5)), (45.0 + t, 73.1, z(1.2)), 0.03, 0.03, "pale")
    out.block((43.0, 72.45, z(-0.4)), (44.8, 72.9, z(0.16)), "pale")
    # What is under it looks south
    out.window((42.9, 76.0), (44.0, 76.0), 0.9, 2.3, up=1, what="lit")
    out.pane((44.5, 76.0), (45.45, 76.0), 0.35, 2.4, "stain")
    out.window((45.9, 76.0), (47.0, 76.0), 0.9, 2.3, up=1, what="lit")
    out.window((48.6, 72.9), (50.6, 72.9), 0.9, 2.3, (1, 1), up=1, what="lit")
    out.garage((54.1, 85.7), (57.9, 85.7), 2.3)
    out.window((54.9, 85.7), (57.1, 85.7), 4.1, 5.4, (1, 1), up=1)
    return out


# ---- The next one along: one long low roof, a porch, and a garage that comes forward under a gable of shingles

PICKET = Point(72, 78)
PICKET_BASE = 155.05


def raise_picket_house():
    out = Parts(PICKET_BASE, (72.5, 79.5), -14)
    z = lambda h: PICKET_BASE + h
    out.gable((-4.8, -0.3), (7.0, -0.3), 6.4, 5.0, 6.7, (3.5, 4.2), past=(0.3, 0.4))
    out.gable((-9.6, 0.6), (-4.8, 0.6), 5.5, 5.6, 6.25, (3.5, 3.4), past=(0.4, 0))
    out.slope((-6.0, -9.5, 2.85), (-0.2, -9.5, 2.85), (-0.2, -5.3, 4.25), (-6.0, -5.3, 4.25))
    # The garage, with its ridge from the south to the north
    out.gable((3.5, -12.6), (3.5, -2), 3.4, 3.5, 5.15, (3.45, 3.4), past=(0.45, 0))
    out.up((1.1, -12.68, 3.3), (5.9, -12.68, 3.3), (3.5, -12.68, 4.55), what="pale")
    out.up((0.1, -13.05, 2.75), (7.0, -13.05, 2.75), (7.0, -12.6, 3.1), (0.1, -12.6, 3.1), what="roof")
    out.garage((1.0, -12.6), (6.0, -12.6), 2.3)
    for u in (0.55, 6.5):
        out.block((u - 0.08, -12.78, z(1.7)), (u + 0.08, -12.62, z(2.1)), "iron")
    out.window((-8.6, -5.0), (-7.4, -5.0), 0.95, 2.35, up=1)
    out.window((-4.7, -5.3), (-2.6, -5.3), 0.7, 2.3, (1, 1), across=1, up=2, what="lit")
    out.pane((-1.5, -5.3), (-0.6, -5.3), 0.1, 2.2, "pale", 0.05)
    out.pane((-1.3, -5.3), (-0.8, -5.3), 1.0, 2.0, "lit", 0.07)
    for u in (-5.8, -3.4, -0.9):
        out.block((u - 0.06, -9.3, z(-0.3)), (u + 0.06, -9.18, z(2.8)), "pale")
    out.block((-5.9, -9.3, z(-0.4)), (-0.2, -5.3, z(0.06)), "slab")
    return out


def lay_picket_yard(height_at):
    out = Parts(0)
    out.pickets((60.9, 64.0), (64.4, 62.35), 1.05, height_at)
    out.pickets((65.5, 61.85), (68.0, 60.65), 1.05, height_at)
    out.pickets((68.0, 60.65), (69.1, 65.9), 0.8, height_at)
    # An arbor over the gate, with roses up it
    low = float(height_at(65, 62.1))
    for x, y in ((64.45, 62.3), (65.45, 61.85)):
        out.bar((x, y, low - 0.2), (x, y, low + 2.35), 0.1, 0.1, "pale")
        out.bar((x + 0.25, y + 0.55, low - 0.2), (x + 0.25, y + 0.55, low + 2.35), 0.1, 0.1, "pale")
    for dx, dy in ((0, 0), (0.25, 0.55)):
        out.bar((64.2 + dx, 62.42 + dy, low + 2.35), (65.7 + dx, 61.73 + dy, low + 2.35), 0.1, 0.12, "pale")
    out.pickets((64.5, 62.28), (65.4, 61.88), 1.15, height_at)
    return out


# ---- The ranch on the south corner: brown plaster under a low gable to the street, and a wing north of it

RANCH = Point(49, 33)
RANCH_BASE = 154.5


def raise_ranch():
    out = Parts(RANCH_BASE)
    z = lambda h: RANCH_BASE + h
    out.gable((41.0, 29.6), (58.4, 29.6), 4.7, 5.3, 4.9, (3.2, 3.0), out=0.4, past=(0.6, 0.4))
    # Round a small court: a wing on the west, one on the north and one on the east with the garage in it
    out.slope((40.75, 41.55, 2.85), (40.75, 31.5, 2.85), (43.6, 31.5, 3.9), (43.6, 38.7, 3.9))
    out.slope((52.0, 41.55, 2.85), (40.75, 41.55, 2.85), (43.6, 38.7, 3.9), (52.0, 39.4, 3.5))
    out.up((43.6, 38.7, 3.9), (43.6, 31.5, 3.9), (46.4, 31.5, 2.9), (46.4, 37.4, 2.9), what="roof")
    out.up((43.6, 38.7, 3.9), (46.4, 37.4, 2.9), (52.5, 37.4, 2.9), (52.5, 39.4, 3.5), what="roof")
    out.gable((54.8, 31), (54.8, 41.2), 2.3, 3.6, 4.05, (3.25, 2.9), past=(0, 0.45))
    out.wall([(41.3, 34.3), (41.3, 41.1), (52.5, 41.1)], 2.85)
    out.block((49.4, 30.4, z(3.8)), (50.3, 31.1, z(5.75)), "brick")
    west = lambda x, high, low: ((x, high), (x, low))
    out.window(*west(41.3, 36.0, 35.1), 2.05, 2.6, (1, 1))
    out.window(*west(41.0, 32.9, 31.4), 1.95, 2.55)
    out.window(*west(41.0, 28.7, 27.0), 1.7, 2.55)
    # On the side to Peppertree Place
    for x in (48.6, 44.6):
        out.window((x, 41.1), (x - 1.5, 41.1), 1.3, 2.4, (1, 1), what="lit" if x == 44.6 else "glass")
    out.garage((57.3, 41.2), (52.7, 41.2), 2.2, "slab")

    # A wall of the same plaster round the yard beside the garage, with an arch through it edged with brick
    y, top = 41.0, 2.25
    ring = [(60.4 + 0.72 * np.cos(t), 1.35 + 0.62 * np.sin(t)) for t in np.linspace(np.pi, 0, 9)]
    for side in (y - 0.12, y + 0.12):
        out.up((58.4, side, -0.5), (59.68, side, -0.5), (59.68, side, top), (58.4, side, top))
        out.up((61.12, side, -0.5), (62.2, side, -0.5), (62.2, side, top), (61.12, side, top))
        for (a, h), (b, k) in zip(ring, ring[1:]):
            out.up((a, side, h), (b, side, k), (b, side, top), (a, side, top))
    for (a, h), (b, k) in zip(ring, ring[1:]):
        out.bar((a, y, z(h)), (b, y, z(k)), 0.34, 0.16, "brick")
    for x in (59.68, 61.12):
        out.bar((x, y, z(-0.4)), (x, y, z(1.4)), 0.34, 0.16, "brick")
    out.block((58.3, y - 0.2, z(top)), (62.3, y + 0.2, z(top + 0.14)), "brick")
    return out


def lay_ranch_yard(height_at):
    out = Parts(0)
    # Iron across the next drive, between two pillars
    out.pillar(62.6, 41.0, 1.75, height_at, 0.6)
    out.pillar(66.6, 39.4, 1.75, height_at, 0.6)
    out.bars((62.9, 40.9), (66.3, 39.55), 1.45, height_at, 0.16)
    out.masonry([(66.6, 39.1), (65.2, 35.2)], 0.75, height_at)
    return out


def lay_corner(height_at):
    """On the grass by the north corner: a box for the wires, and a thin post."""
    out = Parts(0)
    # The box is no taller than the hydrant: on a pad, under a lid that hangs over, with slats to let the heat out.
    # What stands out from it does so by a sixty-fourth of a metre, for corners are kept no finer.
    x, y, low = 37.05, 69.6, float(height_at(37.05, 69.6))
    out.block((x - 0.36, y - 0.36, low - 0.2), (x + 0.36, y + 0.36, low + 0.05), "slab")
    out.block((x - 0.24, y - 0.24, low), (x + 0.24, y + 0.24, low + 0.78), "tin")
    out.block((x - 0.275, y - 0.275, low + 0.78), (x + 0.275, y + 0.275, low + 0.835), "pale")
    out.block((x - 0.225, y - 0.225, low + 0.835), (x + 0.225, y + 0.225, low + 0.855), "pale")
    out.block((x - 0.258, y - 0.258, low + 0.765), (x + 0.258, y + 0.258, low + 0.78), "iron")
    out.block((x - 0.258, y - 0.258, low + 0.44), (x + 0.258, y + 0.258, low + 0.455), "tin")
    for k in range(5):
        h = low + 0.52 + 0.045 * k
        out.block((x - 0.258, y - 0.17, h), (x + 0.258, y + 0.17, h + 0.022), "tin")
        out.block((x - 0.17, y - 0.258, h), (x + 0.17, y + 0.258, h + 0.022), "tin")
    x, y, low = 35.75, 78.9, float(height_at(35.75, 78.9))
    out.bar((x, y, low - 0.2), (x, y, low + 2.3), 0.05, 0.05, "tin")
    return out


# On the pavement in front of them, against the grass. See scripts/hydrant.py.
HYDRANTS = [(35.5, 72.6)]

# ---- In the yards

SHRUBS = [
    # In front of the ranch
    (39.9, 38.9, 1.5, 1.5, "garden"), (40.0, 21.0, 2.8, 2.4, "garden"), (39.2, 18.6, 3.0, 2.6, "garden"), (38.0, 47.6, 2.2, 0.75, "coyoteBrush"), (39.6, 48.9, 1.8, 0.7, "coyoteBrush"),
    # Along the street before the white house, in front of its hedge
    *[(36.75 + 0.3 * np.sin(y * 2.1), y, 1.7, 1.0 + 0.25 * np.sin(y * 3.7), "garden") for y in np.arange(78.6, 95.5, 1.7)],
    (40.6, 90.6, 2.0, 3.4, "garden"), (40.8, 85.4, 1.3, 2.4, "garden"), 
    # Roses along the pickets
    (63.6, 63.2, 1.2, 1.1, "garden"), (66.2, 62.2, 1.3, 1.5, "garden"), (67.9, 62.6, 1.2, 1.2, "garden"), (68.4, 64.6, 1.1, 1.1, "garden"), (63.2, 74.0, 1.0, 1.2, "garden")]
# On the island in the mouth of the street: a green bush at the foot of the she-oak, and low brown ones
ON_ISLAND = [
    (44.3, 56.7, 1.5, 1.4, "hedge"), (38.5, 57.2, 0.9, 0.4, "coyoteBrush"), (40.0, 57.0, 1.1, 0.5, "coyoteBrush"), (41.7, 56.9, 1.0, 0.4, "coyoteBrush"), (47.4, 56.3, 0.8, 0.4, "coyoteBrush")]
# Clipped round: where, how far across and how high, and how far up it begins where it stands on bare stems
CLIPPED = [
    (39.4, 33.9, 2.1, 2.75, 0.85), (39.2, 36.4, 1.9, 1.35, 0.25), (39.5, 29.5, 1.8, 2.65, 0.8), (39.2, 26.6, 1.7, 1.25, 0.2), (39.4, 24.2, 2.1, 2.6, 0.8), (38.7, 41.0, 2.5, 1.35, 0.0), (39.9, 42.8, 1.9, 1.8, 0.0),
    (41.4, 76.6, 1.2, 1.1, 0.0), (43.4, 71.9, 1.3, 0.9, 0.0), (46.2, 71.8, 1.4, 1.0, 0.0), (49.6, 72.0, 1.5, 0.95, 0.0), (65.0, 69.9, 1.1, 0.8, 0.0)]
# and on the second island
CLIPPED_ON_ISLAND = [(82.6, 39.65, 2.4, 1.5, 0.0)]
HEDGES = [([(38.6, 95.6), (38.5, 87), (38.4, 79.3)], 1.5, 2.15)]
# A clump of yucca by the ranch
AGAVES = [(38.9, 31.9, 2.3), (39.3, 30.9, 2.5), (38.7, 30.7, 1.8)]
