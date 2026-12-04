import { useEffect, useReducer, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { type RunState, type RunUpdate, runTask, stopRun, type Task, watchRun } from "../backend";
import ErrorMessage from "../components/ErrorMessage";
import TaskHeader, { type View } from "../components/TaskHeader";

interface Props {
  task: Task;
  onView: (view: View) => void;
}

const nothing: RunState = { task: null, command: "", status: "ended", output: "" };

const update = (state: RunState, change: RunUpdate): RunState =>
  change.type === "state" ? change : { ...state, output: state.output + change.text };

/** Starts the task's app with the repository's run command and shows its output. */
export default function Run({ task, onView }: Props) {
  const { t } = useTranslation();
  const [run, show] = useReducer(update, nothing);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const output = useRef<HTMLPreElement>(null);
  const mine = run.task === task.id;
  const running = run.status === "running";

  useEffect(() => {
    let current = true;
    watchRun((change) => current && show(change)).catch(setError);
    return () => {
      current = false;
    };
  }, []);

  // Follow the output.
  useEffect(() => {
    output.current?.scrollTo({ top: output.current.scrollHeight });
  }, [run.output]);

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (e) {
      setError(e);
    }
    setBusy(false);
  }

  return (
    <main className="run">
      <TaskHeader
        task={task}
        view="run"
        onView={onView}
        actions={
          mine && running ? (
            <button type="button" disabled={busy} onClick={() => act(stopRun)}>
              {t("run.stop")}
            </button>
          ) : (
            <button type="button" className="primary" disabled={busy} onClick={() => act(() => runTask(task.id))}>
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
            <pre ref={output}>{run.output}</pre>
          </>
        ) : (
          <p className="muted">{t("run.empty")}</p>
        )}
      </div>
    </main>
  );
}
