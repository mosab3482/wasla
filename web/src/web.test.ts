import assert from "node:assert/strict";
import { test } from "node:test";
import jsqr from "jsqr";
import { ar } from "./i18n/ar.ts";
import { en } from "./i18n/en.ts";
import { CLICK_RECORD } from "./record.ts";
import { Click } from "../../server/src/db/models.ts";
import { qrPath } from "./qr.ts";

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
