import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { type Command, printShortcut } from "../commands";

/** More results than these are of no use: the user types to narrow them. */
const MAX_RESULTS = 50;

/** Lower case and without accents, so that "revisao" finds "Revisão". */
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();

const groups = [
  { name: "task", title: "tasks.label" },
  { name: "file", title: "files.changed" },
  { name: undefined, title: "palette.commands" },
] as const;

interface Props {
  commands: Command[];
  onClose: () => void;
}

/** Finds tasks, files and commands by what the user types, and runs the chosen one. */
export default function CommandPalette({ commands, onClose }: Props) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const terms = plain(query).split(/\s+/).filter(Boolean);
  const found = commands.filter(({ label }) => terms.every((term) => plain(label).includes(term)));
  // In the order they are listed, which is the order the arrow keys follow.
  const results = groups.flatMap(({ name }) => found.filter(({ group }) => group === name)).slice(0, MAX_RESULTS);
  const chosen = results.at(Math.min(active, results.length - 1));

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    document.getElementById("palette-active")?.scrollIntoView({ block: "nearest" });
  }, [chosen?.id]);

  function run(command: Command) {
    if (command.disabled) return;
    // Closed first, because the command may open a dialog of its own.
    dialog.current?.close();
    command.run();
  }

  function onKeyDown(event: KeyboardEvent) {
    const steps: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };
    if (event.key in steps && results.length > 0) {
      event.preventDefault();
      const at = Math.min(active, results.length - 1);
      setActive((at + steps[event.key] + results.length) % results.length);
    } else if (event.key === "Enter" && chosen) {
      event.preventDefault();
      run(chosen);
    } else if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      dialog.current?.close();
    }
  }

  return (
    <dialog
      ref={dialog}
      className="palette"
      aria-label={t("palette.title")}
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && dialog.current.close()}
      onKeyDown={onKeyDown}
    >
      <input
        type="text"
        role="combobox"
        aria-expanded="true"
        aria-controls="palette-results"
        aria-activedescendant={chosen ? "palette-active" : undefined}
        aria-label={t("titlebar.search")}
        placeholder={t("titlebar.search")}
        spellCheck={false}
        autoFocus
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
      />
      <div id="palette-results" className="palette-results" role="listbox" aria-label={t("palette.title")}>
        {results.length === 0 && <p className="muted">{t("palette.empty")}</p>}
        {groups.map(({ name, title }) => {
          const members = results.filter(({ group }) => group === name);
          if (members.length === 0) return null;
          return (
            <div key={title} role="group" aria-label={t(title)}>
              <h3>{t(title)}</h3>
              {members.map((command) => (
                <div
                  key={command.id}
                  id={command === chosen ? "palette-active" : undefined}
                  className="row"
                  role="option"
                  aria-selected={command === chosen}
                  aria-disabled={command.disabled}
                  onPointerMove={() => setActive(results.indexOf(command))}
                  onClick={() => run(command)}
                >
                  <span className="name">{command.label}</span>
                  {command.detail && <small>{command.detail}</small>}
                  {command.shortcut && <kbd>{printShortcut(command.shortcut)}</kbd>}
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </dialog>
  );
}
