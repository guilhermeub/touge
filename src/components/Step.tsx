import { useTranslation } from "react-i18next";
import type { ToolItem } from "../conversation";
import { describe, output } from "../review";

/** A tool call that can be opened to see what it returned. */
export default function Step({ item }: { item: ToolItem }) {
  const { t } = useTranslation();
  const { tool } = item;
  return (
    <details className="step">
      <summary>
        {describe(item) ?? t("tool.untitled")}
        {tool.status === "failed" && <b> {t("tool.status.failed")}</b>}
        {item.by !== undefined && <small> {t("subagent.by", { name: item.by || t("subagent.untitled") })}</small>}
      </summary>
      <pre>{[tool.title, output(item)].filter(Boolean).join("\n\n")}</pre>
    </details>
  );
}
