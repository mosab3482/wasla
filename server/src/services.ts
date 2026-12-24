import mongoose from "mongoose";
import { LinkCache } from "./cache/linkCache.ts";
import { createRedis, redisStore, type RedisClient } from "./cache/redis.ts";
import { ClickRecorder } from "./clicks/recorder.ts";
import type { Config } from "./config.ts";
import { ensureIndexes } from "./db/models.ts";
import { createMailer, type Mailer } from "./lib/mail.ts";
import { RedirectMetrics } from "./lib/metrics.ts";
import { RateLimiter } from "./lib/rateLimiter.ts";
import { LiveHub } from "./live/hub.ts";
import { Resolver } from "./redirect/resolver.ts";

export interface Services {
  config: Config;
  redis: RedisClient;
  cache: LinkCache;
  resolver: Resolver;
  recorder: ClickRecorder;
  hub: LiveHub;
  limiter: RateLimiter;
  metrics: RedirectMetrics;
  mail: Mailer | null;
  close(): Promise<void>;
}

/** Connects to MongoDB, which is required, and starts connecting to Redis, which is not waited for. */
export async function startServices(config: Config): Promise<Services> {
  await mongoose.connect(config.mongoUrl, { autoIndex: false, serverSelectionTimeoutMS: 10_000 });
  await ensureIndexes();

  const redis = createRedis(config.redisUrl);
  const subscriber = createRedis(config.redisUrl);
  const cache = new LinkCache(redisStore(redis));
  const hub = new LiveHub(redis);
  redis.on("ready", () => void cache.recover());
  redis.connect().catch(() => {});
  subscriber.connect().then(() => hub.connect(subscriber)).catch(() => {});

  const recorder = new ClickRecorder();
  return {
    config, redis, cache, hub, recorder,
    resolver: new Resolver(cache),
    limiter: new RateLimiter(redis),
    metrics: new RedirectMetrics(),
    mail: createMailer(config),
    async close() {
      await recorder.stop();
      for (const client of [subscriber, redis]) client.destroy();
      await mongoose.disconnect();
    },
  };
}
