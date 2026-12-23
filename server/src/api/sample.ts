import { Types } from "mongoose";
import type { Condition, Device, OperatingSystem, Rule } from "../../../shared/types.ts";
import { Click, Link, type ClickDoc, type LinkDoc } from "../db/models.ts";
import type { Services } from "../services.ts";
import type { LinkService } from "./links.ts";

const DAY = 86_400_000;
const rule = (id: string, label: string, to: string, ...when: Condition[]): Rule => ({ id, label, to, when });

/** Fictional links on reserved example domains. Every one is stored with `sample: true` and labelled in the app. */
const SAMPLES: { title: string; destination: string; tags: string[]; clicks: number; rules: Rule[] }[] = [
  {
    title: "App download", destination: "https://example.com/download", tags: ["product"], clicks: 640,
    rules: [
      rule("ios", "iPhone", "https://example.com/app-store", { kind: "os", in: ["ios"] }),
      rule("android", "Android", "https://example.com/google-play", { kind: "os", in: ["android"] }),
    ],
  },
  {
    title: "Support line", destination: "https://example.com/help/leave-a-message", tags: ["support"], clicks: 310,
    rules: [
      rule("office", "Office hours", "https://example.com/help/live-chat", {
        kind: "time", from: "09:00", to: "17:00", days: [0, 1, 2, 3, 4], timeZone: "Asia/Riyadh",
      }),
    ],
  },
  {
    title: "Landing page test", destination: "https://example.org/landing-a", tags: ["campaign"], clicks: 420,
    rules: [rule("b", "Version B", "https://example.org/landing-b", { kind: "share", percent: 50 })],
  },
  { title: "Event registration", destination: "https://example.net/events/register", tags: ["campaign", "events"], clicks: 150, rules: [] },
];

const AGENTS: [weight: number, Device, OperatingSystem, string][] = [
  [34, "mobile", "ios", "Safari"], [30, "mobile", "android", "Chrome"], [16, "desktop", "windows", "Chrome"],
  [7, "desktop", "windows", "Edge"], [8, "desktop", "macos", "Safari"], [3, "tablet", "ios", "Safari"], [2, "desktop", "linux", "Firefox"],
];
const LANGUAGES: [number, string][] = [[58, "ar"], [34, "en"], [5, "fr"], [3, "ur"]];
const REFERRERS: [number, string | null][] = [[40, null], [22, "linkedin.com"], [18, "t.co"], [12, "google.com"], [8, "instagram.com"]];
/** Relative traffic for each hour of the day, UTC. */
const HOURS = [2, 1, 1, 2, 4, 6, 8, 9, 9, 8, 8, 9, 9, 8, 9, 11, 13, 14, 12, 9, 6, 4, 3, 2];

function pick<T extends [number, ...unknown[]]>(options: T[]): T {
  let point = Math.random() * options.reduce((sum, [weight]) => sum + weight, 0);
  return options.find(([weight]) => (point -= weight) < 0) ?? options[0]!;
}

function sampleClicks(linkId: Types.ObjectId, count: number, rules: Rule[], now: number): Omit<ClickDoc, "_id">[] {
  const visitors = Array.from({ length: Math.ceil(count * 0.72) }, (_, i) => `sample-${i}`);
  const hours = HOURS.map((weight, hour) => [weight, hour] as [number, number]);
  return Array.from({ length: count }, () => {
    const [, device, os, browser] = pick(AGENTS);
    const age = Math.floor(30 * Math.random() ** 1.25); // A little more traffic in recent days.
    const at = new Date(now - age * DAY);
    at.setUTCHours(pick(hours)[1], Math.random() * 60, Math.random() * 60, 0);
    // Today is not over yet. Spread its remaining hours over the month, or yesterday would stand out.
    if (at.getTime() > now) at.setTime(at.getTime() - Math.ceil(Math.random() * 29) * DAY);
    return {
      linkId, at, device, os, browser,
      visitor: visitors[Math.floor(Math.random() * visitors.length)]!,
      language: pick(LANGUAGES)[1], referrer: pick(REFERRERS)[1],
      ruleId: sampleRule(rules, os), bot: Math.random() < 0.06,
    };
  });
}

function sampleRule(rules: Rule[], os: OperatingSystem): string | null {
  const match = rules.find(({ when: [condition] }) =>
    condition?.kind === "os" ? condition.in.includes(os) : Math.random() < 0.5);
  return match?.id ?? null;
}

export async function addSampleData(links: LinkService, workspaceId: string): Promise<void> {
  if (await Link.exists({ workspaceId, sample: true, deletedAt: null })) return;
  const now = Date.now();
  for (const [index, sample] of SAMPLES.entries()) {
    const { id } = await links.create(
      workspaceId,
      { title: sample.title, destination: sample.destination, tags: sample.tags, rules: sample.rules, expiresAt: null, maxClicks: null, openHours: null, password: null },
      { sample: true, createdAt: new Date(now - 30 * DAY - index * 60_000) },
    );
    const clicks = sampleClicks(new Types.ObjectId(id), sample.clicks, sample.rules, now);
    await Click.insertMany(clicks);
    const people = clicks.filter((click) => !click.bot);
    const last = new Date(Math.max(...people.map((click) => click.at.getTime())));
    await Link.updateOne({ _id: id }, { $set: { clicks: people.length, lastClickAt: last } }, { timestamps: false });
  }
}

export async function removeSampleData(services: Services, workspaceId: string): Promise<void> {
  const links = await Link.find({ workspaceId, sample: true }).lean<LinkDoc[]>();
  const ids = links.map((link) => link._id);
  await Link.deleteMany({ _id: { $in: ids } });
  await Click.deleteMany({ linkId: { $in: ids } });
  await Promise.all(links.map((link) => services.cache.put(link.slug, null)));
}
