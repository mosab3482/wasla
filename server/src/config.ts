import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.string().default("development"),
  PORT: z.coerce.number().int().min(0).max(65535).default(5000),
  PUBLIC_URL: z.url({ protocol: /^https?$/ }).optional(),
  /** Set by Render. */
  RENDER_EXTERNAL_URL: z.url().optional(),
  MONGO_URL: z.string().min(1).default("mongodb://127.0.0.1:27017/wasla"),
  REDIS_URL: z.string().min(1).default("redis://127.0.0.1:6379"),
  APP_SECRET: z.string().min(32, "must be at least 32 characters").optional(),
  /** Number of reverse proxies in front of the app. 0 ignores X-Forwarded-For. */
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
  /** With the login inside: smtp://login:key@host:port. An @ in the login is written %40. */
  SMTP_URL: z.url({ protocol: /^smtps?$/, error: "must look like smtp://login:key@host:port" }).optional(),
  MAIL_FROM: z.email().optional(),
});

export interface Config {
  port: number;
  publicUrl: URL;
  mongoUrl: string;
  redisUrl: string;
  secret: string;
  trustProxy: number;
  production: boolean;
  /** Null when email is not set up. */
  mail: { url: string; from: string } | null;
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  // Compose passes unset variables as empty strings.
  const present = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ""));
  const result = schema.safeParse(present);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `  ${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Invalid configuration\n${problems.join("\n")}`);
  }
  const values = result.data;
  const production = values.NODE_ENV === "production";
  if (production && !values.APP_SECRET) {
    throw new Error("Invalid configuration\n  APP_SECRET: required in production. Generate one with: openssl rand -hex 32");
  }
  const { SMTP_URL: url, MAIL_FROM: from } = values;
  if (Boolean(url) !== Boolean(from)) {
    throw new Error(`Invalid configuration\n  ${url ? "MAIL_FROM" : "SMTP_URL"}: email needs both SMTP_URL and MAIL_FROM`);
  }
  return {
    port: values.PORT,
    publicUrl: new URL(values.PUBLIC_URL ?? values.RENDER_EXTERNAL_URL ?? `http://localhost:${values.PORT}`),
    mongoUrl: values.MONGO_URL,
    redisUrl: values.REDIS_URL,
    secret: values.APP_SECRET ?? "development-only-secret-do-not-deploy",
    trustProxy: values.TRUST_PROXY,
    production,
    mail: url && from ? { url, from } : null,
  };
}
