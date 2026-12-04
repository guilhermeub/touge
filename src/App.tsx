import { useEffect, useState } from "react";
import { CommandsProvider } from "./commands";
import { openRepository, pickRepository, type Repo, reopenRepository } from "./backend";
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
  const recent = (path: string) => open(() => openRepository(path));
  /** Back to the list of repositories. The tasks of this one keep running. */
  function close() {
    setError(undefined);
    setRepo(undefined);
  }

  return (
    <CommandsProvider>
      {repo ? (
        <Workspace key={repo.path} repo={repo} onOpen={pick} onOpenRecent={recent} onClose={close} openError={error} />
      ) : (
        <Welcome onOpen={pick} onOpenRecent={recent} error={error} />
      )}
    </CommandsProvider>
  );
}
