import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { type Agent, agents, createTask } from "../backend";
import Composer from "../components/Composer";
import ErrorMessage from "../components/ErrorMessage";

const STORAGE_KEY = "touge.agent";

export default function NewTask({ onCreated }: { onCreated: (id: number) => void }) {
  const { t } = useTranslation();
  const [choices, setChoices] = useState<Agent[]>([]);
  const [chosen, setChosen] = useState(() => localStorage.getItem(STORAGE_KEY));
  const [error, setError] = useState<unknown>();
  // The one used last, if it still exists.
  const agent = choices.find(({ id }) => id === chosen) ?? choices.at(0);

  useEffect(() => {
    agents().then(setChoices, setError);
  }, []);

  function choose(id: string) {
    localStorage.setItem(STORAGE_KEY, id);
    setChosen(id);
  }

  return (
    <main className="new-task">
      <h1>{t("tasks.question")}</h1>
      <p className="muted">{t("tasks.isolated")}</p>
      {error !== undefined && <ErrorMessage error={error} />}
      {choices.length > 1 && (
        <label className="agent-choice">
          {t("agents.choose")}
          <select value={agent?.id} onChange={(event) => choose(event.target.value)}>
            {choices.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
      <Composer
        label={t("tasks.describe")}
        action={t("tasks.start")}
        onSend={(prompt) => createTask(prompt, agent?.id).then(onCreated)}
      />
    </main>
  );
}
