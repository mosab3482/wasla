import type { Request } from "express";
import { isbot } from "isbot";
import type { Visitor } from "../../../shared/types.ts";
import { parseUserAgent, preferredLanguage, type Agent } from "../../../shared/userAgent.ts";
import { keyedHash } from "./crypto.ts";

export interface RequestVisitor extends Visitor, Agent {
  referrer: string | null;
  /** Crawlers, link previews, prefetches and HEAD requests: answered, but not counted as people. */
  automated: boolean;
}

export function describeVisitor(req: Request, secret: string, now: Date): RequestVisitor {
  const userAgent = req.get("user-agent") ?? "";
  const purpose = req.get("sec-purpose") ?? req.get("purpose") ?? "";
  return {
    // Changes every day and cannot be reversed without the secret. The IP address itself is never stored.
    id: keyedHash(secret, "visitor", now.toISOString().slice(0, 10), clientNetwork(req), userAgent),
    ...parseUserAgent(userAgent),
    language: preferredLanguage(req.get("accept-language")),
    referrer: referrerHost(req.get("referer"), req.get("host")),
    automated: req.method === "HEAD" || /prefetch|preview/i.test(purpose) || !userAgent || isbot(userAgent),
  };
}

/** One home or office usually owns a whole IPv6 /64, so limits and hashes use the network, not the address. */
export function clientNetwork(req: Request): string {
  const ip = (req.ip ?? "").replace(/^::ffff:/, "");
  if (!ip.includes(":")) return ip;
  const [head = "", tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const gap = tail === undefined ? [] : Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0");
  return [...left, ...gap, ...right].slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(":");
}

function referrerHost(referrer: string | undefined, ownHost: string | undefined): string | null {
  try {
    const { host, hostname } = new URL(referrer ?? "");
    return host === ownHost ? null : hostname.replace(/^www\./, "").slice(0, 253) || null;
  } catch {
    return null;
  }
}
