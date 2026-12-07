import type {
  Choice,
  CompactionStatus,
  Field,
  PlanStep,
  QuestionReply,
  Severity,
  Summary,
  TaskEvent,
  Tool,
  Work,
} from "./backend";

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
  | SubagentItem
  | MessageItem
  | ToolItem;

/**
 * A session that the agent handed part of the work to, where the agent first spoke of it. `items` is what
 * happened in it, which may have subagents of its own. Without a `title` the agent gave it none.
 */
export type SubagentItem = {
  kind: "subagent";
  session: string;
  title?: string;
  description?: string;
  state: Work;
  items: Item[];
};

/** A message between two of the agent's sessions. Without `from`, the agent does not say who wrote it. */
export type MessageItem = { kind: "message"; id: string; from?: string; to?: string; text: string };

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
  /** The page that the agent asks the user to go to, instead of `fields`. Not `shown`: an address that Touge does not open. */
  link?: string;
  shown: boolean;
  reply?: QuestionReply;
  /** The agent said that what was to do at the page is done. */
  finished?: boolean;
};

/**
 * `options` is set while the tool call waits for the user's permission. `by` is the subagent that made the
 * call, where the calls of all sessions are told together: its title, empty if it has none.
 */
export type ToolItem = { kind: "tool"; tool: Tool; options?: Choice[]; by?: string };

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
  return asked(items, id, (item) => ({ ...item, reply }));
}

function asked(items: Item[], id: string, change: (item: QuestionItem) => QuestionItem): Item[] {
  const index = items.findLastIndex((item) => item.kind === "question" && item.id === id);
  if (index < 0) return items;
  return items.with(index, change(items[index] as QuestionItem));
}

/** Whether the agent has a plan with this id now: it showed one and did not give it up since. */
function planned(items: Item[], id: string | undefined): boolean {
  const last = items.findLast(
    (item) => (item.kind === "plan" || item.kind === "planText" || item.kind === "planRemoved") && item.id === id,
  );
  return last !== undefined && last.kind !== "planRemoved";
}

/** Changes the message with this id, which is added where the agent first sent it. */
function mergeMessage(items: Item[], id: string, change: (old: MessageItem) => MessageItem): Item[] {
  const index = items.findLastIndex((item) => item.kind === "message" && item.id === id);
  if (index < 0) return [...items, change({ kind: "message", id, text: "" })];
  return items.with(index, change(items[index] as MessageItem));
}

/** Changes the subagent with this session, however deep. Returns nothing if no subagent has it. */
function inSubagent(items: Item[], session: string, change: (old: SubagentItem) => SubagentItem): Item[] | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item.kind !== "subagent") continue;
    if (item.session === session) return items.with(i, change(item));
    const inner = inSubagent(item.items, session, change);
    if (inner) return items.with(i, { ...item, items: inner });
  }
}

/** Whether something in these items waits for the user: a permission or a question. */
export const waits = (items: Item[]): boolean =>
  items.some(
    (item) =>
      (item.kind === "tool" && item.options !== undefined) ||
      (item.kind === "question" && item.shown && !item.reply) ||
      (item.kind === "subagent" && waits(item.items)),
  );

/** The tool calls of a subagent and of its own subagents, in order, each with who made it. */
function toolsOf(subagent: SubagentItem): ToolItem[] {
  return subagent.items.flatMap((item) => {
    if (item.kind === "tool") return [{ ...item, by: subagent.title ?? "" }];
    return item.kind === "subagent" ? toolsOf(item) : [];
  });
}

/** The conversation with each subagent replaced by its tool calls: what was done, whoever did it. */
export const withSubagentTools = (items: Item[]): Item[] =>
  items.flatMap((item) => (item.kind === "subagent" ? toolsOf(item) : [item]));

/** What each subagent is called, by its session. One without a title has none here either. */
export function subagentTitles(items: Item[], titles = new Map<string, string | undefined>()) {
  for (const item of items) {
    if (item.kind !== "subagent") continue;
    titles.set(item.session, item.title);
    subagentTitles(item.items, titles);
  }
  return titles;
}

/** Closes tool calls that will not finish and permissions nobody can answer. Leaves the subagents' own. */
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

/** The same in every subagent, when the agent is gone: nobody knows what they were doing. */
function abandonAll(items: Item[]): Item[] {
  return abandonTools(items).map((item) => {
    if (item.kind !== "subagent") return item;
    const live = item.state === "running" || item.state === "requiresAction";
    return { ...item, state: live ? "unknown" : item.state, items: abandonAll(item.items) };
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
      const { id, message, title, fields, link, shown } = event;
      return [...items, { kind: "question", id, message, title, fields, link, shown }];
    }
    case "replied":
      return replied(items, event.id, event.reply);
    case "finished":
      return asked(items, event.id, (item) => ({ ...item, finished: true }));
    case "cancelled":
      return abandonTools(items);
    case "subagent": {
      const { session, title, description, state } = event;
      // Absent leaves what was there. Null takes it away.
      const change = (old: SubagentItem): SubagentItem => ({
        ...old,
        title: title === undefined ? old.title : (title ?? undefined),
        description: description === undefined ? old.description : (description ?? undefined),
        state: state ?? old.state,
      });
      const index = items.findLastIndex((item) => item.kind === "subagent" && item.session === session);
      if (index >= 0) return items.with(index, change(items[index] as SubagentItem));
      return [...items, change({ kind: "subagent", session, state: "unknown", items: [] })];
    }
    case "child": {
      const { session, event: inner } = event;
      const known = inSubagent(items, session, (old) => ({ ...old, items: add(old.items, inner) }));
      // A session that the agent never spoke of. It is shown by itself, because nobody knows whose it is.
      return known ?? [...items, { kind: "subagent", session, state: "unknown", items: add([], inner) }];
    }
    case "message": {
      const { id, from, to, text } = event;
      return mergeMessage(items, id, (old) => ({ ...old, from, to, text: text ?? old.text }));
    }
    case "messagePiece":
      return mergeMessage(items, event.id, (old) => ({ ...old, text: old.text + event.text }));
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
      return [...abandonAll(items).map(abandonSetup), { kind: "note", note: "interrupted" }];
    case "stopped":
      return [...abandonAll(items), { kind: "error", error: event.error }];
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
