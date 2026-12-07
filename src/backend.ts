import { Channel, invoke } from "@tauri-apps/api/core";
import type en from "./locales/en.json";

export interface AppError {
  code: keyof typeof en.errors;
  detail?: string;
}

export interface Repo {
  path: string;
  name: string;
  branch: string | null;
}

/** What the user set for a repository. */
export interface Commands {
  /** Runs in each new worktree, before the agent starts. */
  setup: string;
  /** Starts the app from a task's worktree, for the user to try it. */
  run: string;
  /** Where the app that `run` starts is, when it does not print its address. */
  preview: string;
  /** Checks a task's worktree. Succeeds only if the tests pass. */
  test: string;
  /** Whether Touge runs `test` whenever an agent finishes its turn. */
  test_after_turn: boolean;
  /** Checks a task's worktree in another way: types or lint. Its output is read for problems. */
  check: string;
  /** Given to the agent and to every command of the repository's tasks. */
  env: Record<string, string>;
}

/** A tool call. Absent fields keep their previous value. */
export interface Tool {
  id: string;
  title?: string;
  status?: "pending" | "in_progress" | "completed" | "failed" | "cancelled";
  /** What the agent says that the call does. Absent in tasks from before Touge kept it. */
  kind?: "read" | "edit" | "delete" | "move" | "search" | "execute" | "think" | "fetch" | "switch_mode" | "other";
  paths?: string[];
  input?: unknown;
  content?: unknown[];
}

export interface Choice {
  id: string;
  name: string;
  kind: "allow_once" | "allow_always" | "reject_once" | "reject_always";
}

export interface PlanStep {
  text: string;
  status: "pending" | "in_progress" | "completed";
}

/** What the agent says about its own changes. */
export interface Summary {
  changes: {
    title: string;
    why: string;
    risk: "low" | "medium" | "high";
    /** The ids of the hunks. */
    parts: string[];
  }[];
  tests: { command: string; passed: boolean }[];
  notCovered: string[];
}

/** A command of the agent's own, written as `/name` at the start of a message. */
export interface SlashCommand {
  name: string;
  description: string;
  /** What to write after the name, if the command takes anything. */
  hint?: string;
}

/** A way of working that the agent offers, such as planning before it edits. */
export interface Mode {
  id: string;
  name: string;
  description?: string;
}

/** One of the values that a setting of the agent can have. */
export interface SettingValue {
  id: string;
  name: string;
  description?: string;
  /** The name of the group that the agent lists it under, if it groups them. */
  group?: string;
}

/** Something of the agent that the user chooses from a list, such as its model or how much it thinks. */
export interface Setting {
  id: string;
  name: string;
  description?: string;
  /** The id of the value that it is set to. */
  current: string;
  values: SettingValue[];
}

/** How far the agent is in making the conversation shorter in its own context. */
export type CompactionStatus = "inProgress" | "completed" | "failed" | "cancelled" | "unknown";

/** An option of a field of a question. `title` is what the user reads. */
export interface Pick {
  value: string;
  title: string;
  description?: string;
}

/** One thing that a question of the agent asks for. A limit that is `null` is not set. */
export type Field = { name: string; title?: string; description?: string; required: boolean } & (
  | { kind: "text"; min: number | null; max: number | null; format: "email" | "uri" | "date" | "dateTime" | null; default: string | null }
  | { kind: "number"; integer: boolean; min: number | null; max: number | null; default: number | null }
  | { kind: "toggle"; default: boolean | null }
  | { kind: "choice"; options: Pick[]; default: string | null }
  | { kind: "choices"; options: Pick[]; min: number | null; max: number | null; default: string[] }
);

/** A value of a field in an answer. */
export type Answer = string | number | boolean | string[];

/** What the user did with a question: answered it, went to its page, refused to, or nobody answered. */
export type QuestionReply =
  | { action: "accept"; values: Record<string, Answer> }
  /** The user agreed to go to the question's page. Says nothing of what they did there. */
  | { action: "open" }
  | { action: "decline" }
  | { action: "cancel" };

/** A question that an agent asked and nobody answered yet. */
export interface Asked {
  id: string;
  message: string;
  /** The page that the agent asks the user to go to, if it asks that. */
  link?: string;
  /** The subagent that asks, if one does and not the task's own session. */
  from?: Subagent;
}

/** How much a notice matters, as the agent sees it. Only a hint. */
export type Severity = "info" | "warning" | "error" | "unknown";

/** What a session has cost, in the unit that the agent counts in: a currency's code, or something else such as "credits". */
export interface Cost {
  amount: number;
  currency: string;
}

/** An image as it travels between the screen and Touge: its kind and its bytes in base64. */
export interface Picture {
  mime: string;
  data: string;
}

/** What the user asks an agent: the text, the files it points to, images, and the mode to work in from then on. */
export interface Ask {
  text: string;
  files?: string[];
  images?: Picture[];
  mode?: string;
  /** Settings of the agent to change before the message: the id of each and of its new value. */
  settings?: Record<string, string>;
}

/**
 * What happens in a task's conversation. The commands, the modes, the settings and what a message may carry
 * are what the running session offers:
 * they are not kept, and come again when the task is opened while its agent runs.
 */
export type TaskEvent =
  | { type: "ready"; agent: string | null; forgot: boolean }
  | { type: "preparing"; command: string }
  | { type: "prepared"; ok: boolean; output: string }
  | { type: "prompt"; text: string; files?: string[]; images?: string[] }
  | { type: "text"; messageId: string | null; text: string }
  | { type: "thought"; messageId: string | null; text: string }
  /** A new compaction, or changes to the known one with this id. A summary replaces the pieces before it. */
  | { type: "compaction"; id: string; status: CompactionStatus; summary?: string; error?: string }
  | { type: "compactionSummary"; id: string; text: string }
  /** Something the agent tells the user outside what it says in the conversation. In the agent's own words. */
  | { type: "notice"; severity: Severity; title: string; description?: string }
  | { type: "commands"; commands: SlashCommand[] }
  | { type: "modes"; modes: Mode[]; current: string }
  | { type: "settings"; settings: Setting[] }
  | { type: "accepts"; images: boolean }
  /** Kept apart from the conversation: only the last one of a task, which also comes when no agent runs. */
  | { type: "usage"; used: number; size: number; cost?: Cost }
  | { type: "tool"; tool: Tool }
  /** One of the agent's plans, whole. Replaces the plan with this id, or the only plan of an agent that names none. */
  | { type: "plan"; id?: string; steps: PlanStep[] }
  /** The same, for a plan that is Markdown. `path` is the file the agent keeps it in, absolute. */
  | { type: "planText"; id: string; text: string; path?: string }
  | { type: "planRemoved"; id: string }
  | { type: "permission"; id: string; tool: Tool; options: Choice[] }
  /** The agent asks the user something. One that is not `shown` was closed by Touge and waits for nothing. */
  | { type: "question"; id: string; message: string; title?: string; fields: Field[]; link?: string; shown: boolean }
  /** The agent says that what the user went to do at a question's page is done. */
  | { type: "finished"; id: string }
  | { type: "replied"; id: string; reply: QuestionReply }
  | { type: "answered"; id: string }
  /** From a subagent: it stopped with work unfinished, and no longer waits for any answer. */
  | { type: "cancelled" }
  /**
   * A session that the agent handed work to: a new one, or changes to the known one. An absent title,
   * description or state stays as it was, and a null one is taken away.
   */
  | { type: "subagent"; session: string; title?: string | null; description?: string | null; state?: Work }
  /** Something that happened in a subagent's session, and not in the task's own. */
  | { type: "child"; session: string; event: TaskEvent }
  /** A message between two of the agent's sessions, whole. A text replaces the pieces before it. */
  | { type: "message"; id: string; from?: string; to?: string; text?: string }
  | { type: "messagePiece"; id: string; text: string }
  | { type: "turnEnded"; reason: string }
  | { type: "summary"; summary: Summary | null }
  | { type: "merged"; branch: string }
  | { type: "pullRequest"; url: string }
  | { type: "turnFailed"; error: AppError }
  | { type: "interrupted" }
  | { type: "stopped"; error: AppError };

/** What a subagent is doing, as the agent last said. `halted` stopped before the end of its work. */
export type Work = "running" | "requiresAction" | "done" | "halted" | "unknown";

/** A session that a task's agent handed work to. Without a title, the agent gave it none. */
export interface Subagent {
  session: string;
  title: string | null;
}

export interface Task {
  id: number;
  title: string;
  branch: string;
  status: "running" | "approval" | "stopped" | "review" | "done";
  /** What the agent is doing, in its own words. */
  activity: string | null;
  agent: string | null;
  /** The agent's session of the task, once it has one. */
  session: string | null;
  /** Which agent runs the task: its id among the agents. Tasks from before there was a choice have none. */
  kind: string | null;
  /** The permissions that the agent waits for, oldest first. */
  requests: Request[];
  /** The questions that the agent waits for an answer to. */
  questions: Asked[];
  /** Whether Touge's last run of the task's tests failed. */
  tests_failed: boolean;
  /** Whether the task's folder and branch were deleted after it was delivered. Only its conversation is left. */
  gone: boolean;
}

/** A permission that an agent asked for and nobody answered yet. */
export interface Request {
  id: string;
  /** What the agent wants to do. */
  tool: Tool;
  options: Choice[];
  /** The subagent that asks, if one does and not the task's own session. */
  from?: Subagent;
}

/** Removed lines have no new number, and added lines have no old one. */
export interface Line {
  old: number | null;
  new: number | null;
  text: string;
}

/** A part of a file that changed. Has no lines if git shows none. */
export interface Hunk {
  /** Changes when the content does. */
  id: string;
  file: string;
  /** The file's earlier name, if it was renamed. */
  from: string | null;
  /** The last tool call that changed these lines, if it was one. */
  step: string | null;
  lines: Line[];
}

/** The user's comment on a line of the diff. */
export interface Comment {
  id: number;
  file: string;
  line: number;
  /** The line number is from before the task. */
  removed: boolean;
  /** The line itself, because its number changes when the agent goes on. Line 0 with no code is the whole file. */
  code: string;
  text: string;
  /** Whether the agent has been sent it. */
  sent: boolean;
  /** Whether the user is done with it. */
  resolved: boolean;
  /** What the agent answered and what the user said after that, oldest first. */
  replies: Reply[];
}

/** What was said under a comment after it. */
export interface Reply {
  id: number;
  /** Whether the agent wrote it, and not the user. */
  agent: boolean;
  text: string;
  /** Whether the agent has been sent it. Its own replies always are. */
  sent: boolean;
}

export interface Review {
  hunks: Hunk[];
  /** The ids of the hunks that the user has reviewed. */
  reviewed: string[];
  /** Not sent to the agent yet. */
  comments: Comment[];
  /** The last snapshot, if the task has changed anything. */
  snapshot: string | null;
  /** The repository's current branch, which an approved task goes to. */
  target: string | null;
  /** The files that cannot be merged into it without help. */
  conflicts: string[];
  /** The task's folder, which the paths of the agent's steps start with. */
  root: string;
  /** The ids of the comments whose line is in its file as the user commented on it. */
  standing: number[];
}

/** What the user saw and agreed to. */
export interface Approval {
  snapshot: string;
  target: string;
  message: string;
}

export const pickRepository = () => invoke<Repo | null>("pick_repository");

/** Opens the repository of the previous launch, if it is still there. */
export const reopenRepository = () => invoke<Repo | null>("reopen_repository");

/** A repository that was opened before. */
export interface Recent {
  path: string;
  name: string;
  /** Whether its folder is still there. */
  found: boolean;
  tasks: number;
  /** How many of its tasks wait for the user. */
  waiting: number;
}

/** The repositories that were opened before, the last one first. */
export const recentRepositories = () => invoke<Recent[]>("recent_repositories");

export const openRepository = (path: string) => invoke<Repo>("open_repository", { path });

/** Takes a repository out of the recent ones. Its tasks are kept. */
export const forgetRepository = (path: string) => invoke<void>("forget_repository", { path });

/** The commands of the open repository. */
export const repositoryCommands = () => invoke<Commands>("repository_commands");

export const setRepositoryCommands = (commands: Commands) =>
  invoke<void>("set_repository_commands", { commands });

/** Sends the open repository's tasks now and whenever one of them changes. */
export const watchTasks = (onChange: (tasks: Task[]) => void) =>
  invoke<void>("watch_tasks", { list: new Channel(onChange) });

/** Sends a task's conversation so far, then each new event. */
export const openTask = (id: number, onEvents: (events: TaskEvent[]) => void) =>
  invoke<void>("open_task", { id, events: new Channel(onEvents) });

/** An agent that a task can use. */
export interface Agent {
  id: string;
  name: string;
}

/** A way to log in that an agent offers. */
export interface LoginMethod {
  id: string;
  name: string;
  description: string | null;
  /** For the user to run in a terminal. Without one, Touge can ask the agent to log in. */
  command: string | null;
}

/** Whether an agent can start a session, and how to log in to it. */
export interface AgentStatus {
  /** The agent's own name. */
  name: string | null;
  connected: boolean;
  methods: LoginMethod[];
  /** Why no session started, when the reason is not a missing login. */
  problem: AppError | null;
}

export const agents = () => invoke<Agent[]>("agents");

/** Starts an agent to see whether it is ready to work. With `method`, logs in that way first. */
export const checkAgent = (agent: string, method?: string) =>
  invoke<AgentStatus>("check_agent", { agent, method });

/** Returns the new task's id. */
export const createTask = (ask: Ask, agent?: string) => invoke<number>("create_task", { ask, agent });

export const promptTask = (id: number, ask: Ask) => invoke<void>("prompt_task", { id, ask });

/** An image that went with a message of a task, by the name that the conversation has for it. */
export const taskImage = (id: number, name: string) => invoke<Picture>("task_image", { id, name });

/** Asks a task's running agent to work in another of its modes. The answer comes as an event. */
export const setTaskMode = (id: number, mode: string) => invoke<void>("set_task_mode", { id, mode });

/** Asks a task's running agent to change one of its settings. The answer comes as an event. */
export const setTaskSetting = (id: number, setting: string, value: string) =>
  invoke<void>("set_task_setting", { id, setting, value });

/** The files of the open repository, which a new task starts with. */
export const listRepositoryFiles = () => invoke<string[]>("list_repository_files");

export const cancelTask = (id: number) => invoke<void>("cancel_task", { id });

export const answerTask = (id: number, request: string, option: string) =>
  invoke<void>("answer_task", { id, request, option });

/** Answers a question of the task's agent. */
export const replyTask = (id: number, question: string, reply: QuestionReply) =>
  invoke<void>("reply_task", { id, question, reply });

/** A part of what a task changed: from after one snapshot of its files to another. */
export interface Range {
  /** The snapshot before the part. `null` for the commit that the task started from. */
  from: string | null;
  to: string;
}

/** Returns what a task has changed until now, or only in `range`. */
export const reviewTask = (id: number, range?: Range) => invoke<Review>("review_task", { id, range });

/** A stretch of a task's history: a turn of the agent, or what changed outside of one. */
export interface Stretch extends Range {
  /**
   * `edits` is between turns: mostly the user's own edits. `earlier` is before the first turn that Touge knows.
   * `undo` is the user taking changes back. `update` is what came from the repository's branch.
   */
  kind: "turn" | "edits" | "earlier" | "undo" | "update";
  /** What the agent was asked, in a turn. The branch that was brought into the task, in an update. */
  prompt: string | null;
  files: number;
  added: number;
  removed: number;
  /** Whether the agent still works on it. */
  running: boolean;
}

/** What to take back from a task's files: a part of its history, or hunks of the whole task as the review of `snapshot` shows them. */
export type Undo = { part: Range } | { hunks: { snapshot: string; hunks: string[] } };

/** Puts the task's files back to what they were before some changes. Fails with `cannotUndo` and changes nothing if later changes are in the way. */
export const undoChanges = (id: number, undo: Undo) => invoke<void>("undo_changes", { id, undo });

/** Returns a task's history, oldest first. */
export const taskTimeline = (id: number) => invoke<Stretch[]>("task_timeline", { id });

/** Some lines of a file, as a snapshot has them. */
export interface Context {
  lines: string[];
  /** Whether the file goes on after these lines. */
  more: boolean;
}

/** Reads lines of a file that the diff leaves out, counted from 1, as the reviewed snapshot has them. */
export const diffContext = (id: number, snapshot: string, file: string, from: number, to: number) =>
  invoke<Context>("diff_context", { id, snapshot, file, from, to });

export const setReviewed = (id: number, hunks: string[], reviewed: boolean) =>
  invoke<void>("set_reviewed", { id, hunks, reviewed });

/** Saves a comment for later and returns its id. */
export const addComment = (id: number, comment: Omit<Comment, "id" | "sent" | "resolved" | "replies">) =>
  invoke<number>("add_comment", { id, comment });

/** Records that the agent was sent these comments with the last request. */
export const sendComments = (comments: number[]) => invoke<void>("send_comments", { comments });

/** Adds what the user says under a comment, to send with the next request. Returns its id. */
export const replyToComment = (comment: number, text: string) => invoke<number>("reply_to_comment", { comment, text });

/** Says whether the user is done with a comment. */
export const resolveComment = (comment: number, resolved: boolean) =>
  invoke<void>("resolve_comment", { comment, resolved });

export const deleteComments = (comments: number[]) =>
  invoke<void>("delete_comments", { comments });

/** Commits a task and merges it into the repository's current branch. */
export const approveTask = (id: number, approval: Approval) =>
  invoke<void>("approve_task", { id, approval });

/** Commits a task, sends its branch to GitHub and opens a pull request there. */
export const openPullRequest = (id: number, approval: Approval) =>
  invoke<void>("open_pull_request", { id, approval });

/** Shows a task's pull request in the browser. */
export const showPullRequest = (id: number) => invoke<void>("show_pull_request", { id });

/** Brings the repository's current branch into a task and asks its agent to resolve the conflicts. */
export const resolveTask = (id: number, prompt: string) =>
  invoke<void>("resolve_task", { id, prompt });

/** Deletes a task with its worktree and branch. */
/** What the run command is doing. Without a task, nothing has run. */
export interface RunState {
  task: number | null;
  command: string;
  status: "running" | "ended" | "failed" | "stopped";
  output: string;
}

export type RunUpdate = ({ type: "state" } & RunState) | { type: "output"; text: string };

export const watchRun = (onUpdate: (update: RunUpdate) => void) =>
  invoke<void>("watch_run", { events: new Channel(onUpdate) });

/** Stops the app that is running, if any, and starts this task's. */
export const runTask = (id: number) => invoke<void>("run_task", { id });

export const stopRun = () => invoke<void>("stop_run");

export const deleteTask = (id: number) => invoke<void>("delete_task", { id });

/** A file of a task, as the editor reads it. */
export interface OpenFile {
  text: string;
  /** Changes when the file's content does. Saving gives it back. */
  version: string;
}

/** The files of a task that git tracks or would track. */
export const listFiles = (id: number) => invoke<string[]>("list_files", { id });

export const readFile = (id: number, path: string) => invoke<OpenFile>("read_file", { id, path });

/** Saves a file if it still is at `version`. Returns its new version. */
export const writeFile = (id: number, path: string, text: string, version: string) =>
  invoke<string>("write_file", { id, path, text, version });

/** What to look for in a task's files. */
export interface Query {
  text: string;
  matchCase: boolean;
  wholeWord: boolean;
  /** Whether `text` is a regular expression. */
  regex: boolean;
  /** Searches only these files, if given. */
  files?: string[];
}

/** A line that matches. */
export interface Match {
  file: string;
  line: number;
  /** Where the line's first match starts, from 1. */
  column: number;
  /** The line. A long one comes cut. */
  text: string;
}

export interface Found {
  matches: Match[];
  /** Whether there may be more matches than these. */
  more: boolean;
}

/** Searches the files of a task that git tracks or would track. */
export const searchFiles = (id: number, query: Query) => invoke<Found>("search_files", { id, query });

/** Creates an empty file, and the folders on the way to it. */
export const createFile = (id: number, path: string) => invoke<void>("create_file", { id, path });

export const renameFile = (id: number, from: string, to: string) => invoke<void>("rename_file", { id, from, to });

export const deleteFile = (id: number, path: string) => invoke<void>("delete_file", { id, path });

/** What a task's terminal tells the screen. */
export type TerminalEvent = { type: "output"; text: string } | { type: "exited" };

/** Starts the user's shell in a task's worktree, in place of its earlier one. */
export function openTerminal(id: number, cols: number, rows: number, onEvent: (event: TerminalEvent) => void) {
  const events = new Channel<TerminalEvent>();
  events.onmessage = onEvent;
  return invoke<void>("open_terminal", { id, events, cols, rows });
}

/** Sends what the user typed to a task's shell. */
export const writeTerminal = (id: number, data: string) => invoke<void>("write_terminal", { id, data });

export const resizeTerminal = (id: number, cols: number, rows: number) =>
  invoke<void>("resize_terminal", { id, cols, rows });

export const closeTerminal = (id: number) => invoke<void>("close_terminal", { id });

/** The last time a task's tests ran. */
export interface Test {
  command: string;
  status: "running" | "passed" | "failed" | "stopped";
  output: string;
  /** The snapshot of the task's files that was tested. The result says nothing about later files. */
  snapshot: string | null;
  /** Seconds since 1970. */
  endedAt: number | null;
  /** What the output says about lines of files. Only a check has them. */
  problems: Problem[];
}

/** Something that the repository's checker found at a line of a file. */
export interface Problem {
  /** Inside the task's folder. */
  file: string;
  line: number;
  column: number | null;
  /** Also `error` when the checker does not say. */
  severity: "error" | "warning";
  message: string;
}

export type TestUpdate = { type: "state"; test: Test | null } | { type: "output"; text: string };

/** Sends a task's tests, now and whenever they change. */
export const watchTests = (id: number, onUpdate: (update: TestUpdate) => void) =>
  invoke<void>("watch_tests", { id, events: new Channel(onUpdate) });

/** Runs the repository's test command in a task's worktree. */
export const testTask = (id: number) => invoke<void>("test_task", { id });

export const stopTests = (id: number) => invoke<void>("stop_tests", { id });

/** Sends a task's check, now and whenever it changes. */
export const watchChecks = (id: number, onUpdate: (update: TestUpdate) => void) =>
  invoke<void>("watch_checks", { id, events: new Channel(onUpdate) });

/** Runs the repository's check command in a task's worktree. */
export const checkTask = (id: number) => invoke<void>("check_task", { id });

export const stopChecks = (id: number) => invoke<void>("stop_checks", { id });

/** A task's branch and folder, compared with the repository's current branch. */
export interface Branch {
  task: number;
  /** Absent once the folder was deleted, and then the rest says nothing. */
  folder: string | null;
  /** Commits of the task that the current branch does not have. */
  ahead: number;
  /** Commits of the current branch that the task does not have. */
  behind: number;
  /** Whether the folder has changes that are in no commit. A task's work is committed only when it is delivered. */
  uncommitted: boolean;
  /** The files that cannot be merged without help. */
  conflicts: string[];
  pullRequest: boolean;
  /** Bytes that the folder takes. Only for a delivered task. */
  size: number | null;
}

export interface Branches {
  /** The repository's current branch, where an approved task goes. Absent when HEAD is detached. */
  target: string | null;
  branches: Branch[];
}

export const listBranches = () => invoke<Branches>("list_branches");

/** Brings the repository's current branch into a task. Fails with `conflicts` if that needs help. */
export const updateTask = (id: number) => invoke<void>("update_task", { id });

/** Deletes the folder and the branch of a delivered task, and keeps its conversation. */
export const cleanTask = (id: number) => invoke<void>("clean_task", { id });

/** Shows a task's folder in the system's file manager. */
export const revealTask = (id: number) => invoke<void>("reveal_task", { id });

export type Program = "git" | "node";

/** The programs that Touge needs and did not find on this computer. */
export const missingTools = () => invoke<Program[]>("missing_tools");

/** Something worth interrupting the user for. `open` is a click on a task's notification. */
export interface Notice {
  task: number;
  /** The task's title. */
  title: string;
  kind: "permission" | "question" | "ready" | "stopped" | "testsFailed" | "open";
  /** The agent's own words for what it wants to do, with `permission`. */
  detail: string | null;
}

/** Sends what is worth interrupting the user for, from now on. */
export const watchNotices = (onNotice: (notice: Notice) => void) =>
  invoke<void>("watch_notices", { notices: new Channel(onNotice) });

/** Shows a system notification about a task, unless the user is looking at Touge. */
export const notify = (task: number, title: string, body: string) =>
  invoke<boolean>("notify", { task, title, body });
