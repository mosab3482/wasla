import type { Device, OperatingSystem } from "./types.ts";

export interface Agent {
  device: Device;
  os: OperatingSystem;
  browser: string;
}

/** Coarse on purpose: three device classes, six systems and the main browsers. */
export function parseUserAgent(userAgent: string): Agent {
  return { device: parseDevice(userAgent), os: parseSystem(userAgent), browser: parseBrowser(userAgent) };
}

function parseDevice(ua: string): Device {
  // Android tablets leave out "Mobile". iPads in desktop mode look like a Mac and count as desktop.
  if (/iPad|Tablet|PlayBook|Silk(?!.*Mobile)/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return "tablet";
  if (/Mobi|iPhone|iPod|Android/i.test(ua)) return "mobile";
  return "desktop";
}

function parseSystem(ua: string): OperatingSystem {
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Android/i.test(ua)) return "android";
  if (/Windows/i.test(ua)) return "windows";
  if (/Mac OS X|Macintosh/i.test(ua)) return "macos";
  if (/Linux|CrOS|X11/i.test(ua)) return "linux";
  return "other";
}

/** Order matters: most browsers also claim to be Chrome and Safari. */
const BROWSERS: [RegExp, string][] = [
  [/Edg(?:e|A|iOS)?\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"],
];

function parseBrowser(ua: string): string {
  return BROWSERS.find(([pattern]) => pattern.test(ua))?.[1] ?? "Other";
}

/** The visitor's first choice from an Accept-Language header, as a primary subtag. */
export function preferredLanguage(header: string | undefined): string {
  let best = { tag: "und", quality: 0 };
  for (const part of (header ?? "").split(",")) {
    const [tag = "", ...params] = part.trim().split(";");
    const q = params.map((p) => /^\s*q=([\d.]+)/.exec(p)?.[1]).find(Boolean);
    const quality = q === undefined ? 1 : Number(q);
    const primary = tag.split("-")[0]!.toLowerCase();
    if (/^[a-z]{2,3}$/.test(primary) && quality > best.quality) best = { tag: primary, quality };
  }
  return best.tag;
}
