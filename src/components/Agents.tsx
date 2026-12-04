import { Bot } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCommands } from "../commands";
import { type Agent, type AgentStatus, agents, checkAgent } from "../backend";
import ErrorMessage from "./ErrorMessage";
import IconButton from "./IconButton";

/** `undefined` while the agent is being asked. */
type Answer = { status: AgentStatus } | { error: unknown } | undefined;

/** A button that opens the list of agents, with whether each one is connected. */
export default function Agents() {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [list, setList] = useState<Agent[]>([]);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [error, setError] = useState<unknown>();

  async function check(id: string, method?: string) {
    setAnswers((answers) => ({ ...answers, [id]: undefined }));
    let answer: Answer;
    try {
      answer = { status: await checkAgent(id, method) };
    } catch (error) {
      answer = { error };
    }
    setAnswers((answers) => ({ ...answers, [id]: answer }));
  }

  async function open() {
    dialog.current?.showModal();
    setError(undefined);
    try {
      const list = await agents();
      setList(list);
      for (const { id } of list) check(id);
    } catch (e) {
      setError(e);
    }
  }

  useCommands([{ id: "agents", label: t("agents.title"), run: open }]);

  function state(id: string) {
    const answer = id in answers ? answers[id] : undefined;
    if (!answer) return <span className="muted">{t("agents.checking")}</span>;
    if ("error" in answer) return <span className="tool-status failed">{t("agents.failed")}</span>;
    const { connected, problem } = answer.status;
    if (connected) return <span className="tool-status completed">{t("agents.connected")}</span>;
    return <span className="warning">{t(problem ? "agents.failed" : "agents.needsLogin")}</span>;
  }

  function details(id: string) {
    const answer = answers[id];
    if (!answer) return null;
    if ("error" in answer) return <ErrorMessage error={answer.error} />;
    const { connected, methods, problem } = answer.status;
    if (connected) return null;
    return (
      <>
        {problem && <ErrorMessage error={problem} />}
        {methods.map((method) =>
          method.command ? (
            <div key={method.id} className="login">
              <span>{t("agents.inTerminal", { method: method.name })}</span>
              <code>{method.command}</code>
              <button type="button" onClick={() => navigator.clipboard.writeText(method.command!)}>
                {t("agents.copy")}
              </button>
            </div>
          ) : (
            <button key={method.id} type="button" title={method.description ?? undefined} onClick={() => check(id, method.id)}>
              {t("agents.logIn", { method: method.name })}
            </button>
          ),
        )}
      </>
    );
  }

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
                {state(id)}
                <button type="button" disabled={id in answers && !answers[id]} onClick={() => check(id)}>
                  {t("agents.check")}
                </button>
              </div>
              {details(id)}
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
