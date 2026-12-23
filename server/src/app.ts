import { readFile } from "node:fs/promises";
import path from "node:path";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import mongoose from "mongoose";
import { apiRouter } from "./api/router.ts";
import { log } from "./lib/log.ts";
import { redirectFailure, redirectRoutes } from "./redirect/routes.ts";
import type { Services } from "./services.ts";

const WEB = path.resolve(import.meta.dirname, "../../web/dist");

export function createApp(services: Services): Express {
  const app = express();
  const https = services.config.publicUrl.protocol === "https:";
  app.disable("x-powered-by");
  app.set("trust proxy", services.config.trustProxy);

  app.get("/health/live", (_req, res) => void res.json({ ok: true }));
  app.get("/health/ready", (_req, res) => {
    // Redis is not checked: the service works without it.
    const ok = mongoose.connection.readyState === 1;
    res.status(ok ? 200 : 503).json({ ok });
  });

  app.use(checkProxies(services.config.trustProxy));
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          "default-src": ["'self'"],
          "script-src": ["'self'"],
          "style-src": ["'self'"],
          "style-src-attr": ["'unsafe-inline'"],
          "img-src": ["'self'", "data:", "blob:"],
          "object-src": ["'none'"],
          "base-uri": ["'none'"],
          "frame-ancestors": ["'none'"],
          "form-action": ["'self'"],
        },
      },
      strictTransportSecurity: https,
      referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    }),
  );

  app.use("/api/v1", apiRouter(services));
  app.use("/api", (_req, res) => void res.status(404).json({ error: { code: "not_found", message: "Not found" } }));

  app.use("/assets", express.static(path.join(WEB, "assets"), { immutable: true, maxAge: "1y", fallthrough: false }));
  app.use(
    express.static(WEB, {
      index: false,
      maxAge: "30d",
      // These keep their names between releases, so browsers ask whether they changed.
      setHeaders: (res, file) => void (/\.(css|js)$/.test(file) && res.set("Cache-Control", "no-cache")),
    }),
  );
  // Link previews in LinkedIn or WhatsApp need full addresses, which are only known when the server runs.
  const { origin } = services.config.publicUrl;
  const social =
    `<meta property="og:url" content="${origin}/"><meta property="og:image" content="${origin}/social.png">` +
    `<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">`;
  app.get(["/", "/app", "/app/*path", "/developers"], async (_req, res) => {
    const html = await readFile(path.join(WEB, "index.html"), "utf8");
    res.set("Cache-Control", "no-cache").type("html").send(html.replace("</head>", `${social}</head>`));
  });

  app.use(redirectRoutes(services));
  app.use((error: unknown, req: Request, res: Response, _next: NextFunction) => {
    const status = (error as { status?: number }).status;
    if (status && status < 500) res.sendStatus(status);
    else redirectFailure(req, res, error);
  });
  return app;
}

/**
 * With the wrong TRUST_PROXY everyone shares one address, or can invent their own. Hosting
 * companies rarely say how many proxies they use, so the first forwarded request is checked.
 */
function checkProxies(configured: number) {
  let done = false;
  return (req: Request, _res: Response, next: NextFunction) => {
    const forwarded = req.get("x-forwarded-for");
    if (!done && forwarded) {
      done = true;
      const seen = forwarded.split(",").length;
      if (seen !== configured) log("warn", "TRUST_PROXY does not match the proxies on the first request", { configured, seen });
    }
    next();
  };
}
