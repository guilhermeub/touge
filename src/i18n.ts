import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en.json";
import ptBR from "./locales/pt-BR.json";

/** Each language is listed under its own name. */
export const languages = { en: "English", "pt-BR": "Português (Brasil)" };

type Language = keyof typeof languages;

// The type makes the build fail when a locale misses a key.
const resources: Record<Language, { translation: typeof en }> = {
  en: { translation: en },
  "pt-BR": { translation: ptBR },
};

declare module "i18next" {
  interface CustomTypeOptions {
    resources: { translation: typeof en };
  }
}

const STORAGE_KEY = "language";

function initialLanguage(): Language {
  const chosen = localStorage.getItem(STORAGE_KEY);
  if (chosen && chosen in languages) return chosen as Language;
  return navigator.language.toLowerCase().startsWith("pt") ? "pt-BR" : "en";
}

i18next.on("languageChanged", (language) => {
  document.documentElement.lang = language;
});

i18next.use(initReactI18next).init({
  resources,
  lng: initialLanguage(),
  fallbackLng: "en",
  interpolation: { escapeValue: false }, // React escapes what it renders.
});

/** Changes the language now and for the next launches. */
export function chooseLanguage(language: string) {
  localStorage.setItem(STORAGE_KEY, language);
  i18next.changeLanguage(language);
}
