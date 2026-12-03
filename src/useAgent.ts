import { useReducer, useRef } from "react";
import { type AgentEvent, errorText, sendToAgent, startAgent } from "./backend";
import { t } from "./i18n";

export type Item =
  | { kind: "user" | "note" | "error"; text: string }
  | { kind: "agent"; text: string; messageId: string | null };

export interface AgentState {
  status: "starting" | "ready" | "working" | "stopped";
  agent?: string;
  error?: string;
  items: Item[];
}

const initial: AgentState = { status: "starting", items: [] };

type Action = AgentEvent | { type: "start" } | { type: "prompt"; text: string };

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
    case "turnEnded": {
      if (action.reason === "end_turn") return { ...state, status: "ready" };
      const text = action.reason === "cancelled" ? t.cancelled : t.endedEarly;
      return { ...state, status: "ready", items: add({ kind: "note", text }) };
    }
    case "turnFailed": {
      const text = errorText(action.error);
      return { ...state, status: "ready", items: add({ kind: "error", text }) };
    }
    case "stopped":
      return { ...state, status: "stopped", error: errorText(action.error) };
  }
}

export function useAgent() {
  const [state, dispatch] = useReducer(reduce, initial);
  const run = useRef(0);

  async function start() {
    const current = ++run.current;
    // Late events from a replaced agent must not reach the new conversation.
    const onEvent = (event: AgentEvent) => {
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

  const cancel = () => sendToAgent({ type: "cancel" });

  return { state, start, prompt, cancel };
}
