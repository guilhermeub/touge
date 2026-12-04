import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { forgetRepository, type Recent, recentRepositories } from "../backend";
import ActivityBar from "../components/ActivityBar";
import ErrorMessage from "../components/ErrorMessage";
import IconButton from "../components/IconButton";
import MissingTools from "../components/MissingTools";
import StatusBar from "../components/StatusBar";
import TitleBar from "../components/TitleBar";

interface Props {
  onOpen: () => void;
  onOpenRecent: (path: string) => void;
  error?: unknown;
}

/** What Touge shows with no repository open: what it is for, and the repositories that were opened before. */
export default function Welcome({ onOpen, onOpenRecent, error }: Props) {
  const { t } = useTranslation();
  const [recents, setRecents] = useState<Recent[]>([]);
  const [failed, setFailed] = useState<unknown>();

  useEffect(() => {
    recentRepositories().then(setRecents, setFailed);
  }, []);

  function forget(path: string) {
    forgetRepository(path).then(() => setRecents(recents.filter((recent) => recent.path !== path)), setFailed);
  }

  const problem = error ?? failed;
  return (
    <div className="screen">
      <TitleBar />
      <MissingTools />
      <div className="workspace">
        <ActivityBar onOpen={onOpen} />
        <main className="welcome">
          <h1>{t("welcome.tagline")}</h1>
          <ol className="how">
            <li>{t("welcome.task")}</li>
            <li>{t("welcome.review")}</li>
            <li>{t("welcome.ship")}</li>
          </ol>
          <p className="muted">{t("welcome.local")}</p>
          <button type="button" className="primary" onClick={onOpen}>
            {t("repository.open")}
          </button>
          {problem !== undefined && <ErrorMessage error={problem} />}
          {recents.length > 0 && (
            <section className="recents" aria-labelledby="recents-title">
              <h2 id="recents-title">{t("welcome.recent")}</h2>
              <ul>
                {recents.map(({ path, name, found, tasks, waiting }) => (
                  <li key={path}>
                    <button type="button" className="row" disabled={!found} onClick={() => onOpenRecent(path)}>
                      <span className="name">
                        {name} <small>{path}</small>
                      </span>
                      {!found && <small>{t("welcome.gone")}</small>}
                      {found && waiting > 0 && <small className="warning">{t("welcome.waiting", { count: waiting })}</small>}
                      {found && waiting === 0 && tasks > 0 && <small>{t("welcome.tasks", { count: tasks })}</small>}
                    </button>
                    <IconButton label={t("welcome.forget", { name })} onClick={() => forget(path)}>
                      <X aria-hidden="true" size={14} />
                    </IconButton>
                  </li>
                ))}
              </ul>
              <p className="muted">{t("welcome.forgetHint")}</p>
            </section>
          )}
        </main>
      </div>
      <StatusBar />
    </div>
  );
}
