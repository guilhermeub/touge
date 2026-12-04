import { FolderOpen, ListTodo } from "lucide-react";
import { useTranslation } from "react-i18next";
import { type Command, useCommands } from "../commands";
import Agents from "./Agents";
import IconButton from "./IconButton";
import RepositoryCommands from "./RepositoryCommands";

interface Props {
  /** Set when a repository is open: whether its tasks are shown, and how to change that. */
  tasks?: { shown: boolean; onToggle: () => void };
  onOpen: () => void;
}

/** The narrow bar at the window's edge: what the sidebar shows, and the settings. */
export default function ActivityBar({ tasks, onOpen }: Props) {
  const { t } = useTranslation();
  const toggle: Command[] = tasks
    ? [{ id: "sidebar", label: t("palette.toggleTasks"), shortcut: "mod+b", run: tasks.onToggle }]
    : [];
  useCommands([...toggle, { id: "open", label: t("repository.open"), run: onOpen }]);

  return (
    <nav className="activity" aria-label={t("shell.activity")}>
      {tasks && (
        <IconButton label={t("tasks.label")} aria-pressed={tasks.shown} onClick={tasks.onToggle}>
          <ListTodo aria-hidden="true" size={17} />
        </IconButton>
      )}
      <div className="spacer" />
      <Agents />
      {tasks && <RepositoryCommands />}
      <IconButton label={t("repository.open")} onClick={onOpen}>
        <FolderOpen aria-hidden="true" size={17} />
      </IconButton>
    </nav>
  );
}
