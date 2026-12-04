import { Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Task } from "../backend";
import { printShortcut } from "../commands";
import Splitter, { usePanel } from "./Splitter";
import TaskList from "./TaskList";

interface Props {
  tasks: Task[];
  /** The tasks that changed while the user was not looking. */
  unseen: number[];
  selected?: number;
  onSelect: (id: number) => void;
  onNew: () => void;
  /** Receives the element where the task on screen shows its files. */
  filesRef: (element: HTMLElement | null) => void;
}

export default function Sidebar({ tasks, unseen, selected, onSelect, onNew, filesRef }: Props) {
  const { t } = useTranslation();
  const panel = usePanel("sidebar", 262, 180, 480);

  return (
    <>
      <aside className="sidebar" style={{ width: panel.size }} aria-label={t("tasks.label")}>
        <div className="panel-head">
          <h2>{t("tasks.label")}</h2>
          <button type="button" className="small" aria-label={t("tasks.new")} onClick={onNew}>
            <Plus aria-hidden="true" size={12} />
            {t("tasks.newShort")}
          <kbd>{printShortcut("mod+n")}</kbd>
          </button>
        </div>
        <TaskList tasks={tasks} unseen={unseen} selected={selected} onSelect={onSelect} />
        <div ref={filesRef} />
      </aside>
      <Splitter label={t("resize.tasks")} panel={panel} grows="right" />
    </>
  );
}
