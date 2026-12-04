import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { type Repo, type Task, watchTasks } from "../backend";
import ActivityBar from "../components/ActivityBar";
import ErrorMessage from "../components/ErrorMessage";
import Sidebar from "../components/Sidebar";
import StatusBar from "../components/StatusBar";
import { inGroup } from "../components/TaskList";
import TitleBar from "../components/TitleBar";
import { useStored } from "../stored";
import NewTask from "./NewTask";
import TaskScreen from "./TaskScreen";

interface Props {
  repo: Repo;
  onOpen: () => void;
  openError?: unknown;
}

/** Shows one repository's tasks. Needs a `key`, because it loads them only once. */
export default function Workspace({ repo, onOpen, openError }: Props) {
  const { t } = useTranslation();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [selected, select] = useState<number>();
  const [error, setError] = useState<unknown>();
  const [sidebar, showSidebar] = useStored("touge.sidebar", true);
  const task = tasks.find(({ id }) => id === selected);
  const running = inGroup(tasks, "running").length;
  const needsYou = inGroup(tasks, "needsYou").length;
  const problem = openError ?? error;

  useEffect(() => {
    watchTasks(setTasks).catch(setError);
  }, []);

  return (
    <div className="screen">
      <TitleBar repo={repo.name}>
        <span className="summary" role="status">
          {running > 0 && <span>{t("tasks.summaryRunning", { count: running })}</span>}
          {needsYou > 0 && <b>{t("tasks.summaryNeedsYou", { count: needsYou })}</b>}
        </span>
      </TitleBar>
      {problem !== undefined && (
        <div className="notice">
          <ErrorMessage error={problem} />
        </div>
      )}
      <div className="workspace">
        <ActivityBar tasks={{ shown: sidebar, onToggle: () => showSidebar(!sidebar) }} onOpen={onOpen} />
        {sidebar && (
          <Sidebar tasks={tasks} selected={selected} onSelect={select} onNew={() => select(undefined)} />
        )}
        {task ? <TaskScreen key={task.id} task={task} /> : <NewTask onCreated={select} />}
      </div>
      <StatusBar repo={repo} task={task} />
    </div>
  );
}
