"""What grows here: the kinds, where each plant stands, and its wood and leaves.

The crowns of the trees are the lidar itself: a clump of leaves goes wherever it struck foliage. What it did
not strike, or what has been cut down since, is made like the others of its kind, and what a photograph shows of a
single tree is as it is there. All of it stands on the land, which knows nothing of it.
"""

from dataclasses import dataclass

import numpy as np
from scipy import ndimage as nd
from shapely import contains_xy, intersects, linestrings
from shapely.geometry import LineString, Point

import arroyo
import arroyo_mocho
import june_1993
import portraits
from boughs import grow_wood
from crowns import name_trees, tell_apart
from grid import COLS, NORTH, ROWS, WEST, cells, drawn
from grove import Grove
from kin import Kin, as_seen
from leaves import gum, island_leaves, struck_leaves, weeds, yard_leaves
from palms import find_palms
from parting import join_slices, part_beside, part_under, root_all
from shapes import look_up, shaped


@dataclass
class Planting:
    # The palms, as find_palms has them, whose fronds are drawn, and the one whose leaves are fans
    palms: list
    heads: list
    fan_palms: list
    # Every other plant by its number, all their leaves as in grove.py, their wood as in boughs.py, and how many leaves nothing held
    trees: dict
    clumps: np.ndarray
    limbs: list
    loose: int
    # Of every square: how high its leaves were struck, whether it is in the shade of any, and whether it was only in the shade of what is left out
    canopy: np.ndarray
    shading: np.ndarray
    bared: np.ndarray
    taken_away: np.ndarray


def under(clumps):
    """The ground that has leaves over it, higher than a person."""
    leaves = np.zeros((ROWS, COLS), bool)
    leaves[cells(*clumps[clumps[:, 9] > 2, :2].T)] = True
    return nd.binary_dilation(leaves, iterations=2)


def plant(land, rng):
    """Everything that grows on the land. The order matters: each draws the next of the same numbers."""
    palms, heads, index, canopy = find_palms(land)
    grove = Grove(land, rng)
    label, by_trunk, cypresses = tell_apart(canopy)
    shading, bared = name_trees(grove, palms, index, canopy, label, by_trunk, cypresses)
    clumps = as_seen(grove, np.concatenate(struck_leaves(grove, index, label, cypresses) + yard_leaves(grove)))

    # What the laser did not strike, or was cut down before it was there
    kin = Kin(grove, clumps)
    then = june_1993.Photograph(WEST, NORTH, (ROWS, COLS))
    in_thicket = [(name, *bush) for name, bushes in arroyo_mocho.THICKET.items() for bush in bushes if then.crown(*bush[:2], bush[3])[0] > 0.75]
    planted = [clumps] + [kin.like(*one, None if portraits.portrait(one[1:3], 0) else rng) for one in arroyo.PLANTED + in_thicket]
    print(len(planted) - 1, "after others of their kind,", sum(len(p) for p in planted[1:]), "clumps")
    gum_ground = contains_xy(june_1993.GROVE, then.x, then.y)
    gums = arroyo_mocho.GUMS + [(a, b, rng.uniform(24, 29), wide) for a, b, wide, _ in then.others(gum_ground, [(a, b, wide) for a, b, _, wide in arroyo_mocho.GUMS], 2.0, 4.4)]
    for one in gums:
        planted += gum(grove, *one)
    # The fans of a fan palm are drawn as the fronds of the others are, so only its trunk is grown here
    fan_palms = [palm for palm in [arroyo_mocho.FAN_PALM] if then.crown(*palm[:2], palm[3])[0]]
    for palm in fan_palms:
        grove.plant_one("fanPalm", *palm)
    planted += [weeds(grove, patch, canopy) for patch in arroyo_mocho.WEEDS]
    # and the bushes on the islands, which come last for all the others to keep their numbers
    planted += island_leaves(grove)
    shading |= drawn([Point(a, b).buffer(0.8 * wide) for a, b, _, wide in gums + [bush for _, *bush in in_thicket if bush[2] > 3]])
    clumps = np.concatenate(planted)
    clumps = clumps[np.isin(clumps[:, 8], list(grove.trees))]
    # Whoever looks after the path keeps it clear for people to walk under
    clumps = grove.cleared(clumps)
    print(len(clumps), "clumps of leaves")

    # Which of them belong together
    clumps, parted = part_under(grove, clumps)
    kin.count(clumps)
    clumps, slices = join_slices(grove, clumps)
    print(parted, "plants stood under others, and", slices, "were slices")
    clumps = root_all(grove, clumps)

    # Back to June of 1993, along the creek
    was_under = under(clumps)
    clumps = june_1993.go_back(grove, kin, then, gum_ground, clumps)
    # A tree does not reach over the path for a few leaves that hang low on the other side: that is a bare bough
    feet = np.array([[grove.trees[int(k)]["x"], grove.trees[int(k)]["y"]] for k in clumps[:, 8]])
    over_there = intersects(linestrings(np.stack([feet, clumps[:, :2]], 1)), LineString(land.route))
    clumps = clumps[~(over_there & (clumps[:, 9] < 3.6))]
    clumps = part_beside(grove, clumps)

    known_trees = look_up(grove, clumps)
    clumps = shaped(grove, clumps, known_trees, by_trunk)
    now_under = under(clumps)
    taken_away = was_under & ~now_under
    shading = shading & ~nd.binary_dilation(taken_away) | now_under
    limbs, clumps, kept = grow_wood(grove, clumps, known_trees)
    return Planting(palms, heads, fan_palms, grove.trees, clumps[kept], limbs, int((~kept).sum()), canopy, shading, bared, taken_away)
