import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { Repo } from "../backend";
import { t } from "../i18n";
import type { useAgent } from "../useAgent";
import ToolCall from "./ToolCall";

interface Props {
  repo: Repo;
  agent: ReturnType<typeof useAgent>;
  onOpen: () => void;
  openError?: string;
}

export default function Chat({ repo, agent, onOpen, openError }: Props) {
  const { state, start, prompt, cancel, answer } = agent;
  const needsYou = state.items.some((item) => item.kind === "tool" && item.options);
  const [draft, setDraft] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  // Follow the reply, unless the user scrolled up to read.
  useEffect(() => {
    if (pinned.current) log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [state.items]);

  function onScroll() {
    const { scrollHeight, scrollTop, clientHeight } = log.current!;
    pinned.current = scrollHeight - scrollTop - clientHeight < 40;
  }

  function send() {
    const text = draft.trim();
    if (!text || state.status !== "ready") return;
    pinned.current = true;
    prompt(text);
    setDraft("");
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
    }
  }

  return (
    <div className="chat">
      <header className="topbar">
        <strong>{repo.name}</strong>
        {repo.branch && <code className="chip">{repo.branch}</code>}
        <span className="muted status" role="status">
          {state.status === "starting" && t.starting}
          {state.status === "ready" && (state.agent ?? t.connected)}
          {state.status === "working" && (needsYou ? <b>{t.needsYou}</b> : t.working)}
        </span>
        <button type="button" onClick={onOpen}>
          {t.openRepository}
        </button>
      </header>
      {openError && (
        <div className="notice" role="alert">
          <p className="error">{openError}</p>
        </div>
      )}

      <div className="log" ref={log} onScroll={onScroll}>
        {state.items.map((item, i) =>
          item.kind === "tool" ? (
            <ToolCall key={i} item={item} onAnswer={answer} />
          ) : (
            <div key={i} className={`item ${item.kind}`}>
              {item.text}
            </div>
          ),
        )}
      </div>

      {state.status === "stopped" ? (
        <div className="notice" role="alert">
          <p className="error">{state.error}</p>
          <button type="button" onClick={start}>
            {t.retry}
          </button>
        </div>
      ) : (
        <form
          className="composer"
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
        >
          <textarea
            aria-label={t.prompt}
            placeholder={t.prompt}
            rows={3}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
          />
          {state.status === "working" ? (
            <button type="button" onClick={cancel}>
              {t.stop}
            </button>
          ) : (
            <button className="primary" disabled={state.status !== "ready" || !draft.trim()}>
              {t.send}
            </button>
          )}
        </form>
      )}
    </div>
  );
}
