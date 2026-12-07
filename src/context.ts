import { type Item, type ToolItem, withSubagentTools } from "./conversation.ts";
import type { Change } from "./review.ts";

/** What the agent looked at in the turns that made a change, as far as its steps tell. */
export interface Context {
  /** Whether the agent says what its steps do. Without that, nothing below can be told. */
  recorded: boolean;
  /** What the user asked for in those turns. */
  requests: string[];
  /** Files that the agent read and the change left alone. */
  read: string[];
  searches: ToolItem[];
  commands: ToolItem[];
  /** Files that the change altered with no step that read them before. New files are not among them. */
  unread: string[];
}

/** A path as the diff has it: inside the worktree and without it. */
const inside = (root: string, path: string) => (path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path);

export function contextOf(all: Item[], change: Change, root: string): Context {
  // What a subagent read or ran counts like what the task's own session did.
  const items = withSubagentTools(all);
  const steps = new Set(change.hunks.map(({ step }) => step));
  const made = (item: Item) => item.kind === "tool" && steps.has(item.tool.id);
  const turns: Item[][] = [[]];
  for (const item of items) {
    if (item.kind === "user") turns.push([]);
    turns.at(-1)!.push(item);
  }
  const own = turns.filter((turn) => turn.some(made)).flat();
  const tools = own.filter((item): item is ToolItem => item.kind === "tool");
  const paths = (of: ToolItem[]) => of.flatMap(({ tool }) => tool.paths ?? []).map((path) => inside(root, path));
  const reads = (of: Item[]) => of.filter((item): item is ToolItem => item.kind === "tool" && item.tool.kind === "read");

  const changed = new Set(change.hunks.flatMap(({ file, from }) => (from ? [file, from] : [file])));
  // A file that the task created has only added lines.
  const existed = new Set(
    change.hunks.filter(({ lines }) => lines.some((line) => line.old !== null)).map(({ file, from }) => from ?? file),
  );
  const before = new Set(paths(reads(items.slice(0, items.findLastIndex(made) + 1))));

  return {
    recorded: tools.some(({ tool }) => tool.kind !== undefined),
    requests: own.flatMap((item) => (item.kind === "user" ? [item.text] : [])),
    read: [...new Set(paths(reads(own)))].filter((path) => !changed.has(path)),
    searches: tools.filter(({ tool }) => tool.kind === "search"),
    commands: tools.filter(({ tool }) => tool.kind === "execute"),
    unread: [...existed].filter((path) => !before.has(path)),
  };
}
