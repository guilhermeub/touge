import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { type Repo, type Task, watchTasks } from "../backend";
import { type Command, useCommands } from "../commands";
import ActivityBar from "../components/ActivityBar";
import ErrorMessage from "../components/ErrorMessage";
import Sidebar from "../components/Sidebar";
import StatusBar from "../components/StatusBar";
import { inGroup, useDoing } from "../components/TaskList";
import TaskTabs from "../components/TaskTabs";
import TitleBar from "../components/TitleBar";
import { RunProvider } from "../run";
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
  const doing = useDoing();
  const [tasks, setTasks] = useState<Task[]>([]);
  // The open tabs and the one in front are kept for each repository.
  const [opened, setOpened] = useStored<number[]>(`touge.tabs.${repo.path}`, []);
  const [front, setFront] = useStored<number | null>(`touge.tab.${repo.path}`, null);
  const [error, setError] = useState<unknown>();
  const [files, setFiles] = useState<HTMLElement | null>(null);
  const [status, setStatus] = useState<HTMLElement | null>(null);
  const [sidebar, showSidebar] = useStored("touge.sidebar", true);
  // A stored tab may be of a task that was deleted since.
  const tabs = opened.flatMap((id) => tasks.find((task) => task.id === id) ?? []);
  const task = tabs.find(({ id }) => id === front);
  const selected = task?.id;
  const running = inGroup(tasks, "running").length;
  const needsYou = inGroup(tasks, "needsYou").length;
  const problem = openError ?? error;

  useEffect(() => {
    watchTasks(setTasks).catch(setError);
  }, []);

  function select(id: number) {
    if (!opened.includes(id)) setOpened([...opened, id]);
    setFront(id);
  }

  function close(id: number) {
    const rest = tabs.filter((tab) => tab.id !== id);
    setOpened(rest.map((tab) => tab.id));
    // The tab that takes the closed one's place comes to the front.
    const next = rest[Math.min(tabs.findIndex((tab) => tab.id === id), rest.length - 1)];
    if (id === front) setFront(next?.id ?? null);
  }

  const closeTab: Command[] = task
    ? [{ id: "close-tab", label: t("tabs.close", { title: task.title }), run: () => close(task.id) }]
    : [];
  useCommands([
    { id: "new-task", label: t("tasks.new"), shortcut: "mod+n", run: () => setFront(null) },
    ...closeTab,
    ...tasks.map((task): Command => {
      return { id: `task-${task.id}`, group: "task", label: task.title, detail: doing(task), run: () => select(task.id) };
    }),
  ]);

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
          <Sidebar
            tasks={tasks}
            selected={selected}
            onSelect={select}
            onNew={() => setFront(null)}
            filesRef={setFiles}
          />
        )}
        <div className="main">
          <TaskTabs tasks={tabs} selected={selected} onSelect={setFront} onClose={close} />
          <RunProvider>
            {task ? <TaskScreen key={task.id} task={task} sidebar={files} status={status} /> : <NewTask onCreated={select} />}
          </RunProvider>
        </div>
      </div>
      <StatusBar repo={repo} task={task} slotRef={setStatus} />
    </div>
  );
}
