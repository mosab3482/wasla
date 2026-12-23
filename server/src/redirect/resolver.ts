import { Link, type LinkDoc } from "../db/models.ts";
import type { LinkCache, LinkRecord } from "../cache/linkCache.ts";
import type { Trace } from "./trace.ts";

export interface Lookup {
  record: LinkRecord | null;
  servedFrom: "redis" | "mongo";
  /** Settles when the cache has been filled. The visitor does not wait for it. */
  filled: Promise<unknown>;
}

export type LoadLink = (slug: string) => Promise<LinkRecord | null>;

/** Finds a link by slug: Redis first, MongoDB when Redis has no answer. */
export class Resolver {
  readonly #cache: LinkCache;
  readonly #load: LoadLink;
  readonly #loading = new Map<string, Promise<LinkRecord | null>>();

  constructor(cache: LinkCache, load: LoadLink = loadLink) {
    this.#cache = cache;
    this.#load = load;
  }

  async lookup(slug: string, trace: Trace): Promise<Lookup> {
    trace.mark("breaker", this.#cache.breaker.isOpen ? "open" : "closed");
    const cached = await trace.measure("redis_get", () => this.#cache.get(slug), (r) => (r.status === "open" ? "skipped" : r.status));
    if (cached.status === "hit") return { record: cached.record, servedFrom: "redis", filled: Promise.resolve() };

    const record = await trace.measure("mongo_find", () => this.#loadOnce(slug), () => "ok");
    const filled =
      cached.status === "miss"
        ? trace.measure("redis_set", () => this.#cache.fill(slug, record), (ok) => (ok ? "ok" : "error"), true)
        : Promise.resolve();
    return { record, servedFrom: "mongo", filled };
  }

  /** When a popular link leaves the cache, simultaneous visitors share one database query. */
  #loadOnce(slug: string): Promise<LinkRecord | null> {
    const pending = this.#loading.get(slug);
    if (pending) return pending;
    const load = this.#load(slug).finally(() => this.#loading.delete(slug));
    this.#loading.set(slug, load);
    return load;
  }
}

async function loadLink(slug: string): Promise<LinkRecord | null> {
  const link = await Link.findOne({ slug, deletedAt: null }).lean<LinkDoc>();
  return link && toRecord(link);
}

export function toRecord(link: LinkDoc): LinkRecord {
  return {
    id: String(link._id),
    workspaceId: String(link.workspaceId),
    destination: link.destination,
    rules: link.rules,
    paused: link.paused,
    hasPassword: Boolean(link.passwordHash),
    expiresAt: link.expiresAt?.getTime() ?? null,
    maxClicks: link.maxClicks ?? null,
    openHours: link.openHours ?? null,
  };
}
