import { createContext, type ReactNode, useContext, useEffect, useMemo, useReducer, useState } from "react";
import {
  checkTask,
  type Hunk,
  stopChecks,
  stopTests,
  type Task,
  type Test,
  type TestUpdate,
  testTask,
  watchChecks,
  watchTests,
} from "./backend";
import type { Item } from "./conversation";
import { split } from "./problems";

/**
 * What Touge knows about a task's tests. `stale` is a result for files that
 * have changed since, and `none` is tests that never ran.
 */
export type Verdict = "none" | "running" | "passed" | "failed" | "stale" | "stopped";

interface Evidence {
  task: number;
  items: Item[];
  test: Test | null;
  verdict: Verdict;
  problem?: unknown;
  check: Test | null;
  /** What the check says, or `stale` and the rest as for the tests. */
  checked: Verdict;
  checkProblem?: unknown;
  hunks: Hunk[];
  openFile: (path: string, line?: number, column?: number) => void;
}

const update = (test: Test | null, change: TestUpdate): Test | null => {
  if (change.type === "state") return change.test;
  return test && { ...test, output: test.output + change.text };
};

const EvidenceContext = createContext<Evidence>({
  task: 0,
  items: [],
  test: null,
  verdict: "none",
  check: null,
  checked: "none",
  hunks: [],
  openFile: () => {},
});

interface Props {
  task: Task;
  items: Item[];
  /** The task's files now, as the review knows them. Absent until it does. */
  snapshot: string | null | undefined;
  /** What the whole task changed. */
  hunks: Hunk[];
  /** Called when the tests end. They may have tested files that the review has not seen. */
  onTested: () => void;
  /** Shows a file in the editor. */
  onOpenFile: (path: string, line?: number, column?: number) => void;
  children: ReactNode;
}

/** A result is about the files it ran on, and says nothing certain after they change. */
function verdictOf(test: Test | null, snapshot: string | null | undefined): Verdict {
  const verdict: Verdict = test?.status ?? "none";
  const decided = verdict === "passed" || verdict === "failed";
  return decided && snapshot !== undefined && test!.snapshot !== snapshot ? "stale" : verdict;
}

/** Watches the task's tests and its check, for every view that shows them, and holds what the agent did. */
export function EvidenceProvider({ task, items, snapshot, hunks, onTested, onOpenFile, children }: Props) {
  const [test, show] = useReducer(update, null);
  const [check, showCheck] = useReducer(update, null);
  const [problem, setProblem] = useState<unknown>();
  const [checkProblem, setCheckProblem] = useState<unknown>();
  const { id } = task;

  useEffect(() => {
    let current = true;
    watchTests(id, (change) => current && show(change)).catch(setProblem);
    watchChecks(id, (change) => current && showCheck(change)).catch(setCheckProblem);
    return () => {
      current = false;
    };
  }, [id]);

  const endedAt = Math.max(test?.endedAt ?? 0, check?.endedAt ?? 0);
  useEffect(() => {
    if (endedAt) onTested();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a run ends.
  }, [endedAt]);

  const value = {
    task: id,
    items,
    test,
    verdict: verdictOf(test, snapshot),
    problem,
    check,
    checked: verdictOf(check, snapshot),
    checkProblem,
    hunks,
    openFile: onOpenFile,
  };
  return <EvidenceContext value={value}>{children}</EvidenceContext>;
}

/** How to start and stop something of the task on screen. */
function useActions(task: number, start: (id: number) => Promise<void>, stop: (id: number) => Promise<void>) {
  const [failure, setFailure] = useState<unknown>();
  const [busy, setBusy] = useState(false);

  async function act(action: (id: number) => Promise<void>) {
    setBusy(true);
    setFailure(undefined);
    try {
      await action(task);
    } catch (e) {
      setFailure(e);
    }
    setBusy(false);
  }

  return { busy, failure, start: () => act(start), stop: () => act(stop) };
}

/** The tests of the task on screen, and how to start and stop them. */
export function useTests() {
  const { task, test, verdict, problem } = useContext(EvidenceContext);
  const { failure, ...actions } = useActions(task, testTask, stopTests);
  return { test, verdict, running: verdict === "running", error: failure ?? problem, ...actions };
}

/**
 * What the repository's check command found in the task on screen, and how to start and stop it. The
 * problems on lines that the task changed are `mine`. `fresh` is whether they are about the files as they are.
 */
export function useChecks() {
  const { task, check, checked, checkProblem, hunks, openFile } = useContext(EvidenceContext);
  const { failure, ...actions } = useActions(task, checkTask, stopChecks);
  const problems = useMemo(() => split(check?.problems ?? [], hunks), [check?.problems, hunks]);
  return {
    check,
    verdict: checked,
    running: checked === "running",
    fresh: checked === "passed" || checked === "failed",
    ...problems,
    error: failure ?? checkProblem,
    openFile,
    ...actions,
  };
}

/** What happened in the task on screen. */
export const useItems = () => useContext(EvidenceContext).items;
