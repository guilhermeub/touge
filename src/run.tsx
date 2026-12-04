import { createContext, type ReactNode, useContext, useEffect, useReducer, useState } from "react";
import { repositoryCommands, type RunState, type RunUpdate, runTask, stopRun, type Task, watchRun } from "./backend";
import { addressOf } from "./preview";

const nothing: RunState = { task: null, command: "", status: "ended", output: "" };

const update = (state: RunState, change: RunUpdate): RunState =>
  change.type === "state" ? change : { ...state, output: state.output + change.text };

const RunContext = createContext<{ run: RunState; problem?: unknown }>({ run: nothing });

/** Watches the app that Touge runs, for every view that shows it. */
export function RunProvider({ children }: { children: ReactNode }) {
  const [run, show] = useReducer(update, nothing);
  const [problem, setProblem] = useState<unknown>();

  useEffect(() => {
    let current = true;
    watchRun((change) => current && show(change)).catch(setProblem);
    return () => {
      current = false;
    };
  }, []);

  return <RunContext value={{ run, problem }}>{children}</RunContext>;
}

/** The run of `task`'s app, and how to start and stop it. */
export function useRun(task: Task) {
  const { run, problem } = useContext(RunContext);
  const [failure, setFailure] = useState<unknown>();
  const [busy, setBusy] = useState(false);

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setFailure(undefined);
    try {
      await action();
    } catch (e) {
      setFailure(e);
    }
    setBusy(false);
  }

  return {
    run,
    /** Whether the run on screen is this task's. */
    mine: run.task === task.id,
    running: run.status === "running",
    busy,
    error: failure ?? problem,
    start: () => act(() => runTask(task.id)),
    stop: () => act(stopRun),
  };
}

/** The run of `task`'s app and the local address where the app answers, once Touge knows it. */
export function useApp(task: Task) {
  const state = useRun(task);
  const { run, mine, running } = state;
  /** The address that the repository set for its app, if it set one. */
  const [fixed, setFixed] = useState("");

  // Read again for each run: the commands may have changed since the last one.
  useEffect(() => {
    repositoryCommands().then(({ preview }) => setFixed(preview), () => {});
  }, [run.command, run.status]);

  // An app that ended has no page to show.
  return { ...state, address: mine && running ? addressOf(run.output, fixed) : undefined };
}
