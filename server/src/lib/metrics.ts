import type { StatusDto } from "../../../shared/types.ts";

const WINDOW = 1_000;

/** Latency and cache results of the most recent redirects, kept in memory. */
export class RedirectMetrics {
  readonly #samples: { ms: number; hit: boolean }[] = [];
  #next = 0;

  record(ms: number, hit: boolean): void {
    this.#samples[this.#next] = { ms, hit };
    this.#next = (this.#next + 1) % WINDOW;
  }

  summary(): StatusDto["redirects"] {
    const times = this.#samples.map((sample) => sample.ms).sort((a, b) => a - b);
    const percentile = (p: number) =>
      times.length === 0 ? null : round(times[Math.min(times.length - 1, Math.ceil(times.length * p) - 1)]!);
    return {
      sample: times.length,
      cacheHitRate: times.length === 0 ? null : this.#samples.filter((sample) => sample.hit).length / times.length,
      p50: percentile(0.5),
      p95: percentile(0.95),
      p99: percentile(0.99),
    };
  }
}

export const round = (ms: number): number => Math.round(ms * 100) / 100;
