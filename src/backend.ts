import { Channel, invoke } from "@tauri-apps/api/core";
import { t } from "./i18n";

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
  | { type: "turnFailed"; error: unknown }
  | { type: "stopped"; error: unknown };

export type AgentCommand =
  | { type: "prompt"; text: string }
  | { type: "cancel" }
  | { type: "answer"; id: string; optionId: string };

export const pickRepository = () => invoke<Repo | null>("pick_repository");

/** Starts the agent in the picked repository, replacing any running one. */
export function startAgent(onEvent: (event: AgentEvent) => void) {
  const events = new Channel<AgentEvent>(onEvent);
  return invoke<void>("start_agent", { events });
}

export const sendToAgent = (command: AgentCommand) =>
  invoke<void>("send_to_agent", { command });

/** Turns a rejected command into text for the user. */
export function errorText(error: unknown): string {
  const { code, detail } = (error ?? {}) as { code?: string; detail?: string };
  const message = code && code in t ? t[code as keyof typeof t] : t.unexpected;
  const extra = code ? detail : String(error);
  return extra ? `${message}\n${extra}` : message;
}
