import type { Device, OperatingSystem, Rule } from "../../shared/types.ts";

export const PRESETS = {
  iphone: ["mobile", "ios"], android: ["mobile", "android"], ipad: ["tablet", "ios"],
  windows: ["desktop", "windows"], mac: ["desktop", "macos"], linux: ["desktop", "linux"],
} satisfies Record<string, [Device, OperatingSystem]>;
export type Preset = keyof typeof PRESETS;

/** The rules behind the two device fields of the create form. An empty field makes no rule. */
export function deviceRules(links: { ios: string; android: string }): Rule[] {
  return (["ios", "android"] as const)
    .filter((os) => links[os])
    .map((os) => ({ id: os, label: "", when: [{ kind: "os", in: [os] }], to: links[os] }));
}

/** Every full hour, plus the exact minutes at which one of the rules starts or stops. */
export function clockChoices(rules: Rule[]): string[] {
  const hours = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, "0")}:00`);
  const edges = rules.flatMap((rule) => rule.when.flatMap((condition) => (condition.kind === "time" ? [condition.from, condition.to] : [])));
  return [...new Set([...hours, ...edges])].sort();
}

/** The given weekday (0 is Sunday) and clock time in this week, in the browser's time zone. */
export function momentAt(day: number, clock: string, today = new Date()): Date {
  const [hours = 0, minutes = 0] = clock.split(":").map(Number);
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() - today.getDay() + day, hours, minutes);
}
