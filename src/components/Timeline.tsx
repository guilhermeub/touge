import { Undo2 } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { type Stretch, type Task, taskTimeline } from "../backend";
import { compactedTurns, type Item } from "../conversation";
import { brief } from "../review";
import type { Part, ReviewState } from "../useReview";
import ErrorMessage from "./ErrorMessage";

interface Props {
  task: Task;
  /** The conversation, which says in which turns the agent made its context shorter. */
  items: Item[];
  review: ReviewState;
}

/** The task's history, newest first: each turn of the agent and what changed outside them. Picks what the review shows. */
export default function Timeline({ task, items, review }: Props) {
  const { t } = useTranslation();
  const [stretches, setStretches] = useState<Stretch[]>();
  const [error, setError] = useState<unknown>();
  const { part, working } = review;
  const snapshot = review.data?.snapshot;

  // The history grows when the agent ends a turn and when the files change.
  useEffect(() => {
    let current = true;
    taskTimeline(task.id).then((stretches) => current && setStretches(stretches), setError);
    return () => {
      current = false;
    };
  }, [task.id, working, snapshot]);

  const last = stretches?.findLast(({ kind }) => kind === "turn");
  const now = stretches?.at(-1)?.to;
  // Everything after the user last asked for something: the turn that followed, and what changed after it.
  const since: Part | undefined = last && now ? { kind: "since", from: last.from, to: now } : undefined;
  const isShown = (range: Part) => part?.kind === range.kind && part.from === range.from && part.to === range.to;

  function entry(range: Part, title: string, detail: string, disabled = false) {
    return (
      <button
        type="button"
        className="row"
        aria-current={isShown(range)}
        disabled={disabled}
        onClick={() => review.setPart(range)}
      >
        <span className="name">{title}</span>
        <small>{detail}</small>
      </button>
    );
  }

  const compacted = compactedTurns(items);
  /** How many turns come after each stretch. */
  const turnsAfter = (index: number) => stretches!.slice(index + 1).filter(({ kind }) => kind === "turn").length;

  const totals = ({ files, added, removed }: Stretch) =>
    files === 0 ? t("timeline.unchanged") : `${t("review.files", { count: files })} +${added} −${removed}`;

  return (
    <div className="timeline">
      {error !== undefined && <ErrorMessage error={error} />}
      <button type="button" className="row" aria-current={!part} onClick={() => review.setPart(undefined)}>
        <span className="name">{t("timeline.task")}</span>
      </button>
      {since && entry(since, t("timeline.since"), "", since.from === since.to)}
      {stretches?.length === 0 && <p className="muted">{t("timeline.empty")}</p>}
      {stretches && stretches.length > 0 && <h3>{t("timeline.history")}</h3>}
      {stretches?.toReversed().map((stretch, i) => {
        const { kind, from, to, prompt, running } = stretch;
        const title =
          kind === "turn" ? brief(prompt) : kind === "update" ? t("timeline.update", { branch: prompt }) : t(`timeline.${kind}`);
        const detail = running ? t("timeline.running") : totals(stretch);
        const shorter = kind === "turn" && compacted.has(turnsAfter(stretches.length - 1 - i));
        const { added, removed } = stretch;
        return (
          <Fragment key={stretches.length - i}>
          <div
            className={`stretch ${kind}`}
            title={kind === "turn" ? (prompt ?? undefined) : undefined}
          >
            {entry({ kind, from, to, prompt: prompt ?? undefined }, title, detail, stretch.files === 0)}
            {/* The files cannot go back while the agent changes them. What came from the repository's branch is */}
            {/* in a merge commit, and taking it out of the files would make the task remove it from that branch. */}
            {kind !== "update" && <button
              type="button"
              className="icon"
              title={t("timeline.undoAction")}
              aria-label={`${t("timeline.undoAction")}: ${title}`}
              disabled={working || stretch.files === 0}
              onClick={() => review.askUndo({ undo: { part: { from, to } }, title, added, removed })}
            >
              <Undo2 size={13} />
            </button>}
          </div>
          {shorter && <p className="compacted">{t("timeline.compacted")}</p>}
          </Fragment>
        );
      })}
    </div>
  );
}
