import { useTranslation } from "react-i18next";
import type { Task } from "../backend";

interface Props {
  tasks: Task[];
  selected?: number;
  onSelect: (id: number) => void;
}

export default function TaskList({ tasks, selected, onSelect }: Props) {
  const { t } = useTranslation();

  return (
    <nav className="tasks" aria-label={t("tasks.label")}>
      {tasks.map((task) => (
        <button
          key={task.id}
          type="button"
          aria-current={task.id === selected}
          onClick={() => onSelect(task.id)}
        >
          <span>{task.title}</span>
        </button>
      ))}
    </nav>
  );
}
