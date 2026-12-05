import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCommands } from "../commands";
import { useStored } from "../stored";
import { after, DAY, findUpdate, numbers, type Update } from "../updates";

const REPOSITORY = "https://github.com/guilhermeub/touge";

/** Whether `version` comes after the one that runs. */
function isNewer(version: string) {
  const [found, mine] = [numbers(version), numbers(__APP_VERSION__)];
  return !!found && !!mine && after(found, mine);
}

/** What the last look for a newer version found, and when it was. */
interface Looked {
  at: number;
  update?: Update;
}

/** The version in the status bar, which opens what there is to know about the app itself. */
export default function About() {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const open = () => dialog.current?.showModal();
  useCommands([{ id: "about", label: t("about.title"), run: open }]);
  const [asks, setAsks] = useStored("touge.updates", true);
  const [looked, setLooked] = useStored<Looked | undefined>("touge.updates.looked", undefined);
  const [looking, setLooking] = useState(false);
  const [failed, setFailed] = useState(false);
  // What was found by an older version may be the version that runs now.
  const update = looked?.update && isNewer(looked.update.version) ? looked.update : undefined;

  /** Looks for a newer version. Only a look that the user asked for says that it failed. */
  async function look(asked: boolean) {
    setLooking(true);
    setFailed(false);
    try {
      setLooked({ at: Date.now(), update: await findUpdate(__APP_VERSION__) });
    } catch {
      setFailed(asked);
    }
    setLooking(false);
  }

  // Once a day at most, when Touge starts, and never when the user turned it off.
  useEffect(() => {
    if (asks && Date.now() - (looked?.at ?? 0) > DAY) void look(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <button
        type="button"
        className={update ? "version new" : "version"}
        aria-label={update ? t("about.newLabel", { version: update.version }) : t("about.title")}
        title={update ? t("about.newLabel", { version: update.version }) : undefined}
        onClick={open}
      >
        v{__APP_VERSION__}
      </button>
      <dialog ref={dialog} className="about" aria-labelledby="about-title">
        <h2 id="about-title">{t("about.title")}</h2>
        <p>{t("about.version", { version: __APP_VERSION__ })}</p>
        <p>{t("about.what")}</p>
        <p>{t("about.local")}</p>
        <p>{t("about.source")}</p>
        {/* Touge opens no web pages by itself, so the address is there to be copied. */}
        <code className="chip">{REPOSITORY}</code>
        <section className="updates" aria-labelledby="updates-title">
          <h3 id="updates-title">{t("about.updates")}</h3>
          {update ? (
            <>
              <p className="warning">{t("about.newer", { version: update.version })}</p>
              {update.notes && <pre>{update.notes}</pre>}
              <p>{t("about.download")}</p>
              <code className="chip">{update.address}</code>
            </>
          ) : (
            <p className="muted" role="status">
              {looking ? t("about.looking") : looked ? t("about.current", { when: new Date(looked.at).toLocaleString() }) : t("about.never")}
            </p>
          )}
          {failed && (
            <p className="error" role="alert">
              {t("about.failed")}
            </p>
          )}
          <label className="check">
            <input type="checkbox" checked={asks} onChange={(e) => setAsks(e.target.checked)} />
            {t("about.ask")}
          </label>
          <p className="muted">{t("about.askHint")}</p>
        </section>
        <div className="choices">
          <button type="button" disabled={looking} onClick={() => look(true)}>
            {t("about.lookNow")}
          </button>
          <button type="button" autoFocus onClick={() => dialog.current?.close()}>
            {t("about.close")}
          </button>
        </div>
      </dialog>
    </>
  );
}
