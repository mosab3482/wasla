import { randomUUID } from "node:crypto";
import type { LiveClick } from "../../../shared/types.ts";
import type { RedisClient } from "../cache/redis.ts";

const CHANNEL = "wasla:clicks";
type Listener = (click: LiveClick) => void;

/**
 * Delivers clicks to open dashboards. Listeners on this instance are called
 * directly, so live updates keep working without Redis; Redis pub/sub carries
 * them to other instances.
 */
export class LiveHub {
  readonly #listeners = new Map<string, Set<Listener>>();
  readonly #instance = randomUUID();
  readonly #redis: RedisClient;

  constructor(redis: RedisClient) {
    this.#redis = redis;
  }

  /** `subscriber` must be its own connection: a subscribed client cannot run other commands. */
  async connect(subscriber: RedisClient): Promise<void> {
    await subscriber.subscribe(CHANNEL, (message) => {
      const { from, workspaceId, click } = JSON.parse(message) as { from: string; workspaceId: string; click: LiveClick };
      if (from !== this.#instance) this.#deliver(workspaceId, click);
    });
  }

  publish(workspaceId: string, click: LiveClick): void {
    this.#deliver(workspaceId, click);
    if (!this.#redis.isReady) return;
    this.#redis.publish(CHANNEL, JSON.stringify({ from: this.#instance, workspaceId, click })).catch(() => {});
  }

  subscribe(workspaceId: string, listener: Listener): () => void {
    const listeners = this.#listeners.get(workspaceId) ?? new Set();
    listeners.add(listener);
    this.#listeners.set(workspaceId, listeners);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.#listeners.delete(workspaceId);
    };
  }

  listenerCount(workspaceId: string): number {
    return this.#listeners.get(workspaceId)?.size ?? 0;
  }

  #deliver(workspaceId: string, click: LiveClick): void {
    for (const listener of this.#listeners.get(workspaceId) ?? []) listener(click);
  }
}
