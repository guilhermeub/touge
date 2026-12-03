import { useTranslation } from "react-i18next";
import ErrorMessage from "../components/ErrorMessage";
import TopBar from "../components/TopBar";

export default function Welcome({ onOpen, error }: { onOpen: () => void; error?: unknown }) {
  const { t } = useTranslation();

  return (
    <div className="screen">
      <TopBar />
      <main className="welcome">
        <h1>{t("welcome.tagline")}</h1>
        <button type="button" className="primary" onClick={onOpen}>
          {t("repository.open")}
        </button>
        {error !== undefined && <ErrorMessage error={error} />}
      </main>
    </div>
  );
}
