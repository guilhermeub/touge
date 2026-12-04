import { useTranslation } from "react-i18next";
import { type Change, count } from "../review";
import Diff, { type CommentActions } from "./Diff";
import Totals from "./Totals";

interface Props extends CommentActions {
  change: Change;
  reviewed: boolean;
  open: boolean;
  onToggle: () => void;
  onReviewed: (reviewed: boolean) => void;
}

export default function ChangeCard(props: Props) {
  const { change, reviewed, open, onToggle, onReviewed, ...commentActions } = props;
  const { t } = useTranslation();
  const { hunks } = change;
  const { files } = count(hunks);

  return (
    <section className={reviewed ? "change reviewed" : "change"}>
      <button type="button" className="change-head" aria-expanded={open} onClick={onToggle}>
        {reviewed && <span className="badge">{t("review.reviewed")}</span>}
        {!reviewed && change.risk && (
          <span className={`badge ${change.risk}`}>{t(`review.risk.${change.risk}`)}</span>
        )}
        <span className="title">{change.title ?? t("review.other")}</span>
        <code>{files === 1 ? hunks[0].file : t("review.files", { count: files })}</code>
        <Totals hunks={hunks} />
      </button>
      {open && (
        <>
          {change.why && <p className="why">{t("review.why", { reason: change.why })}</p>}
          {hunks.map((hunk) => (
            <Diff key={hunk.id} hunk={hunk} {...commentActions} />
          ))}
          <div className="change-actions">
            <button type="button" onClick={() => onReviewed(!reviewed)}>
              {t(reviewed ? "review.unmark" : "review.mark")}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
