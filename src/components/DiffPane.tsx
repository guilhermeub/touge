import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { useCommands } from "../commands";
import { type Change, count } from "../review";
import Diff, { type CommentActions } from "./Diff";
import Totals from "./Totals";

interface Props extends CommentActions {
  change: Change;
  reviewed: boolean;
  onReviewed: (reviewed: boolean) => void;
}

/** One change: why the agent made it, and its lines. */
export default function DiffPane({ change, reviewed, onReviewed, ...commentActions }: Props) {
  const { t } = useTranslation();
  const { hunks } = change;
  const { files } = count(hunks);
  const pane = useRef<HTMLElement>(null);
  const field = () => pane.current?.querySelector<HTMLInputElement>("form.comment input");

  /** Goes to the comment of the chosen line. Without one, the first line is chosen. */
  function comment() {
    if (field()) return field()!.focus();
    pane.current?.querySelector<HTMLInputElement>(".line input")?.click();
    requestAnimationFrame(() => field()?.focus());
  }

  useCommands([
    {
      id: "mark-reviewed",
      label: t(reviewed ? "review.unmark" : "review.mark"),
      shortcut: "r",
      run: () => onReviewed(!reviewed),
    },
    { id: "comment", label: t("palette.comment"), shortcut: "c", run: comment },
  ]);

  return (
    <section ref={pane} className="diff-pane" aria-label={change.title ?? t("review.other")}>
      <div className="pane-head">
        <code>{files === 1 ? hunks[0].file : t("review.files", { count: files })}</code>
        <Totals hunks={hunks} />
        <div className="spacer" />
        <button type="button" className="small" onClick={() => onReviewed(!reviewed)}>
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
        {hunks.map((hunk) => (
          <Diff key={hunk.id} hunk={hunk} showFile={hunks.length > 1 || hunk.from !== null} {...commentActions} />
        ))}
      </div>
    </section>
  );
}
