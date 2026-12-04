import { useTranslation } from "react-i18next";
import type { Repo, Task } from "../backend";
import About from "./About";
import Language from "./Language";
import { useDoing } from "./TaskList";

interface Props {
  repo?: Repo;
  /** The task on screen. */
  task?: Task;
  /** Receives the element where the view on screen adds to the bar. */
  slotRef?: (element: HTMLElement | null) => void;
}

/** The bar at the window's bottom: where the user is, and the language. */
export default function StatusBar({ repo, task, slotRef }: Props) {
  const { t } = useTranslation();
  const doing = useDoing();
  const branch = task?.branch ?? repo?.branch;

  return (
    <footer className="statusbar" aria-label={t("shell.status")}>
      {branch && <code>{branch}</code>}
      {task?.agent && <span>{task.agent}</span>}
      {task && <span className={task.status === "approval" ? "warning" : undefined}>{doing(task)}</span>}
      <div className="spacer" />
      <div className="status-slot" ref={slotRef} />
      <Language />
      <About />
    </footer>
  );
}
