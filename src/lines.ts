import type { Line } from "./backend";

/** A row of the side-by-side diff: a line from before the task, the line that took its place, or both. */
export interface Row {
  old?: Line;
  new?: Line;
}

/** Characters of a line, from the first to before the second. */
export type Range = [from: number, to: number];

/** Longer lines are compared whole: finding their words takes too long to be worth it. */
const MAX_WORDS = 200;
/** Two lines with less in common than this are not the same line changed, but two lines. */
const ALIKE = 0.4;

/**
 * Puts the lines of a hunk side by side. A line that stayed is on both sides.
 * Removed lines pair up, in order, with the added lines that follow them.
 */
export function rows(lines: Line[]): Row[] {
  const rows: Row[] = [];
  let at = 0;
  while (at < lines.length) {
    const line = lines[at];
    if (line.old !== null && line.new !== null) {
      rows.push({ old: line, new: line });
      at += 1;
      continue;
    }
    const removed = [];
    for (; lines[at]?.new === null; at += 1) removed.push(lines[at]);
    const added = [];
    for (; lines[at]?.old === null; at += 1) added.push(lines[at]);
    for (let i = 0; i < Math.max(removed.length, added.length); i += 1) {
      rows.push({ old: removed[i], new: added[i] });
    }
  }
  return rows;
}

/** Words, runs of spaces, and every other character alone. */
const words = (text: string) => text.match(/[\p{L}\p{N}_]+|\s+|./gsu) ?? [];

/**
 * What changed between two versions of a line, as ranges of each. Nothing if
 * the lines are too different for that to help, or the same.
 */
export function changed(before: string, after: string): { old: Range[]; new: Range[] } | undefined {
  if (before === after) return undefined;
  const a = words(before);
  const b = words(after);
  if (a.length > MAX_WORDS || b.length > MAX_WORDS) return undefined;

  // The longest run of words that both have, counted from the end of each.
  const common = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      common[i][j] = a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
    }
  }

  const result = { old: [] as Range[], new: [] as Range[] };
  const add = (ranges: Range[], from: number, length: number) => {
    const last = ranges.at(-1);
    if (last?.[1] === from) last[1] += length;
    else ranges.push([from, from + length]);
  };
  let [i, j, oldAt, newAt, kept] = [0, 0, 0, 0, 0];
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      if (a[i].trim()) kept += a[i].length;
      oldAt += a[i++].length;
      newAt += b[j++].length;
    } else if (j === b.length || (i < a.length && common[i + 1][j] >= common[i][j + 1])) {
      add(result.old, oldAt, a[i].length);
      oldAt += a[i++].length;
    } else {
      add(result.new, newAt, b[j].length);
      newAt += b[j++].length;
    }
  }
  const size = (text: string) => text.replace(/\s/g, "").length;
  return kept >= ALIKE * Math.max(size(before), size(after)) ? result : undefined;
}

/** What changed inside each line of a hunk that took the place of another, or was replaced. */
export function changedIn(lines: Line[]) {
  const ranges = new Map<Line, Range[]>();
  for (const row of rows(lines)) {
    if (!row.old || !row.new || row.old === row.new) continue;
    const found = changed(row.old.text, row.new.text);
    if (!found) continue;
    ranges.set(row.old, found.old);
    ranges.set(row.new, found.new);
  }
  return ranges;
}

/** Cuts the pieces of a line where a range starts or ends, and says which pieces are in one. */
export function mark<T extends { text: string }>(pieces: T[], ranges: Range[] = []): (T & { changed: boolean })[] {
  const result = [];
  let at = 0;
  for (const piece of pieces) {
    const end = at + piece.text.length;
    const cuts = new Set([at, end]);
    for (const edge of ranges.flat()) if (edge > at && edge < end) cuts.add(edge);
    const edges = [...cuts].sort((a, b) => a - b);
    for (let i = 0; i + 1 < edges.length; i += 1) {
      const [from, to] = [edges[i], edges[i + 1]];
      const changed = ranges.some(([start, stop]) => from >= start && to <= stop);
      result.push({ ...piece, text: piece.text.slice(from - at, to - at), changed });
    }
    at = end;
  }
  return result;
}
