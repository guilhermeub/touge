import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { approveTask, type Review, type Task } from "../backend";
import ErrorMessage from "./ErrorMessage";

interface Props {
  task: Task;
  review: Review | undefined;
  /** Suggested for the commit. */
  message: string;
  /** How many changes the user has not marked as reviewed. */
  unreviewed: number;
  disabled: boolean;
  /** Called after the task was delivered, and when it turns out to have changed. */
  onChange: () => void;
}

/** A button that delivers the task after the user confirms. */
export default function Approve({ task, review, message, unreviewed, disabled, onChange }: Props) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const { snapshot, target } = review ?? {};
  const ready = !disabled && !!snapshot && !!target && review!.hunks.length > 0;

  function open() {
    setText(message);
    setError(undefined);
    dialog.current?.showModal();
  }

  async function merge() {
    setBusy(true);
    setError(undefined);
    try {
      await approveTask(task.id, { snapshot: snapshot!, target: target!, message: text.trim() });
      dialog.current?.close();
      onChange();
    } catch (e) {
      setError(e);
      if ((e as { code?: string }).code === "outdated") onChange();
    }
    setBusy(false);
  }

  return (
    <>
      <button type="button" className="primary" disabled={!ready} onClick={open}>
        {t("ship.approve")}
      </button>
      <dialog ref={dialog} aria-labelledby="approve-title">
        <h2 id="approve-title">{t("ship.title")}</h2>
        <p>{t("ship.merge", { branch: task.branch, target })}</p>
        {unreviewed > 0 && <p className="warning">{t("ship.unreviewed", { count: unreviewed })}</p>}
        <label>
          {t("ship.message")}
          <textarea rows={5} value={text} onChange={(event) => setText(event.target.value)} />
        </label>
        {error !== undefined && <ErrorMessage error={error} />}
        <div className="choices">
          <button type="button" autoFocus onClick={() => dialog.current?.close()}>
            {t("ship.cancel")}
          </button>
          <button type="button" className="primary" disabled={busy || text.trim() === ""} onClick={merge}>
            {t("ship.confirmMerge", { target })}
          </button>
        </div>
      </dialog>
    </>
  );
}
