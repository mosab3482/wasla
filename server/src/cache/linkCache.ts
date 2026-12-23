import type { Rule, TimeWindow } from "../../../shared/types.ts";
import { CircuitBreaker, CircuitOpenError, TimeoutError, type BreakerOptions } from "./circuitBreaker.ts";

/** What the redirect path needs to know about a link. */
export interface LinkRecord {
  id: string;
  workspaceId: string;
  destination: string;
  rules: Rule[];
  paused: boolean;
  hasPassword: boolean;
  expiresAt: number | null;
  maxClicks: number | null;
  openHours: TimeWindow | null;
}

/** The few key-value operations the cache uses, so tests and the X-ray can replace Redis. */
export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<unknown>;
  setIfAbsent(key: string, value: string, ttlSeconds: number): Promise<unknown>;
  delete(key: string): Promise<unknown>;
}

export type CacheRead =
  | { status: "hit"; record: LinkRecord | null }
  | { status: "miss" | "timeout" | "error" | "open" };

export const BREAKER: BreakerOptions = { failures: 3, cooldownMs: 5_000, timeoutMs: 50 };

const TTL_SECONDS = 15 * 60;
const MISSING_TTL_SECONDS = 30;
const key = (slug: string) => `wasla:link:${slug}`;

/**
 * Cache-aside store for links that never throws: when Redis is unavailable,
 * reads report why and writes are skipped.
 *
 * Staleness. A writer overwrites the entry (`put`) and a reader only fills an
 * empty one (`fill`), so a slow reader cannot put an old value back over a new
 * one. If an overwrite fails, the slug is remembered and its entry is deleted
 * before the cache is trusted for it again.
 */
export class LinkCache {
  readonly breaker: CircuitBreaker;
  readonly #store: KeyValueStore;
  readonly #stale = new Set<string>();

  constructor(store: KeyValueStore, breaker = new CircuitBreaker(BREAKER)) {
    this.#store = store;
    this.breaker = breaker;
  }

  async get(slug: string): Promise<CacheRead> {
    try {
      if (this.#stale.has(slug)) {
        await this.breaker.run(() => this.#store.delete(key(slug)));
        this.#stale.delete(slug);
        return { status: "miss" };
      }
      const value = await this.breaker.run(() => this.#store.get(key(slug)));
      return value === null ? { status: "miss" } : { status: "hit", record: JSON.parse(value) as LinkRecord | null };
    } catch (error) {
      if (error instanceof CircuitOpenError) return { status: "open" };
      return { status: error instanceof TimeoutError ? "timeout" : "error" };
    }
  }

  /** Called by readers after a miss. `null` remembers for a short time that the slug does not exist. */
  async fill(slug: string, record: LinkRecord | null): Promise<boolean> {
    const ttl = record ? TTL_SECONDS : MISSING_TTL_SECONDS;
    return this.#attempt(() => this.#store.setIfAbsent(key(slug), JSON.stringify(record), ttl));
  }

  /** Called by writers after the database has changed. */
  async put(slug: string, record: LinkRecord | null): Promise<void> {
    this.#stale.add(slug);
    const ttl = record ? TTL_SECONDS : MISSING_TTL_SECONDS;
    if (await this.#attempt(() => this.#store.set(key(slug), JSON.stringify(record), ttl))) this.#stale.delete(slug);
  }

  async drop(slug: string): Promise<void> {
    await this.#attempt(() => this.#store.delete(key(slug)));
  }

  /** Run when Redis comes back, so other instances stop serving entries we failed to replace. */
  async recover(): Promise<void> {
    this.breaker.reset();
    for (const slug of [...this.#stale]) {
      if (!(await this.#attempt(() => this.#store.delete(key(slug))))) return;
      this.#stale.delete(slug);
    }
  }

  async #attempt(operation: () => Promise<unknown>): Promise<boolean> {
    try {
      await this.breaker.run(operation);
      return true;
    } catch {
      return false;
    }
  }
}
