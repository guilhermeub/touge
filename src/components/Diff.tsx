import { Fragment, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Comment, Hunk, Line } from "../backend";
import { highlight, type Token } from "../highlight";
import { changedIn, mark } from "../lines";
import { isAt, type Place, place } from "../review";
import CommentField from "./CommentField";
import CommentNote from "./CommentNote";

/** Larger hunks, such as lock files, are cut until the user asks for the rest. */
const MAX_LINES = 400;

function kind(line: Line) {
  if (line.old === null) return { name: "added", sign: "+" };
  if (line.new === null) return { name: "removed", sign: "−" };
  return { name: "", sign: " " };
}

/** Colors the lines of each side as one text, because a removed line is not code of the new file. */
function colorsOf(hunk: Hunk, lines: Line[]): Token[][] {
  const colors = new Map<Line, Token[]>();
  const sides = [
    { file: hunk.from ?? hunk.file, lines: lines.filter((line) => line.new === null) },
    { file: hunk.file, lines: lines.filter((line) => line.new !== null) },
  ];
  for (const side of sides) {
    const tokens = highlight(
      side.file,
      side.lines.map(({ text }) => text),
    );
    side.lines.forEach((line, i) => colors.set(line, tokens[i]));
  }
  return lines.map((line) => colors.get(line)!);
}

export interface CommentActions {
  comments: Comment[];
  /** Returns whether the comment was saved. */
  onComment: (at: Place, text: string) => Promise<boolean>;
  onDeleteComment: (comment: Comment) => void;
}

interface Props extends CommentActions {
  hunk: Hunk;
  /** Whether to say which file the lines are from. */
  showFile: boolean;
}

export default function Diff({ hunk, showFile, comments, onComment, onDeleteComment }: Props) {
  const { t } = useTranslation();
  const [all, showAll] = useState(false);
  const [selected, select] = useState<number>();
  const lines = all ? hunk.lines : hunk.lines.slice(0, MAX_LINES);
  const colors = useMemo(() => colorsOf(hunk, lines), [hunk, lines.length]);
  const changes = useMemo(() => changedIn(lines), [hunk, lines.length]);

  return (
    <div className="diff">
      {showFile && (
        <div className="file">
          {hunk.from && `${hunk.from} → `}
          {hunk.file}
        </div>
      )}
      {lines.length === 0 && <p className="muted">{t("review.noLines")}</p>}
      <div className="lines">
        {lines.map((line, i) => {
          const { name, sign } = kind(line);
          const at = place(hunk, line);
          return (
            <Fragment key={i}>
              {/* Radio buttons let the arrow keys move between lines. */}
              <label className={`line ${name}`}>
                <input
                  type="radio"
                  name={hunk.id}
                  aria-label={t("review.comment", { line: at.line })}
                  checked={i === selected}
                  onChange={() => select(i)}
                  onClick={() => i === selected && select(undefined)}
                />
                <span className="number">{line.old}</span>
                <span className="number">{line.new}</span>
                <span className="sign">{sign}</span>
                <span>
                  {mark(colors[i], changes.get(line)).map(({ text, kind, changed }, at) => {
                    const names = [kind, changed && "changed"].filter(Boolean).join(" ");
                    return names ? <span key={at} className={names}>{text}</span> : text;
                  })}
                </span>
              </label>
              {comments
                .filter((comment) => isAt(comment, at))
                .map((comment) => (
                  <CommentNote key={comment.id} comment={comment} onDelete={onDeleteComment} />
                ))}
              {i === selected && (
                <CommentField
                  key={i}
                  line={at.line}
                  onSave={async (text) => (await onComment(at, text)) && select(undefined)}
                  onCancel={() => select(undefined)}
                />
              )}
            </Fragment>
          );
        })}
      </div>
      {lines.length < hunk.lines.length && (
        <button type="button" onClick={() => showAll(true)}>
          {t("review.showAll", { count: hunk.lines.length })}
        </button>
      )}
    </div>
  );
}
