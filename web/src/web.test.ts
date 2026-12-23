import assert from "node:assert/strict";
import { test } from "node:test";
import jsqr from "jsqr";
import { resolveRoute } from "../../shared/routing.ts";
import { EXAMPLE } from "./example.ts";
import { ar } from "./i18n/ar.ts";
import { en } from "./i18n/en.ts";
import { CLICK_RECORD } from "./record.ts";
import { Click } from "../../server/src/db/models.ts";
import { qrPath } from "./qr.ts";
import { clockChoices, deviceRules, momentAt, PRESETS } from "./visitors.ts";

/** Draws the path the way the page does and reads it back with an independent decoder. */
function scan(text: string): string | undefined {
  const { path, size } = qrPath(text);
  const scale = 4;
  const side = size * scale;
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255);
  for (const [, x, y] of path.matchAll(/M(\d+) (\d+)/g)) {
    for (let dy = 0; dy < scale; dy++) {
      for (let dx = 0; dx < scale; dx++) {
        const at = ((Number(y) * scale + dy) * side + Number(x) * scale + dx) * 4;
        pixels.fill(0, at, at + 3);
      }
    }
  }
  const decode = (jsqr as unknown as { default?: typeof jsqr }).default ?? jsqr;
  return decode(pixels, side, side)?.data;
}

test("a scanner reads back the exact short link", () => {
  for (const url of ["http://localhost:5000/YUN6Vws", "https://wasla.example/summer-offer", encodeURI("https://wasla.example/عرض-الصيف")]) {
    assert.equal(scan(url), url);
  }
});

test("both languages have the same texts, and none is empty", () => {
  const keys = (value: unknown, path = ""): string[] => {
    if (typeof value === "function") return [path];
    if (typeof value === "string") {
      assert.notEqual(value.trim(), "", `${path} is empty`);
      return [path];
    }
    return Object.entries(value as object).flatMap(([key, child]) => keys(child, `${path}.${key}`));
  };
  assert.deepEqual(keys(ar).sort(), keys(en).sort());
});

test("the home page lists exactly the fields that are saved for a click", () => {
  const saved = Object.keys(Click.schema.paths).filter((field) => field !== "_id");
  assert.deepEqual(Object.keys(CLICK_RECORD).sort(), saved.sort());
});

test("every visitor in the home page example has a line on the sign, and every control changes something", () => {
  const go = (preset: "iphone" | "android" | "windows", language: string, clock: string) => {
    const [device, os] = PRESETS[preset];
    return resolveRoute(EXAMPLE, { id: "v", device, os, language }, momentAt(3, clock)).ruleId;
  };
  for (const preset of ["iphone", "android", "windows"] as const) {
    for (const language of ["ar", "en", "fr"]) {
      for (const clock of clockChoices(EXAMPLE.rules)) assert.notEqual(go(preset, language, clock), null, `${preset} ${language} ${clock}`);
      assert.equal(go(preset, language, "23:00"), "closed");
    }
  }
  assert.deepEqual([go("iphone", "ar", "12:00"), go("android", "ar", "12:00"), go("windows", "ar", "12:00"), go("windows", "en", "12:00")], ["iphone", "android", "arabic", "computer"]);
});

test("the hours on offer include the minute a rule starts or stops", () => {
  const rule = { id: "r", label: "", to: "https://example.com/", when: [{ kind: "time" as const, from: "09:30", to: "17:00", days: [1], timeZone: "UTC" }] };
  const choices = clockChoices([rule]);
  assert.equal(choices.length, 25);
  assert.deepEqual(choices.slice(9, 12), ["09:00", "09:30", "10:00"]);
});

test("a weekday and a clock time become a moment in this week", () => {
  const today = new Date(2026, 11, 31, 8, 15); // A Thursday, so Saturday falls in the next year.
  const saturday = momentAt(6, "22:30", today);
  assert.deepEqual([saturday.getFullYear(), saturday.getDate(), saturday.getDay(), saturday.getHours(), saturday.getMinutes()], [2027, 2, 6, 22, 30]);
});

test("the device fields send each phone to its own link and everyone else to the main one", () => {
  const go = (rules: ReturnType<typeof deviceRules>) => Object.values(PRESETS).map(([device, os]) =>
    resolveRoute({ destination: "main", rules }, { id: "v", device, os, language: "ar" }, new Date()).to);
  assert.deepEqual(go(deviceRules({ ios: "apple", android: "google" })), ["apple", "google", "apple", "main", "main", "main"]);
  assert.deepEqual(go(deviceRules({ ios: "", android: "google" })), ["main", "google", "main", "main", "main", "main"]);
  assert.deepEqual(deviceRules({ ios: "", android: "" }), []);
});
