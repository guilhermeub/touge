import { Copy, RotateCw } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { local } from "../preview";
import IconButton from "./IconButton";

/**
 * The task's app, as a page inside Touge. The page is code that an agent
 * wrote: it gets a frame of its own, with no way to the rest of the window,
 * and only addresses of this computer are loaded. See ADR 0025.
 */
export default function Preview({ address }: { address: string }) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(address);
  const [typed, setTyped] = useState(address);
  /** Counts the times that the page was asked for again. */
  const [times, setTimes] = useState(0);
  const [refused, setRefused] = useState(false);

  // Another run may be at another address.
  useEffect(() => {
    setShown(address);
    setTyped(address);
    setRefused(false);
  }, [address]);

  function go(event: FormEvent) {
    event.preventDefault();
    const next = local(typed.trim());
    setRefused(!next);
    if (!next) return;
    setShown(next);
    setTyped(next);
    setTimes(times + 1);
  }

  return (
    <section className="preview" aria-label={t("preview.label")}>
      <form className="preview-bar" onSubmit={go}>
        <IconButton label={t("preview.reload")} onClick={() => setTimes(times + 1)}>
          <RotateCw aria-hidden="true" size={14} />
        </IconButton>
        <input
          type="text"
          aria-label={t("preview.address")}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
        <IconButton label={t("preview.copy")} onClick={() => navigator.clipboard.writeText(shown)}>
          <Copy aria-hidden="true" size={14} />
        </IconButton>
      </form>
      {refused && (
        <p className="warning" role="alert">
          {t("preview.notLocal")}
        </p>
      )}
      {/* Without `allow-top-navigation` and `allow-popups`, the page cannot replace Touge or open windows. */}
      <iframe
        key={`${shown} ${times}`}
        src={shown}
        title={t("preview.label")}
        sandbox="allow-scripts allow-forms allow-same-origin allow-modals"
        referrerPolicy="no-referrer"
      />
    </section>
  );
}
