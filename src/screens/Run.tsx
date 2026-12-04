import { useTranslation } from "react-i18next";
import type { Task } from "../backend";
import ErrorMessage from "../components/ErrorMessage";
import Output from "../components/Output";
import TaskBar, { type View } from "../components/TaskBar";
import { useRun } from "../run";

interface Props {
  task: Task;
  onView: (view: View) => void;
}

/** Starts the task's app with the repository's run command and shows its output. */
export default function Run({ task, onView }: Props) {
  const { t } = useTranslation();
  const { run, mine, running, busy, error, start, stop } = useRun(task);

  return (
    <main className="run">
      <TaskBar
        task={task}
        view="run"
        onView={onView}
        actions={
          mine && running ? (
            <button type="button" disabled={busy} onClick={stop}>
              {t("run.stop")}
            </button>
          ) : (
            <button type="button" className="primary" disabled={busy} onClick={start}>
              {t("run.start")}
            </button>
          )
        }
      />
      <div className="run-body">
        {error !== undefined && <ErrorMessage error={error} />}
        {!mine && running && <p className="warning">{t("run.other")}</p>}
        {mine ? (
          <>
            <p className="run-head">
              <code>{run.command}</code>
              <span className={`tool-status ${run.status}`} role="status">
                {t(`run.status.${run.status}`)}
              </span>
            </p>
            <Output text={run.output} />
          </>
        ) : (
          <p className="muted">{t("run.empty")}</p>
        )}
      </div>
    </main>
  );
}
