import { useState } from "react";
import { pickRepository, type Repo } from "./backend";
import Chat from "./screens/Chat";
import Welcome from "./screens/Welcome";
import { useAgent } from "./useAgent";

export default function App() {
  const [repo, setRepo] = useState<Repo>();
  const [error, setError] = useState<unknown>();
  const agent = useAgent();

  async function open() {
    setError(undefined);
    try {
      const picked = await pickRepository();
      if (!picked) return;
      setRepo(picked);
      agent.start();
    } catch (e) {
      setError(e);
    }
  }

  return repo ? (
    <Chat repo={repo} agent={agent} onOpen={open} openError={error} />
  ) : (
    <Welcome onOpen={open} error={error} />
  );
}
