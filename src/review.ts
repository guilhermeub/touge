import type { Comment, Hunk, Line } from "./backend";
import type { Item, ToolItem } from "./conversation";

/** Hunks that are reviewed together. */
export interface Change {
  id: string;
  /** In the agent's own words. Absent if no step made the change. */
  title?: string;
  hunks: Hunk[];
}

export const toolItems = (items: Item[]) => items.filter((item): item is ToolItem => item.kind === "tool");

/** What a step did: the agent's description, or else the command or file. */
export function describe({ tool }: ToolItem) {
  const { description } = (tool.input ?? {}) as { description?: unknown };
  return typeof description === "string" ? description : tool.title;
}

/** Groups hunks by the step that made them, in the order of the steps. */
export function groupBySteps(hunks: Hunk[], items: Item[]): Change[] {
  const steps = toolItems(items);
  const groups = steps.map((step) => ({
    title: describe(step),
    hunks: hunks.filter((hunk) => hunk.step === step.tool.id),
  }));
  const known = new Set(steps.map(({ tool }) => tool.id));
  const others = hunks.filter(({ step }) => step === null || !known.has(step));
  return [...groups, { title: undefined, hunks: others }]
    .filter(({ hunks }) => hunks.length > 0)
    .map((group) => ({ ...group, id: group.hunks[0].id }));
}

export function count(hunks: Hunk[]) {
  const lines = hunks.flatMap((hunk) => hunk.lines);
  return {
    added: lines.filter((line) => line.old === null).length,
    removed: lines.filter((line) => line.new === null).length,
    files: new Set(hunks.map(({ file }) => file)).size,
  };
}

/** What identifies a line in comments. */
export function place(hunk: Hunk, line: Line) {
  const removed = line.new === null;
  const file = removed ? (hunk.from ?? hunk.file) : hunk.file;
  return { file, line: (line.new ?? line.old)!, removed, code: line.text };
}

export type Place = ReturnType<typeof place>;

export const isAt = (comment: Comment, at: Place) =>
  comment.file === at.file &&
  comment.line === at.line &&
  comment.removed === at.removed &&
  comment.code === at.code;
