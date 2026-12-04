import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Task } from "../backend";
import IconButton from "./IconButton";

interface Props {
  /** The open tasks, in the order they were opened. */
  tasks: Task[];
  selected?: number;
  onSelect: (id: number) => void;
  onClose: (id: number) => void;
}

export default function TaskTabs({ tasks, selected, onSelect, onClose }: Props) {
  const { t } = useTranslation();

  return (
    <div className="tabs" role="tablist" aria-label={t("tabs.label")}>
      {tasks.map(({ id, title }) => (
        <div key={id} className={id === selected ? "tab selected" : "tab"} role="presentation">
          <button type="button" role="tab" aria-selected={id === selected} onClick={() => onSelect(id)}>
            {title}
          </button>
          <IconButton label={t("tabs.close", { title })} onClick={() => onClose(id)}>
            <X aria-hidden="true" size={12} />
          </IconButton>
        </div>
      ))}
    </div>
  );
}
