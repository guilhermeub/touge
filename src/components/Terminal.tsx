import "@xterm/xterm/css/xterm.css";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { attach, focus, forget } from "../terminals";
import ErrorMessage from "./ErrorMessage";

/** The task's shell, in its worktree. */
export default function Terminal({ task }: { task: number }) {
  const { t } = useTranslation();
  const host = useRef<HTMLDivElement>(null);
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState<unknown>();
  const [round, setRound] = useState(0);

  useEffect(() => {
    setEnded(false);
    setError(undefined);
    return attach(task, host.current!, { onEnd: () => setEnded(true), onError: setError });
  }, [task, round]);

  function restart() {
    forget(task);
    setRound(round + 1);
    // After the new terminal is on screen.
    setTimeout(() => focus(task));
  }

  return (
    <>
      {error !== undefined && <ErrorMessage error={error} />}
      {ended && (
        <p className="terminal-ended muted" role="status">
          {t("terminal.ended")}
          <button type="button" className="small" onClick={restart}>
            {t("terminal.restart")}
          </button>
        </p>
      )}
      <div className="terminal" ref={host} role="group" aria-label={t("panel.terminal")} />
    </>
  );
}
