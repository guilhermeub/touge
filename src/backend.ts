import { Channel, invoke } from "@tauri-apps/api/core";
import type en from "./locales/en.json";

export interface AppError {
  code: keyof typeof en.errors;
  detail?: string;
}

export interface Repo {
  path: string;
  name: string;
  branch: string | null;
}

/** A tool call. Absent fields keep their previous value. */
export interface Tool {
  id: string;
  title?: string;
  status?: "pending" | "in_progress" | "completed" | "failed" | "cancelled";
  paths?: string[];
  input?: unknown;
  content?: unknown[];
}

export interface Choice {
  id: string;
  name: string;
  kind: "allow_once" | "allow_always" | "reject_once" | "reject_always";
}

export type AgentEvent =
  | { type: "ready"; agent: string | null }
  | { type: "text"; messageId: string | null; text: string }
  | { type: "tool"; tool: Tool }
  | { type: "permission"; id: string; tool: Tool; options: Choice[] }
  | { type: "turnEnded"; reason: string }
  | { type: "turnFailed"; error: AppError }
  | { type: "stopped"; error: AppError };

export type AgentCommand =
  | { type: "prompt"; text: string }
  | { type: "cancel" }
  | { type: "answer"; id: string; optionId: string };

export const pickRepository = () => invoke<Repo | null>("pick_repository");

/** Opens the repository of the previous launch, if it is still there. */
export const reopenRepository = () => invoke<Repo | null>("reopen_repository");

/** Starts the agent in the picked repository, replacing any running one. */
export function startAgent(onEvent: (event: AgentEvent) => void) {
  const events = new Channel<AgentEvent>(onEvent);
  return invoke<void>("start_agent", { events });
}

export const sendToAgent = (command: AgentCommand) =>
  invoke<void>("send_to_agent", { command });
