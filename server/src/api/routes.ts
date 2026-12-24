import mongoose from "mongoose";
import { z } from "zod";
import { toCsv } from "../../../shared/csv.ts";
import type { ApiKeyDto, StatusDto } from "../../../shared/types.ts";
import { ApiKey } from "../db/models.ts";
import { hashToken, newToken } from "../lib/crypto.ts";
import { describeVisitor } from "../lib/visitor.ts";
import { KEY_PREFIX } from "./auth.ts";
import { endpoint, HANDLED, type Endpoint } from "./endpoints.ts";
import { ApiError, notFound } from "./errors.ts";
import { addSampleData, removeSampleData } from "./sample.ts";
import {
  createLinkSchema, forgotPasswordSchema, importSchema, keySchema, linkPageResponse, linkResponse, listLinksSchema, objectId,
  registerSchema, resetPasswordSchema, signInSchema, statsSchema, traceSchema, updateLinkSchema,
} from "./schemas.ts";
import { linkStats } from "./stats.ts";
import { traceRedirect } from "./trace.ts";
import { SHOWCASE_SLUG } from "./showcase.ts";

const byId = z.object({ id: objectId });
const MAX_KEYS = 10;
const MAX_STREAMS = 6;

const links: Endpoint[] = [
  endpoint({
    method: "get", path: "/links", tag: "Links", summary: "List and search links", access: "workspace",
    query: listLinksSchema, response: linkPageResponse,
    handler: ({ links, workspaceId, query }) => links.list(workspaceId, query),
  }),
  endpoint({
    method: "post", path: "/links", tag: "Links", summary: "Create a short link", access: "creates", limit: "create",
    body: createLinkSchema, status: 201, response: linkResponse,
    handler: ({ links, workspaceId, body }) => links.create(workspaceId, body),
  }),
  endpoint({
    method: "get", path: "/links/export.csv", tag: "Links", summary: "Download all links as CSV", access: "workspace",
    responseType: "text/csv",
    handler: async ({ links, workspaceId, res }) => {
      const rows: (string | number | null)[][] = [["short_url", "destination", "title", "tags", "clicks", "state", "created_at"]];
      for (let page = 1; ; page++) {
        const { items, total } = await links.list(workspaceId, { search: "", sort: "newest", page, pageSize: 100 });
        for (const link of items) {
          rows.push([link.shortUrl, link.destination, link.title, link.tags.join(" "), link.clicks, link.state, link.createdAt]);
        }
        if (page * 100 >= total) break;
      }
      res.attachment("wasla-links.csv").type("text/csv; charset=utf-8").send(`\uFEFF${toCsv(rows)}`);
      return HANDLED;
    },
  }),
  endpoint({
    method: "post", path: "/links/import", tag: "Links", summary: "Create up to 200 links at once", access: "creates",
    limit: "import", body: importSchema, bodyLimit: "1mb",
    handler: ({ links, workspaceId, body }) => links.import(workspaceId, body.rows),
  }),
  endpoint({
    method: "get", path: "/links/:id", tag: "Links", summary: "Get one link", access: "workspace",
    params: byId, response: linkResponse,
    handler: ({ links, workspaceId, params }) => links.get(workspaceId, params.id),
  }),
  endpoint({
    method: "patch", path: "/links/:id", tag: "Links", summary: "Change a link, including its routing rules", access: "workspace",
    params: byId, body: updateLinkSchema, response: linkResponse,
    handler: ({ links, workspaceId, params, body }) => links.update(workspaceId, params.id, body),
  }),
  endpoint({
    method: "delete", path: "/links/:id", tag: "Links", summary: "Delete a link. It can be restored for 7 days", access: "workspace",
    params: byId, status: 204,
    handler: ({ links, workspaceId, params }) => links.remove(workspaceId, params.id),
  }),
  endpoint({
    method: "post", path: "/links/:id/restore", tag: "Links", summary: "Restore a deleted link", access: "workspace",
    params: byId, response: linkResponse,
    handler: ({ links, workspaceId, params }) => links.restore(workspaceId, params.id),
  }),
];

const insight: Endpoint[] = [
  endpoint({
    method: "get", path: "/links/:id/stats", tag: "Insight", summary: "Click statistics for a link", access: "workspace",
    params: byId, query: statsSchema,
    handler: async ({ links, workspaceId, params, query }) => {
      await links.find(workspaceId, params.id);
      return linkStats(params.id, query.range, query.timeZone);
    },
  }),
  endpoint({
    method: "post", path: "/links/:id/trace", tag: "Insight", access: "workspace", limit: "trace",
    summary: "Time each step of a redirect, optionally with Redis failing for this request only",
    params: byId, body: traceSchema,
    handler: async ({ links, workspaceId, params, body, services, req }) => {
      const { slug } = await links.find(workspaceId, params.id);
      return traceRedirect(services, slug, body.scenario, describeVisitor(req, services.config.secret, new Date()));
    },
  }),
  endpoint({
    method: "post", path: "/showcase/trace", tag: "Insight", summary: "The same trace for a public example link",
    access: "public", limit: "trace", body: traceSchema,
    handler: ({ body, services, req }) =>
      traceRedirect(services, SHOWCASE_SLUG, body.scenario, describeVisitor(req, services.config.secret, new Date())),
  }),
  endpoint({
    method: "get", path: "/live", tag: "Insight", summary: "Clicks as they happen (server-sent events)", access: "workspace",
    responseType: "text/event-stream",
    handler: ({ authService, services, workspaceId, req, res }) => {
      if (services.hub.listenerCount(workspaceId) >= MAX_STREAMS) {
        throw new ApiError(429, "too_many_streams", "Too many live views are open");
      }
      res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Accel-Buffering": "no" });
      res.flushHeaders();
      res.write("retry: 2000\n\n");
      const unsubscribe = services.hub.subscribe(workspaceId, (click) => {
        res.write(`event: click\ndata: ${JSON.stringify(click)}\n\n`);
      });
      const heartbeat = setInterval(async () => {
        // Signing out, revoking a key or resetting the password ends the stream too.
        const caller = await authService.identify(req).catch(() => null);
        if (caller) res.write(": still here\n\n");
        else res.end();
      }, 25_000);
      res.on("close", () => {
        clearInterval(heartbeat);
        unsubscribe();
      });
      return HANDLED;
    },
  }),
  endpoint({
    method: "get", path: "/status", tag: "Insight", summary: "Health and redirect latency of this server", access: "public",
    handler: ({ services }): StatusDto => ({
      redis: services.redis.isReady ? "up" : "down",
      mongo: mongoose.connection.readyState === 1 ? "up" : "down",
      uptimeSeconds: Math.round(process.uptime()),
      redirects: services.metrics.summary(),
    }),
  }),
];

const account: Endpoint[] = [
  endpoint({
    method: "get", path: "/me", tag: "Account", summary: "The current workspace", access: "public",
    handler: ({ authService, auth }) => authService.describe(auth),
  }),
  endpoint({
    method: "post", path: "/auth/register", tag: "Account", summary: "Keep this workspace with an email and password",
    access: "public", limit: "signIn", body: registerSchema, status: 201,
    handler: async ({ authService, req, res, auth, body }) =>
      authService.describe(await authService.register(req, res, sessionOnly(auth), body.email, body.password)),
  }),
  endpoint({
    method: "post", path: "/auth/sign-in", tag: "Account", summary: "Sign in. Links made as a guest move to the account; API keys made as a guest stop working",
    access: "public", limit: "signIn", body: signInSchema,
    handler: async ({ authService, req, res, auth, body }) => {
      const result = await authService.signIn(req, res, sessionOnly(auth), body.email, body.password);
      return { workspace: await authService.describe(result.auth), moved: result.moved };
    },
  }),
  endpoint({
    method: "post", path: "/auth/forgot-password", tag: "Account",
    summary: "Email a link that sets a new password. The answer is the same when the email has no account",
    access: "public", limit: "reset", body: forgotPasswordSchema, status: 202,
    handler: ({ authService, body }) => {
      authService.forgotPassword(body.email, body.language);
      return { accepted: true };
    },
  }),
  endpoint({
    method: "post", path: "/auth/reset-password", tag: "Account",
    summary: "Set a new password with the token from the email. Ends all sessions and API keys of the account",
    access: "public", limit: "reset", body: resetPasswordSchema, status: 204,
    handler: ({ authService, auth, body }) => {
      sessionOnly(auth);
      return authService.resetPassword(body.token, body.password);
    },
  }),
  endpoint({
    method: "post", path: "/auth/sign-out", tag: "Account", summary: "End this session", access: "session", status: 204,
    handler: ({ authService, req, res }) => authService.signOut(req, res),
  }),
  endpoint({
    method: "get", path: "/keys", tag: "Account", summary: "List API keys", access: "session",
    handler: async ({ workspaceId }) => {
      const keys = await ApiKey.find({ workspaceId }).sort({ createdAt: -1 }).lean();
      return keys.map((key): ApiKeyDto => ({
        id: String(key._id), name: key.name, prefix: key.prefix,
        createdAt: key.createdAt.toISOString(), lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
      }));
    },
  }),
  endpoint({
    method: "post", path: "/keys", tag: "Account", summary: "Create an API key. The token is shown once", access: "session",
    body: keySchema, status: 201,
    handler: async ({ authService, req, workspaceId, body }) => {
      if ((await ApiKey.countDocuments({ workspaceId })) >= MAX_KEYS) {
        throw new ApiError(403, "too_many_keys", `A workspace holds up to ${MAX_KEYS} keys`);
      }
      const token = KEY_PREFIX + newToken();
      const key = await ApiKey.create({ workspaceId, name: body.name, prefix: token.slice(0, 10), tokenHash: hashToken(token) });
      // A password reset may have ended the session in between. The key must not outlive it.
      if (!(await authService.identify(req))) {
        await ApiKey.deleteOne({ _id: key._id });
        throw new ApiError(401, "unauthorized", "This session has ended");
      }
      return { id: String(key._id), name: key.name, prefix: key.prefix, token };
    },
  }),
  endpoint({
    method: "delete", path: "/keys/:id", tag: "Account", summary: "Revoke an API key", access: "session", params: byId, status: 204,
    handler: async ({ workspaceId, params }) => {
      const { deletedCount } = await ApiKey.deleteOne({ _id: params.id, workspaceId });
      if (deletedCount === 0) throw notFound();
    },
  }),
  endpoint({
    method: "post", path: "/sample-data", tag: "Account", summary: "Add labelled example links with generated clicks",
    access: "creates", limit: "sample", status: 204,
    handler: ({ links, workspaceId }) => addSampleData(links, workspaceId),
  }),
  endpoint({
    method: "delete", path: "/sample-data", tag: "Account", summary: "Remove the example links", access: "workspace", status: 204,
    handler: ({ services, workspaceId }) => removeSampleData(services, workspaceId),
  }),
];

/** An API key must not be able to change who owns the workspace. */
function sessionOnly<T extends { via: string } | null>(auth: T): T {
  if (auth?.via === "key") throw new ApiError(403, "session_required", "Sign in with a browser to do this");
  return auth;
}

export const endpoints: Endpoint[] = [...links, ...insight, ...account];
