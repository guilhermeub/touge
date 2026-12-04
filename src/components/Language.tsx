import { Globe } from "lucide-react";
import { useTranslation } from "react-i18next";
import { chooseLanguage, languages } from "../i18n";

/** Picks the language of the interface. */
export default function Language() {
  const { t, i18n } = useTranslation();

  return (
    <div className="language">
      <Globe aria-hidden="true" size={13} />
      <select aria-label={t("language")} value={i18n.language} onChange={(event) => chooseLanguage(event.target.value)}>
        {Object.entries(languages).map(([code, name]) => (
          <option key={code} value={code} lang={code}>
            {name}
          </option>
        ))}
      </select>
    </div>
  );
}
