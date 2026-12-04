import { useEffect, useReducer, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { openTask, type Task } from "../backend";
import { useCommands } from "../commands";
import ChangedFiles from "../components/ChangedFiles";
import { type View, views } from "../components/TaskBar";
import { addEvents } from "../conversation";
import { useRun } from "../run";
import { useReview } from "../useReview";
import Conversation from "./Conversation";
import Files from "./Files";
import Review from "./Review";
import Run from "./Run";

interface Props {
  task: Task;
  /** Where the sidebar shows the task's files. */
  sidebar: HTMLElement | null;
}

/** Shows one task. Needs a `key`, because it loads the task only once. */
export default function TaskScreen({ task, sidebar }: Props) {
  const [items, show] = useReducer(addEvents, []);
  const [view, setView] = useState<View>(task.status === "review" ? "review" : "conversation");
  const review = useReview(task, items);
  const { id } = task;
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
    ...[...new Set(review.hunks.map(({ file }) => file))].map((file) => {
      return { id: `file-${file}`, group: "file" as const, label: file, run: () => showFile(file) };
    }),
  ]);

  useEffect(() => {
    let current = true;
    openTask(id, (events) => current && show(events));
    return () => {
      current = false;
    };
  }, [id]);

  function showFile(file: string) {
    const change = review.changes.find(({ hunks }) => hunks.some((hunk) => hunk.file === file));
    if (change) review.select(change.id);
    setView("review");
  }

  function screen() {
    switch (view) {
      case "review":
        return <Review task={task} items={items} review={review} onView={setView} />;
      case "conversation":
        return <Conversation task={task} items={items} onView={setView} />;
      case "files":
        return <Files task={task} review={review} onView={setView} onFile={showFile} />;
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
      {screen()}
    </>
  );
}
