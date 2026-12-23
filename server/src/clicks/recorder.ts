import { Types } from "mongoose";
import type { Agent } from "../../../shared/userAgent.ts";
import { Click, Link, isDuplicateKey } from "../db/models.ts";
import { log, reason } from "../lib/log.ts";

export interface ClickInput extends Agent {
  linkId: string;
  at: Date;
  visitor: string;
  language: string;
  referrer: string | null;
  ruleId: string | null;
  bot: boolean;
  /** True when the link's counter was already raised, as for links with a click limit. */
  counted: boolean;
}

type StoredClick = Omit<ClickInput, "counted"> & { _id: Types.ObjectId };

interface Batch {
  clicks: StoredClick[];
  counters: Map<string, { clicks: number; last: Date }>;
  inserted: boolean;
}

const FLUSH_EVERY_MS = 250;
const MAX_QUEUE = 20_000;

/**
 * Collects clicks and writes them in batches, so a redirect never waits for
 * analytics. If MongoDB is unavailable the batch is retried; past MAX_QUEUE new
 * clicks are dropped and counted, which keeps memory bounded.
 */
export class ClickRecorder {
  #queue: ClickInput[] = [];
  #retry: Batch | null = null;
  #writing: Promise<void> | null = null;
  readonly #timer: NodeJS.Timeout;
  dropped = 0;

  constructor(flushEveryMs = FLUSH_EVERY_MS) {
    this.#timer = setInterval(() => void this.flush(), flushEveryMs).unref();
  }

  record(click: ClickInput): void {
    if (this.#queue.length >= MAX_QUEUE) this.dropped++;
    else this.#queue.push(click);
  }

  /** Writes what is queued now. Resolves once it is stored or has been kept for a retry. */
  async flush(): Promise<void> {
    while (this.#writing) await this.#writing;
    if (this.#queue.length === 0 && !this.#retry) return;
    this.#writing = this.#write().finally(() => (this.#writing = null));
    await this.#writing;
  }

  async stop(): Promise<void> {
    clearInterval(this.#timer);
    await this.flush();
    if (this.#retry || this.#queue.length > 0) await this.flush();
  }

  async #write(): Promise<void> {
    const batch = this.#retry ?? this.#takeBatch();
    this.#retry = null;
    try {
      if (!batch.inserted) {
        await Click.insertMany(batch.clicks, { ordered: false }).catch((error) => {
          // Ids are fixed before the first attempt, so duplicates mean an earlier attempt stored them.
          if (!isDuplicateKey(error)) throw error;
        });
        batch.inserted = true;
      }
      if (batch.counters.size > 0) {
        await Link.bulkWrite(
          [...batch.counters].map(([id, { clicks, last }]) => ({
            updateOne: {
              filter: { _id: new Types.ObjectId(id) },
              update: { $inc: { clicks }, $max: { lastClickAt: last } },
              timestamps: false,
            },
          })),
          { ordered: false },
        );
      }
    } catch (error) {
      this.#retry = batch;
      log("error", "Could not store clicks, will retry", { clicks: batch.clicks.length, reason: reason(error) });
    }
  }

  #takeBatch(): Batch {
    const taken = this.#queue;
    this.#queue = [];
    const counters: Batch["counters"] = new Map();
    for (const { linkId, at, bot, counted } of taken) {
      if (bot || counted) continue;
      const entry = counters.get(linkId) ?? { clicks: 0, last: at };
      entry.clicks++;
      if (at > entry.last) entry.last = at;
      counters.set(linkId, entry);
    }
    return { clicks: taken.map(({ counted, ...click }) => ({ _id: new Types.ObjectId(), ...click })), counters, inserted: false };
  }
}
