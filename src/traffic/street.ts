export type Street = ReturnType<typeof createStreet>;

/** Measures the middle of a street. Across is to the right of whoever goes the way it is drawn. */
export function createStreet(points: readonly (readonly [x: number, z: number])[]) {
  const starts = [0];
  for (let i = 1; i < points.length; i++) {
    const [[ax, az], [bx, bz]] = [points[i - 1]!, points[i]!];
    starts.push(starts[i - 1]! + Math.hypot(bx - ax, bz - az));
  }
  const last = points.length - 2;

  return {
    length: starts.at(-1)!,
    /** Where it is after so many metres. Past either end it goes straight on. */
    pointAt(along: number, across = 0): [x: number, z: number] {
      let i = 0;
      while (i < last && starts[i + 1]! < along) i++;
      const [[ax, az], [bx, bz]] = [points[i]!, points[i + 1]!];
      const wide = starts[i + 1]! - starts[i]!;
      const [dx, dz] = [(bx - ax) / wide, (bz - az) / wide];
      const s = along - starts[i]!;
      return [ax + dx * s - dz * across, az + dz * s + dx * across];
    },
    /** How far along it and how far across from it a point is. */
    nearest(x: number, z: number) {
      let best = { along: 0, across: Infinity };
      for (let i = 0; i <= last; i++) {
        const [[ax, az], [bx, bz]] = [points[i]!, points[i + 1]!];
        const wide = starts[i + 1]! - starts[i]!;
        const [dx, dz] = [(bx - ax) / wide, (bz - az) / wide];
        const s = Math.min(wide, Math.max(0, (x - ax) * dx + (z - az) * dz));
        const away = Math.hypot(x - ax - dx * s, z - az - dz * s);
        if (away >= Math.abs(best.across)) continue;
        const side = (z - az) * dx - (x - ax) * dz < 0 ? -1 : 1;
        best = { along: starts[i]! + s, across: away * side };
      }
      return best;
    },
  };
}
