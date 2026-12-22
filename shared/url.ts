export type UrlProblem = "empty" | "invalid" | "too_long" | "scheme" | "credentials" | "private" | "self";
export type UrlResult = { ok: true; url: string } | { ok: false; reason: UrlProblem };

export const MAX_URL_LENGTH = 2048;

/**
 * Turns what a person typed into a destination we are willing to redirect to.
 * Accepts "example.com" and adds https. Refuses other schemes, embedded
 * credentials, private addresses, and links back to this service (loops).
 */
export function normalizeDestination(input: string, options: { ownHosts?: string[] } = {}): UrlResult {
  const text = input.trim();
  if (!text) return { ok: false, reason: "empty" };
  if (text.length > MAX_URL_LENGTH) return { ok: false, reason: "too_long" };

  // "example.com:8080" is a host and port, "javascript:alert(1)" is a scheme.
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) || /^[a-z][a-z0-9+-]*:(?!\d)/i.test(text);

  let url: URL;
  try {
    url = new URL(hasScheme ? text : `https://${text}`);
  } catch {
    return { ok: false, reason: "invalid" };
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return { ok: false, reason: "scheme" };
  if (url.username || url.password) return { ok: false, reason: "credentials" };
  if (options.ownHosts?.some((host) => host.toLowerCase() === url.host)) return { ok: false, reason: "self" };
  if (isPrivateHost(url.hostname)) return { ok: false, reason: "private" };
  if (!isPublicName(url.hostname)) return { ok: false, reason: "invalid" };
  if (url.href.length > MAX_URL_LENGTH) return { ok: false, reason: "too_long" };

  return { ok: true, url: url.href };
}

/** The URL parser has already turned forms like 0x7f.1 and 127.1 into dotted IPv4. */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (host === "localhost" || /\.(localhost|local|internal|lan|home\.arpa)$/.test(host)) return true;

  if (host.startsWith("[")) return isPrivateIPv6(host.slice(1, -1));

  const octets = parseIPv4(host);
  return octets !== null && isPrivateIPv4(octets);
}

function parseIPv4(host: string): number[] | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  return match ? match.slice(1).map(Number) : null;
}

function isPrivateIPv4(octets: number[]): boolean {
  const [a = 0, b = 0] = octets;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19))
  );
}

function isPrivateIPv6(host: string): boolean {
  if (host === "::" || host === "::1") return true;
  if (/^f[cd]/.test(host) || /^fe[89ab]/.test(host) || host.startsWith("ff")) return true;

  // IPv4-mapped (::ffff:7f00:1) and NAT64 (64:ff9b::7f00:1) addresses.
  const embedded = /^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  if (!embedded) return false;
  const high = parseInt(embedded[1]!, 16);
  const low = parseInt(embedded[2]!, 16);
  return isPrivateIPv4([high >> 8, high & 255, low >> 8, low & 255]);
}

function isPublicName(hostname: string): boolean {
  if (hostname.startsWith("[") || parseIPv4(hostname)) return true;
  const labels = hostname.replace(/\.$/, "").split(".");
  if (labels.length < 2 || hostname.length > 253) return false;
  if (!labels.every((label) => /^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/i.test(label))) return false;
  return /^(?:[a-z]{2,63}|xn--[a-z0-9-]+)$/i.test(labels.at(-1)!);
}

/** "https://www.example.com/a?b" becomes "example.com/a?b" for display. */
export function displayUrl(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
}
