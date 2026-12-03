import { useReducer, useRef } from "react";
import { type AgentEvent, errorText, startAgent } from "./backend";

export interface AgentState {
  status: "starting" | "ready" | "stopped";
  agent?: string;
  error?: string;
}

const initial: AgentState = { status: "starting" };

type Action = AgentEvent | { type: "start" };

function reduce(state: AgentState, action: Action): AgentState {
  switch (action.type) {
    case "start":
      return initial;
    case "ready":
      return { ...state, status: "ready", agent: action.agent ?? undefined };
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

  return { state, start };
}
