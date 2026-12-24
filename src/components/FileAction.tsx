import { type FormEvent, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { EditorState } from "../useEditor";
import ErrorMessage from "./ErrorMessage";

/** Something to do to the task's files that asks the user first. */
export type Action = { kind: "create"; folder: string } | { kind: "rename" | "delete"; path: string };

interface Props {
  action: Action;
  editor: EditorState;
  onClose: () => void;
}

/** Asks for a file's path, or whether to delete it, and then does it. Needs a `key` for each action. */
export default function FileAction({ action, editor, onClose }: Props) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [path, setPath] = useState(action.kind === "create" ? action.folder : action.path);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const { kind } = action;

  useEffect(() => {
    dialog.current?.showModal();
    // Typing replaces the name and keeps the folder.
    field.current?.setSelectionRange(path.lastIndexOf("/") + 1, path.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the dialog opens.
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      if (action.kind === "create") await editor.create(path);
      else if (action.kind === "rename") await editor.rename(action.path, path);
      else await editor.remove(action.path);
      onClose();
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="file-action-title" onClose={onClose}>
      <h2 id="file-action-title">{t(`files.${kind}Title`)}</h2>
      <form onSubmit={submit}>
        {action.kind === "delete" ? (
          <>
            <code className="chip">{action.path}</code>
            <p>{t("files.deleteWarning")}</p>
          </>
        ) : (
          <label>
            {t("files.path")}
            <input
              ref={field}
              type="text"
              value={path}
              autoFocus
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              onChange={(event) => setPath(event.target.value)}
            />
          </label>
        )}
        {error !== undefined && <ErrorMessage error={error} />}
        <div className="choices">
          <button type="button" autoFocus={kind === "delete"} onClick={onClose}>
            {t(kind === "delete" ? "files.keep" : "files.cancel")}
          </button>
          <button
            type="submit"
            className={kind === "delete" ? "danger" : "primary"}
            disabled={busy || (action.kind === "rename" && path === action.path) || path.trim() === "" || path.endsWith("/")}
          >
            {t(`files.${kind}Confirm`)}
          </button>
        </div>
      </form>
    </dialog>
  );
}
