import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Types } from "mongoose";
import { linkStats, periodFor } from "../src/api/stats.ts";
import { Click } from "../src/db/models.ts";
import { startTestServer, type TestServer } from "./helpers.ts";

let server: TestServer;
before(async () => void (server = await startTestServer(4)));
after(() => server.stop());

test("ranges start on local boundaries, including odd offsets and clock changes", () => {
  const kathmandu = periodFor("7d", "Asia/Kathmandu", new Date("2026-06-10T12:00:00Z"));
  assert.equal(kathmandu.since.toISOString(), "2026-06-03T18:15:00.000Z"); // Midnight at +05:45
  assert.deepEqual([kathmandu.keys[0], kathmandu.keys.at(-1), kathmandu.keys.length], ["2026-06-04", "2026-06-10", 7]);

  const berlin = periodFor("7d", "Europe/Berlin", new Date("2026-03-31T12:00:00Z")); // Clocks changed on 29 March.
  assert.equal(berlin.since.toISOString(), "2026-03-24T23:00:00.000Z");

  const hours = periodFor("24h", "Asia/Riyadh", new Date("2026-06-10T12:34:00Z"));
  assert.deepEqual([hours.since.toISOString(), hours.keys.at(-1), hours.keys.length], ["2026-06-09T13:00:00.000Z", "2026-06-10T15", 24]);
});

test("counts people, visitors, bots, breakdowns and the previous period", async () => {
  const linkId = new Types.ObjectId();
  const click = (at: string, extra: object = {}) => ({
    linkId, at: new Date(at), visitor: "a", device: "mobile", os: "ios", browser: "Safari", language: "ar", referrer: null, ruleId: null, bot: false, ...extra,
  });
  await Click.insertMany([
    click("2026-06-10T10:00:00Z"),
    click("2026-06-10T10:30:00Z", { visitor: "b", device: "desktop", referrer: "t.co", ruleId: "r1" }),
    click("2026-06-09T22:30:00Z"), // 01:30 on the 10th in Riyadh
    click("2026-06-10T10:00:00Z", { bot: true, visitor: "c" }),
    click("2026-06-01T10:00:00Z"), // Previous week
    click("2026-06-10T10:00:00Z", { linkId: new Types.ObjectId() }), // Another link
  ]);
  const stats = await linkStats(String(linkId), "7d", "Asia/Riyadh", new Date("2026-06-10T12:00:00Z"));
  assert.deepEqual([stats.clicks, stats.visitors, stats.bots, stats.previousClicks], [3, 2, 1, 1]);
  assert.deepEqual(stats.series.at(-1), { at: "2026-06-10", clicks: 3 });
  assert.deepEqual(stats.devices, [{ key: "mobile", clicks: 2 }, { key: "desktop", clicks: 1 }]);
  assert.deepEqual(stats.referrers, [{ key: "", clicks: 2 }, { key: "t.co", clicks: 1 }]);
  assert.deepEqual(stats.rules, [{ key: "", clicks: 2 }, { key: "r1", clicks: 1 }]);
  assert.deepEqual([stats.week[3]![13], stats.week[3]![1]], [2, 1]); // Wednesday, Riyadh time
});
