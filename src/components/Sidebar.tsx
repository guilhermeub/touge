import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Task } from "../backend";
import TaskList from "./TaskList";

interface Props {
  tasks: Task[];
  selected?: number;
  onSelect: (id: number) => void;
  onNew: () => void;
  /** Shown below the tasks. */
  children?: ReactNode;
}

export default function Sidebar({ tasks, selected, onSelect, onNew, children }: Props) {
  const { t } = useTranslation();

  return (
    <aside className="sidebar" aria-label={t("tasks.label")}>
      <div className="panel-head">
        <h2>{t("tasks.label")}</h2>
        <button type="button" className="small" aria-label={t("tasks.new")} onClick={onNew}>
          <Plus aria-hidden="true" size={12} />
          {t("tasks.newShort")}
        </button>
      </div>
      <TaskList tasks={tasks} selected={selected} onSelect={onSelect} />
      {children}
    </aside>
  );
}
