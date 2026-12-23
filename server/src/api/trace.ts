import { resolveRoute } from "../../../shared/routing.ts";
import type { Scenario, TraceResult, TraceRun, Visitor } from "../../../shared/types.ts";
import { LinkCache, type KeyValueStore } from "../cache/linkCache.ts";
import { round } from "../lib/metrics.ts";
import { Resolver } from "../redirect/resolver.ts";
import { Trace } from "../redirect/trace.ts";
import type { Services } from "../services.ts";
import { notFound } from "./errors.ts";

const never = () => new Promise<never>(() => {});
/** A Redis that accepts commands and never answers, the slowest way for it to fail. */
const HANGING_STORE: KeyValueStore = { get: never, set: never, setIfAbsent: never, delete: never };

/**
 * Runs the real redirect code for a link and reports every step. Only the fault
 * is simulated, and only for this call: "redis_down" uses a cache of its own
 * whose store hangs, so nobody else is affected. No click is counted.
 */
export async function traceRedirect(services: Services, slug: string, scenario: Scenario, visitor: Visitor): Promise<TraceResult> {
  const { cache } = services;
  const broken = scenario === "redis_down";
  const resolver = broken ? new Resolver(new LinkCache(HANGING_STORE)) : services.resolver;

  if (scenario === "cold") await cache.drop(slug);
  if (scenario === "warm") await run(resolver, slug, visitor);

  // Cold: the miss, then the hit it paid for. Redis down: three slow calls open the circuit, then two fast ones.
  const count = { warm: 1, cold: 2, redis_down: 5 }[scenario];
  const runs: TraceRun[] = [];
  for (let i = 0; i < count; i++) runs.push(await run(resolver, slug, visitor));
  return { scenario, slug, runs };
}

async function run(resolver: Resolver, slug: string, visitor: Visitor): Promise<TraceRun> {
  const trace = new Trace();
  const { record, servedFrom, filled } = await resolver.lookup(slug, trace);
  if (!record) throw notFound();
  const { to } = trace.measureSync("rules", () => resolveRoute(record, visitor, new Date()));
  trace.mark("respond", "ok");
  const total = round(trace.elapsed);
  await filled;
  return { spans: trace.spans, total, servedFrom, to };
}
