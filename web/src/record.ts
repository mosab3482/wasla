/** Every field the server saves for a click, with an example value. web.test.ts compares it with the database schema. */
export const CLICK_RECORD = {
  linkId: '"66f1c0…"',
  at: '"2026-12-23T09:41:07Z"',
  visitor: '"q7Jd0…"',
  device: '"mobile"',
  os: '"ios"',
  browser: '"Safari"',
  language: '"ar"',
  referrer: '"linkedin.com"',
  ruleId: '"iphone"',
  bot: "false",
} as const;

export type ClickField = keyof typeof CLICK_RECORD;
