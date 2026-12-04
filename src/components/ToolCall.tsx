import { useTranslation } from "react-i18next";
import type { ToolItem } from "../conversation";

interface Props {
  item: ToolItem;
  onAnswer: (id: string, optionId: string) => void;
}

/** Prints any JSON value with real line breaks, so that commands stay readable. */
function print(value: unknown): string {
  if (value === null || typeof value !== "object") return String(value);
  if (Array.isArray(value)) return value.map(print).join("\n");
  return Object.entries(value)
    .map(([key, entry]) => `${key}: ${print(entry)}`)
    .join("\n");
}

export default function ToolCall({ item: { tool, options }, onAnswer }: Props) {
  const { t } = useTranslation();
  const details = print(tool.input ?? tool.content ?? []);

  return (
    <section className={options ? "tool-call waiting" : "tool-call"}>
      <div className="tool-head">
        <span>{tool.title ?? t("tool.untitled")}</span>
        <span className={`tool-status ${tool.status}`}>
          {options ? t("agent.needsYou") : t(`tool.status.${tool.status ?? "pending"}`)}
        </span>
      </div>
      {tool.paths?.map((path) => (
        <code key={path}>{path}</code>
      ))}
      {/* Open while waiting: the user must see what they are approving. */}
      {details && (
        <details open={!!options}>
          <summary>{t("tool.details")}</summary>
          <pre>{details}</pre>
        </details>
      )}
      {options && (
        <div className="choices">
          {options.map((option) => (
            <button key={option.id} type="button" onClick={() => onAnswer(tool.id, option.id)}>
              {option.name}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
