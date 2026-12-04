import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { printShortcut, useCommands } from "../commands";
import { useChecks, useTests } from "../evidence";
import { type Approval, approveTask, openPullRequest, resolveTask, type Review, type Task } from "../backend";
import ErrorMessage from "./ErrorMessage";

interface Props {
  task: Task;
  review: Review | undefined;
  /** Suggested for the commit. */
  message: string;
  /** How many changes the user has not marked as reviewed. */
  unreviewed: number;
  /** How many comments the user is not done with. */
  unresolved: number;
  disabled: boolean;
  /** Whether the task's branch has a pull request. */
  hasPullRequest: boolean;
  /** Called after the task was delivered, and when it turns out to have changed. */
  onChange: () => void;
  /** Called when the agent starts to resolve conflicts. */
  onResolving: () => void;
}

/** A button that delivers the task after the user confirms. */
export default function Approve(props: Props) {
  const { task, review, message, unreviewed, unresolved, disabled, hasPullRequest, onChange, onResolving } = props;
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const { verdict } = useTests();
  const doubt = verdict === "failed" || verdict === "stale" || verdict === "running";
  const checks = useChecks();
  // Only what the check says about the files as they are, and only what the task itself brought.
  const errors = checks.fresh ? checks.mine.filter(({ severity }) => severity === "error").length : 0;
  const { snapshot, target, conflicts = [] } = review ?? {};
  const ready = !disabled && !!snapshot && !!target && review!.hunks.length > 0;

  function open() {
    setText(message);
    setError(undefined);
    dialog.current?.showModal();
  }

  useCommands([{ id: "approve", label: t("ship.approve"), shortcut: "mod+enter", disabled: !ready, run: open }]);

  async function deliver(how: (id: number, approval: Approval) => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await how(task.id, { snapshot: snapshot!, target: target!, message: text.trim() });
      dialog.current?.close();
      onChange();
    } catch (e) {
      setError(e);
      // The review shows what is different now.
      if (["outdated", "conflicts"].includes((e as { code?: string }).code ?? "")) onChange();
    }
    setBusy(false);
  }

  async function resolve() {
    setBusy(true);
    setError(undefined);
    try {
      const files = conflicts.join("\n");
      await resolveTask(task.id, t("ship.resolveRequest", { target, files }));
      dialog.current?.close();
      onResolving();
    } catch (e) {
      setError(e);
    }
    setBusy(false);
  }

  const cancel = (
    <button type="button" autoFocus onClick={() => dialog.current?.close()}>
      {t("ship.cancel")}
    </button>
  );

  return (
    <>
      <button type="button" className="primary" disabled={!ready} onClick={open}>
        {t("ship.approve")}
        <kbd>{printShortcut("mod+enter")}</kbd>
      </button>
      <dialog ref={dialog} aria-labelledby="approve-title">
        {conflicts.length > 0 ? (
          <>
            <h2 id="approve-title">{t("ship.conflictsTitle", { target })}</h2>
            <p>{t("ship.conflicts", { target })}</p>
            <code>{conflicts.join("\n")}</code>
            <p>{t("ship.resolve", { target })}</p>
            {error !== undefined && <ErrorMessage error={error} />}
            <div className="choices">
              {cancel}
              <button type="button" className="primary" disabled={busy} onClick={resolve}>
                {t("ship.confirmResolve")}
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 id="approve-title">{t("ship.title")}</h2>
            <p>{t("ship.merge", { branch: task.branch, target })}</p>
            <p>{t(hasPullRequest ? "ship.pushed" : "ship.pullRequest", { branch: task.branch, target })}</p>
            {unreviewed > 0 && <p className="warning">{t("ship.unreviewed", { count: unreviewed })}</p>}
            {unresolved > 0 && <p className="warning">{t("ship.unresolved", { count: unresolved })}</p>}
            {doubt && <p className="warning">{t(`ship.tests.${verdict}`)}</p>}
            {errors > 0 && <p className="warning">{t("ship.problems", { count: errors })}</p>}
            <label>
              {t("ship.message")}
              <textarea rows={5} value={text} onChange={(event) => setText(event.target.value)} />
            </label>
            {error !== undefined && <ErrorMessage error={error} />}
            <div className="choices">
              {cancel}
              <button type="button" disabled={busy || text.trim() === ""} onClick={() => deliver(openPullRequest)}>
                {t(hasPullRequest ? "ship.updatePullRequest" : "ship.openPullRequest")}
              </button>
              <button
                type="button"
                className="primary"
                disabled={busy || text.trim() === ""}
                onClick={() => deliver(approveTask)}
              >
                {t("ship.confirmMerge", { target })}
              </button>
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
