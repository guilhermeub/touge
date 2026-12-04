import { useTranslation } from "react-i18next";
import type { AppError } from "../backend";

/** Translates the error's code. Its detail comes from git or the agent and stays as is. */
export default function ErrorMessage({ error }: { error: unknown }) {
  const { t } = useTranslation();
  // Tauri itself rejects with a plain string.
  const { code, detail } =
    typeof error === "object" && error && "code" in error
      ? (error as AppError)
      : { code: "unexpected" as const, detail: String(error) };

  return (
    <div className="error" role="alert">
      <p>{t(`errors.${code}`)}</p>
      {detail && <p>{detail}</p>}
    </div>
  );
}
