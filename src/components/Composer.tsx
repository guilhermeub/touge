import { type KeyboardEvent, type SubmitEvent, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Ask, Mode, SlashCommand } from "../backend";
import { complete, matchCommands, matchFiles, mentioned, tokenAt } from "../completion";
import ErrorMessage from "./ErrorMessage";
import FileIcon from "./FileIcon";

interface Props {
  label: string;
  action: string;
  onSend: (ask: Ask) => Promise<unknown>;
  /** Set while the agent works: replaces the send button. */
  onStop?: () => void;
  /** The agent's own commands, listed when the message starts with a slash. */
  commands?: SlashCommand[];
  /** The files that the message can point the agent to, listed after an at sign. */
  files?: string[];
  /** The ways of working that the agent offers. */
  modes?: Mode[];
  /** The mode that the agent is in, while it runs. Without it, the chosen mode goes with the next message. */
  mode?: string;
  /** Asks the running agent to work in another mode. */
  onMode?: (mode: string) => void;
}

/** A line of the list under the field: the word that it writes, and the command or the file that it is. */
type Option = { word: string; command?: SlashCommand; file?: string };

const NONE: never[] = [];

/** A message field. Keeps the text if sending it fails. */
export default function Composer(props: Props) {
  const { label, action, onSend, onStop, commands = NONE, files = NONE, modes = NONE, mode, onMode } = props;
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
  /** The mode for an agent that is not running yet. Empty leaves the agent in its own. */
  const [picked, setPicked] = useState("");
  const live = mode !== undefined;
  const inMode = live ? mode : modes.some(({ id }) => id === picked) ? picked : "";
  const token = dismissed ? null : tokenAt(draft, caret);
  const options: Option[] =
    token?.kind === "command"
      ? matchCommands(commands, token.query).map((command) => ({ word: `/${command.name}`, command }))
      : token?.kind === "file"
        ? matchFiles(files, token.query).map((file) => ({ word: `@${file}`, file }))
        : [];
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
      const text = draft.trim();
      await onSend({ text, files: mentioned(text, files), mode: live || inMode === "" ? undefined : inMode });
      setDraft("");
      // The agent is in it from now on, and says so itself.
      setPicked("");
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
        <ul className="suggestions" id={list} role="listbox" aria-label={t(`chat.${token?.kind === "file" ? "files" : "commands"}`)}>
          {options.map(({ word, command, file }, i) => (
            <li
              key={word}
              id={`${list}-${i}`}
              role="option"
              aria-selected={i === index}
              // Keeps the caret in the field.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => accept(word)}
            >
              {file !== undefined && <FileIcon path={file} />}
              <span className="word">
                {file === undefined ? word : file.slice(file.lastIndexOf("/") + 1)}
                {command?.hint && <span className="hint"> {command.hint}</span>}
              </span>
              <span className="about">
                {command?.description ?? file?.slice(0, Math.max(0, file.lastIndexOf("/")))}
              </span>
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
      <div className="side">
        {modes.length > 0 && (
          <select
            aria-label={t("chat.mode")}
            title={modes.find(({ id }) => id === inMode)?.description ?? t("chat.mode")}
            value={inMode}
            onChange={(event) => (live ? onMode?.(event.target.value) : setPicked(event.target.value))}
          >
            {!live && <option value="">{t("chat.agentsMode")}</option>}
            {modes.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        )}
        {onStop ? (
          <button type="button" onClick={onStop}>
            {t("chat.stop")}
          </button>
        ) : (
          <button className="primary" disabled={!ready}>
            {action}
          </button>
        )}
      </div>
    </form>
  );
}
