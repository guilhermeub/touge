import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Context, Hunk } from "../backend";
import { useCommands } from "../commands";
import { type Change, count } from "../review";
import { useStored } from "../stored";
import Diff, { type Around, type CommentActions } from "./Diff";
import Totals from "./Totals";

interface Props extends CommentActions {
  change: Change;
  reviewed: boolean;
  /** Absent when the change cannot be marked, because it is a part of the task's history. */
  onReviewed?: (reviewed: boolean) => void;
  /** Takes the change back from the files. Absent when that cannot be done now. */
  onDiscard?: () => void;
  /** Whether lines can be commented on: all of them, or only the ones that the file has now. */
  canComment: boolean | "new";
  onOpenFile: (path: string, line?: number) => void;
  /** Every hunk of the task, to know where the ones around a hunk are. */
  all: Hunk[];
  /** Reads lines of a file as it is after the task. Absent when that cannot be done. */
  onContext?: (file: string, from: number, to: number) => Promise<Context>;
}

/** Narrower than this, two columns of code are too short to read. */
const SPLIT_WIDTH = 560;

const firstLine = (hunk: Hunk) => hunk.lines.find((line) => line.new !== null)?.new ?? 0;
const lastLine = (hunk: Hunk) => hunk.lines.findLast((line) => line.new !== null)?.new ?? 0;

/** One change: why the agent made it, and its lines. */
export default function DiffPane({
  change,
  reviewed,
  onReviewed,
  onOpenFile,
  onDiscard,
  canComment,
  all,
  onContext,
  ...commentActions
}: Props) {
  const { t } = useTranslation();
  const { hunks } = change;
  const { files } = count(hunks);
  const pane = useRef<HTMLElement>(null);
  const [mode, setMode] = useStored<"unified" | "split">("touge.diff", "unified");
  const [wide, setWide] = useState(true);
  const split = mode === "split" && wide;

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= SPLIT_WIDTH));
    observer.observe(pane.current!);
    return () => observer.disconnect();
  }, []);

  /** Where the file's other hunks end and start around this one. */
  function around(hunk: Hunk): Around | undefined {
    if (!onContext) return undefined;
    const others = all.filter((other) => other.file === hunk.file && other.id !== hunk.id && firstLine(other) > 0);
    const before = others.filter((other) => firstLine(other) > lastLine(hunk)).map(firstLine);
    const after = others.filter((other) => lastLine(other) < firstLine(hunk)).map(lastLine);
    return {
      after: Math.max(0, ...after),
      before: before.length > 0 ? Math.min(...before) : undefined,
      load: (from, to) => onContext(hunk.file, from, to),
    };
  }
  const field = () => pane.current?.querySelector<HTMLInputElement>("form.comment input");

  /** Goes to the comment of the chosen line. Without one, the first line is chosen. */
  function comment() {
    if (field()) return field()!.focus();
    pane.current?.querySelector<HTMLInputElement>(".line input")?.click();
    requestAnimationFrame(() => field()?.focus());
  }

  /** Opens the first file of the change, where its new lines start. */
  function openFile() {
    const [hunk] = hunks;
    const line = hunk.lines.find((line) => line.old === null) ?? hunk.lines.find((line) => line.new !== null);
    onOpenFile(hunk.file, line?.new ?? undefined);
  }

  useCommands([
    { id: "open-in-editor", label: t("editor.open"), run: openFile },
    {
      id: "mark-reviewed",
      label: t(reviewed ? "review.unmark" : "review.mark"),
      shortcut: "r",
      disabled: !onReviewed,
      run: () => onReviewed?.(!reviewed),
    },
    { id: "comment", label: t("palette.comment"), shortcut: "c", disabled: canComment === false, run: comment },
    { id: "discard-change", label: t("palette.discard"), disabled: !onDiscard, run: () => onDiscard?.() },
    {
      id: "diff-mode",
      label: t(mode === "split" ? "palette.unified" : "palette.split"),
      run: () => setMode(mode === "split" ? "unified" : "split"),
    },
  ]);

  return (
    <section ref={pane} className="diff-pane" aria-label={change.title ?? t("review.other")}>
      <div className="pane-head">
        <code>{files === 1 ? hunks[0].file : t("review.files", { count: files })}</code>
        <Totals hunks={hunks} />
        <div className="spacer" />
        <div className="views" title={wide ? undefined : t("review.narrow")}>
          {(["unified", "split"] as const).map((name) => (
            <button key={name} type="button" aria-pressed={name === mode} onClick={() => setMode(name)}>
              {t(`review.${name}`)}
            </button>
          ))}
        </div>
        <button type="button" className="small" onClick={openFile}>
          {t("editor.open")}
        </button>
        <button type="button" className="small" disabled={!onDiscard} onClick={onDiscard}>
          {t("review.discard")}
        </button>
        <button type="button" className="small" disabled={!onReviewed} onClick={() => onReviewed?.(!reviewed)}>
          {t(reviewed ? "review.unmark" : "review.mark")}
        </button>
      </div>
      {change.why && (
        <p className="why">
          <b>{t("review.why")}</b>
          <span>{change.why}</span>
        </p>
      )}
      <div className="diff-scroll">
        {hunks.map((hunk, i) => (
          <Diff
            key={hunk.id}
            hunk={hunk}
            first={hunks.findIndex(({ file }) => file === hunk.file) === i}
            showFile={hunks.length > 1 || hunk.from !== null}
            split={split}
            canComment={canComment}
            around={around(hunk)}
            {...commentActions}
          />
        ))}
      </div>
    </section>
  );
}
