import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { missingTools, type Program } from "../backend";

/** Says which program Touge needs and did not find, what for and where it comes from. */
export default function MissingTools() {
  const { t } = useTranslation();
  const [missing, setMissing] = useState<Program[]>([]);

  useEffect(() => {
    const check = () => missingTools().then(setMissing, () => {});
    check();
    // The user installs it elsewhere and comes back.
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, []);

  if (missing.length === 0) return null;
  return (
    <div className="notice missing" role="alert">
      <div>
        {missing.map((tool) => (
          <p key={tool}>
            {t(`tools.${tool}`)} <code className="chip">{t(`tools.${tool}From`)}</code>
          </p>
        ))}
        <p className="muted">{t("tools.after")}</p>
      </div>
    </div>
  );
}
