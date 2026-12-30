/**
 * Files of columns: every number of one sort together, then every number of the next. Told as how far
 * each is from a guess, they come out small and much alike, and a server that zips what it sends
 * makes a few times less of them. scripts/columns.ts writes them.
 */

/** What each number of a column is guessed from. */
export const GUESS = {
  /** Nothing. The column is as it was. */
  none: 0,
  /** The one so many before it. */
  before: 1,
  /** Its neighbors in a picture so many wide: left and above, less the one between those. */
  around: 2,
  /** The same row of another column. */
  beside: 3,
} as const;

/** For each column: how long it is, bytes to a number, what it is guessed from, and how many or which. */
export const COLUMN_FACTS = 4;

export type Column = Uint8Array<ArrayBuffer> | Uint16Array<ArrayBuffer>;

/** How many columns there are in a file. */
export const countColumns = (file: ArrayBuffer) => new Uint32Array(file, 0, 1)[0]!;

/** Reads a file one column at a time, for whoever has a frame to draw in between. */
export function* readColumns(file: ArrayBuffer): Generator<Column, void, void> {
  const columnCount = countColumns(file);
  const facts = new Uint32Array(file, 4, columnCount * COLUMN_FACTS);
  const columns: Column[] = [];
  let at = 4 + facts.byteLength;
  for (let c = 0; c < columnCount; c++) {
    const [length, bytes, guess, by] = facts.subarray(c * COLUMN_FACTS) as unknown as number[] as [
      number,
      number,
      number,
      number,
    ];
    const low = new Uint8Array(file, at, length);
    const high = bytes === 2 ? new Uint8Array(file, at + length, length) : undefined;
    at += length * bytes;
    const column: Column = high ? new Uint16Array(length) : new Uint8Array(length);
    if (high) for (let i = 0; i < length; i++) column[i] = low[i]! | (high[i]! << 8);
    else column.set(low);
    // Whichever way it is off, a small miss is a small number. A sum too large wraps round to fit.
    if (guess !== GUESS.none)
      for (let i = 0; i < length; i++) column[i] = (column[i]! >>> 1) ^ -(column[i]! & 1);
    if (guess === GUESS.before) {
      for (let i = by; i < length; i++) column[i]! += column[i - by]!;
    } else if (guess === GUESS.around) {
      for (let i = 1; i < by; i++) column[i]! += column[i - 1]!;
      for (let i = by; i < length; i++) {
        const above = column[i - by]!;
        column[i]! += i % by ? above + column[i - 1]! - column[i - by - 1]! : above;
      }
    } else if (guess === GUESS.beside) {
      const other = columns[by]!;
      for (let i = 0; i < length; i++) column[i]! += other[i]!;
    }
    columns.push(column);
    yield column;
  }
}
