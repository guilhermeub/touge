import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Task } from "../backend";
import DeleteTask from "./DeleteTask";

export const views = ["review", "conversation", "files", "run"] as const;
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

/** The bar above a task: which view of it is shown, its branch and what can be done with it. */
export default function TaskBar({ task, view, onView, children, actions }: Props) {
  const { t } = useTranslation();

  return (
    <header className="taskbar">
      <div className="views">
        {views.map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={name === view}
            disabled={task.gone && name !== "conversation"}
            onClick={() => onView(name)}
          >
            {t(`views.${name}`)}
          </button>
        ))}
      </div>
      <code className="muted">{task.branch}</code>
      {children}
      <div className="spacer" />
      <DeleteTask task={task} />
      {actions}
    </header>
  );
}
