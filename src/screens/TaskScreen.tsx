import { useEffect, useReducer, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { openTask, type Task } from "../backend";
import { useCommands } from "../commands";
import ChangedFiles from "../components/ChangedFiles";
import ErrorMessage from "../components/ErrorMessage";
import SearchPanel from "../components/SearchPanel";
import { type View, views } from "../components/TaskBar";
import { addEvents } from "../conversation";
import { addOffers, NOTHING, remember } from "../offers";
import { addUsage } from "../usage";
import UsageStatus from "../components/UsageStatus";
import { EvidenceProvider } from "../evidence";
import { useRun } from "../run";
import { type Spot, useEditor } from "../useEditor";
import { useReview } from "../useReview";
import { useSearch } from "../useSearch";
import Conversation from "./Conversation";
import Files from "./Files";
import Review from "./Review";
import Run from "./Run";

interface Props {
  task: Task;
  /** Where the sidebar shows the task's files. */
  sidebar: HTMLElement | null;
  /** Where the sidebar shows the search in the task's files, and how often the user asked for it. */
  search: { slot: HTMLElement | null; asked: number };
  /** Where the status bar shows what the view adds to it. */
  status: HTMLElement | null;
  /** Grows when the task's files were changed from outside this screen. */
  changed: number;
  /** Told whether the editor has changes that are not saved. */
  onUnsaved: (unsaved: boolean) => void;
}

/** Shows one task. Needs a `key`, because it loads the task only once. */
export default function TaskScreen({ task, sidebar, search, status, changed: touched, onUnsaved }: Props) {
  const [items, show] = useReducer(addEvents, []);
  const [offers, offer] = useReducer(addOffers, NOTHING);
  const [usage, use] = useReducer(addUsage, undefined);
  /** Why the conversation could not be read. */
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    if (offers !== NOTHING) remember(task.kind, offers);
  }, [offers, task.kind]);
  const [chosen, setView] = useState<View>(task.status === "review" ? "review" : "conversation");
  // Without its folder, a task has only its conversation.
  const view = task.gone ? "conversation" : chosen;
  const review = useReview(task, items);
  const editor = useEditor(task, review.refresh);
  const opened = useRef(false);
  useEffect(() => {
    // The files may have changed while another view was open. The first time, the review is being read already.
    if (opened.current && view === "review") review.refresh();
    opened.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the view changes.
  }, [view]);
  useEffect(() => {
    if (touched > 0) review.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the files change.
  }, [touched]);
  const { dirty } = editor;
  useEffect(() => {
    onUnsaved(dirty);
    return () => onUnsaved(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the parent gives a new function on each render.
  }, [dirty]);
  const { id } = task;
  const changed = [...new Set(review.hunks.map(({ file }) => file))];
  // The files are others after each turn and each save, and so is the snapshot.
  const found = useSearch(id, changed, review.data?.snapshot);
  const { t } = useTranslation();
  const run = useRun(task);

  useCommands([
    ...views.map((name, i) => ({
      id: `view-${name}`,
      label: t("palette.view", { view: t(`views.${name}`) }),
      shortcut: `mod+${i + 1}`,
      disabled: name === view,
      run: () => setView(name),
    })),
    run.mine && run.running
      ? { id: "stop", label: t("palette.stop"), disabled: run.busy, run: run.stop }
      : { id: "run", label: t("palette.run"), disabled: run.busy, run: run.start },
    ...editor.files.map((file) => {
      return { id: `file-${file}`, group: "file" as const, label: file, run: () => openFile(file) };
    }),
  ]);

  useEffect(() => {
    let current = true;
    openTask(id, (events) => {
      if (!current) return;
      show(events);
      offer(events);
      use(events);
    }).catch(setError);
    return () => {
      current = false;
    };
  }, [id]);

  function showFile(file: string) {
    const change = review.changes.find(({ hunks }) => hunks.some((hunk) => hunk.file === file));
    if (change) review.select(change.id);
    setView("review");
  }

  /** Shows a file in the editor. */
  function openFile(path: string, spot?: Spot) {
    editor.show({ path, spot });
    setView("files");
  }

  function screen() {
    switch (view) {
      case "review":
        return <Review task={task} items={items} review={review} onView={setView} onOpenFile={(path, line) => openFile(path, line === undefined ? undefined : { line })} />;
      case "conversation":
        return <Conversation task={task} items={items} offers={offers} files={editor.files} onView={setView} />;
      case "files":
        return <Files task={task} review={review} editor={editor} status={status} onView={setView} />;
      case "run":
        return <Run task={task} onView={setView} />;
    }
  }

  return (
    <>
      {sidebar &&
        review.hunks.length > 0 &&
        createPortal(
          <ChangedFiles
            hunks={review.hunks}
            shown={view === "review" ? review.shown?.hunks.map(({ file }) => file) : undefined}
            onSelect={showFile}
          />,
          sidebar,
        )}
      {error !== undefined && (
        <div className="notice">
          <ErrorMessage error={error} />
        </div>
      )}
      {status && usage && createPortal(<UsageStatus usage={usage} />, status)}
      {search.slot && createPortal(<SearchPanel search={found} asked={search.asked} onOpen={openFile} />, search.slot)}
      <EvidenceProvider
        task={task}
        items={items}
        snapshot={review.data?.snapshot}
        hunks={review.hunks}
        onTested={review.refresh}
        onOpenFile={(path, line, column) => openFile(path, line === undefined ? undefined : { line, column })}
      >
        {screen()}
      </EvidenceProvider>
    </>
  );
}
