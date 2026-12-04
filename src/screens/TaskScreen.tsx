import { useEffect, useReducer, useState } from "react";
import { createPortal } from "react-dom";
import { openTask, type Task } from "../backend";
import ChangedFiles from "../components/ChangedFiles";
import type { View } from "../components/TaskBar";
import { addEvents } from "../conversation";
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
