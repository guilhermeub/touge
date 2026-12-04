import { Fragment, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Comment, Hunk, Line } from "../backend";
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
                <span>{line.text}</span>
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
