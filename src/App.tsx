import { useState } from "react";
import type { Repo } from "./backend";
import Welcome from "./screens/Welcome";

export default function App() {
  const [repo, setRepo] = useState<Repo>();

  if (!repo) return <Welcome onOpen={setRepo} />;

  return (
    <header className="topbar">
      <strong>{repo.name}</strong>
      {repo.branch && <code className="chip">{repo.branch}</code>}
    </header>
  );
}
