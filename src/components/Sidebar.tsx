import { Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Task } from "../backend";
import { printShortcut } from "../commands";
import BranchesPanel from "./BranchesPanel";
import FirstSteps from "./FirstSteps";
import Splitter, { usePanel } from "./Splitter";
import TaskList from "./TaskList";

/** What the sidebar can show. */
export type Panel = "tasks" | "search" | "branches";

interface Props {
  panel: Panel;
  tasks: Task[];
  /** The tasks that changed while the user was not looking. */
  unseen: number[];
  selected?: number;
  onSelect: (id: number) => void;
  onNew: () => void;
  /** Whether the repository has no task yet. */
  first: boolean;
  /** Receives the element where the task on screen shows its files. */
  filesRef: (element: HTMLElement | null) => void;
  /** Receives the element where the task on screen shows its search. */
  searchRef: (element: HTMLElement | null) => void;
  /** The task with changes in the editor that are not saved, if there is one. */
  unsaved?: number;
  /** Called after a task's files changed from the sidebar. */
  onChanged: (id: number) => void;
}

export default function Sidebar(props: Props) {
  const { panel, tasks, unseen, selected, onSelect, onNew, first, filesRef, searchRef, unsaved, onChanged } = props;
  const { t } = useTranslation();
  const size = usePanel("sidebar", 262, 180, 480);

  if (panel === "search") {
    return (
      <>
        <aside className="sidebar" style={{ width: size.size }} aria-label={t("search.label")}>
          <div className="panel-head">
            <h2>{t("search.label")}</h2>
          </div>
          {selected === undefined && <p className="muted hint">{t("search.noTask")}</p>}
          <div ref={searchRef} />
        </aside>
        <Splitter label={t("resize.sidebar")} panel={size} grows="right" />
      </>
    );
  }

  if (panel === "branches") {
    return (
      <>
        <aside className="sidebar" style={{ width: size.size }} aria-label={t("branches.label")}>
          <div className="panel-head">
            <h2>{t("branches.label")}</h2>
          </div>
          <BranchesPanel tasks={tasks} selected={selected} onSelect={onSelect} unsaved={unsaved} onChanged={onChanged} />
        </aside>
        <Splitter label={t("resize.sidebar")} panel={size} grows="right" />
      </>
    );
  }

  return (
    <>
      <aside className="sidebar" style={{ width: size.size }} aria-label={t("tasks.label")}>
        <div className="panel-head">
          <h2>{t("tasks.label")}</h2>
          <button type="button" className="small" aria-label={t("tasks.new")} onClick={onNew}>
            <Plus aria-hidden="true" size={12} />
            {t("tasks.newShort")}
          <kbd>{printShortcut("mod+n")}</kbd>
          </button>
        </div>
        {first && <FirstSteps onNew={onNew} />}
        <TaskList tasks={tasks} unseen={unseen} selected={selected} onSelect={onSelect} />
        <div ref={filesRef} />
      </aside>
      <Splitter label={t("resize.sidebar")} panel={size} grows="right" />
    </>
  );
}
