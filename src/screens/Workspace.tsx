import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { type Recent, recentRepositories, type Repo, type Task, watchTasks } from "../backend";
import { type Command, useCommands } from "../commands";
import { useAttention } from "../attention";
import ActivityBar from "../components/ActivityBar";
import Attention from "../components/Attention";
import ErrorMessage from "../components/ErrorMessage";
import Sidebar, { type Panel } from "../components/Sidebar";
import StatusBar from "../components/StatusBar";
import { inGroup, useDoing } from "../components/TaskList";
import TaskTabs from "../components/TaskTabs";
import MissingTools from "../components/MissingTools";
import TitleBar from "../components/TitleBar";
import { RunProvider } from "../run";
import { useStored } from "../stored";
import NewTask from "./NewTask";
import TaskScreen from "./TaskScreen";

interface Props {
  repo: Repo;
  onOpen: () => void;
  onOpenRecent: (path: string) => void;
  /** Goes back to the list of repositories. */
  onClose: () => void;
  openError?: unknown;
}

/** Shows one repository's tasks. Needs a `key`, because it loads them only once. */
export default function Workspace({ repo, onOpen, onOpenRecent, onClose, openError }: Props) {
  const { t } = useTranslation();
  const doing = useDoing();
  const [tasks, setTasks] = useState<Task[]>([]);
  /** Whether the tasks were read, so that none yet is not taken for none at all. */
  const [loaded, setLoaded] = useState(false);
  // The open tabs and the one in front are kept for each repository.
  const [opened, setOpened] = useStored<number[]>(`touge.tabs.${repo.path}`, []);
  const [front, setFront] = useStored<number | null>(`touge.tab.${repo.path}`, null);
  const [error, setError] = useState<unknown>();
  const [files, setFiles] = useState<HTMLElement | null>(null);
  const [status, setStatus] = useState<HTMLElement | null>(null);
  const [search, setSearch] = useState<HTMLElement | null>(null);
  const [sidebar, showSidebar] = useStored("touge.sidebar", true);
  const [panel, setPanel] = useStored<Panel>("touge.sidebar.panel", "tasks");
  const [unsaved, setUnsaved] = useState<number>();
  /** The task whose files were last changed from the sidebar, and how many times that happened. */
  const [changed, setChanged] = useState({ task: 0, times: 0 });
  /** Counts the times that the user asked to search. */
  const [asked, setAsked] = useState(0);
  // A stored tab may be of a task that was deleted since.
  const tabs = opened.flatMap((id) => tasks.find((task) => task.id === id) ?? []);
  const task = tabs.find(({ id }) => id === front);
  const selected = task?.id;
  const running = inGroup(tasks, "running").length;
  const problem = openError ?? error;

  const [recents, setRecents] = useState<Recent[]>([]);

  useEffect(() => {
    const show = (tasks: Task[]) => {
      setTasks(tasks);
      setLoaded(true);
    };
    watchTasks(show).catch(setError);
    // For the palette. A list that fails to load only leaves it shorter.
    recentRepositories().then(setRecents, () => {});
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

  /** Shows a panel in the sidebar, or hides the sidebar when there is none. */
  function showPanel(next?: Panel) {
    showSidebar(next !== undefined);
    if (next) setPanel(next);
    if (next === "search") setAsked(asked + 1);
  }

  const attention = useAttention(repo.path, tasks, selected, select);
  const { pending } = attention;

  /** Opens the task after the one on screen that waits for the user. */
  function next() {
    const waiting = [...new Set(pending.map(({ task }) => task.id))];
    const at = selected === undefined ? -1 : waiting.indexOf(selected);
    if (waiting.length > 0) select(waiting[(at + 1) % waiting.length]);
  }

  const closeTab: Command[] = task
    ? [{ id: "close-tab", label: t("tabs.close", { title: task.title }), run: () => close(task.id) }]
    : [];
  useCommands([
    { id: "new-task", label: t("tasks.new"), shortcut: "mod+n", run: () => setFront(null) },
    ...closeTab,
    { id: "next-pending", label: t("attention.next"), shortcut: "mod+i", disabled: pending.length === 0, run: next },
    { id: "close-repository", label: t("repository.close"), run: onClose },
    ...recents
      .filter((recent) => recent.found && recent.path !== repo.path)
      .map((recent): Command => {
        const label = t("repository.openRecent", { name: recent.name });
        return { id: `recent-${recent.path}`, label, detail: recent.path, run: () => onOpenRecent(recent.path) };
      }),
    ...tasks.map((task): Command => {
      return { id: `task-${task.id}`, group: "task", label: task.title, detail: doing(task), run: () => select(task.id) };
    }),
  ]);

  return (
    <div className="screen">
      <TitleBar repo={repo.name}>
        <span className="summary" role="status">
          {running > 0 && <span>{t("tasks.summaryRunning", { count: running })}</span>}
        </span>
        <Attention
          pending={pending}
          enabled={attention.enabled}
          onEnabled={attention.setEnabled}
          onOpen={select}
        />
      </TitleBar>
      <MissingTools />
      {problem !== undefined && (
        <div className="notice">
          <ErrorMessage error={problem} />
        </div>
      )}
      <div className="workspace">
        <ActivityBar
          sidebar={{ shown: sidebar ? panel : undefined, onShow: showPanel, onToggle: () => showSidebar(!sidebar) }}
          onOpen={onOpen}
        />
        {sidebar && (
          <Sidebar
            panel={panel}
            tasks={tasks}
            unseen={attention.unseen}
            selected={selected}
            onSelect={select}
            onNew={() => setFront(null)}
            first={loaded && tasks.length === 0}
            filesRef={setFiles}
            searchRef={setSearch}
            unsaved={unsaved}
            onChanged={(task) => setChanged({ task, times: changed.times + 1 })}
          />
        )}
        <div className="main">
          <TaskTabs tasks={tabs} unseen={attention.unseen} selected={selected} onSelect={setFront} onClose={close} />
          <RunProvider>
            {task ? (
              <TaskScreen
                key={task.id}
                task={task}
                sidebar={files}
                search={{ slot: search, asked }}
                status={status}
                changed={changed.task === task.id ? changed.times : 0}
                onUnsaved={(dirty) => setUnsaved(dirty ? task.id : undefined)}
              />
            ) : (
              <NewTask onCreated={select} />
            )}
          </RunProvider>
        </div>
      </div>
      <StatusBar repo={repo} task={task} slotRef={setStatus} />
    </div>
  );
}
