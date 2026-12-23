import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ar } from "./i18n/ar.ts";
import { en, type Dictionary } from "./i18n/en.ts";
import { createFormat, type Format } from "./format.ts";

export type Lang = "ar" | "en";
export type Theme = "light" | "dark";

interface Prefs {
  lang: Lang;
  theme: Theme;
  t: Dictionary;
  f: Format;
  toggleLang(): void;
  toggleTheme(): void;
}

const Context = createContext<Prefs | null>(null);

/** Saves only what the visitor chose, so the other setting keeps following their device. */
function save(choice: { lang: Lang } | { theme: Theme }): void {
  try {
    const saved: object = JSON.parse(localStorage.getItem("wasla.prefs") ?? "{}");
    localStorage.setItem("wasla.prefs", JSON.stringify({ ...saved, ...choice }));
  } catch {
    // Private windows can refuse storage. The choice still holds for this visit.
  }
}

/** boot.js has already applied the saved language and theme, so the document is the source of truth. */
export function PrefsProvider({ children }: { children: ReactNode }) {
  const root = document.documentElement;
  const [lang, setLang] = useState<Lang>(root.lang === "ar" ? "ar" : "en");
  const [theme, setTheme] = useState<Theme>(root.dataset.theme === "dark" ? "dark" : "light");

  useEffect(() => {
    root.lang = lang;
    root.dir = lang === "ar" ? "rtl" : "ltr";
    root.dataset.theme = theme;
  }, [lang, theme, root]);

  const toggleLang = useCallback(() => {
    const next = lang === "ar" ? "en" : "ar";
    setLang(next);
    save({ lang: next });
  }, [lang]);
  const toggleTheme = useCallback(() => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    save({ theme: next });
  }, [theme]);

  const value = useMemo(
    () => ({ lang, theme, t: lang === "ar" ? ar : en, f: createFormat(lang), toggleLang, toggleTheme }),
    [lang, theme, toggleLang, toggleTheme],
  );
  return <Context value={value}>{children}</Context>;
}

export function usePrefs(): Prefs {
  const value = use(Context);
  if (!value) throw new Error("usePrefs needs a PrefsProvider");
  return value;
}

/** Sets the page title while the component is shown. */
export function useTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} | Wasla`;
  }, [title]);
}
