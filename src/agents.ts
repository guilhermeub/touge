import { useEffect, useSyncExternalStore } from "react";
import { type Agent, type AgentStatus, agents, checkAgent } from "./backend";

/** What an agent answered when it was asked whether it is ready. `undefined` while it is being asked. */
export type Answer = { status: AgentStatus } | { error: unknown } | undefined;

interface State {
  /** The agents to pick from. `undefined` until they are read. */
  list?: Agent[];
  /** Why the agents could not be read. */
  error?: unknown;
  /** One entry for each agent that was asked in this launch. */
  answers: Record<string, Answer>;
  /** The agent of the last task that was started, which the next one gets too. */
  chosen: string | null;
}

const STORAGE_KEY = "touge.agent";

// One for the window: the agents dialog, the new task and the first steps show the same answers.
let state: State = { answers: {}, chosen: localStorage.getItem(STORAGE_KEY) };
const listeners = new Set<() => void>();

function set(next: Partial<State>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Reads which agents there are. */
export async function loadAgents() {
  try {
    set({ list: await agents(), error: undefined });
  } catch (error) {
    set({ error });
  }
  return state.list ?? [];
}

/** Starts an agent to see whether it is ready to work. With `method`, logs in that way first. */
export async function check(id: string, method?: string) {
  set({ answers: { ...state.answers, [id]: undefined } });
  let answer: Answer;
  try {
    answer = { status: await checkAgent(id, method) };
  } catch (error) {
    answer = { error };
  }
  set({ answers: { ...state.answers, [id]: answer } });
}

export function choose(id: string) {
  localStorage.setItem(STORAGE_KEY, id);
  set({ chosen: id });
}

/** The agents, what each one answered, and the one that the next task gets. */
export function useAgents() {
  const { list, error, answers, chosen } = useSyncExternalStore(subscribe, () => state);
  // The one used last, if it still exists.
  const agent = list?.find(({ id }) => id === chosen) ?? list?.at(0);

  useEffect(() => {
    if (!state.list) loadAgents();
  }, []);

  return { list: list ?? [], error, answers, agent };
}

/** The same, and asks the next task's agent whether it is ready, once in each launch. */
export function useReadyAgent() {
  const all = useAgents();
  const id = all.agent?.id;

  useEffect(() => {
    if (id && !(id in state.answers)) check(id);
  }, [id]);

  const asked = id !== undefined && id in all.answers;
  return { ...all, asked, answer: id === undefined ? undefined : all.answers[id] };
}

/** Whether the answer says that the agent can work. */
export const connected = (answer: Answer) => answer !== undefined && "status" in answer && answer.status.connected;
