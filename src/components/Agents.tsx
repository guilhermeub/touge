import { Bot, Check, CircleAlert, Minus, RotateCw, X } from "lucide-react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { type Answer, check, loadAgents, useAgents } from "../agents";
import { useCommands } from "../commands";
import { AgentLogin, AgentWord } from "./AgentState";
import ErrorMessage from "./ErrorMessage";
import IconButton from "./IconButton";

/** Whether an agent is ready, as a class and a sign before its name. Only one that needs the user has a color. */
function sign(answer: Answer) {
  if (!answer) return { state: "checking", icon: <Minus size={14} /> };
  if ("status" in answer && answer.status.connected) return { state: "ready", icon: <Check size={14} /> };
  return { state: "waiting", icon: <CircleAlert size={14} /> };
}

/** A button that opens the list of agents, with whether each one is connected. */
export default function Agents() {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const { list, error, answers } = useAgents();

  async function open() {
    dialog.current?.showModal();
    for (const { id } of await loadAgents()) check(id);
  }

  useCommands([{ id: "agents", label: t("agents.title"), run: open }]);

  return (
    <>
      <IconButton label={t("agents.open")} onClick={open}>
        <Bot aria-hidden="true" size={17} />
      </IconButton>
      <dialog ref={dialog} className="agents" aria-labelledby="agents-title">
        <header>
          <h2 id="agents-title">{t("agents.title")}</h2>
          <IconButton label={t("agents.close")} onClick={() => dialog.current?.close()}>
            <X aria-hidden="true" size={15} />
          </IconButton>
        </header>
        {error !== undefined && <ErrorMessage error={error} />}
        <ul>
          {list.map(({ id, name }) => {
            const { state, icon } = sign(answers[id]);
            return (
              <li key={id} className={state}>
                <span className="sign" aria-hidden="true">
                  {icon}
                </span>
                <div className="agent">
                  <b>{name}</b>
                  <AgentWord answer={answers[id]} />
                  <AgentLogin id={id} answer={answers[id]} />
                </div>
                <IconButton label={t("agents.check")} disabled={id in answers && !answers[id]} onClick={() => check(id)}>
                  <RotateCw aria-hidden="true" size={13} />
                </IconButton>
              </li>
            );
          })}
        </ul>
        <p className="own">{t("agents.own")}</p>
      </dialog>
    </>
  );
}
