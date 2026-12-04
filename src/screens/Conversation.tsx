import { useEffect, useReducer, useRef } from "react";
import { useTranslation } from "react-i18next";
import { answerTask, cancelTask, openTask, promptTask, type Task } from "../backend";
import Composer from "../components/Composer";
import DeleteTask from "../components/DeleteTask";
import ErrorMessage from "../components/ErrorMessage";
import ToolCall from "../components/ToolCall";
import { addEvents, type Item } from "../conversation";

/** Shows one task. Needs a `key`, because it loads the task only once. */
export default function Conversation({ task }: { task: Task }) {
  const { t } = useTranslation();
  const [items, show] = useReducer(addEvents, []);
  const log = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const { id, status } = task;
  const working = status === "running" || status === "approval";

  useEffect(() => {
    let current = true;
    openTask(id, (events) => current && show(events));
    return () => {
      current = false;
    };
  }, [id]);

  // Follow the reply, unless the user scrolled up to read.
  useEffect(() => {
    if (pinned.current) log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [items]);

  function onScroll() {
    const { scrollHeight, scrollTop, clientHeight } = log.current!;
    pinned.current = scrollHeight - scrollTop - clientHeight < 40;
  }

  function send(text: string) {
    pinned.current = true;
    return promptTask(id, text);
  }

  function retry() {
    const last = items.findLast((item) => item.kind === "user");
    if (last) send(last.text);
  }

  function content(item: Item, isLast: boolean) {
    switch (item.kind) {
      case "tool":
        return <ToolCall item={item} onAnswer={(request, option) => answerTask(id, request, option)} />;
      case "note":
        return t(`chat.${item.note}`);
      case "error":
        return (
          <>
            <ErrorMessage error={item.error} />
            {isLast && (
              <button type="button" onClick={retry}>
                {t("agent.retry")}
              </button>
            )}
          </>
        );
      default:
        return item.text;
    }
  }

  return (
    <main className="conversation">
      <header>
        <div>
          <h1>{task.title}</h1>
          <div className="muted">
            {task.agent} <code>{task.branch}</code>
          </div>
        </div>
        <DeleteTask task={task} />
      </header>
      <div className="log" ref={log} onScroll={onScroll}>
        {items.map((item, i) => (
          <div key={i} className={`item ${item.kind}`}>
            {content(item, i === items.length - 1)}
          </div>
        ))}
      </div>
      <Composer
        label={t("chat.message")}
        action={t("chat.send")}
        onSend={send}
        onStop={working ? () => cancelTask(id) : undefined}
      />
    </main>
  );
}
