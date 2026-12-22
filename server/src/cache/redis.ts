import { createClient } from "redis";
import { log } from "../lib/log.ts";
import type { KeyValueStore } from "./linkCache.ts";

export type RedisClient = ReturnType<typeof createRedis>;

/**
 * A client that reconnects forever and fails fast while disconnected. Without
 * the error listener, a dropped connection would end the process.
 */
export function createRedis(url: string) {
  const client = createClient({
    url,
    disableOfflineQueue: true,
    socket: { connectTimeout: 2_000, reconnectStrategy: (retries) => Math.min(100 * 2 ** retries, 3_000) },
  });
  let reported = false;
  client.on("error", (error: Error) => {
    if (!reported) log("warn", "Redis is unavailable, serving from MongoDB", { reason: error.message || error.name });
    reported = true;
  });
  client.on("ready", () => {
    log("info", "Redis is ready");
    reported = false;
  });
  return client;
}

export function redisStore(client: RedisClient): KeyValueStore {
  return {
    get: (key) => client.get(key),
    set: (key, value, ttl) => client.set(key, value, { expiration: { type: "EX", value: ttl } }),
    setIfAbsent: (key, value, ttl) =>
      client.set(key, value, { condition: "NX", expiration: { type: "EX", value: ttl } }),
    delete: (key) => client.del(key),
  };
}
