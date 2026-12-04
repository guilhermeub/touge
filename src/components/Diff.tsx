import { Fragment, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Comment, Context, Hunk, Line } from "../backend";
import { highlight, type Token } from "../highlight";
import { changedIn, mark, type Range, rows } from "../lines";
import { isAt, type Place, place } from "../review";
import CommentField from "./CommentField";
import CommentNote from "./CommentNote";
import ErrorMessage from "./ErrorMessage";

/** Larger hunks, such as lock files, are cut until the user asks for the rest. */
const MAX_LINES = 400;
/** How many lines git shows around a change. Fewer means that the file starts or ends there. */
const AROUND = 3;
/** How many more lines of the file each request shows. */
const MORE = 20;

function kind(line: Line) {
  if (line.old === null) return { name: "added", sign: "+" };
  if (line.new === null) return { name: "removed", sign: "−" };
  return { name: "", sign: " " };
}

const stayed = (line: Line) => line.old !== null && line.new !== null;

/** Colors the lines of each side as one text, because a removed line is not code of the new file. */
function colorsOf(hunk: Hunk, lines: Line[]) {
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
  return colors;
}

function Code({ tokens, changed }: { tokens: Token[]; changed?: Range[] }) {
  return (
    <span className="code">
      {mark(tokens, changed).map(({ text, kind, changed }, at) => {
        const names = [kind, changed && "changed"].filter(Boolean).join(" ");
        return names ? <span key={at} className={names}>{text}</span> : text;
      })}
    </span>
  );
}

export interface CommentActions {
  comments: Comment[];
  /** Returns whether the comment was saved. */
  onComment: (at: Place, text: string) => Promise<boolean>;
  onDeleteComment: (comment: Comment) => void;
}

/** How to show more of the file around a hunk. */
export interface Around {
  /** The last line of the hunk before this one in the file, or 0. */
  after: number;
  /** The first line of the hunk after this one in the file, if there is one. */
  before?: number;
  /** Reads lines of the file as it is after the task. */
  load: (from: number, to: number) => Promise<Context>;
}

interface Props extends CommentActions {
  hunk: Hunk;
  /** Whether to say which file the lines are from. */
  showFile: boolean;
  /** Shows the lines from before the task next to the ones after it. */
  split: boolean;
  /** Whether lines can be chosen to comment on them. */
  canComment: boolean;
  around?: Around;
}

export default function Diff({ hunk, showFile, split, canComment, around, comments, onComment, onDeleteComment }: Props) {
  const { t } = useTranslation();
  const [all, showAll] = useState(false);
  const [selected, select] = useState<Line>();
  // Lines of the file that the hunk does not have, in the order of the file.
  const [above, setAbove] = useState<string[]>([]);
  const [below, setBelow] = useState<string[]>([]);
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState<unknown>();
  const lines = all ? hunk.lines : hunk.lines.slice(0, MAX_LINES);
  const colors = useMemo(() => colorsOf(hunk, lines), [hunk, lines.length]);
  const changes = useMemo(() => changedIn(lines), [hunk, lines.length]);
  const context = useMemo(() => {
    const tokens = highlight(hunk.file, [...above, ...below]);
    return { above: tokens.slice(0, above.length), below: tokens.slice(above.length) };
  }, [hunk.file, above, below]);

  const first = { old: hunk.lines.find((line) => line.old !== null)?.old, new: hunk.lines.find((line) => line.new !== null)?.new };
  const last = {
    old: hunk.lines.findLast((line) => line.old !== null)?.old,
    new: hunk.lines.findLast((line) => line.new !== null)?.new,
  };
  const leading = hunk.lines.findIndex((line) => !stayed(line));
  const trailing = hunk.lines.toReversed().findIndex((line) => !stayed(line));
  // Where the next lines above and below are, in the file after the task.
  const up = first.new ? first.new - above.length - 1 : 0;
  const down = last.new ? last.new + below.length + 1 : 0;
  const canGoUp = around && leading >= AROUND && up > around.after;
  const canGoDown =
    around && trailing >= AROUND && lines.length === hunk.lines.length && !ended && down < (around.before ?? Infinity);

  async function more(where: "above" | "below") {
    if (!around) return;
    setError(undefined);
    try {
      if (where === "above") {
        const found = await around.load(Math.max(around.after + 1, up - MORE + 1), up);
        setAbove((above) => [...found.lines, ...above]);
      } else {
        const found = await around.load(down, Math.min(down + MORE, around.before ?? Infinity) - 1);
        setBelow((below) => [...below, ...found.lines]);
        setEnded(!found.more);
      }
    } catch (e) {
      setError(e);
    }
  }

  /** A line of the hunk, which can be chosen to comment on it. */
  function changedLine(line: Line, side?: "old" | "new") {
    const { name, sign } = kind(line);
    // A label and radio buttons let the arrow keys move between lines.
    const Tag = canComment ? "label" : "div";
    return (
      <Tag className={`line ${name}`}>
        {canComment && (
          <input
            type="radio"
            name={hunk.id}
            aria-label={t("review.comment", { line: place(hunk, line).line })}
            checked={line === selected}
            onChange={() => select(line)}
            onClick={() => line === selected && select(undefined)}
          />
        )}
        {side !== "new" && <span className="number">{line.old}</span>}
        {side !== "old" && <span className="number">{line.new}</span>}
        <span className="sign">{sign}</span>
        <Code tokens={colors.get(line)!} changed={changes.get(line)} />
      </Tag>
    );
  }

  /** A line that is only shown: one side of a line that stayed, or a line from around the hunk. */
  function plainLine(tokens: Token[], numbers: (number | null | undefined)[]) {
    return (
      <div className="line">
        {numbers.map((number, i) => (
          <span key={i} className="number">
            {number}
          </span>
        ))}
        <span className="sign" />
        <Code tokens={tokens} />
      </div>
    );
  }

  /** The comments on a line, and the field for a new one if the line is chosen. */
  function notes(line?: Line) {
    if (!line) return null;
    const at = place(hunk, line);
    return (
      <>
        {comments
          .filter((comment) => isAt(comment, at))
          .map((comment) => (
            <CommentNote key={comment.id} comment={comment} onDelete={onDeleteComment} />
          ))}
        {canComment && line === selected && (
          <CommentField
            line={at.line}
            onSave={async (text) => (await onComment(at, text)) && select(undefined)}
            onCancel={() => select(undefined)}
          />
        )}
      </>
    );
  }

  /** Lines from around the hunk. `start` is the first one's number after the task. */
  function contextLines(tokens: Token[][], start: number, edge: { old?: number | null; new?: number | null }) {
    // The lines before the task are as far from the hunk's edge as the ones after it.
    const before = (now: number) => (edge.old && edge.new ? now - edge.new + edge.old : undefined);
    return tokens.map((line, i) => {
      const now = start + i;
      if (!split) return <Fragment key={now}>{plainLine(line, [before(now), now])}</Fragment>;
      return (
        <div key={now} className="row">
          {plainLine(line, [before(now)])}
          {plainLine(line, [now])}
        </div>
      );
    });
  }

  return (
    <div className="diff">
      {showFile && (
        <div className="file">
          {hunk.from && `${hunk.from} → `}
          {hunk.file}
        </div>
      )}
      {lines.length === 0 && <p className="muted">{t("review.noLines")}</p>}
      {error !== undefined && <ErrorMessage error={error} />}
      {canGoUp && (
        <button type="button" className="small" onClick={() => more("above")}>
          {t("review.above")}
        </button>
      )}
      <div className={split ? "lines split" : "lines"}>
        {contextLines(context.above, up + 1, first)}
        {split
          ? rows(lines).map((row, i) => (
              <Fragment key={i}>
                <div className="row">
                  {row.old === row.new && plainLine(colors.get(row.old!)!, [row.old!.old])}
                  {row.old !== row.new && (row.old ? changedLine(row.old, "old") : <div className="line none" />)}
                  {row.new ? changedLine(row.new, "new") : <div className="line none" />}
                </div>
                {row.old !== row.new && notes(row.old)}
                {notes(row.new)}
              </Fragment>
            ))
          : lines.map((line, i) => (
              <Fragment key={i}>
                {changedLine(line)}
                {notes(line)}
              </Fragment>
            ))}
        {contextLines(context.below, (last.new ?? 0) + 1, last)}
      </div>
      {canGoDown && (
        <button type="button" className="small" onClick={() => more("below")}>
          {t("review.below")}
        </button>
      )}
      {lines.length < hunk.lines.length && (
        <button type="button" onClick={() => showAll(true)}>
          {t("review.showAll", { count: hunk.lines.length })}
        </button>
      )}
    </div>
  );
}
