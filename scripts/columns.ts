/// <reference types="node" />
import { gzipSync } from 'node:zlib';
import { COLUMN_FACTS, GUESS } from '../src/stream/columns.ts';

type Guess = [kind: keyof typeof GUESS, by?: number];
export type Plan = {
  values: ArrayLike<number>;
  /** Bytes to a number. */
  bytes: 1 | 2;
  /** The ways of guessing it to choose from. Whatever zips the smallest is taken. */
  guesses: Guess[];
};

const zipped = (bytes: Uint8Array) => gzipSync(bytes, { level: 9 }).length;

/** How far off each guess is, a byte of each number together, the low ones first. */
function difference(plans: Plan[], { values, bytes }: Plan, [kind, by = 0]: Guess) {
  const { length } = values;
  const out = new Uint8Array(length * bytes);
  const bits = bytes * 8;
  const beside = plans[by]?.values;
  for (let i = 0; i < length; i++) {
    let guess = 0;
    if (kind === 'before') guess = i < by ? 0 : values[i - by]!;
    else if (kind === 'beside') guess = beside![i]!;
    else if (kind === 'around') {
      const left = i % by ? values[i - 1]! : 0;
      const above = i < by ? 0 : values[i - by]!;
      guess = left + above - (i % by && i >= by ? values[i - by - 1]! : 0);
    }
    let value = values[i]!;
    if (kind !== 'none') {
      const off = ((value - guess) << (32 - bits)) >> (32 - bits);
      value = (off << 1) ^ (off >> 31);
    }
    out[i] = value;
    if (bytes === 2) out[length + i] = value >>> 8;
  }
  return out;
}

/** Writes columns for readColumns in src/stream/columns.ts, each guessed at in the best way there is. */
export function writeColumns(plans: Plan[]) {
  const facts = new Uint32Array(1 + plans.length * COLUMN_FACTS);
  facts[0] = plans.length;
  const parts = plans.map((plan, c) => {
    for (const value of [plan.values].flatMap((v) => [v[0]!, v[v.length - 1]!])) {
      if (value < 0 || value >= 256 ** plan.bytes)
        throw new Error(`${value} does not fit column ${c}`);
    }
    const tries = plan.guesses.map((guess) => ({ guess, data: difference(plans, plan, guess) }));
    const sizes = tries.map(({ data }) => zipped(data));
    const { guess, data } = tries[sizes.indexOf(Math.min(...sizes))]!;
    facts.set([plan.values.length, plan.bytes, GUESS[guess[0]], guess[1] ?? 0], 1 + c * COLUMN_FACTS);
    return data;
  });
  return Buffer.concat([new Uint8Array(facts.buffer), ...parts]);
}
