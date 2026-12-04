import { useEffect, useRef, useState } from "react";
import {
  addComment,
  type Comment,
  deleteComments,
  type Hunk,
  type Range,
  type Review,
  replyToComment,
  resolveComment,
  reviewTask,
  sendComments,
  setReviewed,
  type Task,
  type Undo,
  undoChanges,
} from "./backend";
import type { Item } from "./conversation";
import { type Change, groupByIntent, groupBySteps, isAt, lastSummary, type Place, place, stateOf } from "./review";

/** A part of the task's history that the review shows in place of the whole task. */
export interface Part extends Range {
  /** `since` is everything after the user's last request. */
  kind: "turn" | "edits" | "earlier" | "undo" | "update" | "since";
  /** What the agent was asked, in a turn. */
  prompt?: string;
}

/** Changes that the user is asked whether to take back. */
export interface Undoing {
  undo: Undo;
  /** Says what they are. */
  title: string;
  /** Known at once for hunks. Read by the dialog for a part of the history. */
  files?: string[];
  added: number;
  removed: number;
}

/** A task's changes, and what the user has reviewed and commented on so far. */
export function useReview(task: Task, items: Item[]) {
  const [data, setData] = useState<Review>();
  const [error, setError] = useState<unknown>();
  /** `undefined` shows the first change left to review. */
  const [selected, select] = useState<string>();
  /** Changes to read the review again. */
  const [version, setVersion] = useState(0);
  const [part, setPart] = useState<Part>();
  const [undoing, setUndoing] = useState<Undoing>();
  /** The hunks of `part`, once they are read. */
  const [partHunks, setPartHunks] = useState<Hunk[]>();
  const { id, status } = task;
  const working = status === "running" || status === "approval";
  /** Counts what the user changed here, to tell when a reading of the review is older than that. */
  const edited = useRef(0);
  const edit: typeof setData = (to) => {
    edited.current++;
    setData(to);
  };

  useEffect(() => {
    // The files may have changed while the user was in another window.
    const refresh = () => working || setVersion((version) => version + 1);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [working]);

  useEffect(() => {
    let current = true;
    const edits = edited.current;
    reviewTask(id).then((data) => {
      if (!current) return;
      // The user changed something meanwhile, which this reading may not have.
      if (edits !== edited.current) return setVersion((version) => version + 1);
      // Nothing on screen is drawn again if nothing changed.
      setData((old) => (JSON.stringify(old) === JSON.stringify(data) ? old : data));
      setError(undefined);
    }, setError);
    return () => {
      current = false;
    };
    // Reads the changes again when the agent starts or ends a turn.
  }, [id, working, version]);

  useEffect(() => {
    setPartHunks(undefined);
    if (!part) return;
    let current = true;
    reviewTask(id, { from: part.from, to: part.to }).then(
      (review) => current && setPartHunks(review.hunks),
      (e) => {
        if (!current) return;
        // The part is of a task that has changed since. The whole task is still right.
        setPart(undefined);
        setError(e);
      },
    );
    return () => {
      current = false;
    };
  }, [id, part, version]);

  const hunks = data?.hunks ?? [];
  const summary = lastSummary(items);
  const whole = summary ? groupByIntent(hunks, summary) : groupBySteps(hunks, items);
  // The agent described the whole task, so a part of it is grouped by step.
  const changes = part ? groupBySteps(partHunks ?? [], items) : whole;
  const comments = data?.comments ?? [];
  const changed = new Set(hunks.map(({ file }) => file));
  const standing = new Set(data?.standing);
  // The comments that have where to be shown: on a line of the diff, on a line that the task left as it was,
  // or on a whole file. All of them in files that the task changed.
  const placed = comments.filter(
    (comment) =>
      hunks.some((hunk) => hunk.lines.some((line) => isAt(comment, place(hunk, line)))) ||
      (changed.has(comment.file) && (comment.line === 0 || standing.has(comment.id))),
  );
  // The line changed after the user wrote the comment. Not the ones that the user is done with.
  const outdated = comments.filter((comment) => !comment.resolved && !placed.includes(comment));
  const change = (id: number, to: (comment: Comment) => Comment) =>
    edit(
      (data) => data && { ...data, comments: data.comments.map((comment) => (comment.id === id ? to(comment) : comment)) },
    );
  const isReviewed = (change: Change) => change.hunks.every((hunk) => data?.reviewed.includes(hunk.id));
  // A part ends at what is now in the task's files, or at an earlier state of them.
  const current = !part || part.to === data?.snapshot;
  const shown =
    changes.find((change) => change.id === selected) ?? changes.find((change) => !isReviewed(change)) ?? changes.at(0);

  async function mark(change: Change, reviewed: boolean) {
    const ids = change.hunks.map((hunk) => hunk.id);
    try {
      await setReviewed(id, ids, reviewed);
    } catch (e) {
      return setError(e);
    }
    edit((data) => {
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
      const comment = { ...added, id: await addComment(id, added), sent: false, resolved: false, replies: [] };
      // The line was on screen, so it is in the file as it was commented on.
      edit((data) => data && { ...data, comments: [...data.comments, comment], standing: [...data.standing, comment.id] });
      return true;
    } catch (e) {
      setError(e);
      return false;
    }
  }

  /** Throws if the comments could not be deleted. */
  async function removeComments(removed: Comment[]) {
    await deleteComments(removed.map((comment) => comment.id));
    edit((data) => {
      return data && { ...data, comments: data.comments.filter((comment) => !removed.includes(comment)) };
    });
  }

  return {
    data,
    /** What is shown in place of the whole task, if anything. Marks and approval are always of the whole task. */
    part,
    setPart(part?: Part) {
      setPart(part);
      select(undefined);
    },
    /** What the user is being asked whether to take back. */
    undoing,
    askUndo: setUndoing,
    /** Takes the changes back from the task's files, and shows the whole task as it is then. */
    async undo(undo: Undo) {
      await undoChanges(id, undo);
      setUndoing(undefined);
      setPart(undefined);
      select(undefined);
      setVersion((version) => version + 1);
    },
    /** Whether the part is still being read. */
    loading: part !== undefined && partHunks === undefined,
    /** The hunks on screen: the part's, or the task's. */
    shownHunks: part ? (partHunks ?? []) : hunks,
    /** The last snapshot on screen, which the lines around a hunk are read from. */
    snapshot: part ? part.to : (data?.snapshot ?? undefined),
    /** Whether the lines on screen are the ones now in the task's files, so that a comment on them makes sense. */
    current,
    /** How many changes of the whole task are left to review. */
    unreviewed: whole.filter((change) => !isReviewed(change)).length,
    working,
    error,
    setError,
    hunks,
    summary,
    changes,
    comments,
    placed,
    outdated,
    isReviewed,
    shown,
    select,
    mark,
    comment,
    removeComments,
    deleteComment: (comment: Comment) => removeComments([comment]).catch(setError),
    /** The comments with something that the agent was not sent yet. */
    toSend: comments.filter((comment) => stateOf(comment) === "open"),
    /** How many comments the user is not done with. */
    unresolved: comments.filter((comment) => !comment.resolved).length,
    /** Records that the agent was sent these comments. Throws if it could not be. */
    async markSent(sent: Comment[]) {
      await sendComments(sent.map((comment) => comment.id));
      for (const { id } of sent) {
        change(id, (comment) => ({
          ...comment,
          sent: true,
          replies: comment.replies.map((reply) => ({ ...reply, sent: true })),
        }));
      }
    },
    /** Adds what the user says under a comment, which opens it again. Returns whether it was saved. */
    async reply(comment: Comment, text: string) {
      try {
        const reply = { id: await replyToComment(comment.id, text), agent: false, text, sent: false };
        change(comment.id, (comment) => ({ ...comment, resolved: false, replies: [...comment.replies, reply] }));
        return true;
      } catch (e) {
        setError(e);
        return false;
      }
    },
    resolve(comment: Comment, resolved: boolean) {
      resolveComment(comment.id, resolved).then(
        () => change(comment.id, (comment) => ({ ...comment, resolved })),
        setError,
      );
    },
    refresh: () => setVersion((version) => version + 1),
  };
}

export type ReviewState = ReturnType<typeof useReview>;
