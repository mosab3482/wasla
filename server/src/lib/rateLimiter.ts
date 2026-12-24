import { CircuitBreaker } from "../cache/circuitBreaker.ts";
import type { RedisClient } from "../cache/redis.ts";

export interface Limit {
  max: number;
  windowSeconds: number;
}

export const LIMITS = {
  api: { max: 300, windowSeconds: 60 },
  create: { max: 30, windowSeconds: 60 },
  import: { max: 5, windowSeconds: 60 },
  signIn: { max: 10, windowSeconds: 600 },
  reset: { max: 10, windowSeconds: 600 },
  /** Per mailbox, whoever asks. As long as a link lives, so an earlier message still works when a later one is held back. */
  resetEmail: { max: 3, windowSeconds: 3600 },
  unlock: { max: 10, windowSeconds: 600 },
  trace: { max: 30, windowSeconds: 60 },
  sample: { max: 5, windowSeconds: 600 },
} satisfies Record<string, Limit>;
export type LimitName = keyof typeof LIMITS;

export interface LimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetSeconds: number;
}

/** Counts and sets the expiry in one step, so a crash between the two cannot leave a counter that never resets. */
const SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return { count, redis.call('TTL', KEYS[1]) }`;

/**
 * Fixed-window limiter shared through Redis. Every request is also counted in
 * this process and the higher count applies, so the limit still holds when
 * Redis fails halfway through a window.
 */
export class RateLimiter {
  readonly #redis: RedisClient;
  readonly #breaker = new CircuitBreaker({ failures: 3, cooldownMs: 5_000, timeoutMs: 250 });
  readonly #local = new Map<string, { count: number; resetAt: number }>();

  constructor(redis: RedisClient) {
    this.#redis = redis;
  }

  async take(name: LimitName, subject: string): Promise<LimitResult> {
    const { max, windowSeconds } = LIMITS[name];
    const key = `wasla:limit:${name}:${subject}`;
    let { count, resetSeconds } = this.#countLocally(key, windowSeconds);
    try {
      const reply = await this.#breaker.run(() => this.#redis.eval(SCRIPT, { keys: [key], arguments: [String(windowSeconds)] }));
      const [shared, sharedReset] = reply as [number, number];
      if (shared >= count) [count, resetSeconds] = [shared, sharedReset];
    } catch {
      // The local count stands.
    }
    return { allowed: count <= max, limit: max, remaining: Math.max(0, max - count), resetSeconds: Math.max(1, resetSeconds) };
  }

  #countLocally(key: string, windowSeconds: number): { count: number; resetSeconds: number } {
    const now = Date.now();
    if (this.#local.size > 10_000) {
      for (const [k, entry] of this.#local) if (entry.resetAt <= now) this.#local.delete(k);
      // Still full of live entries: start over rather than grow without limit.
      if (this.#local.size > 10_000) this.#local.clear();
    }
    let entry = this.#local.get(key);
    if (!entry || entry.resetAt <= now) this.#local.set(key, (entry = { count: 0, resetAt: now + windowSeconds * 1000 }));
    entry.count++;
    return { count: entry.count, resetSeconds: Math.ceil((entry.resetAt - now) / 1000) };
  }
}
