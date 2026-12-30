"""The squares that the surveys are laid out in, and what they have in each.

Everything is in meters to the east and to the north. A square is half a meter, the rows go from the north
and the columns from the west.
"""

import math
from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageDraw
from shapely.geometry.base import BaseGeometry

import survey

WEST, EAST, SOUTH, NORTH = survey.AREA
CELL = 0.5
COLS, ROWS = int((EAST - WEST) / CELL), int((NORTH - SOUTH) / CELL)
# What the app draws goes in blocks of ground, so that what is out of sight can be left out
BLOCK = 32
# Numbers of its own for whatever stands somewhere, so that nothing else changes when it does
own_numbers = lambda *where: np.random.default_rng([int(abs(v) * 100) for v in where])


def cells(x, y):
    return ((NORTH - np.asarray(y)) / CELL).astype(int).clip(0, ROWS - 1), ((np.asarray(x) - WEST) / CELL).astype(int).clip(0, COLS - 1)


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


def packed(x, y, h):
    """Whole numbers for the app to read. In step with unpack() in src/place/load.ts."""
    return (np.round((np.asarray(x) - WEST) * 64).clip(0, 65535).astype(np.uint16),
            np.round((np.asarray(h) - 140) * 256).clip(0, 65535).astype(np.uint16),
            np.round((NORTH - np.asarray(y)) * 64).clip(0, 65535).astype(np.uint16))


def block_at(x, y):
    """Which block of ground something is in."""
    return ((x - WEST) // BLOCK).astype(int) + ((NORTH - y) // BLOCK).astype(int) * math.ceil((EAST - WEST) / BLOCK)


@dataclass
class Land:
    """What the surveys have of the ground and of what is built on it, for whatever grows there to go by."""

    # Every point of the lidar: where it is, how high over the ground, in which square, and whether it may be a leaf
    x: np.ndarray
    y: np.ndarray
    tall: np.ndarray
    row: np.ndarray
    col: np.ndarray
    leafy: np.ndarray
    # Of every square: how high the ground is, how high the roof over it is, whether anything is built there, and whether it is asphalt
    ground: np.ndarray
    roof: np.ndarray
    solid: np.ndarray
    curb: np.ndarray
    # how green and how bright it is from the air, and how far it is from the walk and from the creek
    green: np.ndarray
    bright: np.ndarray
    from_route: np.ndarray
    from_creek: np.ndarray
    # and whether it is along the creek where the public walks, in the park, round the church, in the town, or on the bank that is mown
    wild: np.ndarray
    park: np.ndarray
    church: np.ndarray
    town: np.ndarray
    mown: np.ndarray
    # All the streets and sidewalks
    paved: BaseGeometry
    # The walk, a point for every meter of it, and four times as many with how high the path is at each
    route: np.ndarray
    way: np.ndarray
    way_high: np.ndarray

    def height_at(self, x, y):
        return self.ground[cells(x, y)]
