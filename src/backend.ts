import { invoke } from "@tauri-apps/api/core";
import { t } from "./i18n";

export interface Repo {
  path: string;
  name: string;
  branch: string | null;
}

export const pickRepository = () => invoke<Repo | null>("pick_repository");

/** Turns a rejected command into text for the user. */
export function errorText(error: unknown): string {
  const { code, detail } = (error ?? {}) as { code?: string; detail?: string };
  const message = code && code in t ? t[code as keyof typeof t] : t.unexpected;
  const extra = code ? detail : String(error);
  return extra ? `${message}\n${extra}` : message;
}
