import { type KeyboardEvent, type SubmitEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import ErrorMessage from "./ErrorMessage";

interface Props {
  label: string;
  action: string;
  onSend: (text: string) => Promise<unknown>;
  /** Set while the agent works: replaces the send button. */
  onStop?: () => void;
}

/** A message field. Keeps the text if sending it fails. */
export default function Composer({ label, action, onSend, onStop }: Props) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<unknown>();
  const ready = !onStop && !sending && draft.trim() !== "";

  async function send() {
    if (!ready) return;
    setSending(true);
    setError(undefined);
    try {
      await onSend(draft.trim());
      setDraft("");
    } catch (e) {
      setError(e);
    }
    setSending(false);
  }

  function onSubmit(event: SubmitEvent) {
    event.preventDefault();
    send();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
    }
  }

  return (
    <form className="composer" onSubmit={onSubmit}>
      {error !== undefined && <ErrorMessage error={error} />}
      <textarea
        aria-label={label}
        placeholder={label}
        rows={3}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
      />
      {onStop ? (
        <button type="button" onClick={onStop}>
          {t("chat.stop")}
        </button>
      ) : (
        <button className="primary" disabled={!ready}>
          {action}
        </button>
      )}
    </form>
  );
}
