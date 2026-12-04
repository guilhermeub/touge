import { useEffect, useState } from "react";
import { pickRepository, reopenRepository, type Repo } from "./backend";
import Chat from "./screens/Chat";
import Welcome from "./screens/Welcome";
import { useAgent } from "./useAgent";

export default function App() {
  const [repo, setRepo] = useState<Repo>();
  const [error, setError] = useState<unknown>();
  const agent = useAgent();

  useEffect(() => {
    open(reopenRepository);
  }, []);

  async function open(choose: () => Promise<Repo | null>) {
    setError(undefined);
    try {
      const picked = await choose();
      if (!picked) return;
      setRepo(picked);
      agent.start();
    } catch (e) {
      setError(e);
    }
  }

  return repo ? (
    <Chat repo={repo} agent={agent} onOpen={() => open(pickRepository)} openError={error} />
  ) : (
    <Welcome onOpen={() => open(pickRepository)} error={error} />
  );
}
