import { useEffect, useState } from "react";
import { addComment, type Comment, deleteComments, type Review, reviewTask, setReviewed, type Task } from "./backend";
import type { Item } from "./conversation";
import { type Change, groupByIntent, groupBySteps, isAt, lastSummary, type Place, place } from "./review";

/** A task's changes, and what the user has reviewed and commented on so far. */
export function useReview(task: Task, items: Item[]) {
  const [data, setData] = useState<Review>();
  const [error, setError] = useState<unknown>();
  /** `undefined` shows the first change left to review. */
  const [selected, select] = useState<string>();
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
  const shown =
    changes.find((change) => change.id === selected) ?? changes.find((change) => !isReviewed(change)) ?? changes.at(0);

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
    // Goes on to the next change left to review.
    if (reviewed) select(undefined);
  }

  /** Returns whether the comment was saved. */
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

  /** Throws if the comments could not be deleted. */
  async function removeComments(removed: Comment[]) {
    await deleteComments(removed.map((comment) => comment.id));
    setData((data) => {
      return data && { ...data, comments: data.comments.filter((comment) => !removed.includes(comment)) };
    });
  }

  return {
    data,
    working,
    error,
    setError,
    hunks,
    summary,
    changes,
    comments,
    outdated,
    isReviewed,
    shown,
    select,
    mark,
    comment,
    removeComments,
    deleteComment: (comment: Comment) => removeComments([comment]).catch(setError),
    refresh: () => setVersion((version) => version + 1),
  };
}

export type ReviewState = ReturnType<typeof useReview>;
