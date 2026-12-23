import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ar } from "./i18n/ar.ts";
import { en, type Dictionary } from "./i18n/en.ts";
import { createFormat, type Format } from "./format.ts";

export type Lang = "ar" | "en";

interface Prefs {
  lang: Lang;
  t: Dictionary;
  f: Format;
  toggleLang(): void;
}

const Context = createContext<Prefs | null>(null);

function save(lang: Lang): void {
  try {
    localStorage.setItem("wasla.prefs", JSON.stringify({ lang }));
  } catch {
    // Private windows can refuse storage. The choice still holds for this visit.
  }
}

/** boot.js has already applied the saved language, so the document is the source of truth. */
export function PrefsProvider({ children }: { children: ReactNode }) {
  const root = document.documentElement;
  const [lang, setLang] = useState<Lang>(root.lang === "ar" ? "ar" : "en");

  useEffect(() => {
    root.lang = lang;
    root.dir = lang === "ar" ? "rtl" : "ltr";
  }, [lang, root]);

  const toggleLang = useCallback(() => {
    const next = lang === "ar" ? "en" : "ar";
    setLang(next);
    save(next);
  }, [lang]);

  const value = useMemo(
    () => ({ lang, t: lang === "ar" ? ar : en, f: createFormat(lang), toggleLang }),
    [lang, toggleLang],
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
