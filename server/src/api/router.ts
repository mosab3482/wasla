import express, { Router, type NextFunction, type Request, type Response } from "express";
import { ZodError } from "zod";
import { keyedHash } from "../lib/crypto.ts";
import { log } from "../lib/log.ts";
import { type LimitName } from "../lib/rateLimiter.ts";
import { clientNetwork } from "../lib/visitor.ts";
import type { Services } from "../services.ts";
import { AuthService, type Auth } from "./auth.ts";
import { HANDLED, type Endpoint } from "./endpoints.ts";
import { ApiError, notFound } from "./errors.ts";
import { LinkService } from "./links.ts";
import { openApiDocument } from "./openapi.ts";
import { endpoints } from "./routes.ts";

export function apiRouter(services: Services): Router {
  const router = Router();
  const authService = new AuthService(services);
  const links = new LinkService(services);
  const document = openApiDocument(endpoints, services.config.publicUrl);

  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  router.get("/openapi.json", (_req, res) => void res.json(document));

  for (const endpoint of endpoints) {
    router[endpoint.method](endpoint.path, async (req, res) => {
      await limit(services, "api", req, res);
      if (endpoint.limit) await limit(services, endpoint.limit, req, res);

      // Read before asking who is calling: the sender decides how long a body takes, and their session may end meanwhile.
      const json = endpoint.body && (await readJson(req, res, endpoint.bodyLimit ?? "64kb"));

      let auth = await authService.identify(req);
      if (auth?.via === "session" || !auth) refuseCrossSite(req, services.config.publicUrl);
      if (endpoint.access === "session" && auth?.via === "key") {
        throw new ApiError(403, "session_required", "Sign in with a browser to do this");
      }
      if (!auth && (endpoint.access === "workspace" || endpoint.access === "session")) {
        throw new ApiError(401, "unauthorized", "Send an API key, or open the app first");
      }

      const params = endpoint.params?.parse(req.params);
      const query = endpoint.query?.parse(req.query);
      const body = endpoint.body?.parse(json);
      // After validation, so a bad request does not leave an empty workspace behind.
      if (!auth && endpoint.access === "creates") auth = await authService.createGuest(res);

      const result = await endpoint.handler({
        req, res, params, query, body, auth, workspaceId: auth?.workspaceId ?? "", services, authService, links,
      });
      if (result === HANDLED) return;
      const status = endpoint.status ?? 200;
      if (status === 204) res.status(204).end();
      else res.status(status).json(result);
    });
  }

  router.use(() => {
    throw notFound();
  });
  router.use(sendError);
  return router;
}

async function limit(services: Services, name: LimitName, req: Request, res: Response): Promise<void> {
  const subject = keyedHash(services.config.secret, "limit", clientNetwork(req));
  const { allowed, limit, remaining, resetSeconds } = await services.limiter.take(name, subject);
  res.set({ "RateLimit-Limit": String(limit), "RateLimit-Remaining": String(remaining), "RateLimit-Reset": String(resetSeconds) });
  if (allowed) return;
  res.set("Retry-After", String(resetSeconds));
  throw new ApiError(429, "rate_limited", `Too many requests. Try again in ${resetSeconds} seconds`);
}

/** Cookies travel with requests that other sites make; their Origin gives them away. */
function refuseCrossSite(req: Request, publicUrl: URL): void {
  if (req.method === "GET" || req.method === "HEAD") return;
  const origin = req.get("origin");
  if (origin === undefined) {
    if (!["same-origin", "none", undefined].includes(req.get("sec-fetch-site"))) throw crossSite();
    return;
  }
  const host = URL.canParse(origin) ? new URL(origin).host : null;
  if (host !== req.get("host") && host !== publicUrl.host) throw crossSite();
}
const crossSite = () => new ApiError(403, "cross_site", "This request came from another site");

const parsers = new Map<string, express.RequestHandler>();
function readJson(req: Request, res: Response, limit: string): Promise<unknown> {
  if (!req.is("application/json")) throw new ApiError(415, "json_required", "Send application/json");
  let parser = parsers.get(limit);
  if (!parser) parsers.set(limit, (parser = express.json({ limit })));
  return new Promise((resolve, reject) => {
    parser(req, res, (error?: unknown) => (error ? reject(error as Error) : resolve(req.body)));
  });
}

function sendError(error: unknown, req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) return next(error);
  const { status, code, message, field } = describe(error);
  if (status >= 500) log("error", "Request failed", { method: req.method, path: req.path, reason: String((error as Error)?.stack ?? error) });
  res.status(status).json({ error: { code, message, ...(field && { field }) } });
}

function describe(error: unknown): { status: number; code: string; message: string; field?: string | undefined } {
  if (error instanceof ApiError) return error;
  if (error instanceof ZodError) {
    const issue = error.issues[0]!;
    return { status: 400, code: "invalid", message: issue.message, field: issue.path.join(".") || undefined };
  }
  // Body parser errors: malformed JSON (400) and bodies over the limit (413).
  const status = (error as { status?: unknown })?.status;
  if (status === 413) return { status, code: "too_large", message: "The request body is too large" };
  if (status === 400) return { status, code: "invalid_json", message: "The request body is not valid JSON" };
  return { status: 500, code: "internal", message: "Something went wrong on our side" };
}
