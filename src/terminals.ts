import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { openTerminal, resizeTerminal, writeTerminal } from "./backend";

interface Watcher {
  onEnd: () => void;
  onError: (error: unknown) => void;
}

interface Session {
  terminal: Terminal;
  fit: FitAddon;
  /** Moves between the panels of the task's views, with what the shell printed. */
  element: HTMLDivElement;
  started: boolean;
  ended: boolean;
  watcher?: Watcher;
}

/** By task. They outlive the panel, so that changing views keeps the shell. */
const sessions = new Map<number, Session>();

function create(task: number): Session {
  const style = getComputedStyle(document.documentElement);
  const color = (name: string) => style.getPropertyValue(name).trim();
  const terminal = new Terminal({
    fontFamily: color("--mono"),
    fontSize: 12,
    lineHeight: 1.3,
    theme: {
      background: color("--ground"),
      foreground: color("--text"),
      cursor: color("--text"),
      cursorAccent: color("--ground"),
      selectionBackground: color("--selected"),
    },
  });
  const fit = new FitAddon();
  terminal.loadAddon(fit);
  const session: Session = { terminal, fit, element: document.createElement("div"), started: false, ended: false };
  session.element.className = "terminal-screen";
  const ignore = () => {};
  terminal.onData((data) => {
    if (session.started && !session.ended) writeTerminal(task, data).catch(ignore);
  });
  terminal.onResize(({ cols, rows }) => {
    if (session.started && !session.ended) resizeTerminal(task, cols, rows).catch(ignore);
  });
  return session;
}

/**
 * Shows the task's terminal inside `host`, and starts its shell if it has none.
 * Returns how to take it out of there.
 */
export function attach(task: number, host: HTMLElement, watcher: Watcher) {
  let session = sessions.get(task);
  if (!session) {
    session = create(task);
    sessions.set(task, session);
  }
  const { terminal, fit, element } = session;
  session.watcher = watcher;
  host.append(element);
  // Only now, because the terminal measures its letters on screen.
  if (!terminal.element) terminal.open(element);
  fit.fit();
  if (session.ended) watcher.onEnd();
  if (!session.started) {
    session.started = true;
    const end = () => {
      session.ended = true;
      session.watcher?.onEnd();
    };
    openTerminal(task, terminal.cols, terminal.rows, (event) => {
      if (event.type === "output") terminal.write(event.text);
      else end();
    }).catch((error) => {
      end();
      session.watcher?.onError(error);
    });
  }
  const observer = new ResizeObserver(() => fit.fit());
  observer.observe(host);
  return () => {
    observer.disconnect();
    element.remove();
    if (session.watcher === watcher) session.watcher = undefined;
  };
}

/** Forgets the task's terminal after its shell ended, for the next one to start clean. */
export function forget(task: number) {
  const session = sessions.get(task);
  if (!session?.ended) return;
  session.terminal.dispose();
  session.element.remove();
  sessions.delete(task);
}

export const focus = (task: number) => sessions.get(task)?.terminal.focus();
