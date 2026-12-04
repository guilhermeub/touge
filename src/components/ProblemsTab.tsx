import { useTranslation } from "react-i18next";
import type { Problem } from "../backend";
import type { useChecks } from "../evidence";
import { whereOf } from "../problems";
import ErrorMessage from "./ErrorMessage";
import Output from "./Output";

/** What the repository's check command found in the task: first on the lines that the task changed. */
export default function ProblemsTab({ checks }: { checks: ReturnType<typeof useChecks> }) {
  const { t } = useTranslation();
  const { check, verdict, running, mine, others, error, openFile } = checks;
  const found = mine.length + others.length;
  const ended = verdict === "passed" || verdict === "failed" || verdict === "stale";

  const list = (problems: Problem[]) => (
    <ul className="problems">
      {problems.map((problem, at) => (
        <li key={at}>
          <button type="button" onClick={() => openFile(problem.file, problem.line, problem.column ?? undefined)}>
            <span className={problem.severity}>{t(`problems.severity.${problem.severity}`)}</span>
            <code>{whereOf(problem)}</code>
            <span>{problem.message}</span>
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="bottom-body problems-tab">
      {error !== undefined && <ErrorMessage error={error} />}
      {!check && <p className="muted">{t("problems.empty")}</p>}
      {check && running && <Output text={check.output} />}
      {check && verdict === "stopped" && <p className="muted">{t("problems.stopped")}</p>}
      {check && ended && (
        <>
          {verdict === "stale" && <p className="warning">{t("problems.stale")}</p>}
          {found === 0 && check.status === "passed" && <p className="muted">{t("problems.none")}</p>}
          {found === 0 && check.status === "failed" && <p className="warning">{t("problems.unread")}</p>}
          {found > 0 && mine.length === 0 && <p className="muted">{t("problems.noneMine")}</p>}
          {list(mine)}
          {others.length > 0 && (
            <details>
              <summary>{t("problems.others", { count: others.length })}</summary>
              {list(others)}
            </details>
          )}
          <details open={found === 0 && check.status === "failed"}>
            <summary>{t("problems.output")}</summary>
            <Output text={check.output} />
          </details>
        </>
      )}
    </div>
  );
}
