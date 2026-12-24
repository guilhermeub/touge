import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Comment, Context, Hunk, Line } from "../backend";
import { useChecks } from "../evidence";
import { highlight, type Token } from "../highlight";
import { changedIn, mark, type Range, rows } from "../lines";
import { isAt, lineOf, type Place, place, wholeOf } from "../review";
import CommentField from "./CommentField";
import CommentNote, { type ThreadActions } from "./CommentNote";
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

export interface CommentActions extends ThreadActions {
  comments: Comment[];
  /** Returns whether the comment was saved. */
  onComment: (at: Place, text: string) => Promise<boolean>;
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
  /** Whether lines can be chosen to comment on them: all of them, or only the ones that the file has now. */
  canComment: boolean | "new";
  /** Whether no hunk before this one on screen is of the same file, so that the file's own comments go here. */
  first: boolean;
  around?: Around;
}

export default function Diff({ hunk, showFile, split, canComment, first: leads, around, comments, onComment, ...commentActions }: Props) {
  const { t } = useTranslation();
  const [all, showAll] = useState(false);
  const [selected, select] = useState<Place>();
  const loading = useRef(false);
  const checks = useChecks();
  // What the check found in this file. Not in a part of the task, whose lines have the numbers of an earlier time,
  // and not after the files changed.
  const problems = useMemo(
    () =>
      canComment === true && checks.fresh
        ? [...checks.mine, ...checks.others].filter((problem) => problem.file === hunk.file)
        : [],
    [canComment, checks.fresh, checks.mine, checks.others, hunk.file],
  );
  const problemsAt = (at: Place) => (at.removed ? [] : problems.filter((problem) => problem.line === at.line));
  /** Marks a line that has a problem, by the worst one. */
  function flag(at: Place) {
    const found = problemsAt(at);
    if (found.length === 0) return "";
    return found.some(({ severity }) => severity === "error") ? " has-error" : " has-warning";
  }
  // Lines of the file that the hunk does not have, in the order of the file.
  const [above, setAbove] = useState<string[]>([]);
  const [below, setBelow] = useState<string[]>([]);
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState<unknown>();
  const lines = useMemo(() => (all ? hunk.lines : hunk.lines.slice(0, MAX_LINES)), [all, hunk]);
  const colors = useMemo(() => colorsOf(hunk, lines), [hunk, lines]);
  const changes = useMemo(() => changedIn(lines), [lines]);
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
    // One at a time, because each starts where the lines on screen end.
    if (!around || loading.current) return;
    loading.current = true;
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
    } finally {
      loading.current = false;
    }
  }

  // Comments on lines of the file that the hunk does not have. The lines up to them are shown without asking.
  // What is below the file's last hunk is this hunk's, and the rest belongs to the hunk after it.
  const apart = comments.filter((comment) => comment.file === hunk.file && !comment.removed).map(({ line }) => line);
  const wantsUp = canGoUp && apart.some((line) => line > around.after && line <= up);
  const wantsDown = canGoDown && around.before === undefined && apart.some((line) => line >= down);
  useEffect(() => {
    if (error !== undefined) return;
    if (wantsUp) more("above");
    else if (wantsDown) more("below");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- an error stops it until the user asks again.
  }, [wantsUp, wantsDown, up, down]);

  /** A line of the hunk, which can be chosen to comment on it. */
  function changedLine(line: Line, side?: "old" | "new") {
    const { name, sign } = kind(line);
    const at = place(hunk, line);
    const can = canComment === true || (canComment === "new" && line.new !== null);
    // A label and radio buttons let the arrow keys move between lines.
    const Tag = can ? "label" : "div";
    return (
      <Tag className={`line ${name}${flag(at)}`}>
        {can && choice(at)}
        {side !== "new" && <span className="number">{line.old}</span>}
        {side !== "old" && <span className="number">{line.new}</span>}
        <span className="sign">{sign}</span>
        <Code tokens={colors.get(line)!} changed={changes.get(line)} />
      </Tag>
    );
  }

  const chosen = (at: Place) => selected !== undefined && isAt(selected, at);

  /** What chooses a line to comment on it. */
  function choice(at: Place) {
    return (
      <input
        type="radio"
        name={hunk.id}
        aria-label={t("review.comment", { line: at.line })}
        checked={chosen(at)}
        onChange={() => select(at)}
        onClick={() => chosen(at) && select(undefined)}
      />
    );
  }

  /**
   * One side of a line that stayed, or a line from around the hunk. With `at`, which is where the line is
   * in the file now, it can be chosen to comment on it.
   */
  function plainLine(tokens: Token[], numbers: (number | null | undefined)[], at?: Place) {
    const Tag = at && canComment ? "label" : "div";
    return (
      <Tag className={`line${at ? flag(at) : ""}`}>
        {at && canComment && choice(at)}
        {numbers.map((number, i) => (
          <span key={i} className="number">
            {number}
          </span>
        ))}
        <span className="sign" />
        <Code tokens={tokens} />
      </Tag>
    );
  }

  /** The comments on a line, and the field for a new one if the line is chosen. */
  function notes(at?: Place) {
    if (!at) return null;
    const here = comments.filter((comment) => isAt(comment, at));
    return (
      <>
        {problemsAt(at).map((problem, i) => (
          <div key={i} className="comment problem">
            <b className={problem.severity}>{t(`problems.severity.${problem.severity}`)}</b>
            <p>{problem.message}</p>
            {here.some((comment) => comment.text === problem.message) ? (
              <span className="muted">{t("problems.asked")}</span>
            ) : (
              <button type="button" className="small" onClick={() => onComment(at, problem.message)}>
                {t("problems.fix")}
              </button>
            )}
          </div>
        ))}
        {here.map((comment) => (
          <CommentNote key={comment.id} comment={comment} {...commentActions} />
        ))}
        {chosen(at) && (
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
  function contextLines(
    texts: string[],
    tokens: Token[][],
    start: number,
    edge: { old?: number | null; new?: number | null },
  ) {
    // The lines before the task are as far from the hunk's edge as the ones after it.
    const before = (now: number) => (edge.old && edge.new ? now - edge.new + edge.old : undefined);
    return tokens.map((line, i) => {
      const now = start + i;
      const at = lineOf(hunk.file, now, texts[i]);
      return (
        <Fragment key={now}>
          {split ? (
            <div className="row">
              {plainLine(line, [before(now)])}
              {plainLine(line, [now], at)}
            </div>
          ) : (
            plainLine(line, [before(now), now], at)
          )}
          {notes(at)}
        </Fragment>
      );
    });
  }

  const whole = wholeOf(hunk.file);

  return (
    <div className="diff">
      {(showFile || (leads && canComment)) && (
        <div className="file">
          <span>
            {showFile && hunk.from && `${hunk.from} → `}
            {showFile && hunk.file}
          </span>
          {leads && canComment && (
            <button type="button" className="small" onClick={() => select(chosen(whole) ? undefined : whole)}>
              {t("review.commentFile")}
            </button>
          )}
        </div>
      )}
      {leads && notes(whole)}
      {lines.length === 0 && <p className="muted">{t("review.noLines")}</p>}
      {error !== undefined && <ErrorMessage error={error} />}
      {canGoUp && (
        <button type="button" className="small" onClick={() => more("above")}>
          {t("review.above")}
        </button>
      )}
      <div className={split ? "lines split" : "lines"}>
        {contextLines(above, context.above, up + 1, first)}
        {split
          ? rows(lines).map((row, i) => (
              <Fragment key={i}>
                <div className="row">
                  {row.old === row.new && plainLine(colors.get(row.old!)!, [row.old!.old])}
                  {row.old !== row.new && (row.old ? changedLine(row.old, "old") : <div className="line none" />)}
                  {row.new ? changedLine(row.new, "new") : <div className="line none" />}
                </div>
                {row.old !== row.new && row.old && notes(place(hunk, row.old))}
                {row.new && notes(place(hunk, row.new))}
              </Fragment>
            ))
          : lines.map((line, i) => (
              <Fragment key={i}>
                {changedLine(line)}
                {notes(place(hunk, line))}
              </Fragment>
            ))}
        {contextLines(below, context.below, (last.new ?? 0) + 1, last)}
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
