import { useReducer, useRef } from "react";
import {
  type AgentEvent,
  type Choice,
  sendToAgent,
  startAgent,
  type Tool,
} from "./backend";

export type Item =
  | { kind: "user"; text: string }
  | { kind: "note"; note: "stopped" | "endedEarly" }
  | { kind: "error"; error: unknown }
  | { kind: "agent"; text: string; messageId: string | null }
  | ToolItem;

/** `options` is set while the tool call waits for the user's permission. */
export type ToolItem = { kind: "tool"; tool: Tool; options?: Choice[] };

export interface AgentState {
  status: "starting" | "ready" | "working" | "stopped";
  agent?: string;
  error?: unknown;
  items: Item[];
}

const initial: AgentState = { status: "starting", items: [] };

type Action =
  | Exclude<AgentEvent, { type: "stopped" }>
  | { type: "stopped"; error: unknown }
  | { type: "start" }
  | { type: "prompt"; text: string }
  | { type: "cancel" }
  | { type: "answer"; id: string };

/** Adds a tool call, or merges changes into the one with the same id. */
function mergeTool(items: Item[], tool: Tool, options?: Choice[]): Item[] {
  const index = items.findIndex((item) => item.kind === "tool" && item.tool.id === tool.id);
  if (index < 0) return [...items, { kind: "tool", tool, options }];
  const old = items[index] as ToolItem;
  const merged = { ...old, tool: { ...old.tool, ...tool }, options: options ?? old.options };
  return items.with(index, merged);
}

/** Closes tool calls that will not finish and permissions nobody can answer. */
function abandonTools(items: Item[]): Item[] {
  return items.map((item) => {
    if (item.kind !== "tool") return item;
    const done = item.tool.status === "completed" || item.tool.status === "failed";
    const tool: Tool = done ? item.tool : { ...item.tool, status: "cancelled" };
    return { kind: "tool", tool };
  });
}

function reduce(state: AgentState, action: Action): AgentState {
  const add = (item: Item) => [...state.items, item];
  switch (action.type) {
    case "start":
      return initial;
    case "ready":
      return { ...state, status: "ready", agent: action.agent ?? undefined };
    case "prompt":
      return { ...state, status: "working", items: add({ kind: "user", text: action.text }) };
    case "text": {
      const { messageId, text } = action;
      const last = state.items.at(-1);
      if (last?.kind === "agent" && last.messageId === messageId) {
        const items = state.items.with(-1, { ...last, text: last.text + text });
        return { ...state, items };
      }
      return { ...state, items: add({ kind: "agent", messageId, text }) };
    }
    case "tool":
      return { ...state, items: mergeTool(state.items, action.tool) };
    case "permission":
      return { ...state, items: mergeTool(state.items, action.tool, action.options) };
    case "answer":
      return {
        ...state,
        items: state.items.map((item) =>
          item.kind === "tool" && item.tool.id === action.id ? { ...item, options: undefined } : item,
        ),
      };
    case "cancel":
      return { ...state, items: abandonTools(state.items) };
    case "turnEnded": {
      if (action.reason === "end_turn") return { ...state, status: "ready" };
      const note = action.reason === "cancelled" ? "stopped" : "endedEarly";
      return { ...state, status: "ready", items: add({ kind: "note", note }) };
    }
    case "turnFailed":
      return { ...state, status: "ready", items: add({ kind: "error", error: action.error }) };
    case "stopped":
      return {
        ...state,
        status: "stopped",
        error: action.error,
        items: abandonTools(state.items),
      };
  }
}

export function useAgent() {
  const [state, dispatch] = useReducer(reduce, initial);
  const run = useRef(0);

  async function start() {
    const current = ++run.current;
    // Late events from a replaced agent must not reach the new conversation.
    const onEvent = (event: Action) => {
      if (run.current === current) dispatch(event);
    };
    dispatch({ type: "start" });
    try {
      await startAgent(onEvent);
    } catch (error) {
      onEvent({ type: "stopped", error });
    }
  }

  function prompt(text: string) {
    dispatch({ type: "prompt", text });
    sendToAgent({ type: "prompt", text });
  }

  function cancel() {
    dispatch({ type: "cancel" });
    sendToAgent({ type: "cancel" });
  }

  function answer(id: string, optionId: string) {
    dispatch({ type: "answer", id });
    sendToAgent({ type: "answer", id, optionId });
  }

  return { state, start, prompt, cancel, answer };
}
