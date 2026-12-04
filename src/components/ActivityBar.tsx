import { FolderOpen, GitBranch, ListTodo, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { type Command, useCommands } from "../commands";
import Agents from "./Agents";
import IconButton from "./IconButton";
import RepositoryCommands from "./RepositoryCommands";
import type { Panel } from "./Sidebar";

interface Props {
  /** Set when a repository is open: what the sidebar shows, if it is shown, and how to change that. */
  sidebar?: { shown?: Panel; onShow: (panel?: Panel) => void; onToggle: () => void };
  onOpen: () => void;
}

/** The narrow bar at the window's edge: what the sidebar shows, and the settings. */
export default function ActivityBar({ sidebar, onOpen }: Props) {
  const { t } = useTranslation();
  const commands: Command[] = sidebar
    ? [
        { id: "sidebar", label: t("palette.toggleSidebar"), shortcut: "mod+b", run: sidebar.onToggle },
        { id: "search", label: t("palette.search"), shortcut: "mod+shift+f", run: () => sidebar.onShow("search") },
        { id: "branches", label: t("palette.branches"), run: () => sidebar.onShow("branches") },
      ]
    : [];
  useCommands([...commands, { id: "open", label: t("repository.open"), run: onOpen }]);

  /** A button that shows a panel, or hides the sidebar when the panel is the one shown. */
  function button(panel: Panel, label: string, Icon: typeof Search) {
    const shown = sidebar?.shown === panel;
    return (
      <IconButton label={label} aria-pressed={shown} onClick={() => sidebar?.onShow(shown ? undefined : panel)}>
        <Icon aria-hidden="true" size={17} />
      </IconButton>
    );
  }

  return (
    <nav className="activity" aria-label={t("shell.activity")}>
      {sidebar && button("tasks", t("tasks.label"), ListTodo)}
      {sidebar && button("search", t("search.label"), Search)}
      {sidebar && button("branches", t("branches.label"), GitBranch)}
      <div className="spacer" />
      <Agents />
      {sidebar && <RepositoryCommands />}
      <IconButton label={t("repository.open")} onClick={onOpen}>
        <FolderOpen aria-hidden="true" size={17} />
      </IconButton>
    </nav>
  );
}
