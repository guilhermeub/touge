import { useTranslation } from "react-i18next";
import ActivityBar from "../components/ActivityBar";
import MissingTools from "../components/MissingTools";
import ErrorMessage from "../components/ErrorMessage";
import StatusBar from "../components/StatusBar";
import TitleBar from "../components/TitleBar";

export default function Welcome({ onOpen, error }: { onOpen: () => void; error?: unknown }) {
  const { t } = useTranslation();

  return (
    <div className="screen">
      <TitleBar />
      <MissingTools />
      <div className="workspace">
        <ActivityBar onOpen={onOpen} />
        <main className="welcome">
          <h1>{t("welcome.tagline")}</h1>
          <button type="button" className="primary" onClick={onOpen}>
            {t("repository.open")}
          </button>
          {error !== undefined && <ErrorMessage error={error} />}
        </main>
      </div>
      <StatusBar />
    </div>
  );
}
