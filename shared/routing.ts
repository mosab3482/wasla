import type { CheckResult, Condition, RouteDecision, Rule, RuleStep, TimeWindow, Visitor } from "./types.ts";

export const MAX_RULES = 10;
export const MAX_CONDITIONS = 4;

/**
 * Picks the destination for a visitor. Pure, so the server and the simulator in
 * the browser run exactly the same code. The first matching rule wins.
 */
export function resolveRoute(
  link: { destination: string; rules: Rule[] },
  visitor: Visitor,
  now: Date,
): RouteDecision {
  const steps: RuleStep[] = [];
  for (const rule of link.rules) {
    const checks = rule.when.map((condition) => check(condition, rule.id, visitor, now));
    const matched = checks.length > 0 && checks.every((result) => result.passed);
    steps.push({ ruleId: rule.id, matched, checks });
    if (matched) return { to: rule.to, ruleId: rule.id, steps };
  }
  return { to: link.destination, ruleId: null, steps };
}

/**
 * Whether changing only the time, or only the person, could change where this visitor goes.
 * When a rule higher up has already decided, `decidedBy` names it.
 */
export function influence(
  kind: Condition["kind"],
  link: { rules: Rule[] },
  visitor: Visitor,
  now: Date,
): { matters: boolean; decidedBy: string | null } {
  for (const rule of link.rules) {
    const others = rule.when.filter((condition) => condition.kind !== kind);
    if (rule.when.length === 0 || !others.every((condition) => check(condition, rule.id, visitor, now).passed)) continue;
    return others.length < rule.when.length ? { matters: true, decidedBy: null } : { matters: false, decidedBy: rule.id };
  }
  return { matters: false, decidedBy: null };
}

function check(condition: Condition, ruleId: string, visitor: Visitor, now: Date): CheckResult {
  switch (condition.kind) {
    case "device":
      return { condition, passed: condition.in.includes(visitor.device), actual: visitor.device };
    case "os":
      return { condition, passed: condition.in.includes(visitor.os), actual: visitor.os };
    case "language":
      return { condition, passed: condition.in.includes(visitor.language), actual: visitor.language };
    case "time": {
      const local = localTime(now, condition.timeZone);
      return { condition, passed: inWindow(condition, local), actual: `${local.day} ${local.clock}` };
    }
    case "share": {
      const bucket = bucketOf(visitor.id, ruleId);
      return { condition, passed: bucket < condition.percent, actual: String(bucket) };
    }
  }
}

interface LocalTime {
  day: number;
  /** "HH:MM", which sorts correctly as text. */
  clock: string;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const formatters = new Map<string, Intl.DateTimeFormat>();

export function localTime(now: Date, timeZone: string): LocalTime {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    });
    formatters.set(timeZone, formatter);
  }
  const parts = Object.fromEntries(formatter.formatToParts(now).map((part) => [part.type, part.value]));
  return { day: WEEKDAYS.indexOf(parts.weekday!), clock: `${parts.hour}:${parts.minute}` };
}

function inWindow(window: TimeWindow, local: LocalTime): boolean {
  const { from, to, days } = window;
  const today = days.includes(local.day);
  if (from === to) return today;
  if (from < to) return today && local.clock >= from && local.clock < to;
  // Crosses midnight: the early hours belong to the day the window opened.
  const yesterday = days.includes((local.day + 6) % 7);
  return (today && local.clock >= from) || (yesterday && local.clock < to);
}

/** A link without opening hours is always open. */
export function isOpen(hours: TimeWindow | null | undefined, now: Date): boolean {
  return !hours || inWindow(hours, localTime(now, hours.timeZone));
}

/** When a closed link opens again, on the owner's calendar and clock. */
export function nextOpening(hours: TimeWindow, now: Date): { inDays: number; day: number; clock: string } {
  const local = localTime(now, hours.timeZone);
  const clock = hours.from === hours.to ? "00:00" : hours.from;
  let inDays = local.clock < clock ? 0 : 1;
  while (inDays < 7 && !hours.days.includes((local.day + inDays) % 7)) inDays++;
  return { inDays, day: (local.day + inDays) % 7, clock };
}

/** Maps a visitor to 0-99, independently for each rule (FNV-1a with a final mix). */
export function bucketOf(visitorId: string, ruleId: string): number {
  let hash = 0x811c9dc5;
  for (const char of `${visitorId}:${ruleId}`) {
    hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193);
  }
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return ((hash ^ (hash >>> 16)) >>> 0) % 100;
}

export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
