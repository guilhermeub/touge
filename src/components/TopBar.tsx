import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { chooseLanguage, languages } from "../i18n";
import Agents from "./Agents";

interface Props {
  /** Shown next to the logo. */
  children?: ReactNode;
  /** Shown after the language switcher. */
  actions?: ReactNode;
}

export default function TopBar({ children, actions }: Props) {
  const { t, i18n } = useTranslation();

  return (
    <header className="topbar">
      <svg className="logo" aria-hidden="true" width="26" height="26" viewBox="0 0 26 26">
        <path d="M4 22h12a4 4 0 0 0 0-8h-6a4 4 0 0 1 0-8h12" />
      </svg>
      <span className="wordmark">touge</span>
      {children}
      <div className="actions">
        <div className="language">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
            <circle cx="8" cy="8" r="6.2" />
            <path d="M1.8 8h12.4M8 1.8c2 2 2 10.4 0 12.4M8 1.8c-2 2-2 10.4 0 12.4" />
          </svg>
          <select
            aria-label={t("language")}
            value={i18n.language}
            onChange={(event) => chooseLanguage(event.target.value)}
          >
            {Object.entries(languages).map(([code, name]) => (
              <option key={code} value={code} lang={code}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <Agents />
        {actions}
      </div>
    </header>
  );
}
