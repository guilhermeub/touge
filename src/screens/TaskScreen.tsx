import { useEffect, useReducer, useState } from "react";
import { openTask, type Task } from "../backend";
import type { View } from "../components/TaskHeader";
import { addEvents } from "../conversation";
import Conversation from "./Conversation";
import Review from "./Review";
import Run from "./Run";

/** Shows one task. Needs a `key`, because it loads the task only once. */
export default function TaskScreen({ task }: { task: Task }) {
  const [items, show] = useReducer(addEvents, []);
  const [view, setView] = useState<View>(task.status === "review" ? "review" : "conversation");
  const { id } = task;

  useEffect(() => {
    let current = true;
    openTask(id, (events) => current && show(events));
    return () => {
      current = false;
    };
  }, [id]);

  if (view === "run") return <Run task={task} onView={setView} />;
  const Screen = view === "review" ? Review : Conversation;
  return <Screen task={task} items={items} onView={setView} />;
}
