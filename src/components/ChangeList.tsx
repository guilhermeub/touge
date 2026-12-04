import { useTranslation } from "react-i18next";
import { useCommands } from "../commands";
import { type Change, count } from "../review";
import Splitter, { usePanel } from "./Splitter";
import Totals from "./Totals";

interface Props {
  changes: Change[];
  /** Whether the agent described the changes, which then come riskiest first. */
  byIntent: boolean;
  shown?: Change;
  isReviewed: (change: Change) => boolean;
  /** Whether changes can be marked as reviewed. Not when they are a part of the task's history. */
  marks: boolean;
  /** How many comments the user is not done with. */
  unresolved: number;
  onSelect: (id: string) => void;
}

/** The task's changes to pick from, and how many of them are reviewed. */
export default function ChangeList({ changes, byIntent, shown, isReviewed, marks, unresolved, onSelect }: Props) {
  const { t } = useTranslation();
  const heading = t(byIntent ? "review.byIntent" : "review.byStep");
  const done = changes.filter(isReviewed).length;
  const panel = usePanel("changes", 260, 180, 480);
  const at = shown ? changes.indexOf(shown) : -1;
  const go = (to: number) => () => onSelect(changes[to].id);
  useCommands([
    { id: "next-change", label: t("palette.next"), shortcut: "j", disabled: at >= changes.length - 1, run: go(at + 1) },
    { id: "previous-change", label: t("palette.previous"), shortcut: "k", disabled: at <= 0, run: go(at - 1) },
  ]);

  return (
    <>
      <section className="change-list" style={{ width: panel.size }} aria-label={heading}>
        <div className="panel-head" title={byIntent ? t("review.byRisk") : undefined}>
          <h2>{heading}</h2>
          {marks && <span>{t("review.progress", { done, total: changes.length })}</span>}
        </div>
        {marks && (
          <progress value={done} max={changes.length} aria-label={t("review.progress", { done, total: changes.length })} />
        )}
        {unresolved > 0 && <p className="unresolved">{t("review.unresolved", { count: unresolved })}</p>}
        {changes.map((change) => {
          const { files } = count(change.hunks);
          const reviewed = marks && isReviewed(change);
          return (
            <button
              key={change.id}
              type="button"
              className={reviewed ? "change reviewed" : "change"}
              aria-current={change === shown}
              onClick={() => onSelect(change.id)}
            >
              <span className="change-top">
                {reviewed ? (
                  <b className="reviewed">{t("review.reviewed")}</b>
                ) : (
                  change.risk && <b className={change.risk}>{t(`review.risk.${change.risk}`)}</b>
                )}
                <span className="spacer" />
                <Totals hunks={change.hunks} />
              </span>
              <span className="title">{change.title ?? t("review.other")}</span>
              <code>{files === 1 ? change.hunks[0].file : t("review.files", { count: files })}</code>
            </button>
          );
        })}
        <div className="spacer" />
        <p className="hints">
          <span>
            <kbd>J</kbd> <kbd>K</kbd> {t("hints.move")}
          </span>
          <span>
            <kbd>R</kbd> {t("hints.reviewed")}
          </span>
          <span>
            <kbd>C</kbd> {t("hints.comment")}
          </span>
        </p>
      </section>
      <Splitter label={t("resize.changes")} panel={panel} grows="right" />
    </>
  );
}
