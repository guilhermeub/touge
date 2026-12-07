import type { Choice, CompactionStatus, Field, PlanStep, QuestionReply, Severity, Summary, TaskEvent, Tool } from "./backend";

export type Item =
  | { kind: "user"; text: string; files?: string[]; images?: string[] }
  | { kind: "note"; note: "stopped" | "endedEarly" | "interrupted" | "forgot" }
  | SetupItem
  | { kind: "merged"; branch: string }
  | { kind: "pullRequest"; url: string }
  | { kind: "error"; error: unknown }
  | { kind: "agent"; text: string; messageId: string | null }
  | { kind: "thought"; text: string; messageId: string | null }
  | CompactionItem
  | QuestionItem
  /** Something the agent told the user here, outside what it says. The agent does not keep it. */
  | { kind: "notice"; severity: Severity; title: string; description?: string }
  | Evidence
  | ToolItem;

/** The repository's setup command. `ok` is set when it has ended. */
export type SetupItem = { kind: "setup"; command: string; ok?: boolean; output?: string };

/** Not part of the conversation: the review shows it. */
export type Evidence =
  | { kind: "summary"; summary: Summary | null }
  | { kind: "plan"; id?: string; steps: PlanStep[]; fresh: boolean }
  | { kind: "planText"; id: string; text: string; path?: string; fresh: boolean }
  | { kind: "planRemoved"; id: string };

/**
 * The agent made the conversation shorter in its own context, here. `summary` is what it kept in its place,
 * empty when it did not say.
 */
export type CompactionItem = { kind: "compaction"; id: string; status: CompactionStatus; summary: string; error?: string };

/**
 * Something the agent asked the user. Without a `reply` it waits for one, unless it is not `shown`: Touge
 * closed that one, because it cannot show all of it.
 */
export type QuestionItem = {
  kind: "question";
  id: string;
  message: string;
  title?: string;
  fields: Field[];
  shown: boolean;
  reply?: QuestionReply;
};

/** `options` is set while the tool call waits for the user's permission. */
export type ToolItem = { kind: "tool"; tool: Tool; options?: Choice[] };

/** Adds a tool call, or merges changes into the one with the same id. */
function mergeTool(items: Item[], tool: Tool, options?: Choice[]): Item[] {
  const index = items.findLastIndex((item) => item.kind === "tool" && item.tool.id === tool.id);
  if (index < 0) return [...items, { kind: "tool", tool, options }];
  const old = items[index] as ToolItem;
  const merged = { ...old, tool: { ...old.tool, ...tool }, options: options ?? old.options };
  return items.with(index, merged);
}

/** Changes the compaction with this id, which is added where the agent first spoke of it. */
function mergeCompaction(items: Item[], id: string, change: (old: CompactionItem) => CompactionItem): Item[] {
  const index = items.findLastIndex((item) => item.kind === "compaction" && item.id === id);
  const fresh: CompactionItem = { kind: "compaction", id, status: "inProgress", summary: "" };
  if (index < 0) return [...items, change(fresh)];
  return items.with(index, change(items[index] as CompactionItem));
}

/** Puts the answer on the newest question with this id: an agent that starts again counts its questions from one. */
function replied(items: Item[], id: string, reply: QuestionReply): Item[] {
  const index = items.findLastIndex((item) => item.kind === "question" && item.id === id);
  if (index < 0) return items;
  return items.with(index, { ...(items[index] as QuestionItem), reply });
}

/** Whether the agent has a plan with this id now: it showed one and did not give it up since. */
function planned(items: Item[], id: string | undefined): boolean {
  const last = items.findLast(
    (item) => (item.kind === "plan" || item.kind === "planText" || item.kind === "planRemoved") && item.id === id,
  );
  return last !== undefined && last.kind !== "planRemoved";
}

/** Closes tool calls that will not finish and permissions nobody can answer. */
function abandonTools(items: Item[]): Item[] {
  return items.map((item) => {
    // An agent that is gone finishes nothing.
    if (item.kind === "compaction" && item.status === "inProgress") return { ...item, status: "cancelled" };
    // Nobody can answer a question of an agent that stopped.
    if (item.kind === "question") return item.reply || !item.shown ? item : { ...item, reply: { action: "cancel" } };
    if (item.kind !== "tool") return item;
    const done = item.tool.status === "completed" || item.tool.status === "failed";
    const tool: Tool = done ? item.tool : { ...item.tool, status: "cancelled" };
    return { kind: "tool", tool };
  });
}

/** A setup command that was running when Touge closed has no result. */
const abandonSetup = (item: Item): Item =>
  item.kind === "setup" && item.ok === undefined ? { ...item, ok: false, output: "" } : item;

function add(items: Item[], event: TaskEvent): Item[] {
  switch (event.type) {
    case "ready":
      return event.forgot ? [...items, { kind: "note", note: "forgot" }] : items;
    case "preparing":
      return [...items, { kind: "setup", command: event.command }];
    case "prepared":
      return items.map((item) =>
        item.kind === "setup" && item.ok === undefined ? { ...item, ok: event.ok, output: event.output } : item,
      );
    case "prompt":
      return [...items, { kind: "user", text: event.text, files: event.files, images: event.images }];
    case "text": {
      const { messageId, text } = event;
      const last = items.at(-1);
      if (last?.kind === "agent" && last.messageId === messageId) {
        return items.with(-1, { ...last, text: last.text + text });
      }
      return [...items, { kind: "agent", messageId, text }];
    }
    case "thought": {
      const { messageId, text } = event;
      const last = items.at(-1);
      if (last?.kind === "thought" && last.messageId === messageId) {
        return items.with(-1, { ...last, text: last.text + text });
      }
      return [...items, { kind: "thought", messageId, text }];
    }
    case "compaction": {
      const { id, status, summary, error } = event;
      return mergeCompaction(items, id, (old) => ({
        ...old,
        status,
        summary: summary ?? old.summary,
        error: error ?? old.error,
      }));
    }
    case "notice":
      return [...items, { kind: "notice", severity: event.severity, title: event.title, description: event.description }];
    case "compactionSummary":
      return mergeCompaction(items, event.id, (old) => ({ ...old, summary: old.summary + event.text }));
    // What the session offers is not part of the conversation.
    case "commands":
    case "modes":
    case "settings":
    case "usage":
    case "accepts":
      return items;
    case "tool":
      return mergeTool(items, event.tool);
    case "plan":
      return [...items, { kind: "plan", id: event.id, steps: event.steps, fresh: !planned(items, event.id) }];
    case "planText": {
      const { id, text, path } = event;
      return [...items, { kind: "planText", id, text, path, fresh: !planned(items, id) }];
    }
    case "planRemoved":
      // The protocol asks to ignore one for a plan that is not there.
      return planned(items, event.id) ? [...items, { kind: "planRemoved", id: event.id }] : items;
    case "permission":
      return mergeTool(items, event.tool, event.options);
    case "answered":
      return items.map((item) =>
        item.kind === "tool" && item.tool.id === event.id ? { ...item, options: undefined } : item,
      );
    case "question": {
      const { id, message, title, fields, shown } = event;
      return [...items, { kind: "question", id, message, title, fields, shown }];
    }
    case "replied":
      return replied(items, event.id, event.reply);
    case "cancelled":
      return abandonTools(items);
    case "turnEnded":
      if (event.reason === "end_turn") return items;
      return [...items, { kind: "note", note: event.reason === "cancelled" ? "stopped" : "endedEarly" }];
    case "summary":
      return [...items, { kind: "summary", summary: event.summary }];
    case "merged":
      return [...items, { kind: "merged", branch: event.branch }];
    case "pullRequest":
      return [...items, { kind: "pullRequest", url: event.url }];
    case "turnFailed":
      return [...items, { kind: "error", error: event.error }];
    case "interrupted":
      return [...abandonTools(items).map(abandonSetup), { kind: "note", note: "interrupted" }];
    case "stopped":
      return [...abandonTools(items), { kind: "error", error: event.error }];
  }
}

/** What the conversation shows after `events`. */
export const addEvents = (items: Item[], events: TaskEvent[]) => events.reduce(add, items);

/**
 * The turns in which the agent made its context shorter, counted from the last one: 0 is the turn after the
 * last message of the user. Counted from the end because an old task's first turns may not be in its history.
 */
export function compactedTurns(items: Item[]): Set<number> {
  const turns = new Set<number>();
  let after = 0;
  for (const item of items.toReversed()) {
    if (item.kind === "user") after += 1;
    else if (item.kind === "compaction" && item.status === "completed") turns.add(after);
  }
  return turns;
}
