import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Repo } from "../backend";
import ErrorMessage from "../components/ErrorMessage";
import ToolCall from "../components/ToolCall";
import TopBar from "../components/TopBar";
import type { Item, useAgent } from "../useAgent";

interface Props {
  repo: Repo;
  agent: ReturnType<typeof useAgent>;
  onOpen: () => void;
  openError?: unknown;
}

export default function Chat({ repo, agent, onOpen, openError }: Props) {
  const { t } = useTranslation();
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

  function content(item: Item) {
    switch (item.kind) {
      case "tool":
        return <ToolCall item={item} onAnswer={answer} />;
      case "note":
        return t(`chat.${item.note}`);
      case "error":
        return <ErrorMessage error={item.error} />;
      default:
        return item.text;
    }
  }

  return (
    <div className="screen">
      <TopBar
        actions={
          <button type="button" onClick={onOpen}>
            {t("repository.open")}
          </button>
        }
      >
        <span className="muted">{repo.name}</span>
        {repo.branch && <code className="chip">{repo.branch}</code>}
        <span className="muted status" role="status">
          {state.status === "starting" && t("agent.starting")}
          {state.status === "ready" && (state.agent ?? t("agent.connected"))}
          {state.status === "working" &&
            (needsYou ? <b>{t("agent.needsYou")}</b> : t("agent.working"))}
        </span>
      </TopBar>
      {openError !== undefined && (
        <div className="notice">
          <ErrorMessage error={openError} />
        </div>
      )}

      <div className="log" ref={log} onScroll={onScroll}>
        {state.items.map((item, i) => (
          <div key={i} className={`item ${item.kind}`}>
            {content(item)}
          </div>
        ))}
      </div>

      {state.status === "stopped" ? (
        <div className="notice">
          <ErrorMessage error={state.error} />
          <button type="button" onClick={start}>
            {t("agent.retry")}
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
            aria-label={t("chat.message")}
            placeholder={t("chat.message")}
            rows={3}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
          />
          {state.status === "working" ? (
            <button type="button" onClick={cancel}>
              {t("chat.stop")}
            </button>
          ) : (
            <button className="primary" disabled={state.status !== "ready" || !draft.trim()}>
              {t("chat.send")}
            </button>
          )}
        </form>
      )}
    </div>
  );
}
