import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { type Repo, type Task, watchTasks } from "../backend";
import ErrorMessage from "../components/ErrorMessage";
import RepositoryCommands from "../components/RepositoryCommands";
import TaskList, { inGroup } from "../components/TaskList";
import TopBar from "../components/TopBar";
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
  const task = tasks.find(({ id }) => id === selected);
  const running = inGroup(tasks, "running").length;
  const needsYou = inGroup(tasks, "needsYou").length;
  const problem = openError ?? error;

  useEffect(() => {
    watchTasks(setTasks).catch(setError);
  }, []);

  return (
    <div className="screen">
      <TopBar
        actions={
          <>
            <RepositoryCommands />
            <button type="button" onClick={onOpen}>
              {t("repository.open")}
            </button>
            <button type="button" onClick={() => select(undefined)}>
              {t("tasks.new")}
            </button>
          </>
        }
      >
        <span className="muted">{repo.name}</span>
        {repo.branch && <code className="chip">{repo.branch}</code>}
        <span className="summary" role="status">
          {running > 0 && <span>{t("tasks.summaryRunning", { count: running })}</span>}
          {needsYou > 0 && <b>{t("tasks.summaryNeedsYou", { count: needsYou })}</b>}
        </span>
      </TopBar>
      {problem !== undefined && (
        <div className="notice">
          <ErrorMessage error={problem} />
        </div>
      )}
      <div className="workspace">
        {tasks.length > 0 && <TaskList tasks={tasks} selected={selected} onSelect={select} />}
        {task ? <TaskScreen key={task.id} task={task} /> : <NewTask onCreated={select} />}
      </div>
    </div>
  );
}
