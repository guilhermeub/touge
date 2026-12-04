import { Search } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { printShortcut, useOpenPalette } from "../commands";

interface Props {
  /** The open repository's name. */
  repo?: string;
  /** Shown at the end of the bar. */
  children?: ReactNode;
}

/**
 * The window's own title bar. The window is dragged by it, so each part that is
 * not a control is marked as a drag region. See ADR 0008.
 */
export default function TitleBar({ repo, children }: Props) {
  const { t } = useTranslation();
  const openPalette = useOpenPalette();

  return (
    <header className="titlebar" data-tauri-drag-region>
      <svg className="logo" aria-hidden="true" width="18" height="18" viewBox="0 0 26 26" data-tauri-drag-region>
        <path d="M4 22h12a4 4 0 0 0 0-8h-6a4 4 0 0 1 0-8h12" />
      </svg>
      <span className="wordmark" data-tauri-drag-region>
        touge
      </span>
      <div className="titlebar-center" data-tauri-drag-region>
        {repo && (
          <button type="button" className="search" onClick={openPalette}>
            <Search aria-hidden="true" size={13} />
            <span className="search-repo">{repo}</span>
            <span className="search-text">{t("titlebar.search")}</span>
            <kbd>{printShortcut("mod+k")}</kbd>
          </button>
        )}
      </div>
      {children}
    </header>
  );
}
