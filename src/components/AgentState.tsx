import { useTranslation } from "react-i18next";
import { type Answer, check } from "../agents";
import ErrorMessage from "./ErrorMessage";

/** One word for whether an agent is ready to work. */
export function AgentWord({ answer }: { answer: Answer }) {
  const { t } = useTranslation();
  if (!answer) return <span className="muted">{t("agents.checking")}</span>;
  if ("error" in answer) return <span className="tool-status failed">{t("agents.failed")}</span>;
  const { connected, problem } = answer.status;
  if (connected) return <span className="tool-status completed">{t("agents.connected")}</span>;
  return <span className="warning">{t(problem ? "agents.failed" : "agents.needsLogin")}</span>;
}

/** Why an agent is not ready, and the ways to log in to it. Nothing when it is ready. */
export function AgentLogin({ id, answer }: { id: string; answer: Answer }) {
  const { t } = useTranslation();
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
