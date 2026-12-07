import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { type Asked, type Notice, notify, type Request, type Task, watchNotices } from "./backend";
import { useStored } from "./stored";

/** Something that waits for the user, in a task. */
export interface Pending {
  task: Task;
  kind: "permission" | "question" | "stopped" | "testsFailed" | "review";
  /** With `permission`. */
  request?: Request;
  /** With `question`. */
  question?: Asked;
}

/** Most urgent first: what blocks an agent, what failed, what can be reviewed. */
const order: Pending["kind"][] = ["permission", "question", "stopped", "testsFailed", "review"];

/** Everything that waits for the user. */
export function pending(tasks: Task[]): Pending[] {
  const all = tasks.flatMap((task): Pending[] => [
    ...task.requests.map((request) => ({ task, kind: "permission" as const, request })),
    ...task.questions.map((question) => ({ task, kind: "question" as const, question })),
    ...(task.status === "stopped" ? [{ task, kind: "stopped" as const }] : []),
    ...(task.tests_failed && task.status !== "done" ? [{ task, kind: "testsFailed" as const }] : []),
    ...(task.status === "review" ? [{ task, kind: "review" as const }] : []),
  ]);
  return all.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

/**
 * Notifies the user about the repository's tasks, and keeps which of them
 * changed while the user was not looking. `front` is the task on screen.
 */
export function useAttention(repo: string, tasks: Task[], front: number | undefined, onOpen: (id: number) => void) {
  const { t } = useTranslation();
  const [enabled, setEnabled] = useStored("touge.notifications", true);
  const [unseen, setUnseen] = useStored<number[]>(`touge.unseen.${repo}`, []);
  // The channel's handler is set once and must act on what is on screen now.
  const now = useRef({ enabled, unseen, front, onOpen, t, setUnseen });
  now.current = { enabled, unseen, front, onOpen, t, setUnseen };

  useEffect(() => {
    let current = true;
    function tell(notice: Notice) {
      const { enabled, unseen, front, onOpen, t, setUnseen } = now.current;
      if (!current) return;
      if (notice.kind === "open") return onOpen(notice.task);
      const looking = notice.task === front && document.hasFocus();
      if (!looking && !unseen.includes(notice.task)) setUnseen([...unseen, notice.task]);
      if (!enabled) return;
      const title = t(`notice.${notice.kind}`, { task: notice.title });
      notify(notice.task, title, notice.detail ?? t("notice.open")).catch(() => {});
    }
    watchNotices(tell).catch(() => {});
    return () => {
      current = false;
    };
  }, []);

  // Looking at a task is seeing it.
  useEffect(() => {
    const see = () => {
      const { unseen, front, setUnseen } = now.current;
      if (front !== undefined && unseen.includes(front)) setUnseen(unseen.filter((id) => id !== front));
    };
    if (document.hasFocus()) see();
    window.addEventListener("focus", see);
    return () => window.removeEventListener("focus", see);
  }, [front, unseen]);

  // The icon counts what blocks an agent and what failed without being seen.
  const known = unseen.filter((id) => tasks.some((task) => task.id === id));
  const blocked = tasks.filter(({ status }) => status === "approval").length;
  const failed = tasks.filter(({ id, status }) => status === "stopped" && known.includes(id)).length;
  const badge = blocked + failed;
  useEffect(() => {
    // Fails where the system has no badge.
    getCurrentWindow()
      .setBadgeCount(badge || undefined)
      .catch(() => {});
  }, [badge]);

  return { enabled, setEnabled, unseen: known, pending: pending(tasks) };
}
