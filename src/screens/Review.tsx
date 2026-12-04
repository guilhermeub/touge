import { useState } from "react";
import { useTranslation } from "react-i18next";
import { diffContext, promptTask, showPullRequest, type Task } from "../backend";
import { useCommands } from "../commands";
import Approve from "../components/Approve";
import BottomPanel from "../components/BottomPanel";
import ChangeList from "../components/ChangeList";
import CommentNote from "../components/CommentNote";
import DiffPane from "../components/DiffPane";
import ErrorMessage from "../components/ErrorMessage";
import EvidencePanel from "../components/EvidencePanel";
import TaskBar, { type View } from "../components/TaskBar";
import Totals from "../components/Totals";
import type { Item } from "../conversation";
import { count } from "../review";
import type { ReviewState } from "../useReview";

interface Props {
  task: Task;
  items: Item[];
  review: ReviewState;
  onView: (view: View) => void;
  /** Shows a file in the editor, at a line. */
  onOpenFile: (path: string, line?: number) => void;
}

export default function Review({ task, items, review, onView, onOpenFile }: Props) {
  const { t } = useTranslation();
  const [sending, setSending] = useState(false);
  const { data, working, error, setError, hunks, summary, changes, comments, outdated, isReviewed, shown } = review;
  const { id, status } = task;

  const pullRequest = items.findLast((item) => item.kind === "pullRequest")?.url;
  const titles = summary?.changes.map(({ title }) => `- ${title}`) ?? [];
  const message = [task.title, ...(titles.length > 1 ? ["", ...titles] : [])].join("\n");

  async function requestChanges() {
    const instructions = comments.map(({ file, line, removed, code, text }) => {
      const where = `${file}:${line}${removed ? ` (${t("review.removedLine")})` : ""}`;
      return `${where}\n> ${code}\n${text}`;
    });
    setSending(true);
    try {
      await promptTask(id, [t("review.request"), ...instructions].join("\n\n"));
      await review.removeComments(comments);
      onView("conversation");
    } catch (e) {
      setError(e);
      setSending(false);
    }
  }

  const canRequest = !working && !sending && comments.length > 0;
  useCommands([
    {
      id: "request-changes",
      label: t("review.requestChanges", { count: comments.length }),
      disabled: !canRequest,
      run: requestChanges,
    },
  ]);

  return (
    <main className="review">
      <TaskBar
        task={task}
        view="review"
        onView={onView}
        actions={
          <>
            <button type="button" disabled={!canRequest} onClick={requestChanges}>
              {t("review.requestChanges", { count: comments.length })}
            </button>
            <Approve
              task={task}
              review={data}
              message={message}
              unreviewed={changes.filter((change) => !isReviewed(change)).length}
              disabled={working || sending}
              hasPullRequest={pullRequest !== undefined}
              onChange={review.refresh}
              onResolving={() => onView("conversation")}
            />
          </>
        }
      >
        {data?.target && <code className="muted">→ {data.target}</code>}
        {hunks.length > 0 && (
          <span>
            <Totals hunks={hunks} /> <span className="muted">{t("review.inFiles", { count: count(hunks).files })}</span>
          </span>
        )}
      </TaskBar>
      <div className="review-body">
        {changes.length > 0 && (
          <ChangeList
            changes={changes}
            byIntent={summary !== undefined}
            shown={shown}
            isReviewed={isReviewed}
            onSelect={review.select}
          />
        )}
        <div className="center">
          <div className="notes">
            {error !== undefined && <ErrorMessage error={error} />}
            {pullRequest && (
              <p className="pull-request">
                {t("chat.pullRequest", { url: pullRequest })}
                <button type="button" className="small" onClick={() => showPullRequest(id).catch(setError)}>
                  {t("ship.show")}
                </button>
              </p>
            )}
            {working && <p className="muted">{t("review.working")}</p>}
            {data && changes.length === 0 && (
              <p className="muted">{t(status === "done" ? "review.delivered" : "review.empty")}</p>
            )}
            {outdated.length > 0 && (
              <section className="outdated">
                <p>{t("review.outdated")}</p>
                {outdated.map((comment) => (
                  <div key={comment.id}>
                    <code>
                      {comment.file}:{comment.line} {comment.code.trim()}
                    </code>
                    <CommentNote comment={comment} onDelete={review.deleteComment} />
                  </div>
                ))}
              </section>
            )}
          </div>
          {shown && (
            <DiffPane
              key={shown.id}
              change={shown}
              reviewed={isReviewed(shown)}
              onReviewed={(reviewed) => review.mark(shown, reviewed)}
              onOpenFile={onOpenFile}
              all={hunks}
              onContext={
                data?.snapshot ? (file, from, to) => diffContext(id, data.snapshot!, file, from, to) : undefined
              }
              comments={comments}
              onComment={review.comment}
              onDeleteComment={review.deleteComment}
            />
          )}
          {!shown && <div className="spacer" />}
          <BottomPanel task={task} />
        </div>
        {shown && <EvidencePanel items={items} change={shown} />}
      </div>
    </main>
  );
}
