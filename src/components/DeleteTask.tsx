import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { deleteTask, type Task } from "../backend";
import ErrorMessage from "./ErrorMessage";

/** A button that deletes the task after the user confirms. */
export default function DeleteTask({ task }: { task: Task }) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<unknown>();

  async function remove() {
    setDeleting(true);
    setError(undefined);
    try {
      await deleteTask(task.id);
    } catch (e) {
      setError(e);
      setDeleting(false);
    }
  }

  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()}>
        {t("delete.open")}
      </button>
      <dialog ref={dialog} aria-labelledby="delete-title">
        <h2 id="delete-title">{t("delete.title")}</h2>
        <p>{t("delete.warning")}</p>
        <code className="chip">{task.branch}</code>
        {error !== undefined && <ErrorMessage error={error} />}
        <div className="choices">
          <button type="button" autoFocus onClick={() => dialog.current?.close()}>
            {t("delete.cancel")}
          </button>
          <button type="button" className="danger" disabled={deleting} onClick={remove}>
            {t("delete.confirm")}
          </button>
        </div>
      </dialog>
    </>
  );
}
