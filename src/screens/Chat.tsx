import type { Repo } from "../backend";
import { t } from "../i18n";
import type { useAgent } from "../useAgent";

interface Props {
  repo: Repo;
  agent: ReturnType<typeof useAgent>;
}

export default function Chat({ repo, agent: { state, start } }: Props) {
  return (
    <div className="chat">
      <header className="topbar">
        <strong>{repo.name}</strong>
        {repo.branch && <code className="chip">{repo.branch}</code>}
        <span className="muted status" role="status">
          {state.status === "starting" && t.starting}
          {state.status === "ready" && (state.agent ?? t.connected)}
        </span>
      </header>
      {state.status === "stopped" && (
        <div className="notice" role="alert">
          <p className="error">{state.error}</p>
          <button type="button" onClick={start}>
            {t.retry}
          </button>
        </div>
      )}
    </div>
  );
}
