import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Task } from "../backend";
import DeleteTask from "./DeleteTask";

export const views = ["review", "conversation", "run"] as const;
export type View = (typeof views)[number];

interface Props {
  task: Task;
  view: View;
  onView: (view: View) => void;
  /** Shown next to the branch. */
  children?: ReactNode;
  /** Shown after the other buttons. */
  actions?: ReactNode;
}

export default function TaskHeader({ task, view, onView, children, actions }: Props) {
  const { t } = useTranslation();

  return (
    <header className="task-header">
      <div>
        <h1>{task.title}</h1>
        <div className="muted facts">
          {task.agent && <span>{task.agent}</span>}
          <code>{task.branch}</code>
          {children}
        </div>
      </div>
      <div className="views">
        {views.map((name) => (
          <button key={name} type="button" aria-pressed={name === view} onClick={() => onView(name)}>
            {t(`views.${name}`)}
          </button>
        ))}
      </div>
      <DeleteTask task={task} />
      {actions}
    </header>
  );
}
