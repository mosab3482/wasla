import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { parseCsv, toCsv } from "./csv.ts";
import { bucketOf, influence, isOpen, nextOpening, resolveRoute } from "./routing.ts";
import { checkSlug, generateSlug } from "./slug.ts";
import type { Condition, Rule, Visitor } from "./types.ts";
import { normalizeDestination } from "./url.ts";
import { parseUserAgent, preferredLanguage } from "./userAgent.ts";

describe("normalizeDestination", () => {
  const accepted: [string, string][] = [
    ["https://example.com/a?b=1#c", "https://example.com/a?b=1#c"],
    ["  http://example.com  ", "http://example.com/"],
    ["example.com", "https://example.com/"],
    ["example.com:8080/x", "https://example.com:8080/x"],
    ["https://مثال.إختبار/صفحة", "https://xn--mgbh0fb.xn--kgbechtv/%D8%B5%D9%81%D8%AD%D8%A9"],
    ["https://8.8.8.8/", "https://8.8.8.8/"],
  ];
  for (const [input, url] of accepted) {
    test(`accepts ${input.trim()}`, () => assert.deepEqual(normalizeDestination(input), { ok: true, url }));
  }

  const refused: [string, string][] = [
    ["", "empty"],
    ["https://???", "invalid"],
    ["not a url", "invalid"],
    ["intranet", "invalid"],
    ["https://example..com", "invalid"],
    ["ftp://example.com", "scheme"],
    ["javascript:alert(1)", "scheme"],
    ["data:text/html,<script>", "scheme"],
    ["https://user:pass@example.com", "credentials"],
    ["http://localhost:3000", "private"],
    ["localhost:3000", "private"],
    ["http://127.1/", "private"],
    ["http://0x7f000001/", "private"],
    ["http://169.254.169.254/latest", "private"],
    ["http://192.168.1.1", "private"],
    ["http://[::1]/", "private"],
    ["http://[::ffff:127.0.0.1]/", "private"],
    ["http://[fd00::1]/", "private"],
    ["https://go.example.com/abc", "self"],
    [`https://example.com/${"a".repeat(2050)}`, "too_long"],
  ];
  for (const [input, reason] of refused) {
    test(`refuses ${input.slice(0, 40) || "an empty string"} (${reason})`, () => {
      assert.deepEqual(normalizeDestination(input, { ownHosts: ["go.example.com"] }), { ok: false, reason });
    });
  }
});

describe("slugs", () => {
  test("generated slugs are 7 characters, unambiguous and do not repeat", () => {
    const slugs = Array.from({ length: 5000 }, () => generateSlug());
    assert.equal(new Set(slugs).size, slugs.length);
    for (const slug of slugs) assert.match(slug, /^[2-9A-HJ-NP-Za-kmnopq-z]{7}$/);
  });

  test("accepts Latin and Arabic aliases", () => {
    assert.deepEqual(checkSlug("spring-sale_24"), { ok: true, slug: "spring-sale_24" });
    assert.deepEqual(checkSlug("عرض-الصيف"), { ok: true, slug: "عرض-الصيف" });
  });

  test("refuses short, long, malformed and reserved aliases", () => {
    const reasons = ["ab", "a".repeat(41), "a b c", "-abc", "abc+", "a/b/c", "عـــرض", "API", "developers"].map((slug) => {
      const result = checkSlug(slug);
      return result.ok ? "ok" : result.reason;
    });
    assert.deepEqual(reasons, [
      "too_short", "too_long", "characters", "characters", "characters", "characters", "characters", "reserved", "reserved",
    ]);
  });
});

describe("parseUserAgent", () => {
  const agents: [string, string, string, string][] = [
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", "mobile", "ios", "Safari"],
    ["Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36", "mobile", "android", "Chrome"],
    ["Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Safari/537.36", "tablet", "android", "Samsung Internet"],
    ["Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0 Mobile/15E148 Safari/604.1", "tablet", "ios", "Chrome"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0", "desktop", "windows", "Edge"],
    ["Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0", "desktop", "linux", "Firefox"],
    ["", "desktop", "other", "Other"],
  ];
  for (const [ua, device, os, browser] of agents) {
    test(`${browser} on ${os}`, () => assert.deepEqual(parseUserAgent(ua), { device, os, browser }));
  }

  test("reads the preferred language by quality, not by position", () => {
    assert.equal(preferredLanguage("ar-SA,ar;q=0.9,en;q=0.8"), "ar");
    assert.equal(preferredLanguage("en;q=0.5, fr-CA;q=0.9"), "fr");
    assert.equal(preferredLanguage("*"), "und");
    assert.equal(preferredLanguage(undefined), "und");
  });
});

describe("resolveRoute", () => {
  const visitor: Visitor = { id: "v1", device: "mobile", os: "ios", language: "ar" };
  const rule = (id: string, when: Condition[]): Rule => ({ id, label: id, when, to: `https://example.com/${id}` });
  const link = (...rules: Rule[]) => ({ destination: "https://example.com/default", rules });
  const noon = new Date("2026-06-03T12:00:00Z"); // A Wednesday.

  test("falls back to the default destination", () => {
    assert.deepEqual(resolveRoute(link(), visitor, noon), { to: "https://example.com/default", ruleId: null, steps: [] });
  });

  test("the first matching rule wins and later rules are not evaluated", () => {
    const decision = resolveRoute(
      link(
        rule("desktop", [{ kind: "device", in: ["desktop"] }]),
        rule("ios", [{ kind: "os", in: ["ios"] }]),
        rule("arabic", [{ kind: "language", in: ["ar"] }]),
      ),
      visitor, noon,
    );
    assert.equal(decision.ruleId, "ios");
    assert.deepEqual(decision.steps.map((step) => [step.ruleId, step.matched]), [["desktop", false], ["ios", true]]);
  });

  test("every condition has to pass, and a rule without conditions never matches", () => {
    const both = rule("both", [{ kind: "os", in: ["ios"] }, { kind: "language", in: ["en"] }]);
    const decision = resolveRoute(link(both, rule("empty", [])), visitor, noon);
    assert.equal(decision.ruleId, null);
    assert.deepEqual(decision.steps[0]!.checks.map((c) => [c.passed, c.actual]), [[true, "ios"], [false, "ar"]]);
  });

  test("time windows use the rule's time zone", () => {
    const office = rule("office", [{ kind: "time", from: "09:00", to: "17:00", days: [3], timeZone: "Asia/Riyadh" }]);
    const at = (iso: string) => resolveRoute(link(office), visitor, new Date(iso)).ruleId;
    assert.equal(at("2026-06-03T05:59:00Z"), null); // 08:59 in Riyadh
    assert.equal(at("2026-06-03T06:00:00Z"), "office"); // 09:00
    assert.equal(at("2026-06-03T14:00:00Z"), null); // 17:00
    assert.equal(at("2026-06-04T07:00:00Z"), null); // Thursday
  });

  test("a window that crosses midnight belongs to the day it opened", () => {
    const night = rule("night", [{ kind: "time", from: "22:00", to: "02:00", days: [3], timeZone: "UTC" }]);
    const at = (iso: string) => resolveRoute(link(night), visitor, new Date(iso)).ruleId;
    assert.equal(at("2026-06-03T23:00:00Z"), "night");
    assert.equal(at("2026-06-04T01:59:00Z"), "night"); // Thursday, opened on Wednesday
    assert.equal(at("2026-06-04T02:00:00Z"), null);
    assert.equal(at("2026-06-03T01:00:00Z"), null); // Wednesday, opened on Tuesday
  });

  test("a share is sticky per visitor and close to its percentage", () => {
    const half = link(rule("a", [{ kind: "share", percent: 30 }]));
    const pick = (id: string) => resolveRoute(half, { ...visitor, id }, noon).ruleId;
    assert.equal(pick("someone"), pick("someone"));
    const hits = Array.from({ length: 20_000 }, (_, i) => pick(`visitor-${i}`)).filter(Boolean).length;
    assert.ok(Math.abs(hits / 20_000 - 0.3) < 0.015, `got ${hits / 20_000}`);
  });

  test("shares of different rules are independent", () => {
    const ids = Array.from({ length: 20_000 }, (_, i) => `visitor-${i}`);
    const both = ids.filter((id) => bucketOf(id, "a") < 50 && bucketOf(id, "b") < 50).length;
    assert.ok(Math.abs(both / ids.length - 0.25) < 0.015, `got ${both / ids.length}`);
  });

  describe("influence", () => {
    const night: Condition = { kind: "time", from: "22:00", to: "07:00", days: [0, 1, 2, 3, 4, 5, 6], timeZone: "UTC" };
    const example = link(
      rule("ios", [{ kind: "os", in: ["ios"] }]),
      rule("arabic", [{ kind: "language", in: ["ar"] }, { kind: "device", in: ["desktop"] }]),
      rule("late", [night]),
      rule("half", [{ kind: "share", percent: 50 }]),
    );
    const windows: Visitor = { id: "v1", device: "desktop", os: "windows", language: "ar" };
    const android: Visitor = { id: "v1", device: "mobile", os: "android", language: "ar" };

    test("an earlier rule that matches decides before the time or the share is asked", () => {
      assert.deepEqual(influence("time", example, windows, noon), { matters: false, decidedBy: "arabic" });
      assert.deepEqual(influence("share", example, windows, noon), { matters: false, decidedBy: "arabic" });
    });

    test("both matter to a visitor who gets that far, whether or not the rule matches now", () => {
      const lateEvening = new Date("2026-06-03T23:00:00Z");
      assert.deepEqual(influence("time", example, android, noon), { matters: true, decidedBy: null });
      assert.deepEqual(influence("time", example, android, lateEvening), { matters: true, decidedBy: null });
      assert.deepEqual(influence("share", example, android, noon), { matters: true, decidedBy: null });
      assert.deepEqual(influence("share", example, android, lateEvening), { matters: false, decidedBy: "late" });
    });

    test("a rule whose other conditions fail is out of reach", () => {
      const tablets = link(rule("tablets", [{ kind: "device", in: ["tablet"] }, night]), rule("empty", []));
      assert.deepEqual(influence("time", tablets, android, noon), { matters: false, decidedBy: null });
    });
  });
});

describe("csv", () => {
  test("parses quotes, commas, line breaks, CRLF and a BOM", () => {
    assert.deepEqual(parseCsv('\uFEFFurl,title\r\nhttps://a.com,"One, ""two""\nthree"\n\n'), [
      ["url", "title"],
      ["https://a.com", 'One, "two"\nthree'],
    ]);
  });

  test("escapes fields and defuses spreadsheet formulas", () => {
    assert.equal(toCsv([["a,b", 'say "hi"', 3, null, "=HYPERLINK(1)"]]), `"a,b","say ""hi""",3,,'=HYPERLINK(1)\r\n`);
  });

  test("what it writes, it can read", () => {
    const rows = [["عنوان", "x\ny"], ["1", 'q"q']];
    assert.deepEqual(parseCsv(toCsv(rows)), rows);
  });
});

describe("opening hours", () => {
  const riyadh = { from: "09:00", to: "17:00", days: [0, 1, 2, 3, 4], timeZone: "Asia/Riyadh" };
  const at = (iso: string) => new Date(iso);

  test("a link is open inside its hours, in the owner's time zone", () => {
    assert.equal(isOpen(null, at("2026-06-03T00:00:00Z")), true);
    assert.equal(isOpen(riyadh, at("2026-06-03T05:59:00Z")), false); // Wednesday 08:59
    assert.equal(isOpen(riyadh, at("2026-06-03T06:00:00Z")), true);
    assert.equal(isOpen(riyadh, at("2026-06-03T14:00:00Z")), false); // 17:00
    assert.equal(isOpen(riyadh, at("2026-06-05T09:00:00Z")), false); // Friday
  });

  test("the next opening is today, tomorrow, or the next day on the list", () => {
    assert.deepEqual(nextOpening(riyadh, at("2026-06-03T03:00:00Z")), { inDays: 0, day: 3, clock: "09:00" });
    assert.deepEqual(nextOpening(riyadh, at("2026-06-03T15:00:00Z")), { inDays: 1, day: 4, clock: "09:00" });
    assert.deepEqual(nextOpening(riyadh, at("2026-06-04T15:00:00Z")), { inDays: 3, day: 0, clock: "09:00" });
    // 22:30 in UTC is already Thursday in Riyadh.
    assert.deepEqual(nextOpening(riyadh, at("2026-06-03T22:30:00Z")), { inDays: 0, day: 4, clock: "09:00" });
    assert.deepEqual(nextOpening({ ...riyadh, days: [3] }, at("2026-06-03T15:00:00Z")), { inDays: 7, day: 3, clock: "09:00" });
  });

  test("equal times mean the whole day, and a night can run past midnight", () => {
    const friday = { from: "09:00", to: "09:00", days: [5], timeZone: "UTC" };
    assert.equal(isOpen(friday, at("2026-06-05T03:00:00Z")), true);
    assert.deepEqual(nextOpening(friday, at("2026-06-04T23:00:00Z")), { inDays: 1, day: 5, clock: "00:00" });
    const night = { from: "22:00", to: "02:00", days: [3], timeZone: "UTC" };
    assert.equal(isOpen(night, at("2026-06-04T01:59:00Z")), true);
    assert.deepEqual(nextOpening(night, at("2026-06-04T02:00:00Z")), { inDays: 6, day: 3, clock: "22:00" });
  });
});
