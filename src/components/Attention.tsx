import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { answerTask } from "../backend";
import type { Pending } from "../attention";
import { useCommands } from "../commands";
import ToolCall from "./ToolCall";

interface Props {
  pending: Pending[];
  enabled: boolean;
  onEnabled: (enabled: boolean) => void;
  onOpen: (task: number) => void;
}

/** A button that lists what waits for the user, in every task. */
export default function Attention({ pending, enabled, onEnabled, onOpen }: Props) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const open = () => dialog.current?.showModal();
  useCommands([{ id: "attention", label: t("attention.title"), run: open }]);

  function show(task: number) {
    dialog.current?.close();
    onOpen(task);
  }

  return (
    <>
      <button type="button" className={pending.length > 0 ? "attention waiting" : "attention"} onClick={open}>
        {t("attention.count", { count: pending.length })}
      </button>
      <dialog
        ref={dialog}
        className="attention-list"
        aria-labelledby="attention-title"
        onClick={(event) => event.target === dialog.current && dialog.current.close()}
      >
        <h2 id="attention-title">{t("attention.title")}</h2>
        <div className="attention-items">
          {pending.length === 0 && <p className="muted">{t("attention.empty")}</p>}
          {pending.map(({ task, kind, request, question }) => {
            const from = (request ?? question)?.from;
            return (
            <section key={`${task.id}-${kind}-${request?.id ?? question?.id}`} className={kind}>
              <button type="button" className="row" onClick={() => show(task.id)}>
                <span className="name">{task.title}</span>
                <small>{t(`attention.kind.${kind}`)}</small>
              </button>
              {from && <p className="asked by">{t("subagent.asks", { name: from.title ?? t("subagent.untitled") })}</p>}
              {/* Answered in the task, next to what the agent was doing when it asked. */}
              {question && <p className="asked">{question.message}</p>}
              {request && (
                <ToolCall
                  item={{ kind: "tool", tool: request.tool, options: request.options }}
                  onAnswer={(_, option) => answerTask(task.id, request.id, option)}
                />
              )}
            </section>
            );
          })}
        </div>
        <label className="check">
          <input type="checkbox" checked={enabled} onChange={(event) => onEnabled(event.target.checked)} />
          {t("attention.notify")}
        </label>
      </dialog>
    </>
  );
}
