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

/** What happens in a task's conversation. */
export type TaskEvent =
  | { type: "ready"; agent: string | null; forgot: boolean }
  | { type: "prompt"; text: string }
  | { type: "text"; messageId: string | null; text: string }
  | { type: "tool"; tool: Tool }
  | { type: "permission"; id: string; tool: Tool; options: Choice[] }
  | { type: "answered"; id: string }
  | { type: "cancelled" }
  | { type: "turnEnded"; reason: string }
  | { type: "turnFailed"; error: AppError }
  | { type: "interrupted" }
  | { type: "stopped"; error: AppError };

export interface Task {
  id: number;
  title: string;
  branch: string;
  status: "running" | "approval" | "stopped" | "review";
  /** What the agent is doing, in its own words. */
  activity: string | null;
  agent: string | null;
}

export const pickRepository = () => invoke<Repo | null>("pick_repository");

/** Opens the repository of the previous launch, if it is still there. */
export const reopenRepository = () => invoke<Repo | null>("reopen_repository");

/** Sends the open repository's tasks now and whenever one of them changes. */
export const watchTasks = (onChange: (tasks: Task[]) => void) =>
  invoke<void>("watch_tasks", { list: new Channel(onChange) });

/** Sends a task's conversation so far, then each new event. */
export const openTask = (id: number, onEvents: (events: TaskEvent[]) => void) =>
  invoke<void>("open_task", { id, events: new Channel(onEvents) });

/** Returns the new task's id. */
export const createTask = (prompt: string) => invoke<number>("create_task", { prompt });

export const promptTask = (id: number, prompt: string) =>
  invoke<void>("prompt_task", { id, prompt });

export const cancelTask = (id: number) => invoke<void>("cancel_task", { id });

export const answerTask = (id: number, request: string, option: string) =>
  invoke<void>("answer_task", { id, request, option });

/** Deletes a task with its worktree and branch. */
export const deleteTask = (id: number) => invoke<void>("delete_task", { id });
