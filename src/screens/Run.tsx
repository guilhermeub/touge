import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { repositoryCommands, type Task } from "../backend";
import ErrorMessage from "../components/ErrorMessage";
import Output from "../components/Output";
import Preview from "../components/Preview";
import Splitter, { usePanel } from "../components/Splitter";
import TaskBar, { type View } from "../components/TaskBar";
import { addressOf } from "../preview";
import { useRun } from "../run";

interface Props {
  task: Task;
  onView: (view: View) => void;
}

/** Starts the task's app with the repository's run command, and shows its output and the app itself. */
export default function Run({ task, onView }: Props) {
  const { t } = useTranslation();
  const { run, mine, running, busy, error, start, stop } = useRun(task);
  const size = usePanel("run-output", 380, 220, 900);
  /** The address that the repository set for its app, if it set one. */
  const [fixed, setFixed] = useState("");

  // Read again for each run: the commands may have changed since the last one.
  useEffect(() => {
    repositoryCommands().then(({ preview }) => setFixed(preview), () => {});
  }, [run.command, run.status]);

  // An app that ended has no page to show.
  const address = mine && running ? addressOf(run.output, fixed) : undefined;
  const output = mine && (
    <>
      <p className="run-head">
        <code>{run.command}</code>
        <span className={`tool-status ${run.status}`} role="status">
          {t(`run.status.${run.status}`)}
        </span>
      </p>
      <Output text={run.output} />
    </>
  );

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
      {address ? (
        <div className="run-split">
          <div className="run-body" style={{ width: size.size }}>
            {error !== undefined && <ErrorMessage error={error} />}
            {output}
          </div>
          <Splitter label={t("resize.output")} panel={size} grows="right" />
          <Preview address={address} />
        </div>
      ) : (
        <div className="run-body">
          {error !== undefined && <ErrorMessage error={error} />}
          {!mine && running && <p className="warning">{t("run.other")}</p>}
          {output || <p className="muted">{t("run.empty")}</p>}
          {mine && running && <p className="muted">{t("preview.waiting")}</p>}
        </div>
      )}
    </main>
  );
}
