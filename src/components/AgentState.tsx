import { Copy } from "lucide-react";
import { useTranslation } from "react-i18next";
import { type Answer, check } from "../agents";
import ErrorMessage from "./ErrorMessage";
import IconButton from "./IconButton";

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
  const commands = methods.filter((method) => method.command);
  const direct = methods.filter((method) => !method.command);
  return (
    <>
      {problem && <ErrorMessage error={problem} />}
      {direct.length > 0 && (
        <div className="methods">
          {/* The names are the agent's own, so they are not part of the sentence. */}
          <span>{t("agents.logInWith")}</span>
          {direct.map((method) => (
            <button key={method.id} type="button" title={method.description ?? undefined} onClick={() => check(id, method.id)}>
              {method.name}
            </button>
          ))}
        </div>
      )}
      {commands.map((method) => (
        <div key={method.id} className="login">
          <span>{t("agents.inTerminal", { method: method.name })}</span>
          <div className="command">
            <code>{method.command}</code>
            <IconButton label={t("agents.copy")} onClick={() => navigator.clipboard.writeText(method.command!)}>
              <Copy aria-hidden="true" size={13} />
            </IconButton>
          </div>
        </div>
      ))}
    </>
  );
}
