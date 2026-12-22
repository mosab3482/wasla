import path from "node:path";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import mongoose from "mongoose";
import { apiRouter } from "./api/router.ts";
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
  app.use(express.static(WEB, { index: false, maxAge: "1h" }));
  app.get(["/", "/app", "/app/*path", "/developers"], (_req, res, next) => {
    res.set("Cache-Control", "no-cache").sendFile(path.join(WEB, "index.html"), (error) => {
      if (error && !res.headersSent) next(error);
    });
  });

  app.use(redirectRoutes(services));
  app.use((error: unknown, req: Request, res: Response, _next: NextFunction) => {
    const status = (error as { status?: number }).status;
    if (status && status < 500) res.sendStatus(status);
    else redirectFailure(req, res, error);
  });
  return app;
}
