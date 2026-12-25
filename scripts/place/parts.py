"""Pieces that the houses built by hand are put together from."""

import math

import numpy as np

# How deep the board along the edge of a roof is
FASCIA = 0.2


class Parts(list):
    """Triangles, each with what it is of.

    A house that does not lie square to the map is built as if it did, round a middle that is its origin,
    and turned from there: by how many degrees to the left. Heights of walls and roofs are over the floor.
    """

    def __init__(self, floor, middle=(0, 0), turn=0):
        super().__init__()
        self.floor = floor
        self.middle, self.turn = middle, (math.cos(math.radians(turn)), math.sin(math.radians(turn)))

    def on_map(self, x, y):
        (a, b), (c, s) = self.middle, self.turn
        return a + c * x - s * y, b + s * x + c * y

    def put(self, what, *corners):
        """A flat piece, with its corners in order."""
        corners = [(*self.on_map(x, y), z) for x, y, z in corners]
        for k in range(1, len(corners) - 1):
            self.append((what, [corners[0], corners[k], corners[k + 1]]))

    def up(self, *corners, what="wall"):
        """The same with heights over the floor."""
        self.put(what, *((x, y, self.floor + h) for x, y, h in corners))

    def bar(self, a, b, across, deep, what="trim"):
        """A straight piece of wood from one point to another."""
        a, b = np.array(a, float), np.array(b, float)
        run = (b - a) / np.linalg.norm(b - a)
        side = np.cross(run, (0, 0, 1))
        side = side / np.linalg.norm(side) if np.linalg.norm(side) > 1e-6 else np.array([1.0, 0, 0])
        up = np.cross(side, run)
        ring = [side * across / 2 * i + up * deep / 2 * j for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        for p, q in zip(ring, ring[1:] + ring[:1]):
            self.put(what, tuple(a + p), tuple(b + p), tuple(b + q), tuple(a + q))
        for end in (a, b):
            self.put(what, *(tuple(end + p) for p in ring))

    def block(self, low, high, what="wall"):
        """A box that lies square, from its lowest corner to its highest. Nobody sees the bottom of it."""
        (a, b, c), (d, e, f) = low, high
        ring = [(a, b), (d, b), (d, e), (a, e)]
        for p, q in zip(ring, ring[1:] + ring[:1]):
            self.put(what, (*p, c), (*q, c), (*q, f), (*p, f))
        self.put(what, *((*p, f) for p in ring))

    def pane(self, a, b, low, high, what="glass", out=0.05):
        """A pane on a wall that faces to the right of the way from a to b."""
        a, b = np.array(a, float), np.array(b, float)
        run = (b - a) / np.linalg.norm(b - a)
        off = np.array([run[1], -run[0]]) * out
        a, b, floor = a + off, b + off, self.floor
        self.put(what, (*a, floor + low), (*b, floor + low), (*b, floor + high), (*a, floor + high))

    def window(self, a, b, low, high, shares=(1,), across=0, up=0, what="glass"):
        """A white frame on such a wall, with panes of these shares side by side, and thin bars over each."""
        a, b = np.array(a, float), np.array(b, float)
        run = (b - a) / np.linalg.norm(b - a)
        off = np.array([run[1], -run[0]]) * 0.05
        at = lambda t, h: (*(a + (b - a) * t + off), self.floor + h)
        self.pane(a, b, low, high, what, 0.03)
        for h in (low, high):
            self.bar(at(0, h), at(1, h), 0.12, 0.1, "pale")
        edges = np.r_[0, np.cumsum(shares)] / sum(shares)
        for t in edges:
            self.bar(at(t, low), at(t, high), 0.1, 0.1, "pale")
        for one, two in zip(edges, edges[1:]):
            for k in range(1, across + 1):
                t = one + (two - one) * k / (across + 1)
                self.bar(at(t, low), at(t, high), 0.035, 0.035, "pale")
            for k in range(1, up + 1):
                h = low + (high - low) * k / (up + 1)
                self.bar(at(one, h), at(two, h), 0.035, 0.035, "pale")

    def wall(self, line, top, foot=-0.6, what="wall"):
        """Walls of one height, from each point to the next."""
        for a, b in zip(line, line[1:]):
            self.up((*a, foot), (*b, foot), (*b, top), (*a, top), what=what)

    def slope(self, *corners):
        """One side of a roof: its two lower corners and then the upper ones, with a board along the lower edge."""
        self.up(*corners, what="roof")
        a, b = corners[:2]
        self.up((*a[:2], a[2] - FASCIA), (*b[:2], b[2] - FASCIA), b, a, what="trim")

    def gable(self, a, b, left, right, top, lows, out=0.45, past=(0.4, 0.4), ends=(True, True), wall="wall"):
        """A room under a roof of two sides, whose ridge goes from a to b.

        Left and right are how far the walls are from under the ridge, and lows how high the roof is over
        each. It hangs out past them, and past the walls at the ends if there are any.
        """
        a, b = np.array(a, float), np.array(b, float)
        run = (b - a) / np.linalg.norm(b - a)
        side = np.array([-run[1], run[0]])
        first, last = a - run * past[0], b + run * past[1]
        for hand, wide, low in ((1, left, lows[0]), (-1, right, lows[1])):
            foot, eave = side * hand * wide, side * hand * (wide + out)
            hang = low - (top - low) / wide * out
            self.slope((*(first + eave), hang), (*(last + eave), hang), (*last, top), (*first, top))
            self.wall([tuple(a + foot), tuple(b + foot)], low - 0.06, what=wall)
            for end, edge, walled in ((a, first, ends[0]), (b, last, ends[1])):
                if not walled:
                    continue
                self.up((*(end + foot), -0.6), (*end, -0.6), (*end, top - 0.06), (*(end + foot), low - 0.06), what=wall)
                self.up((*edge, top - FASCIA), (*(edge + eave), hang - FASCIA), (*(edge + eave), hang), (*edge, top), what="trim")

    def dormer(self, front, back, wide, low, top):
        """A little gabled window that looks out of a roof, from its front back into the slope."""
        front, back = np.array(front, float), np.array(back, float)
        self.gable(front, back, wide / 2, wide / 2, top, (low, low), out=0.12, past=(0.12, 0), ends=(True, False))
        run = (back - front) / np.linalg.norm(back - front)
        side = np.array([-run[1], run[0]]) * wide * 0.27
        self.window(tuple(front + side), tuple(front - side), low - 0.72, low - 0.04, up=1)

    def garage(self, a, b, high, what="pale", lights=4):
        """A garage door in such a wall as a pane is on, with a row of small windows along the top."""
        self.pane(a, b, 0.02, high, what, 0.04)
        a, b = np.array(a, float), np.array(b, float)
        for k in range(lights):
            one, two = (a + (b - a) * (k + t) / lights for t in (0.16, 0.84))
            self.pane(one, two, high - 0.48, high - 0.18, "glass", 0.055)
        for h in np.linspace(0, high, 5)[1:-1]:
            self.pane(a, b, h - 0.012, h + 0.012, "trim", 0.05)

    def pickets(self, a, b, high, height_at, every=0.15, what="pale"):
        """A picket fence that follows the ground."""
        a, b = np.array(a, float), np.array(b, float)
        length = np.linalg.norm(b - a)
        run = (b - a) / length
        at = lambda s, h: (*(a + run * s), float(height_at(*(a + run * s))) + h)
        for k in range(int(length / every)):
            s = (k + 0.5) * every
            self.put(what, at(s - 0.04, 0.06), at(s + 0.04, 0.06), at(s + 0.04, high - 0.05), at(s, high), at(s - 0.04, high - 0.05))
        for h in (0.25, high - 0.25):
            self.put(what, at(0, h - 0.04), at(length, h - 0.04), at(length, h + 0.04), at(0, h + 0.04))

    def bars(self, a, b, high, height_at, every=0.13):
        """A gate or a fence of black iron."""
        a, b = np.array(a, float), np.array(b, float)
        length = np.linalg.norm(b - a)
        at = lambda s, h: (*(a + (b - a) * s / length), float(height_at(*(a + (b - a) * s / length))) + h)
        for s in np.arange(every / 2, length, every):
            self.bar(at(s, 0.08), at(s, high), 0.018, 0.018, "iron")
        for h in (0.14, high - 0.16):
            self.bar(at(0, h), at(length, h), 0.035, 0.03, "iron")

    def masonry(self, line, high, height_at, thick=0.2, what="brick", step=2.5):
        """A low wall that goes down with the ground in steps."""
        for a, b in zip(line, line[1:]):
            a, b = np.array(a, float), np.array(b, float)
            length = np.linalg.norm(b - a)
            run = (b - a) / length
            side = np.array([-run[1], run[0]]) * thick / 2
            count = max(1, round(length / step))
            for k in range(count):
                p, q = a + run * length * k / count, a + run * length * (k + 1) / count
                ground = [float(height_at(*t)) for t in (p, q)]
                low, top = min(ground) - 0.3, sum(ground) / 2 + high
                ring = [p - side, q - side, q + side, p + side]
                for c, d in zip(ring, ring[1:] + ring[:1]):
                    self.put(what, (*c, low), (*d, low), (*d, top), (*c, top))
                self.put(what, *((*c, top) for c in ring))

    def ball(self, x, y, wide, high, foot, height_at, what="hedge", around=9, rings=5):
        """A bush clipped round, or what is dark inside of it, and the bare stem that it stands on if it has one."""
        ground = float(height_at(x, y))
        tall = high - foot
        at = lambda i, j: (x + wide / 2 * math.sin(math.pi * i / rings) * math.cos(6.2832 * j / around), y + wide / 2 * math.sin(math.pi * i / rings) * math.sin(6.2832 * j / around),
                           ground + foot + tall / 2 * (1 - math.cos(math.pi * i / rings)))
        for i in range(rings):
            for j in range(around):
                self.put(what, *([at(i, j), at(i, j + 1)] if i else [at(0, 0)]), *([at(i + 1, j + 1), at(i + 1, j)] if i + 1 < rings else [at(rings, 0)]))
        if foot:
            for lean in (-0.14, 0.12):
                self.bar((x + lean * 0.3, y + lean * 0.4, ground - 0.1), (x + lean * 1.6, y + lean, ground + foot + 0.2), 0.08, 0.08, "stain")

    def pillar(self, x, y, high, height_at, wide=0.42):
        """A square pillar of brick with a cap on it."""
        ground = float(height_at(x, y))
        half = wide / 2
        self.block((x - half, y - half, ground - 0.3), (x + half, y + half, ground + high), "brick")
        self.block((x - half - 0.03, y - half - 0.03, ground + high), (x + half + 0.03, y + half + 0.03, ground + high + 0.07), "brick")

    def paving(self, line, wide, height_at, what="brick"):
        """A walk that lies on the ground."""
        points, sides = [], []
        for a, b in zip(line, line[1:]):
            a, b = np.array(a, float), np.array(b, float)
            run = (b - a) / np.linalg.norm(b - a)
            count = max(1, round(np.linalg.norm(b - a) / 0.8))
            for k in range(count + (b[0] == line[-1][0] and b[1] == line[-1][1])):
                points.append(a + (b - a) * k / count)
                sides.append(np.array([-run[1], run[0]]) * wide / 2)
        rise = lambda p: float(height_at(*p)) + 0.05
        for p, q, s, t in zip(points, points[1:], sides, sides[1:]):
            self.put(what, *((*c, rise(c)) for c in (p - s, q - t, q + t, p + s)))
