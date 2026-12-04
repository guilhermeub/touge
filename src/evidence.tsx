import { createContext, type ReactNode, useContext, useEffect, useReducer, useState } from "react";
import { stopTests, type Task, type Test, type TestUpdate, testTask, watchTests } from "./backend";
import type { Item } from "./conversation";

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
}

const update = (test: Test | null, change: TestUpdate): Test | null => {
  if (change.type === "state") return change.test;
  return test && { ...test, output: test.output + change.text };
};

const EvidenceContext = createContext<Evidence>({ task: 0, items: [], test: null, verdict: "none" });

interface Props {
  task: Task;
  items: Item[];
  /** The task's files now, as the review knows them. Absent until it does. */
  snapshot: string | null | undefined;
  /** Called when the tests end. They may have tested files that the review has not seen. */
  onTested: () => void;
  children: ReactNode;
}

/** Watches the task's tests, for every view that shows them, and holds what the agent did. */
export function EvidenceProvider({ task, items, snapshot, onTested, children }: Props) {
  const [test, show] = useReducer(update, null);
  const [problem, setProblem] = useState<unknown>();
  const { id } = task;

  useEffect(() => {
    let current = true;
    watchTests(id, (change) => current && show(change)).catch(setProblem);
    return () => {
      current = false;
    };
  }, [id]);

  const endedAt = test?.endedAt;
  useEffect(() => {
    if (endedAt) onTested();
    // Only when a run ends.
  }, [endedAt]);

  let verdict: Verdict = test?.status ?? "none";
  const decided = verdict === "passed" || verdict === "failed";
  if (decided && snapshot !== undefined && test!.snapshot !== snapshot) verdict = "stale";

  return <EvidenceContext value={{ task: id, items, test, verdict, problem }}>{children}</EvidenceContext>;
}

/** The tests of the task on screen, and how to start and stop them. */
export function useTests() {
  const { task, test, verdict, problem } = useContext(EvidenceContext);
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

  return {
    test,
    verdict,
    running: verdict === "running",
    busy,
    error: failure ?? problem,
    start: () => act(testTask),
    stop: () => act(stopTests),
  };
}

/** What happened in the task on screen. */
export const useItems = () => useContext(EvidenceContext).items;
