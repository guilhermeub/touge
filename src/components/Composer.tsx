import { type KeyboardEvent, type SubmitEvent, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Ask, SlashCommand } from "../backend";
import { complete, matchCommands, tokenAt } from "../completion";
import ErrorMessage from "./ErrorMessage";

interface Props {
  label: string;
  action: string;
  onSend: (ask: Ask) => Promise<unknown>;
  /** Set while the agent works: replaces the send button. */
  onStop?: () => void;
  /** The agent's own commands, listed when the message starts with a slash. */
  commands?: SlashCommand[];
}

/** A message field. Keeps the text if sending it fails. */
export default function Composer({ label, action, onSend, onStop, commands = [] }: Props) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<unknown>();
  const ready = !onStop && !sending && draft.trim() !== "";
  const field = useRef<HTMLTextAreaElement>(null);
  const list = useId();
  const [caret, setCaret] = useState(0);
  /** Where the caret goes once the completed text is in the field. */
  const [moved, setMoved] = useState<number>();
  const [dismissed, setDismissed] = useState(false);
  const [chosen, setChosen] = useState(0);
  const token = dismissed ? null : tokenAt(draft, caret);
  const found = token ? matchCommands(commands, token.query) : [];
  const options = found.map((command) => ({ word: `/${command.name}`, command }));
  const index = Math.min(chosen, options.length - 1);

  useEffect(() => {
    if (moved === undefined) return;
    field.current?.setSelectionRange(moved, moved);
    setMoved(undefined);
  }, [moved]);

  useEffect(() => {
    document.getElementById(`${list}-${index}`)?.scrollIntoView({ block: "nearest" });
  }, [index, list]);

  async function send() {
    if (!ready) return;
    setSending(true);
    setError(undefined);
    try {
      await onSend({ text: draft.trim() });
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

  function write(text: string, at: number) {
    setDraft(text);
    setCaret(at);
    setDismissed(false);
    setChosen(0);
  }

  function accept(word: string) {
    if (!token) return;
    const next = complete(draft, token, word);
    write(next.text, next.caret);
    setMoved(next.caret);
    field.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    if (options.length > 0) {
      const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
      if (step !== 0) {
        event.preventDefault();
        return setChosen((index + step + options.length) % options.length);
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        return accept(options[index].word);
      }
      if (event.key === "Escape") {
        event.preventDefault();
        return setDismissed(true);
      }
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  }

  return (
    <form className="composer" onSubmit={onSubmit}>
      {error !== undefined && <ErrorMessage error={error} />}
      {options.length > 0 && (
        <ul className="suggestions" id={list} role="listbox" aria-label={t("chat.commands")}>
          {options.map(({ word, command }, i) => (
            <li
              key={word}
              id={`${list}-${i}`}
              role="option"
              aria-selected={i === index}
              // Keeps the caret in the field.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => accept(word)}
            >
              <span className="word">
                {word}
                {command.hint && <span className="hint"> {command.hint}</span>}
              </span>
              <span className="about">{command.description}</span>
            </li>
          ))}
        </ul>
      )}
      <textarea
        ref={field}
        aria-label={label}
        aria-autocomplete="list"
        aria-controls={options.length > 0 ? list : undefined}
        aria-activedescendant={options.length > 0 ? `${list}-${index}` : undefined}
        placeholder={label}
        rows={3}
        value={draft}
        onChange={(event) => write(event.target.value, event.target.selectionStart)}
        onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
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
