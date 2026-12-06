import { CaseSensitive, Regex, WholeWord } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Match } from "../backend";
import type { Spot } from "../useEditor";
import FileIcon from "./FileIcon";
import { lengthOf, type Options, type SearchState } from "../useSearch";
import { group } from "./ChangedFiles";
import ErrorMessage from "./ErrorMessage";
import IconButton from "./IconButton";

/** How much of a line is shown before its match, when the match is far into it. */
const BEFORE = 24;

/** The last request for the keyboard that the field answered. */
let answered = 0;

const toggles = [
  { option: "matchCase", Icon: CaseSensitive },
  { option: "wholeWord", Icon: WholeWord },
  { option: "regex", Icon: Regex },
] as const;

interface Props {
  search: SearchState;
  /** Changes when the user asks to search, so that the field takes the keyboard. */
  asked: number;
  onOpen: (file: string, spot: Spot) => void;
}

/** Searches the open task's files, and lists the lines that match under their files. */
export default function SearchPanel({ search, asked, onOpen }: Props) {
  const { t } = useTranslation();
  const field = useRef<HTMLInputElement>(null);
  const [opened, setOpened] = useState<Match>();
  const { text, options, found, error } = search;
  const set = (change: Partial<Options>) => search.setOptions({ ...options, ...change });
  const files = group(found?.matches ?? [], ({ file }) => file);

  useEffect(() => {
    if (asked === answered) return;
    answered = asked;
    field.current?.focus();
    field.current?.select();
  }, [asked]);

  function line(match: Match) {
    const length = lengthOf(match, text, options);
    const start = match.column - 1;
    const indent = match.text.length - match.text.trimStart().length;
    const from = start - indent > BEFORE * 2 ? start - BEFORE : indent;
    return (
      <button
        key={`${match.file}:${match.line}`}
        type="button"
        className="row"
        aria-current={match === opened}
        onClick={() => {
          setOpened(match);
          onOpen(match.file, { line: match.line, column: match.column, length });
        }}
      >
        <span className="number">{match.line}</span>
        <span className="name">
          {from > indent && "…"}
          {match.text.slice(from, start)}
          <mark>{match.text.slice(start, start + length)}</mark>
          {match.text.slice(start + length)}
        </span>
      </button>
    );
  }

  return (
    <section className="find" aria-label={t("search.label")}>
      <div className="find-field">
        <input
          ref={field}
          type="text"
          value={text}
          placeholder={t("search.placeholder")}
          aria-label={t("search.placeholder")}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(event) => search.setText(event.target.value)}
        />
        {toggles.map(({ option, Icon }) => (
          <IconButton
            key={option}
            label={t(`search.${option}`)}
            aria-pressed={options[option]}
            onClick={() => set({ [option]: !options[option] })}
          >
            <Icon aria-hidden="true" size={15} />
          </IconButton>
        ))}
      </div>
      <label className="check">
        <input type="checkbox" checked={options.changed} onChange={(event) => set({ changed: event.target.checked })} />
        {t("search.changed")}
      </label>
      {error !== undefined && <ErrorMessage error={error} />}
      {found && (
        <p className="muted" role="status">
          {found.matches.length === 0
            ? t("search.empty")
            : `${t("search.lines", { count: found.matches.length })} ${t("review.inFiles", { count: files.size })}`}
        </p>
      )}
      {found?.more && <p className="muted">{t("search.more")}</p>}
      {[...files].map(([file, matches]) => (
        <div key={file} className="folder" role="group" aria-label={file}>
          <div className="folder-name" title={file}>
            <FileIcon path={file} />
            <span className="name">{file}</span>
            <span>{matches.length}</span>
          </div>
          {matches.map(line)}
        </div>
      ))}
    </section>
  );
}
