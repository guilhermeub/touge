import { useTranslation } from "react-i18next";
import { createTask } from "../backend";
import Composer from "../components/Composer";

export default function NewTask({ onCreated }: { onCreated: (id: number) => void }) {
  const { t } = useTranslation();

  return (
    <main className="new-task">
      <h1>{t("tasks.question")}</h1>
      <p className="muted">{t("tasks.isolated")}</p>
      <Composer
        label={t("tasks.describe")}
        action={t("tasks.start")}
        onSend={(prompt) => createTask(prompt).then(onCreated)}
      />
    </main>
  );
}
