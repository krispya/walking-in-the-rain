"""The power line along College Avenue, at the end of the walk, as the lidar has it."""

import numpy as np

# Where each pole stands, how high its top is above the sea, and the heights of the arms across it
POLES = [
    (34.4, 223.7, 166.9, (166.2,)), (70.5, 223.4, 166.7, (166.1, 163.1)), (79.6, 223.6, 166.0, (165.4, 162.9)), (126.4, 223.6, 165.9, (165.3, 163.1)),
    (166.2, 223.3, 169.0, (168.6, 167.1)), (206.1, 223.2, 167.1, (166.4,)), (253.0, 223.0, 169.0, (168.2, 167.0)), (198.6, 232.4, 168.3, (167.6, 165.9))]
# The wires, from pole to pole: how far across the street each is and how high, at every pole and then
# halfway to the next. Three on the arms, one lower down for the houses, and the telephone.
AT = (-20.0, 34.4, 70.5, 126.4, 166.2, 206.1, 253.0, 289.0)
WIRES = [
    ((222.6, 166.6), (222.45, 166.45), (222.1, 166.4), (222.6, 165.57), (222.3, 168.85), (222.16, 166.6), (221.74, 168.4), (222.33, 167.35)),
    ((223.9, 166.6), (223.9, 166.45), (223.7, 166.4), (223.2, 165.57), (222.95, 168.85), (223.4, 167.1), (223.0, 169.05), (223.66, 167.8)),
    ((225.1, 166.6), (225.05, 166.45), (224.8, 166.4), (225.05, 165.57), (224.36, 168.9), (224.35, 166.6), (224.05, 168.5), (224.57, 167.35)),
    ((222.6, 162.6), (222.5, 162.5), (222.5, 162.5), (223.05, 163.2), (222.84, 163.85), (222.6, 163.6), (222.5, 165.1), (222.4, 164.65)),
    ((223.2, 160.6), (223.2, 160.6), (223.25, 160.6), (223.25, 161.8), (223.3, 162.1), (223.3, 161.9), (223.1, 162.8), (223.1, 162.5))]
SAG = (0.9, 0.6, 1.15, 0.56, 0.57, 0.84, 0.47)


def wires(step=4.0):
    """Each wire as a line of points."""
    lines = []
    for wire in WIRES:
        line = []
        for a, b, (ya, za), (yb, zb), sag in zip(AT, AT[1:], wire, wire[1:], SAG):
            t = np.linspace(0, 1, max(2, round((b - a) / step)) + 1)
            line.append(np.c_[a + (b - a) * t, ya + (yb - ya) * t, za + (zb - za) * t - 4 * sag * t * (1 - t)][: None if b == AT[-1] else -1])
        lines.append(np.vstack(line))
    return lines
