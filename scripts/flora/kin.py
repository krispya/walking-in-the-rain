"""Trees made out of the leaves of others, larger or smaller than the lidar has them."""

import math

import numpy as np

import portraits
from grid import own_numbers
from species import BUSHES


def grown_to(leaves, foot, low, high, wide, rng):
    """The leaves of a tree as they were when it was smaller, or larger, than the lidar has it: from how high to how high, and how far out.

    They are as close together as they were, so there are fewer of them, or more."""
    up = leaves[:, 9]
    had = np.percentile(up, 1), np.percentile(up, 99), np.percentile(np.hypot(*(leaves[:, :2] - foot).T), 95)
    low, high, wide = (was if now is None else now for was, now in zip(had, (low, high, wide)))
    taller, wider = (high - low) / (had[1] - had[0]), wide / had[2]
    many = np.arange(round(len(leaves) * taller * wider))
    leaves = leaves[rng.permutation(len(leaves))[many % len(leaves)]]
    leaves[:, :2] = foot + (leaves[:, :2] - foot) * wider
    rise = low + (leaves[:, 9] - had[0]) * taller - leaves[:, 9]
    # Those that are there twice are beside themselves
    aside = rng.normal(0, 0.45, (len(leaves), 3)) * leaves[:, 7:8] * (many >= len(up))[:, None]
    leaves[:, :3] += aside + np.c_[np.zeros((len(leaves), 2)), rise]
    leaves[:, 9] += aside[:, 2] + rise
    return leaves


def as_seen(grove, clumps):
    """The same leaves, with as many as it takes on the trees whose size is known from a photograph."""
    trees = grove.trees
    for k, tree in trees.items():
        was_seen = portraits.crown((tree["x"], tree["y"]), float(grove.land.height_at(tree["x"], tree["y"])))
        is_its = clumps[:, 8] == k
        if was_seen and tree["H"] > 4 and is_its.any():
            its = grown_to(clumps[is_its], np.array([tree["x"], tree["y"]]), *was_seen, own_numbers(tree["x"], tree["y"], tree["H"]))
            print(tree["name"], "of", round(tree["H"], 1), "m was", np.round(its[:, 9].max(), 1), "m high, with", is_its.sum(), "clumps, now", len(its))
            tree.update(as_seen=True, H=float(its[:, 9].max()) + 0.3, R=float(np.percentile(np.hypot(*(its[:, :2] - [tree["x"], tree["y"]]).T), 90)))
            clumps = np.vstack([clumps[~is_its], its])
    return clumps


class Kin:
    """The trees as the laser struck them. What was cut down looked like whichever tree of its kind is most like it now."""

    def __init__(self, grove, clumps):
        self.grove, self.struck = grove, clumps
        self.trees = [k for k, t in grove.trees.items() if not t.get("planted")]
        self.as_struck = {k: dict(grove.trees[k]) for k in self.trees}
        self.count(clumps)

    def count(self, clumps):
        """How many clumps each tree has. One with too few of them is no model for another."""
        self.many = np.bincount(clumps[:, 8].astype(int), minlength=max(self.grove.trees) + 1)

    def like(self, name, a, b, high, wide, rng=None):
        """Plants one, with the leaves of whichever is most like it."""
        trees, struck_trees, as_struck, many = self.grove.trees, self.trees, self.as_struck, self.many
        rng = rng or own_numbers(a, b, high)
        k, base = self.grove.plant_one(name, a, b, high, wide)
        if high < 7 and name not in (*BUSHES, "liveOak", "valleyOak"):
            # A young tree is a ball of leaves, a little ragged, on a bare stem
            many_ = round(6.5 * wide * high * 0.62)
            rise, turn = 1 - 2 * (np.arange(many_) + 0.5) / many_, np.arange(many_) * 2.39996 + rng.random() * 6.283
            way_out = np.stack([np.cos(turn) * np.sqrt(1 - rise**2), np.sin(turn) * np.sqrt(1 - rise**2), rise], 1)
            deep = 0.62 + 0.4 * rng.random((many_, 1)) ** 0.6
            p = np.array([a, b, base + 0.64 * high]) + way_out * deep * [wide - 0.3, wide - 0.3, 0.34 * high]
            column = np.ones(many_)
            return np.c_[p, way_out * 0.92, 0.65 + 0.3 * rise, column * 0.8, column * k, p[:, 2] - base]
        alike = lambda t: abs(math.log(t["H"] / high)) + 0.6 * abs(math.log(t["R"] / t["H"] * high / wide)) + 0.004 * abs(t["away"] - trees[k]["away"])
        kin = BUSHES if name in BUSHES else (name,)
        model = min((j for j in struck_trees if as_struck[j]["name"] in kin and many[j] > min(9 * high * wide, max(many[i] for i in struck_trees if as_struck[i]["name"] in kin) - 1)), key=lambda j: alike(as_struck[j]))
        leaves, tree = self.struck[self.struck[:, 8] == model].copy(), as_struck[model]
        heart, turn = np.median(leaves[:, :2], 0), rng.random() * 6.283
        turned = np.array([[math.cos(turn), -math.sin(turn)], [math.sin(turn), math.cos(turn)]])
        out = (leaves[:, :2] - heart) @ turned.T
        leaves[:, :2] = np.array([a, b]) + out * wide / np.percentile(np.hypot(*out.T), 90)
        leaves[:, 2] = base + (leaves[:, 2] - self.grove.land.height_at(tree["x"], tree["y"])) * high / tree["H"]
        leaves[:, 3:5] = leaves[:, 3:5] @ turned.T
        leaves[:, 8], leaves[:, 9] = k, leaves[:, 9] * high / tree["H"]
        if trees[k]["away"] > 20 and leaves[0, 7] < 1:
            # Fewer and larger ones, where nobody comes close
            leaves = leaves[rng.random(len(leaves)) < 0.5]
            leaves[:, 7] *= 1.35
        return leaves
