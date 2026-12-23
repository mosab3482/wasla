import type { Span, SpanName, SpanStatus } from "../../../shared/types.ts";
import { round } from "../lib/metrics.ts";

/** Records how long each step of a redirect took. Cheap enough to run on every request. */
export class Trace {
  readonly #startedAt = performance.now();
  readonly #spans: Span[] = [];

  async measure<T>(name: SpanName, operation: () => Promise<T>, status: (result: T) => SpanStatus, background = false): Promise<T> {
    const start = performance.now();
    const result = await operation();
    this.#add(name, status(result), start, performance.now(), background);
    return result;
  }

  measureSync<T>(name: SpanName, operation: () => T): T {
    const start = performance.now();
    const result = operation();
    this.#add(name, "ok", start, performance.now(), false);
    return result;
  }

  /** A step that took no time worth measuring, such as a decision or a skipped call. */
  mark(name: SpanName, status: SpanStatus): void {
    const now = performance.now();
    this.#add(name, status, now, now, false);
  }

  get elapsed(): number {
    return performance.now() - this.#startedAt;
  }

  get spans(): Span[] {
    return this.#spans;
  }

  #add(name: SpanName, status: SpanStatus, start: number, end: number, background: boolean): void {
    this.#spans.push({ name, status, start: round(start - this.#startedAt), duration: round(end - start), background });
  }
}
