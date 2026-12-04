import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { type Repo, type Task, watchTasks } from "../backend";
import ErrorMessage from "../components/ErrorMessage";
import TaskList from "../components/TaskList";
import TopBar from "../components/TopBar";
import Conversation from "./Conversation";
import NewTask from "./NewTask";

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
  const problem = openError ?? error;

  useEffect(() => {
    watchTasks(setTasks).catch(setError);
  }, []);

  return (
    <div className="screen">
      <TopBar
        actions={
          <>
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
      </TopBar>
      {problem !== undefined && (
        <div className="notice">
          <ErrorMessage error={problem} />
        </div>
      )}
      <div className="workspace">
        {tasks.length > 0 && <TaskList tasks={tasks} selected={selected} onSelect={select} />}
        {task ? <Conversation key={task.id} task={task} /> : <NewTask onCreated={select} />}
      </div>
    </div>
  );
}
