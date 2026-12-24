import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { reviewTask, type Task } from "../backend";
import type { ReviewState, Undoing } from "../useReview";
import ErrorMessage from "./ErrorMessage";

interface Props {
  task: Task;
  undoing: Undoing;
  review: ReviewState;
}

/** Asks whether to take some changes back from the task's files, and then does it. Needs a `key` for each request. */
export default function UndoDialog({ task, undoing, review }: Props) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [files, setFiles] = useState(undoing.files);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const { undo, title, added, removed } = undoing;
  const close = () => review.askUndo(undefined);

  useEffect(() => {
    dialog.current?.showModal();
    if (!("part" in undo)) return;
    let current = true;
    reviewTask(task.id, undo.part).then(
      ({ hunks }) => current && setFiles([...new Set(hunks.map(({ file }) => file))]),
      (e) => current && setError(e),
    );
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the dialog opens: each request has its own `key`.
  }, []);

  async function confirm() {
    setBusy(true);
    setError(undefined);
    try {
      await review.undo(undo);
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="undo" aria-labelledby="undo-title" onClose={close}>
      <h2 id="undo-title">{t("undo.title")}</h2>
      <p>
        <b>{title}</b>{" "}
        <span className="muted">
          +{added} −{removed}
        </span>
      </p>
      {files && (
        <ul className="files">
          {files.map((file) => (
            <li key={file}>
              <code>{file}</code>
            </li>
          ))}
        </ul>
      )}
      <p>{t("undo.warning")}</p>
      {error !== undefined && <ErrorMessage error={error} />}
      <div className="choices">
        <button type="button" autoFocus onClick={close}>
          {t("undo.keep")}
        </button>
        <button type="button" className="danger" disabled={busy} onClick={confirm}>
          {t("undo.confirm")}
        </button>
      </div>
    </dialog>
  );
}
