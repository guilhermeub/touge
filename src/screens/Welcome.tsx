import { t } from "../i18n";

export default function Welcome({ onOpen, error }: { onOpen: () => void; error?: string }) {
  return (
    <main className="welcome">
      <h1>touge</h1>
      <p className="muted">{t.tagline}</p>
      <button type="button" className="primary" onClick={onOpen}>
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
