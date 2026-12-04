import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { useCommands } from "../commands";

const REPOSITORY = "https://github.com/guilhermeub/touge";

/** The version in the status bar, which opens what there is to know about the app itself. */
export default function About() {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const open = () => dialog.current?.showModal();
  useCommands([{ id: "about", label: t("about.title"), run: open }]);

  return (
    <>
      <button type="button" className="version" aria-label={t("about.title")} onClick={open}>
        v{__APP_VERSION__}
      </button>
      <dialog ref={dialog} aria-labelledby="about-title">
        <h2 id="about-title">{t("about.title")}</h2>
        <p>{t("about.version", { version: __APP_VERSION__ })}</p>
        <p>{t("about.what")}</p>
        <p>{t("about.local")}</p>
        <p>{t("about.source")}</p>
        {/* Touge opens no web pages by itself, so the address is there to be copied. */}
        <code className="chip">{REPOSITORY}</code>
        <div className="choices">
          <button type="button" autoFocus onClick={() => dialog.current?.close()}>
            {t("about.close")}
          </button>
        </div>
      </dialog>
    </>
  );
}
