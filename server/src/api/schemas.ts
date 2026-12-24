import { z } from "zod";
import { isTimeZone, MAX_CONDITIONS, MAX_RULES } from "../../../shared/routing.ts";
import { DEVICES, LINK_STATES, RANGES, SCENARIOS, SYSTEMS } from "../../../shared/types.ts";

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");
const timeZone = z.string().max(64).refine(isTimeZone, "Unknown time zone");
export const objectId = z.string().regex(/^[0-9a-f]{24}$/);

const timeWindow = {
  from: clock, to: clock, timeZone,
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7).describe("0 is Sunday"),
};

export const conditionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("device"), in: z.array(z.enum(DEVICES)).min(1).max(DEVICES.length) }),
  z.strictObject({ kind: z.literal("os"), in: z.array(z.enum(SYSTEMS)).min(1).max(SYSTEMS.length) }),
  z.strictObject({ kind: z.literal("language"), in: z.array(z.string().regex(/^[a-z]{2,3}$/)).min(1).max(20) }),
  z.strictObject({ kind: z.literal("time"), ...timeWindow }),
  z.strictObject({ kind: z.literal("share"), percent: z.number().int().min(1).max(99) }),
]);

export const ruleSchema = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
  label: z.string().trim().max(60).default(""),
  when: z.array(conditionSchema).min(1).max(MAX_CONDITIONS),
  to: z.string().max(4096),
});

const destination = z.string().max(4096).describe("Where the link leads. https:// is added when missing.");
const title = z.string().trim().max(120);
const tags = z.array(z.string().trim().min(1).max(30)).max(10);
const rules = z
  .array(ruleSchema)
  .max(MAX_RULES)
  .refine((list) => new Set(list.map((rule) => rule.id)).size === list.length, "Rule ids must be unique")
  .describe("Checked in order. The first rule whose conditions all pass decides the destination.");
const expiresAt = z.iso.datetime({ offset: true }).nullable();
const maxClicks = z.number().int().min(1).max(1_000_000).nullable();
const openHours = z
  .strictObject(timeWindow)
  .nullable()
  .describe("The link works only at these times. Outside them visitors see when it opens. Null means always.");
const password = z.string().min(4).max(200).nullable();

export const createLinkSchema = z.strictObject({
  destination,
  slug: z.string().max(100).optional().describe("Custom alias, 3 to 40 Latin or Arabic letters and digits. Cannot be changed later."),
  title: title.default(""),
  tags: tags.default([]),
  rules: rules.default([]),
  expiresAt: expiresAt.default(null),
  maxClicks: maxClicks.default(null),
  openHours: openHours.default(null),
  password: password.default(null),
});
export type CreateLink = z.infer<typeof createLinkSchema>;

export const updateLinkSchema = z
  .strictObject({ destination, title, tags, rules, expiresAt, maxClicks, openHours, password, paused: z.boolean() })
  .partial()
  .describe("Send only what changes. `password: null` removes the password.");
export type UpdateLink = z.infer<typeof updateLinkSchema>;

export const listLinksSchema = z.object({
  search: z.string().trim().max(200).default(""),
  tag: z.string().max(30).optional(),
  state: z.enum(LINK_STATES).optional(),
  sort: z.enum(["newest", "clicks", "recent"]).default("newest"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListLinks = z.infer<typeof listLinksSchema>;

export const importSchema = z.strictObject({
  rows: z
    .array(z.object({
      destination: z.string().max(4096),
      slug: z.string().max(100).optional(),
      title: z.string().max(120).optional(),
      tags: z.array(z.string().max(30)).max(10).optional(),
    }))
    .min(1)
    .max(200),
});

export const statsSchema = z.object({ range: z.enum(RANGES).default("7d"), timeZone: timeZone.default("UTC") });
export const traceSchema = z.strictObject({ scenario: z.enum(SCENARIOS).default("warm") });
export const keySchema = z.strictObject({ name: z.string().trim().min(1).max(60) });

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const newPassword = z.string().min(10).max(200);
export const registerSchema = z.strictObject({ email, password: newPassword });
export const signInSchema = z.strictObject({ email, password: z.string().min(1).max(200) });

export const forgotPasswordSchema = z.strictObject({
  email, language: z.enum(["ar", "en"]).default("en").describe("The language of the email"),
});
export const resetPasswordSchema = z.strictObject({ token: z.string().min(1).max(100), password: newPassword });

/* Response shapes, for the API documentation. */

export const linkResponse = z.object({
  id: objectId, slug: z.string(), shortUrl: z.url(), destination: z.url(), title: z.string(), tags: z.array(z.string()),
  rules: z.array(ruleSchema), state: z.enum(LINK_STATES), paused: z.boolean(), hasPassword: z.boolean(),
  expiresAt: z.iso.datetime().nullable(), maxClicks: z.number().nullable(), openHours, clicks: z.number(),
  lastClickAt: z.iso.datetime().nullable(), sample: z.boolean(), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
});
export const linkPageResponse = z.object({
  items: z.array(linkResponse), total: z.number(), page: z.number(), pageSize: z.number(), tags: z.array(z.string()),
});
export const errorResponse = z.object({
  error: z.object({ code: z.string(), message: z.string(), field: z.string().optional() }),
});
