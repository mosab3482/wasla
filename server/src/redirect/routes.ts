import express, { Router, type Request, type Response } from "express";
import { isOpen, resolveRoute } from "../../../shared/routing.ts";
import { checkSlug } from "../../../shared/slug.ts";
import type { LinkRecord } from "../cache/linkCache.ts";
import { Link } from "../db/models.ts";
import { keyedHash, verifyPassword } from "../lib/crypto.ts";
import { log, reason } from "../lib/log.ts";
import { clientNetwork, describeVisitor, type RequestVisitor } from "../lib/visitor.ts";
import type { Services } from "../services.ts";
import { closedPage, noticePage, passwordPage, previewPage, type Language, type Notice } from "./pages.ts";
import { Trace } from "./trace.ts";

/** Everything at the root of the site that is not the app: /:slug, /:slug+ and /:slug/unlock. */
export function redirectRoutes(services: Services): Router {
  const { config, resolver, limiter } = services;
  const router = Router();

  router.get("/:slug", async (req, res) => {
    const preview = req.params.slug.endsWith("+");
    const checked = checkSlug(preview ? req.params.slug.slice(0, -1) : req.params.slug);
    if (!checked.ok) return notice(req, res, "not_found");

    const trace = new Trace();
    const { record, servedFrom, filled } = await resolver.lookup(checked.slug, trace);
    void filled;
    const refusal = refuse(record, new Date(), languageOf(req));
    if (refusal) return page(res, refusal.status, refusal.html);

    if (preview) return page(res, 200, previewPage(checked.slug, record!, languageOf(req)));
    if (record!.hasPassword) return page(res, 200, passwordPage(checked.slug, languageOf(req), false));

    await send(req, res, checked.slug, record!, trace);
    if (res.statusCode === 302) services.metrics.record(trace.elapsed, servedFrom === "redis");
  });

  router.post("/:slug/unlock", express.urlencoded({ extended: false, limit: "2kb" }), async (req, res) => {
    const checked = checkSlug(req.params.slug);
    if (!checked.ok) return notice(req, res, "not_found");
    const { slug } = checked;

    const subject = keyedHash(config.secret, "unlock", clientNetwork(req), slug);
    if (!(await limiter.take("unlock", subject)).allowed) return notice(req, res, "too_many");

    const trace = new Trace();
    const { record } = await resolver.lookup(slug, trace);
    const refusal = refuse(record, new Date(), languageOf(req));
    if (refusal) return page(res, refusal.status, refusal.html);

    const link = await Link.findOne({ slug, deletedAt: null }, { passwordHash: 1 }).lean();
    // The cache can be behind. The database has the last word on whether there is still a link to open.
    if (!link) return notice(req, res, "not_found");
    const password: unknown = (req.body as Record<string, unknown> | undefined)?.password;
    const correct = await verifyPassword(typeof password === "string" ? password : "", link.passwordHash);
    if (link.passwordHash && !correct) return page(res, 401, passwordPage(slug, languageOf(req), true));

    await send(req, res, slug, record!, trace, 303);
  });

  /** Counts the visit and redirects. */
  async function send(req: Request, res: Response, slug: string, record: LinkRecord, trace: Trace, status = 302): Promise<void> {
    const now = new Date();
    const visitor = describeVisitor(req, config.secret, now);
    const limited = record.maxClicks !== null;

    if (limited) {
      // A link preview in a chat app must neither use up the visit nor learn the destination.
      if (visitor.automated) return notice(req, res, "limited");
      if (!(await takeVisit(record.id, now))) return notice(req, res, "used_up");
    }

    const { to, ruleId } = trace.measureSync("rules", () => resolveRoute(record, visitor, now));
    res.set("Cache-Control", "no-store").redirect(status, to);
    if (req.method === "HEAD") return;
    count(slug, record, visitor, { to, ruleId, at: now, counted: limited });
  }

  function count(
    slug: string, record: LinkRecord, visitor: RequestVisitor,
    hit: { to: string; ruleId: string | null; at: Date; counted: boolean },
  ): void {
    const { device, os, browser, language, referrer, automated: bot } = visitor;
    const { at, ruleId, counted, to } = hit;
    services.recorder.record({ linkId: record.id, at, visitor: visitor.id, device, os, browser, language, referrer, ruleId, bot, counted });
    if (bot) return;
    services.hub.publish(record.workspaceId, {
      linkId: record.id, slug, at: at.toISOString(), device, os, browser, language, referrer, ruleId, to,
    });
  }

  return router;
}

/** The page to show when the link does not lead anywhere at this moment. */
function refuse(record: LinkRecord | null, now: Date, language: Language): { status: number; html: string } | null {
  if (!record) return noticePage("not_found", language);
  if (record.paused) return noticePage("paused", language);
  if (record.expiresAt !== null && record.expiresAt <= now.getTime()) return noticePage("expired", language);
  if (record.openHours && !isOpen(record.openHours, now)) return closedPage(record.openHours, now, language);
  return null;
}

/** One atomic update decides who gets the last visit, whatever the number of servers. */
async function takeVisit(id: string, now: Date): Promise<boolean> {
  const { modifiedCount } = await Link.updateOne(
    { _id: id, deletedAt: null, $expr: { $lt: ["$clicks", "$maxClicks"] } },
    { $inc: { clicks: 1 }, $set: { lastClickAt: now } },
    { timestamps: false },
  );
  return modifiedCount === 1;
}

export function languageOf(req: Request): Language {
  return req.acceptsLanguages("en", "ar") === "ar" ? "ar" : "en";
}

function notice(req: Request, res: Response, name: Notice): void {
  const { status, html } = noticePage(name, languageOf(req));
  page(res, status, html);
}

function page(res: Response, status: number, html: string): void {
  // The password form redirects to another site, which `form-action 'self'` would block.
  const policy = String(res.getHeader("Content-Security-Policy") ?? "").replace("form-action 'self'", "form-action 'self' http: https:");
  if (policy) res.set("Content-Security-Policy", policy);
  res.status(status).set("Cache-Control", "no-store").vary("Accept-Language").type("html").send(html);
}

export function redirectFailure(req: Request, res: Response, error: unknown): void {
  log("error", "Redirect failed", { path: req.path, reason: reason(error) });
  if (!res.headersSent) notice(req, res, "unavailable");
}
