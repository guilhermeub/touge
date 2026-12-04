import { useTranslation } from "react-i18next";
import type { Task } from "../backend";

/** In the order of docs/design: what needs the user comes first. */
const groups = [
  { name: "needsYou", statuses: ["approval", "stopped"] },
  { name: "review", statuses: ["review"] },
  { name: "running", statuses: ["running"] },
  { name: "done", statuses: ["done"] },
] as const;

export const inGroup = (tasks: Task[], group: (typeof groups)[number]["name"]) => {
  const { statuses } = groups.find(({ name }) => name === group)!;
  return tasks.filter(({ status }) => (statuses as readonly string[]).includes(status));
};

interface Props {
  tasks: Task[];
  selected?: number;
  onSelect: (id: number) => void;
}

export default function TaskList({ tasks, selected, onSelect }: Props) {
  const { t } = useTranslation();

  function detail({ agent, status, activity }: Task) {
    // The activity is the agent's own text, so it is not translated.
    const doing = status === "running" || status === "approval" ? (activity ?? t("tasks.working")) : t(`tasks.${status}`);
    return [agent, doing].filter(Boolean).join(" · ");
  }

  return (
    <nav className="tasks" aria-label={t("tasks.label")}>
      {groups.map(({ name }) => {
        const members = inGroup(tasks, name);
        if (members.length === 0) return null;
        return (
          <section key={name} className={name}>
            <h2>
              {t(`tasks.groups.${name}`)} · {members.length}
            </h2>
            {members.map((task) => (
              <button
                key={task.id}
                type="button"
                aria-current={task.id === selected}
                onClick={() => onSelect(task.id)}
              >
                <span>{task.title}</span>
                <small>{detail(task)}</small>
              </button>
            ))}
          </section>
        );
      })}
    </nav>
  );
}
