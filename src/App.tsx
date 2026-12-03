import { useState } from "react";
import type { Repo } from "./backend";
import Chat from "./screens/Chat";
import Welcome from "./screens/Welcome";
import { useAgent } from "./useAgent";

export default function App() {
  const [repo, setRepo] = useState<Repo>();
  const agent = useAgent();

  function open(repo: Repo) {
    setRepo(repo);
    agent.start();
  }

  return repo ? <Chat repo={repo} agent={agent} /> : <Welcome onOpen={open} />;
}
