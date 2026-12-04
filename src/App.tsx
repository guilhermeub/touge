import { useEffect, useState } from "react";
import { CommandsProvider } from "./commands";
import { pickRepository, type Repo, reopenRepository } from "./backend";
import Welcome from "./screens/Welcome";
import Workspace from "./screens/Workspace";

export default function App() {
  const [repo, setRepo] = useState<Repo>();
  const [error, setError] = useState<unknown>();

  useEffect(() => {
    open(reopenRepository);
  }, []);

  async function open(choose: () => Promise<Repo | null>) {
    setError(undefined);
    try {
      const chosen = await choose();
      if (chosen) setRepo(chosen);
    } catch (e) {
      setError(e);
    }
  }

  const pick = () => open(pickRepository);
  return (
    <CommandsProvider>
      {repo ? (
        <Workspace key={repo.path} repo={repo} onOpen={pick} openError={error} />
      ) : (
        <Welcome onOpen={pick} error={error} />
      )}
    </CommandsProvider>
  );
}
