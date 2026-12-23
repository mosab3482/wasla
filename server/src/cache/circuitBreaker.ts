export class CircuitOpenError extends Error {
  constructor() {
    super("circuit open");
  }
}
export class TimeoutError extends Error {
  constructor(ms: number) {
    super(`timed out after ${ms} ms`);
  }
}

export interface BreakerOptions {
  /** Consecutive failures before calls are refused. */
  failures: number;
  /** How long to refuse calls before trying one again. */
  cooldownMs: number;
  /** Budget for one call. */
  timeoutMs: number;
}

/**
 * Keeps a slow or missing dependency from slowing down every request.
 * Closed: calls go through. Open: calls fail immediately. After the cooldown a
 * single call is let through; its result decides whether the circuit closes.
 */
export class CircuitBreaker {
  readonly #options: BreakerOptions;
  readonly #now: () => number;
  #consecutiveFailures = 0;
  #openedAt: number | null = null;
  #probing = false;

  constructor(options: BreakerOptions, now: () => number = Date.now) {
    this.#options = options;
    this.#now = now;
  }

  get isOpen(): boolean {
    return this.#openedAt !== null;
  }

  async run<T>(operation: () => Promise<T>): Promise<T> {
    if (this.#openedAt !== null) {
      const cooledDown = this.#now() - this.#openedAt >= this.#options.cooldownMs;
      if (!cooledDown || this.#probing) throw new CircuitOpenError();
      this.#probing = true;
    }
    try {
      const result = await withTimeout(operation(), this.#options.timeoutMs);
      this.reset();
      return result;
    } catch (error) {
      this.#consecutiveFailures++;
      if (this.#openedAt !== null || this.#consecutiveFailures >= this.#options.failures) this.#openedAt = this.#now();
      throw error;
    } finally {
      this.#probing = false;
    }
  }

  reset(): void {
    this.#consecutiveFailures = 0;
    this.#openedAt = null;
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(ms)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
