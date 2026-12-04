import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { connected, useReadyAgent } from "../agents";
import { type Commands, repositoryCommands } from "../backend";
import { useRun } from "../commands";
import { AgentWord } from "./AgentState";

/** What to do in a repository that has no task yet. Each step opens what it is about. */
export default function FirstSteps({ onNew }: { onNew: () => void }) {
  const { t } = useTranslation();
  const run = useRun();
  const { agent, asked, answer } = useReadyAgent();
  const [commands, setCommands] = useState<Commands>();

  useEffect(() => {
    const read = () => repositoryCommands().then(setCommands, () => {});
    read();
    // The dialog that sets them closes. `close` does not bubble, so it is caught on the way down.
    document.addEventListener("close", read, true);
    return () => document.removeEventListener("close", read, true);
  }, []);

  const set = commands !== undefined && [commands.setup, commands.run, commands.test, commands.check].some(Boolean);
  return (
    <section className="first-steps" aria-labelledby="first-steps-title">
      <h3 id="first-steps-title">{t("first.title")}</h3>
      <ol>
        <li>
          <button type="button" className="row" onClick={() => run("agents")}>
            <span className="name">{t("first.agent", { agent: agent?.name ?? "" })}</span>
            {asked && <AgentWord answer={answer} />}
          </button>
          {asked && answer && !connected(answer) && <p className="muted">{t("first.agentHint")}</p>}
        </li>
        <li>
          <button type="button" className="row" onClick={() => run("repository-commands")}>
            <span className="name">{t("first.commands")}</span>
            <small>{t(set ? "first.set" : "first.optional")}</small>
          </button>
          {!set && <p className="muted">{t("first.commandsHint")}</p>}
        </li>
        <li>
          <button type="button" className="row" onClick={onNew}>
            <span className="name">{t("first.task")}</span>
          </button>
          <p className="muted">{t("first.taskHint")}</p>
        </li>
      </ol>
    </section>
  );
}
