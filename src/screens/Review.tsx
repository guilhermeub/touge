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
import UndoDialog from "../components/UndoDialog";
import TaskBar, { type View } from "../components/TaskBar";
import Totals from "../components/Totals";
import type { Item } from "../conversation";
import { brief, count } from "../review";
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
  const { data, working, error, setError, hunks, summary, changes, outdated, isReviewed, shown, part } = review;
  const { id, status } = task;
  const { toSend } = review;
  const commentActions = {
    onDeleteComment: review.deleteComment,
    onReplyToComment: review.reply,
    onResolveComment: review.resolve,
  };

  const pullRequest = items.findLast((item) => item.kind === "pullRequest")?.url;
  const titles = summary?.changes.map(({ title }) => `- ${title}`) ?? [];
  const message = [task.title, ...(titles.length > 1 ? ["", ...titles] : [])].join("\n");

  async function requestChanges() {
    const instructions = toSend.map(({ file, line, removed, code, text, replies }) => {
      const where = line === 0 ? file : `${file}:${line}${removed ? ` (${t("review.removedLine")})` : ""}`;
      // What the user said after the agent's answer goes with the comment that it is about.
      const more = replies.filter((reply) => !reply.agent && !reply.sent).map((reply) => reply.text);
      return [where, ...(line === 0 ? [] : [`> ${code}`]), text, ...more].join("\n");
    });
    setSending(true);
    try {
      await promptTask(id, { text: [t("review.request"), ...instructions].join("\n\n") });
      await review.markSent(toSend);
      onView("conversation");
    } catch (e) {
      setError(e);
      setSending(false);
    }
  }

  const canRequest = !working && !sending && toSend.length > 0;
  useCommands([
    {
      id: "request-changes",
      label: t("review.requestChanges", { count: toSend.length }),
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
              {t("review.requestChanges", { count: toSend.length })}
            </button>
            <Approve
              task={task}
              review={data}
              message={message}
              unreviewed={review.unreviewed}
              unresolved={review.unresolved}
              // Approving is of the whole task, so not while only a part of it is on screen.
              disabled={working || sending || part !== undefined}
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
            byIntent={summary !== undefined && !part}
            marks={!part}
            unresolved={review.unresolved}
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
            {part && (
              <p className="part" role="status">
                <span>
                  <b>{t(`timeline.showing.${part.kind}`, { prompt: brief(part.prompt) })}</b> {t("timeline.wholeOnly")}
                </span>
                <button type="button" className="small" onClick={() => review.setPart(undefined)}>
                  {t("timeline.whole")}
                </button>
              </p>
            )}
            {working && <p className="muted">{t("review.working")}</p>}
            {part && !review.loading && changes.length === 0 && <p className="muted">{t("timeline.nothing")}</p>}
            {!part && data && changes.length === 0 && (
              <p className="muted">{t(status === "done" ? "review.delivered" : "review.empty")}</p>
            )}
            {outdated.length > 0 && (
              <section className="outdated">
                <p>{t("review.outdated")}</p>
                {outdated.map((comment) => (
                  <div key={comment.id}>
                    <code>
                      {comment.line === 0 ? comment.file : `${comment.file}:${comment.line} ${comment.code.trim()}`}
                    </code>
                    <CommentNote comment={comment} {...commentActions} />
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
              onReviewed={part ? undefined : (reviewed) => review.mark(shown, reviewed)}
              // A part's removed lines are numbered as they were before it, not before the task.
              canComment={review.current && (part ? "new" : true)}
              onDiscard={
                part || working || sending || !data?.snapshot
                  ? undefined
                  : () =>
                      review.askUndo({
                        undo: { hunks: { snapshot: data.snapshot!, hunks: shown.hunks.map(({ id }) => id) } },
                        title: shown.title ?? t("review.other"),
                        files: [...new Set(shown.hunks.map(({ file }) => file))],
                        added: count(shown.hunks).added,
                        removed: count(shown.hunks).removed,
                      })
              }
              onOpenFile={onOpenFile}
              all={review.shownHunks}
              onContext={
                review.snapshot ? (file, from, to) => diffContext(id, review.snapshot!, file, from, to) : undefined
              }
              comments={part ? review.placed.filter((comment) => !comment.removed) : review.placed}
              onComment={review.comment}
              {...commentActions}
            />
          )}
          {!shown && <div className="spacer" />}
          <BottomPanel task={task} />
        </div>
        {/* Also after everything was undone, so that it can be brought back. */}
        {data && (hunks.length > 0 || part || data.snapshot) && <EvidencePanel task={task} items={items} change={shown} review={review} onOpenFile={onOpenFile} onShowApp={() => onView("run")} />}
        {review.undoing && (
          <UndoDialog key={JSON.stringify(review.undoing.undo)} task={task} undoing={review.undoing} review={review} />
        )}
      </div>
    </main>
  );
}
