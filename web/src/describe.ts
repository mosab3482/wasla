import type { Condition } from "../../shared/types.ts";
import type { Format } from "./format.ts";
import type { Dictionary } from "./i18n/en.ts";

/** A condition as words: "iPhone or iPad", "09:00 to 17:00, Sun, Mon". */
export function describeCondition(condition: Condition, t: Dictionary, f: Format): string {
  const r = t.routing;
  switch (condition.kind) {
    case "device": return condition.in.map((device) => r.devices[device]).join(r.or);
    case "os": return condition.in.map((os) => r.systems[os]).join(r.or);
    case "language": return condition.in.map((code) => f.language(code) ?? code).join(r.or);
    case "time": {
      const days = condition.days.length === 7 ? r.everyDay : [...condition.days].sort().map(f.weekday).join(r.list);
      return `${r.between(condition.from, condition.to)}${r.list}${days}`;
    }
    case "share": return r.share(f.number(condition.percent));
  }
}

/** What the visitor had, for a check that passed or failed. */
export function describeActual(condition: Condition, actual: string, t: Dictionary, f: Format): string {
  const r = t.routing;
  switch (condition.kind) {
    case "device": return r.actual(r.devices[actual as keyof typeof r.devices]);
    case "os": return r.actual(r.systems[actual as keyof typeof r.systems]);
    case "language": return r.actual(f.language(actual) ?? t.link.unknown);
    // The day only explains something when the rule asks about days.
    case "time": return r.actual(condition.days.length === 7 ? actual.slice(2) : `${f.longWeekday(Number(actual[0]))} ${actual.slice(2)}`);
    case "share": return r.bucket(actual);
  }
}
