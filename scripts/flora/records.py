"""The leaves and the wood as scripts/pack.ts reads them, in blocks of ground. In step with src/flora/load.ts and scripts/pack.ts."""

import numpy as np

from grid import block_at, packed
from species import KIND


def write_leaves(planting, path, rng):
    """Says which block each run of them is in, where it starts, and how many there are."""
    trees, clumps = planting.trees, planting.clumps
    block = block_at(clumps[:, 0], clumps[:, 1])
    kinds = np.array([KIND[trees[int(k)]["name"]] for k in clumps[:, 8]])
    order = np.lexsort((rng.random(len(clumps)), block))
    clumps, block, kinds = clumps[order], block[order], kinds[order]
    record = np.zeros(len(clumps), np.dtype([("p", "<u2", 3), ("kind", "u1"), ("size", "u1"), ("n", "i1", 3), ("open", "u1"), ("tree", "u1"), ("up", "u1"), ("spare", "u1", 2)]))
    px, ph, pz = packed(*clumps[:, :3].T)
    record["p"] = np.stack([px, ph, pz], 1)
    record["kind"], record["size"] = kinds, np.round(clumps[:, 7] * 50)
    record["n"] = np.round(np.stack([clumps[:, 3], clumps[:, 5], -clumps[:, 4]], 1) * 127)
    record["open"] = np.round(clumps[:, 6] * 255)
    record["tree"] = clumps[:, 8].astype(int) * 37 % 256
    record["up"] = np.round((clumps[:, 9] / np.array([trees[int(k)]["H"] for k in clumps[:, 8]])).clip(0, 1) * 255)
    path.write_bytes(record.tobytes())
    return [(int(b), int(s), int(n)) for b, s, n in zip(*np.unique(block, return_index=True, return_counts=True))]


def write_limbs(planting, path):
    """The same for the wood."""
    trees, limbs = planting.trees, planting.limbs
    wood = np.zeros(len(limbs), np.dtype([("a", "<u2", 3), ("ra", "<u2"), ("b", "<u2", 3), ("rb", "<u2"), ("kind", "u1"), ("tree", "u1"), ("spare", "u1", 2)]))
    for end, radius, slot, girth in ((0, 2, "a", "ra"), (1, 3, "b", "rb")):
        p = np.array([l[end] for l in limbs])
        wood[slot] = np.stack(packed(*p.T), 1)
        wood[girth] = np.round(np.array([l[radius] for l in limbs]) * 8192).clip(0, 65535)
    wood["kind"] = [KIND[l[4]["name"]] for l in limbs]
    # The same number as its leaves have, for the twigs to tell whose they are
    number = {id(tree): k * 37 % 256 for k, tree in trees.items()}
    wood["tree"] = [number.get(id(l[4]), 0) for l in limbs]
    middle = np.array([(l[0] + l[1]) / 2 for l in limbs])
    block = block_at(middle[:, 0], middle[:, 1])
    # In the order they grew, for most go on from the one before. See limbs.ts.
    order = np.argsort(block, kind="stable")
    wood, block = wood[order], block[order]
    path.write_bytes(wood.tobytes())
    return [(int(b), int(s), int(n)) for b, s, n in zip(*np.unique(block, return_index=True, return_counts=True))]


def trunks(planting):
    """Where the trunks are that somebody could walk into, and how far out each goes."""
    return [(round(float(t["x"]), 2), round(-float(t["y"]), 2), round(0.016 * t["H"] + 0.04, 2)) for t in planting.trees.values() if t["H"] > 5 and (t["away"] < 76 or 28 < t["x"] < 188 and 80 < t["y"] < 216) and (t["clumps"] or t["name"] == "fanPalm")]
