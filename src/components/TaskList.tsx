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

/** What the task is doing. The activity is the agent's own text, so it is not translated. */
export function useDoing() {
  const { t } = useTranslation();
  return ({ status, activity }: Task) =>
    status === "running" || status === "approval" ? (activity ?? t("tasks.working")) : t(`tasks.${status}`);
}

interface Props {
  tasks: Task[];
  /** The tasks that changed while the user was not looking. */
  unseen: number[];
  selected?: number;
  onSelect: (id: number) => void;
}

export default function TaskList({ tasks, unseen, selected, onSelect }: Props) {
  const { t } = useTranslation();
  const doing = useDoing();

  return (
    <nav className="tasks" aria-label={t("tasks.label")}>
      {groups.map(({ name }) => {
        const members = inGroup(tasks, name);
        if (members.length === 0) return null;
        return (
          <section key={name} className={name}>
            <h3>
              {t(`tasks.groups.${name}`)} <span>{members.length}</span>
            </h3>
            {members.map((task) => (
              <button
                key={task.id}
                type="button"
                className={unseen.includes(task.id) ? "row unseen" : "row"}
                aria-current={task.id === selected}
                onClick={() => onSelect(task.id)}
              >
                <span className="mark" aria-hidden="true" />
                <span className="name">
                  {task.title}
                  {unseen.includes(task.id) && <span className="visually-hidden"> {t("attention.unseen")}</span>}
                </span>
                <small>{doing(task)}</small>
              </button>
            ))}
          </section>
        );
      })}
    </nav>
  );
}
