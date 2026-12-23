import { createServer, connect, type AddressInfo, type Socket } from "node:net";
import type { Server } from "node:http";
import mongoose from "mongoose";
import { ensureShowcase } from "../src/api/showcase.ts";
import { createApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import { startServices, type Services } from "../src/services.ts";

process.env.LOG_LEVEL ??= "silent";

const MONGO = process.env.TEST_MONGO_URL ?? "mongodb://127.0.0.1:27117";
const REDIS = process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:6390";

export const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
export const DESKTOP =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

/** A network path to Redis that tests can break: `cut` refuses connections, `hang` accepts and never answers. */
export async function breakableRedis(database: number) {
  const target = new URL(REDIS);
  let mode: "ok" | "cut" | "hang" = "ok";
  const sockets = new Set<Socket>();
  const proxy = createServer((client) => {
    if (mode === "cut") return void client.destroy();
    const upstream = connect(Number(target.port), target.hostname);
    for (const [from, to] of [[client, upstream], [upstream, client]] as const) {
      sockets.add(from);
      from.on("data", (data) => mode === "ok" && to.write(data));
      from.on("error", () => {});
      from.on("close", () => {
        sockets.delete(from);
        to.destroy();
      });
    }
  });
  await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  return {
    url: `redis://127.0.0.1:${(proxy.address() as AddressInfo).port}/${database}`,
    cut() {
      mode = "cut";
      for (const socket of sockets) socket.destroy();
    },
    hang() {
      mode = "hang";
    },
    restore() {
      const wasHanging = mode === "hang";
      mode = "ok";
      if (wasHanging) for (const socket of sockets) socket.destroy();
    },
    close() {
      for (const socket of sockets) socket.destroy();
      proxy.close();
    },
  };
}

/** A real server on real databases. Each test file passes its own number and so gets its own data. */
export async function startTestServer(database: number, redisUrl = `${REDIS}/${database}`) {
  const config = loadConfig({
    MONGO_URL: `${MONGO}/wasla_test_${database}`, REDIS_URL: redisUrl, PUBLIC_URL: "http://wasla.test",
    APP_SECRET: "test-secret-test-secret-test-secret", TRUST_PROXY: "1",
  });
  await mongoose.connect(config.mongoUrl);
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  const services = await startServices(config);
  await until(() => services.redis.isReady);
  await services.redis.flushDb();
  await ensureShowcase();

  const server: Server = await new Promise((resolve) => {
    const listening = createApp(services).listen(0, "127.0.0.1", () => resolve(listening));
  });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    services,
    origin,
    browser: (options?: BrowserOptions) => new Browser(origin, options),
    async stop() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await services.close();
    },
  };
}
export type TestServer = Awaited<ReturnType<typeof startTestServer>>;

interface BrowserOptions {
  userAgent?: string;
  language?: string;
  ip?: string;
}

let nextIp = 1;

/** Keeps cookies like a browser and never follows redirects. Each one has its own address. */
export class Browser {
  cookie = "";
  readonly #origin: string;
  readonly #headers: Record<string, string>;

  constructor(origin: string, { userAgent = DESKTOP, language = "en", ip = `198.51.${nextIp >> 8}.${nextIp++ & 255}` }: BrowserOptions = {}) {
    this.#origin = origin;
    this.#headers = { "user-agent": userAgent, "accept-language": language, "x-forwarded-for": ip };
  }

  async fetch(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = { ...this.#headers, ...(this.cookie && { cookie: this.cookie }), ...(init.headers as Record<string, string>) };
    const response = await fetch(this.#origin + path, { redirect: "manual", ...init, headers });
    const cookie = response.headers.getSetCookie()[0];
    if (cookie) this.cookie = /Expires=Thu, 01 Jan 1970/.test(cookie) ? "" : cookie.split(";")[0]!;
    return response;
  }

  async api<T = any>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: T; headers: Headers }> {
    const response = await this.fetch(`/api/v1${path}`, {
      method,
      headers: { ...(body !== undefined && { "content-type": "application/json" }), ...headers },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, body: (text ? JSON.parse(text) : undefined) as T, headers: response.headers };
  }

  /** Creates a link and returns it, failing loudly when that does not work. */
  async link(input: Record<string, unknown> = {}) {
    const { status, body } = await this.api("POST", "/links", { destination: "https://example.com/", ...input });
    if (status !== 201) throw new Error(`Could not create link: ${status} ${JSON.stringify(body)}`);
    return body;
  }

  async visit(slug: string, init?: RequestInit): Promise<{ status: number; to: string | null }> {
    const response = await this.fetch(`/${encodeURIComponent(slug)}`, init);
    await response.arrayBuffer();
    return { status: response.status, to: response.headers.get("location") };
  }
}

export async function until(condition: () => boolean | Promise<boolean>, timeoutMs = 8_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error("Condition was not met in time");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
