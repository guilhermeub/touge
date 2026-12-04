import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  addComment,
  type Comment,
  deleteComments,
  promptTask,
  type Review as Data,
  reviewTask,
  setReviewed,
  showPullRequest,
  type Task,
} from "../backend";
import Approve from "../components/Approve";
import ChangeCard from "../components/ChangeCard";
import CommentNote from "../components/CommentNote";
import ErrorMessage from "../components/ErrorMessage";
import EvidencePanel from "../components/EvidencePanel";
import TaskBar, { type View } from "../components/TaskBar";
import Totals from "../components/Totals";
import type { Item } from "../conversation";
import { type Change, count, groupByIntent, groupBySteps, isAt, lastSummary, type Place, place } from "../review";

interface Props {
  task: Task;
  items: Item[];
  onView: (view: View) => void;
}

export default function Review({ task, items, onView }: Props) {
  const { t } = useTranslation();
  const [data, setData] = useState<Data>();
  const [error, setError] = useState<unknown>();
  const [sending, setSending] = useState(false);
  /** `undefined` opens the first change to review, and `null` none. */
  const [selected, select] = useState<string | null>();
  /** Changes to read the review again. */
  const [version, setVersion] = useState(0);
  const { id, status } = task;
  const working = status === "running" || status === "approval";

  useEffect(() => {
    let current = true;
    reviewTask(id).then((data) => {
      if (!current) return;
      setData(data);
      setError(undefined);
    }, setError);
    return () => {
      current = false;
    };
    // Reads the changes again when the agent starts or ends a turn.
  }, [id, working, version]);

  const hunks = data?.hunks ?? [];
  const summary = lastSummary(items);
  const changes = summary ? groupByIntent(hunks, summary) : groupBySteps(hunks, items);
  const comments = data?.comments ?? [];
  // The agent changed these lines after the user wrote the comment.
  const outdated = comments.filter(
    (comment) => !hunks.some((hunk) => hunk.lines.some((line) => isAt(comment, place(hunk, line)))),
  );
  const isReviewed = (change: Change) => change.hunks.every((hunk) => data?.reviewed.includes(hunk.id));
  const open = selected === undefined ? changes.find((change) => !isReviewed(change))?.id : selected;

  const pullRequest = items.findLast((item) => item.kind === "pullRequest")?.url;
  const titles = summary?.changes.map(({ title }) => `- ${title}`) ?? [];
  const message = [task.title, ...(titles.length > 1 ? ["", ...titles] : [])].join("\n");
  const shown = changes.find((change) => change.id === open);

  async function mark(change: Change, reviewed: boolean) {
    const ids = change.hunks.map((hunk) => hunk.id);
    try {
      await setReviewed(id, ids, reviewed);
    } catch (e) {
      return setError(e);
    }
    setData((data) => {
      if (!data) return data;
      const others = data.reviewed.filter((hunk) => !ids.includes(hunk));
      return { ...data, reviewed: reviewed ? [...others, ...ids] : others };
    });
    if (reviewed) select(undefined);
  }

  async function comment(at: Place, text: string) {
    const added = { ...at, text };
    try {
      const comment = { ...added, id: await addComment(id, added) };
      setData((data) => data && { ...data, comments: [...data.comments, comment] });
      return true;
    } catch (e) {
      setError(e);
      return false;
    }
  }

  async function removeComments(removed: Comment[]) {
    try {
      await deleteComments(removed.map((comment) => comment.id));
      setData((data) => {
        return data && { ...data, comments: data.comments.filter((comment) => !removed.includes(comment)) };
      });
    } catch (e) {
      setError(e);
    }
  }

  async function requestChanges() {
    const instructions = comments.map(({ file, line, removed, code, text }) => {
      const where = `${file}:${line}${removed ? ` (${t("review.removedLine")})` : ""}`;
      return `${where}\n> ${code}\n${text}`;
    });
    setSending(true);
    try {
      await promptTask(id, [t("review.request"), ...instructions].join("\n\n"));
      await removeComments(comments);
      onView("conversation");
    } catch (e) {
      setError(e);
      setSending(false);
    }
  }

  return (
    <main className="review">
      <TaskBar
        task={task}
        view="review"
        onView={onView}
        actions={
          <>
            <button type="button" disabled={working || sending || comments.length === 0} onClick={requestChanges}>
              {t("review.requestChanges", { count: comments.length })}
            </button>
            <Approve
              task={task}
              review={data}
              message={message}
              unreviewed={changes.filter((change) => !isReviewed(change)).length}
              disabled={working || sending}
              hasPullRequest={pullRequest !== undefined}
              onChange={() => setVersion((version) => version + 1)}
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
        <div className="changes">
          {error !== undefined && <ErrorMessage error={error} />}
          {pullRequest && (
            <p className="pull-request">
              {t("chat.pullRequest", { url: pullRequest })}
              <button type="button" onClick={() => showPullRequest(id).catch(setError)}>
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
                  <CommentNote comment={comment} onDelete={() => removeComments([comment])} />
                </div>
              ))}
            </section>
          )}
          {changes.length > 0 && (
            <h2>
              {t(summary ? "review.byIntent" : "review.byStep")}{" "}
              <span>
                {summary && `${t("review.byRisk")} · `}
                {t("review.progress", {
                  done: changes.filter(isReviewed).length,
                  total: changes.length,
                })}
              </span>
            </h2>
          )}
          {changes.map((change) => (
            <ChangeCard
              key={change.id}
              change={change}
              reviewed={isReviewed(change)}
              open={change.id === open}
              onToggle={() => select(change.id === open ? null : change.id)}
              onReviewed={(reviewed) => mark(change, reviewed)}
              comments={comments}
              onComment={comment}
              onDeleteComment={(comment) => removeComments([comment])}
            />
          ))}
        </div>
        {shown && <EvidencePanel items={items} change={shown} />}
      </div>
    </main>
  );
}
