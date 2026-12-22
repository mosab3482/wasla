import { Types } from "mongoose";
import type { Breakdown, LinkStats, Range } from "../../../shared/types.ts";
import { Click } from "../db/models.ts";

const HOUR = 3_600_000;
const QUARTER = HOUR / 4; // Every time zone offset is a multiple of 15 minutes.

interface Period {
  since: Date;
  keys: string[];
  /** MongoDB date format that produces the same keys. */
  format: string;
}

/**
 * The buckets of a range, as local dates ("2026-06-03") or hours
 * ("2026-06-03T14"). The first bucket starts exactly on its local boundary.
 */
export function periodFor(range: Range, timeZone: string, now: Date): Period {
  const hourly = range === "24h";
  const count = { "24h": 24, "7d": 7, "30d": 30 }[range];
  const local = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", ...(hourly && { hour: "2-digit", hourCycle: "h23" }),
  });
  const keyAt = (time: number) => {
    const part = Object.fromEntries(local.formatToParts(time).map(({ type, value }) => [type, value]));
    return `${part.year}-${part.month}-${part.day}${hourly ? `T${part.hour}` : ""}`;
  };

  const keys: string[] = [];
  const step = hourly ? QUARTER : HOUR;
  let time = Math.floor(now.getTime() / QUARTER) * QUARTER;
  let since = time;
  for (; ; time -= step) {
    const key = keyAt(time);
    if (keys[0] !== key) {
      if (keys.length === count) break;
      keys.unshift(key);
    }
    since = time;
  }
  // Hour steps can stop up to 45 minutes after local midnight in zones such as +05:45.
  while (keyAt(since - QUARTER) === keys[0]) since -= QUARTER;
  return { since: new Date(since), keys, format: hourly ? "%Y-%m-%dT%H" : "%Y-%m-%d" };
}

export async function linkStats(linkId: string, range: Range, timeZone: string, now = new Date()): Promise<LinkStats> {
  const { since, keys, format } = periodFor(range, timeZone, now);
  const previousSince = new Date(2 * since.getTime() - now.getTime());
  const id = new Types.ObjectId(linkId);

  const people = { $match: { bot: false } };
  const by = (field: string, limit = 8) => [
    people,
    { $group: { _id: `$${field}`, clicks: { $sum: 1 } } },
    { $sort: { clicks: -1 as const, _id: 1 as const } },
    { $limit: limit },
  ];
  const date = { date: "$at", timezone: timeZone };

  const [[facets], previousClicks] = await Promise.all([
    Click.aggregate<Record<string, { _id: unknown; clicks: number }[]>>([
      { $match: { linkId: id, at: { $gte: since, $lte: now } } },
      {
        $facet: {
          series: [people, { $group: { _id: { $dateToString: { ...date, format } }, clicks: { $sum: 1 } } }],
          week: [
            people,
            { $group: { _id: { day: { $dayOfWeek: date }, hour: { $hour: date } }, clicks: { $sum: 1 } } },
          ],
          visitors: [people, { $group: { _id: "$visitor" } }, { $group: { _id: null, clicks: { $sum: 1 } } }],
          bots: [{ $match: { bot: true } }, { $group: { _id: null, clicks: { $sum: 1 } } }],
          devices: by("device"),
          systems: by("os"),
          browsers: by("browser"),
          languages: by("language"),
          referrers: by("referrer"),
          rules: by("ruleId", 11),
        },
      },
    ]),
    Click.countDocuments({ linkId: id, bot: false, at: { $gte: previousSince, $lt: since } }),
  ]);

  const rows = (name: string) => facets?.[name] ?? [];
  const breakdown = (name: string): Breakdown[] => rows(name).map(({ _id, clicks }) => ({ key: _id === null ? "" : String(_id), clicks }));
  const byKey = new Map(rows("series").map(({ _id, clicks }) => [_id, clicks]));
  const series = keys.map((at) => ({ at, clicks: byKey.get(at) ?? 0 }));

  const week = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  for (const { _id, clicks } of rows("week")) {
    const { day, hour } = _id as { day: number; hour: number };
    week[day - 1]![hour] = clicks;
  }

  return {
    range, timeZone, series, week, previousClicks,
    clicks: series.reduce((sum, bucket) => sum + bucket.clicks, 0),
    visitors: rows("visitors")[0]?.clicks ?? 0,
    bots: rows("bots")[0]?.clicks ?? 0,
    devices: breakdown("devices"),
    systems: breakdown("systems"),
    browsers: breakdown("browsers"),
    languages: breakdown("languages"),
    referrers: breakdown("referrers"),
    rules: breakdown("rules"),
  };
}
