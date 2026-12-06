import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { answerTask, cancelTask, promptTask, type Task } from "../backend";
import BottomPanel from "../components/BottomPanel";
import Composer from "../components/Composer";
import ErrorMessage from "../components/ErrorMessage";
import Setup from "../components/Setup";
import TaskBar, { type View } from "../components/TaskBar";
import ToolCall from "../components/ToolCall";
import type { Evidence, Item } from "../conversation";

interface Props {
  task: Task;
  items: Item[];
  onView: (view: View) => void;
}

export default function Conversation({ task, items, onView }: Props) {
  const { t } = useTranslation();
  const log = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const { id, status } = task;
  const working = status === "running" || status === "approval";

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
    return promptTask(id, { text });
  }

  function retry() {
    const last = items.findLast((item) => item.kind === "user");
    if (last) send(last.text);
  }

  function content(item: Exclude<Item, Evidence>, isLast: boolean) {
    switch (item.kind) {
      case "tool":
        return <ToolCall item={item} onAnswer={(request, option) => answerTask(id, request, option)} />;
      case "setup":
        return <Setup item={item} />;
      case "merged":
        return t("chat.merged", { branch: item.branch });
      case "pullRequest":
        return t("chat.pullRequest", { url: item.url });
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
      <TaskBar task={task} view="conversation" onView={onView} />
      <div className="log" ref={log} onScroll={onScroll}>
        {items.map(
          (item, i) =>
            item.kind !== "summary" &&
            item.kind !== "plan" && (
              <div key={i} className={`item ${item.kind}`}>
                {content(item, i === items.length - 1)}
              </div>
            ),
        )}
      </div>
      {task.gone ? (
        <p className="muted gone">{t("branches.gone")}</p>
      ) : (
        <Composer
          label={t("chat.message")}
          action={t("chat.send")}
          onSend={send}
          onStop={working ? () => cancelTask(id) : undefined}
        />
      )}
      {!task.gone && <BottomPanel task={task} />}
    </main>
  );
}
