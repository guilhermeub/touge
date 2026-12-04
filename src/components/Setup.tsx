import { useTranslation } from "react-i18next";
import type { SetupItem } from "../conversation";

/** The repository's setup command and what it printed. */
export default function Setup({ item: { command, ok, output } }: { item: SetupItem }) {
  const { t } = useTranslation();
  const status = ok === undefined ? "in_progress" : ok ? "completed" : "failed";

  return (
    <section className="tool-call">
      <div className="tool-head">
        <span>{t("commands.preparing")}</span>
        <span className={`tool-status ${status}`}>{t(`tool.status.${status}`)}</span>
      </div>
      <code>{command}</code>
      {ok === false && <p>{t("commands.setupFailed")}</p>}
      {output && (
        <details open={ok === false}>
          <summary>{t("tool.details")}</summary>
          <pre>{output}</pre>
        </details>
      )}
    </section>
  );
}
