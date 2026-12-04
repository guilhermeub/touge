import { Bot } from "lucide-react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { check, loadAgents, useAgents } from "../agents";
import { useCommands } from "../commands";
import { AgentLogin, AgentWord } from "./AgentState";
import ErrorMessage from "./ErrorMessage";
import IconButton from "./IconButton";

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
        <h2 id="agents-title">{t("agents.title")}</h2>
        <p>{t("agents.own")}</p>
        {error !== undefined && <ErrorMessage error={error} />}
        <ul>
          {list.map(({ id, name }) => (
            <li key={id}>
              <div className="agent-head">
                <b>{name}</b>
                <AgentWord answer={answers[id]} />
                <button type="button" disabled={id in answers && !answers[id]} onClick={() => check(id)}>
                  {t("agents.check")}
                </button>
              </div>
              <AgentLogin id={id} answer={answers[id]} />
            </li>
          ))}
        </ul>
        <div className="choices">
          <button type="button" onClick={() => dialog.current?.close()}>
            {t("agents.close")}
          </button>
        </div>
      </dialog>
    </>
  );
}
