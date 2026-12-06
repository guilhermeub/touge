import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { check, choose, connected, useReadyAgent } from "../agents";
import { createTask, listRepositoryFiles } from "../backend";
import { AgentLogin, AgentWord } from "../components/AgentState";
import Composer from "../components/Composer";
import ErrorMessage from "../components/ErrorMessage";
import { remembered } from "../offers";

export default function NewTask({ onCreated }: { onCreated: (id: number) => void }) {
  const { t } = useTranslation();
  const { list, error, agent, asked, answer } = useReadyAgent();
  const offers = remembered(agent?.id);
  // The task starts with the repository's files. Without the list, the field only lacks its completion.
  const [files, setFiles] = useState<string[]>([]);
  useEffect(() => {
    listRepositoryFiles().then(setFiles, () => {});
  }, []);

  return (
    <main className="new-task">
      <h1>{t("tasks.question")}</h1>
      <p className="muted">{t("tasks.isolated")}</p>
      {error !== undefined && <ErrorMessage error={error} />}
      {agent && (
        <div className="agent-choice">
          {list.length > 1 ? (
            <label>
              {t("agents.choose")}
              <select value={agent.id} onChange={(event) => choose(event.target.value)}>
                {list.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span>
              {t("agents.choose")} <b>{agent.name}</b>
            </span>
          )}
          {/* Said before the task starts, so that a missing login is not found by a task that fails. */}
          {asked && <AgentWord answer={answer} />}
        </div>
      )}
      {agent && asked && answer && !connected(answer) && (
        <div className="agent-login" role="status">
          <p>{t("agents.before")}</p>
          <AgentLogin id={agent.id} answer={answer} />
          <button type="button" onClick={() => check(agent.id)}>
            {t("agents.check")}
          </button>
        </div>
      )}
      <Composer
        label={t("tasks.describe")}
        action={t("tasks.start")}
        onSend={(ask) => createTask(ask, agent?.id).then(onCreated)}
        commands={offers.commands}
        modes={offers.modes}
        settings={offers.settings}
        images={offers.images}
        files={files}
      />
    </main>
  );
}
