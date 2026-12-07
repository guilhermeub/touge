import { CircleX, Info, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  type Ask,
  answerTask,
  cancelTask,
  promptTask,
  replyTask,
  setTaskMode,
  setTaskSetting,
  type Task,
  taskImage,
} from "../backend";
import BottomPanel from "../components/BottomPanel";
import Composer from "../components/Composer";
import ErrorMessage from "../components/ErrorMessage";
import FileIcon from "../components/FileIcon";
import Setup from "../components/Setup";
import TaskBar, { type View } from "../components/TaskBar";
import TaskImages from "../components/TaskImages";
import Question from "../components/Question";
import ToolCall from "../components/ToolCall";
import { type Item, subagentTitles, waits } from "../conversation";
import { type Offers, shown } from "../offers";

interface Props {
  task: Task;
  items: Item[];
  /** What the task's agent offers in the session that runs. */
  offers: Offers;
  /** The task's files, which a message can point the agent to. */
  files: string[];
  onView: (view: View) => void;
}

export default function Conversation({ task, items, offers, files, onView }: Props) {
  const { t } = useTranslation();
  const log = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const { id, status } = task;
  const working = status === "running" || status === "approval";
  const { commands, modes, current, settings, set, images: accepts } = shown(task.kind, offers);
  const titles = useMemo(() => subagentTitles(items), [items]);

  /** Who a session of the agent is, in a message between two of them. */
  function party(session?: string) {
    if (session !== undefined && titles.has(session)) return titles.get(session) ?? t("subagent.untitled");
    return session !== undefined && session === task.session ? t("subagent.main") : t("subagent.other");
  }

  // Follow the reply, unless the user scrolled up to read.
  useEffect(() => {
    if (pinned.current) log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [items]);

  function onScroll() {
    const { scrollHeight, scrollTop, clientHeight } = log.current!;
    pinned.current = scrollHeight - scrollTop - clientHeight < 40;
  }

  function send(ask: Ask) {
    pinned.current = true;
    return promptTask(id, ask);
  }

  async function retry() {
    const last = items.findLast((item) => item.kind === "user");
    if (!last) return;
    // An agent that takes no images failed because of them.
    const names = accepts === false ? [] : (last.images ?? []);
    const images = await Promise.all(names.map((name) => taskImage(id, name)));
    await send({ text: last.text, files: last.files, images });
  }

  function content(item: Exclude<Item, { kind: "summary" }>, isLast: boolean) {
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
      case "thought":
        return (
          <details>
            <summary>{t("chat.thought")}</summary>
            {item.text}
          </details>
        );
      case "compaction": {
        const said = t(`chat.compaction.${item.status}`);
        const about = [item.error, item.summary].filter(Boolean).join("\n\n");
        if (about === "") return said;
        return (
          <details>
            <summary>{said}</summary>
            {about}
          </details>
        );
      }
      case "plan":
      case "planText":
        return t(item.fresh ? "chat.plan.shown" : "chat.plan.changed");
      case "planRemoved":
        return t("chat.plan.removed");
      case "subagent":
        return (
          // Closed, unless it waits for the user: the agent follows its subagents, and tells what came of them.
          <details open={waits(item.items)}>
            <summary>
              <span className="name">{item.title ?? t("subagent.untitled")}</span>
              {item.state !== "unknown" && <small>{t(`subagent.state.${item.state}`)}</small>}
            </summary>
            {item.description && <p className="muted">{item.description}</p>}
            {item.items.length > 0 && <div className="sublog">{list(item.items, false)}</div>}
          </details>
        );
      case "message":
        return (
          <>
            <small>
              {item.to === undefined
                ? t("subagent.from", { from: party(item.from) })
                : t("subagent.fromTo", { from: party(item.from), to: party(item.to) })}
            </small>
            {item.text}
          </>
        );
      case "question":
        return <Question item={item} agent={task.agent} onReply={(question, reply) => replyTask(id, question, reply)} />;
      case "notice": {
        const Sign = item.severity === "error" ? CircleX : item.severity === "warning" ? TriangleAlert : Info;
        return (
          <>
            <Sign aria-label={t(`chat.notice.${item.severity}`)} size={14} />
            <div>
              <b>{item.title}</b>
              {item.description && <p>{item.description}</p>}
            </div>
          </>
        );
      }
      case "user":
        return (
          <>
            {item.text}
            {item.images && item.images.length > 0 && <TaskImages task={id} names={item.images} />}
            {item.files && item.files.length > 0 && (
              <ul className="mentions" aria-label={t("chat.pointsTo")}>
                {item.files.map((file) => (
                  <li key={file}>
                    <FileIcon path={file} />
                    {file}
                  </li>
                ))}
              </ul>
            )}
          </>
        );
      default:
        return item.text;
    }
  }

  /** `top` is the task's own conversation, and not a subagent's. */
  function list(items: Item[], top: boolean) {
    return items.map(
      (item, i) =>
        item.kind !== "summary" &&
        // A plan is in the evidence. Here is only that the agent showed, changed or gave up one.
        !(item.kind === "plan" && !(item.id && item.fresh)) && (
          <div key={i} className={item.kind === "notice" ? "item told" : `item ${item.kind}`}
            data-severity={item.kind === "notice" ? item.severity : undefined}>
            {content(item, top && i === items.length - 1)}
          </div>
        ),
    );
  }

  return (
    <main className="conversation">
      <TaskBar task={task} view="conversation" onView={onView} />
      <div className="log" ref={log} onScroll={onScroll}>
        {list(items, true)}
      </div>
      {task.gone ? (
        <p className="muted gone">{t("branches.gone")}</p>
      ) : (
        <Composer
          label={t("chat.message")}
          action={t("chat.send")}
          onSend={send}
          commands={commands}
          files={files}
          modes={modes}
          mode={current}
          onMode={(mode) => setTaskMode(id, mode)}
          settings={settings}
          onSetting={set ? (setting, value) => setTaskSetting(id, setting, value) : undefined}
          images={accepts}
          onStop={working ? () => cancelTask(id) : undefined}
        />
      )}
      {!task.gone && <BottomPanel task={task} />}
    </main>
  );
}
