import type { Lang } from "./prefs.tsx";

/** Latin digits in both languages, because they sit next to URLs, and the Gregorian calendar. */
export function createFormat(lang: Lang) {
  const locale = lang === "ar" ? "ar-u-nu-latn-ca-gregory" : "en-GB";
  const number = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
  const change = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0, signDisplay: "exceptZero" });
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const time = new Intl.DateTimeFormat(locale, { timeStyle: "medium" });
  const day = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  const longWeekday = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" });
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const languages = new Intl.DisplayNames(locale, { type: "language" });

  return {
    number: (value: number) => number.format(value),
    percent: (value: number) => percent.format(value),
    change: (value: number) => change.format(value),
    /** Milliseconds: two decimals below ten, one decimal above. */
    ms: (value: number) => value.toFixed(value < 10 ? 2 : 1),
    date: (value: string) => date.format(new Date(value)),
    dateTime: (value: string) => dateTime.format(new Date(value)),
    time: (value: string) => time.format(new Date(value)),
    /** A bucket key from the statistics: "2026-06-03" or "2026-06-03T14". */
    bucket: (key: string) => (key.length > 10 ? `${key.slice(11)}:00` : day.format(new Date(`${key}T00:00:00Z`))),
    /** 0 is Sunday. 4 January 1970 was one. */
    weekday: (index: number) => weekday.format(new Date(Date.UTC(1970, 0, 4 + index))),
    longWeekday: (index: number) => longWeekday.format(new Date(Date.UTC(1970, 0, 4 + index))),
    ago: (value: string) => {
      const seconds = (new Date(value).getTime() - Date.now()) / 1000;
      const steps: [Intl.RelativeTimeFormatUnit, number][] = [["day", 86_400], ["hour", 3_600], ["minute", 60]];
      const [unit, size] = steps.find(([, length]) => Math.abs(seconds) >= length) ?? ["second", 1];
      return relative.format(Math.round(seconds / size), unit);
    },
    language: (code: string) => {
      try {
        return code && code !== "und" ? (languages.of(code) ?? code) : null;
      } catch {
        return code;
      }
    },
  };
}

export type Format = ReturnType<typeof createFormat>;
