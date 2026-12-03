import { useState } from "react";
import { errorText, pickRepository, type Repo } from "../backend";
import { t } from "../i18n";

export default function Welcome({ onOpen }: { onOpen: (repo: Repo) => void }) {
  const [error, setError] = useState<string>();
  const [picking, setPicking] = useState(false);

  async function pick() {
    setPicking(true);
    setError(undefined);
    try {
      const repo = await pickRepository();
      if (repo) onOpen(repo);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPicking(false);
    }
  }

  return (
    <main className="welcome">
      <h1>touge</h1>
      <p className="muted">{t.tagline}</p>
      <button type="button" className="primary" onClick={pick} disabled={picking}>
        {t.openRepository}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </main>
  );
}
