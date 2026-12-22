export type SlugProblem = "too_short" | "too_long" | "characters" | "reserved";
export type SlugResult = { ok: true; slug: string } | { ok: false; reason: SlugProblem };

/** No 0/O or 1/l/I: short links get read aloud and typed from paper. */
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** First path segments the application uses itself. */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  "api", "app", "assets", "developers", "health", "admin", "login", "logout", "register", "signup",
  "account", "settings", "static", "public", "fonts", "docs", "help", "about", "privacy", "terms",
  "robots.txt", "sitemap.xml", "favicon.ico", "favicon.svg", "manifest.webmanifest", "well-known", "wasla",
]);

export function generateSlug(length = 7): string {
  const limit = 256 - (256 % ALPHABET.length); // Drop the uneven tail so every character is equally likely.
  let slug = "";
  while (slug.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (byte < limit && slug.length < length) slug += ALPHABET[byte % ALPHABET.length];
    }
  }
  return slug;
}

/** Latin or Arabic letters and digits, with - and _ inside. */
export function checkSlug(input: string): SlugResult {
  const slug = input.trim().normalize("NFC");
  if (slug.length < 3) return { ok: false, reason: "too_short" };
  if (slug.length > 40) return { ok: false, reason: "too_long" };
  if (!/^[A-Za-z0-9\u0621-\u063A\u0641-\u064A\u0660-\u0669][\w\u0621-\u063A\u0641-\u064A\u0660-\u0669-]*$/.test(slug)) {
    return { ok: false, reason: "characters" };
  }
  if (RESERVED_SLUGS.has(slug.toLowerCase())) return { ok: false, reason: "reserved" };
  return { ok: true, slug };
}
