import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { Task } from "../backend";
import { printShortcut, useCommands } from "../commands";
import BottomPanel from "../components/BottomPanel";
import Editor, { type Cursor } from "../components/Editor";
import ErrorMessage from "../components/ErrorMessage";
import FileAction, { type Action } from "../components/FileAction";
import FileIcon from "../components/FileIcon";
import FileTree from "../components/FileTree";
import TaskBar, { type View } from "../components/TaskBar";
import { languageOf } from "../highlight";
import type { EditorState } from "../useEditor";
import type { ReviewState } from "../useReview";

interface Props {
  task: Task;
  review: ReviewState;
  editor: EditorState;
  /** Where the status bar shows the cursor and the language. */
  status: HTMLElement | null;
  onView: (view: View) => void;
}

/** The task's files, and an editor for one of them. */
export default function Files({ task, review, editor, status, onView }: Props) {
  const { t } = useTranslation();
  const confirm = useRef<HTMLDialogElement>(null);
  const [cursor, setCursor] = useState<Cursor>();
  const [action, setAction] = useState<Action>();
  const { open, dirty, asking } = editor;

  useCommands([{ id: "save", label: t("editor.save"), shortcut: "mod+s", disabled: !dirty, run: editor.save }]);

  useEffect(() => {
    if (asking) confirm.current?.showModal();
    else confirm.current?.close();
  }, [asking]);

  return (
    <main className="files-view">
      <TaskBar
        task={task}
        view="files"
        onView={onView}
        actions={
          <button type="button" disabled={!dirty} onClick={editor.save}>
            {t("editor.save")}
            <kbd>{printShortcut("mod+s")}</kbd>
          </button>
        }
      />
      <div className="files-body">
        <FileTree
          files={editor.files}
          hunks={review.hunks}
          selected={open?.path}
          onSelect={(path) => editor.show({ path })}
          // A new file starts in the folder of the open one.
          onCreate={() => setAction({ kind: "create", folder: open?.path.slice(0, open.path.lastIndexOf("/") + 1) ?? "" })}
          onRename={(path) => setAction({ kind: "rename", path })}
          onDelete={(path) => setAction({ kind: "delete", path })}
        />
        <div className="center">
          {open && (
            <div className="pane-head">
              <FileIcon path={open.path} />
              <code>{open.path}</code>
              {dirty && <span className="muted">{t("editor.unsaved")}</span>}
            </div>
          )}
          {editor.error !== undefined && (
            <div className="notice">
              <ErrorMessage error={editor.error} />
              {(editor.error as { code?: string }).code === "fileChanged" && (
                <button type="button" className="small" onClick={editor.reload}>
                  {t("editor.reload")}
                </button>
              )}
            </div>
          )}
          {open?.file ? (
            <Editor
              key={`${open.path}:${open.read}`}
              path={open.path}
              text={editor.text ?? open.file.text}
              spot={open.spot}
              label={open.path}
              onChange={editor.change}
              onCursor={setCursor}
            />
          ) : (
            <div className="editor empty">
              {open?.problem !== undefined ? (
                <ErrorMessage error={open.problem} />
              ) : (
                !open && <p className="muted">{t("editor.choose")}</p>
              )}
            </div>
          )}
          <BottomPanel task={task} />
        </div>
      </div>
      {status &&
        open?.file &&
        cursor &&
        createPortal(
          <>
            <span>{t("editor.position", { ...cursor })}</span>
            {languageOf(open.path) && <span>{languageOf(open.path)!.name}</span>}
          </>,
          status,
        )}
      {action && (
        <FileAction key={JSON.stringify(action)} action={action} editor={editor} onClose={() => setAction(undefined)} />
      )}
      <dialog ref={confirm} aria-labelledby="discard-title" onClose={editor.keep}>
        <h2 id="discard-title">{t("editor.discardTitle")}</h2>
        <p>{t("editor.discardText", { file: open?.path })}</p>
        <div className="choices">
          <button type="button" autoFocus onClick={editor.keep}>
            {t("editor.keep")}
          </button>
          <button type="button" className="danger" onClick={editor.discard}>
            {t("editor.discard")}
          </button>
        </div>
      </dialog>
    </main>
  );
}
