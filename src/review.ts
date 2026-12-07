import type { Comment, Hunk, Line, PlanStep, Summary } from "./backend";
import { type Item, type ToolItem, withSubagentTools } from "./conversation.ts";

/** Hunks that are reviewed together. */
export interface Change {
  id: string;
  /** In the agent's own words, like `why`. Absent if it did not describe the change. */
  title?: string;
  why?: string;
  risk?: Summary["changes"][number]["risk"];
  hunks: Hunk[];
}

/** Every tool call, with the subagents' where each subagent started. */
export const toolItems = (items: Item[]) =>
  withSubagentTools(items).filter((item): item is ToolItem => item.kind === "tool");

/** What a step did: the agent's description, or else the command or file. */
export function describe({ tool }: ToolItem) {
  const { description } = (tool.input ?? {}) as { description?: unknown };
  return typeof description === "string" ? description : tool.title;
}

export function lastSummary(items: Item[]) {
  const item = items.findLast((item) => item.kind === "summary");
  return item?.summary ?? undefined;
}

/** One of the agent's plans: steps, or a text with the file that the agent keeps it in. */
export type Planned =
  | { id?: string; steps: { text: string; status: PlanStep["status"]; current: boolean }[] }
  | { id: string; text: string; path?: string };

/**
 * The plans that the agent has now, oldest first, without the ones it gave up and the ones with nothing in
 * them. Marks the steps it was at when it made `change`.
 */
export function plansOf(items: Item[], change: Change): Planned[] {
  // By id. An agent that names no plan has one, under no id.
  const plans = new Map<string | undefined, { steps: PlanStep[] } | { text: string; path?: string }>();
  const at = new Map<string | undefined, Set<string>>();
  // The plans are the task's own. A change may be a subagent's.
  for (const item of withSubagentTools(items)) {
    if (item.kind === "plan") plans.set(item.id, { steps: item.steps });
    if (item.kind === "planText") plans.set(item.id, { text: item.text, path: item.path });
    if (item.kind === "planRemoved") plans.delete(item.id);
    if (item.kind === "tool" && change.hunks.some(({ step }) => step === item.tool.id)) {
      for (const [id, plan] of plans) {
        if (!("steps" in plan)) continue;
        const marked = at.get(id) ?? new Set();
        plan.steps.filter(({ status }) => status === "in_progress").forEach(({ text }) => marked.add(text));
        at.set(id, marked);
      }
    }
  }
  return [...plans].flatMap(([id, plan]): Planned[] => {
    if (!("steps" in plan)) return plan.text.trim() === "" ? [] : [{ id: id!, ...plan }];
    if (plan.steps.length === 0) return [];
    const steps = plan.steps.map(({ text, status }) => ({ text, status, current: !!at.get(id)?.has(text) }));
    return [{ id, steps }];
  });
}

/** The last tool call that ran `command`, maybe with others. */
export const findCommand = (items: Item[], command: string) =>
  toolItems(items).findLast(({ tool }) => {
    const { command: ran } = (tool.input ?? {}) as { command?: unknown };
    return command !== "" && typeof ran === "string" && ran.includes(command);
  });

/** The text that a tool call returned. */
export function output({ tool }: ToolItem) {
  const parts = (tool.content ?? []) as { content?: { text?: string } }[];
  return parts.map((part) => part.content?.text ?? "").join("\n").trim();
}

/** Groups hunks by what the agent was trying to do, riskiest first. */
export function groupByIntent(hunks: Hunk[], { changes }: Summary): Change[] {
  const risks = ["high", "medium", "low"];
  const groups = changes
    .toSorted((a, b) => risks.indexOf(a.risk) - risks.indexOf(b.risk))
    .map(({ title, why, risk, parts }) => {
      return { title, why, risk, hunks: hunks.filter(({ id }) => parts.includes(id)) };
    });
  const known = new Set(changes.flatMap(({ parts }) => parts));
  return identify([...groups, { hunks: hunks.filter(({ id }) => !known.has(id)) }]);
}

function identify(groups: Omit<Change, "id">[]): Change[] {
  return groups
    .filter(({ hunks }) => hunks.length > 0)
    .map((group) => ({ ...group, id: group.hunks[0].id }));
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
  return identify([...groups, { hunks: others }]);
}

/** The first line of what the agent was asked, which is enough to tell one request from another. */
export const brief = (prompt?: string | null) => prompt?.trim().split("\n")[0] ?? "";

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

/**
 * Where a comment is: `open` has something that the agent was not sent yet, `sent` waits for the agent,
 * `answered` has the agent's reply last, and `resolved` is done with, which only the user says.
 */
export function stateOf(comment: Comment) {
  if (comment.resolved) return "resolved";
  if (!comment.sent || comment.replies.some((reply) => !reply.agent && !reply.sent)) return "open";
  return comment.replies.at(-1)?.agent ? "answered" : "sent";
}

/** A line of a file as it is now, which the diff may not have. */
export const lineOf = (file: string, line: number, code: string): Place => ({ file, line, removed: false, code });

/** The whole file, for a comment that is about no line of it. */
export const wholeOf = (file: string) => lineOf(file, 0, "");

export const isAt = (comment: Place, at: Place) =>
  comment.file === at.file &&
  comment.line === at.line &&
  comment.removed === at.removed &&
  comment.code === at.code;
