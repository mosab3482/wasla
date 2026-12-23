import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { CircuitBreaker, CircuitOpenError } from "../src/cache/circuitBreaker.ts";
import { LinkCache, type LinkRecord } from "../src/cache/linkCache.ts";
import { redisStore } from "../src/cache/redis.ts";
import { breakableRedis, startTestServer, until, type TestServer } from "./helpers.ts";

describe("circuit breaker", () => {
  test("opens after consecutive failures, refuses calls, then lets one through", async () => {
    let now = 0;
    const breaker = new CircuitBreaker({ failures: 2, cooldownMs: 100, timeoutMs: 20 }, () => now);
    const fail = () => breaker.run(() => Promise.reject(new Error("down")));

    await assert.rejects(fail, /down/);
    assert.equal(breaker.isOpen, false);
    await assert.rejects(fail, /down/);
    assert.equal(breaker.isOpen, true);
    await assert.rejects(breaker.run(async () => 1), CircuitOpenError);

    now = 100;
    const [probe, second] = await Promise.allSettled([breaker.run(async () => 1), breaker.run(async () => 2)]);
    assert.equal(probe.status, "fulfilled");
    assert.equal(second.status, "rejected", "only one probe at a time");
    assert.equal(breaker.isOpen, false);
  });

  test("a success resets the count, and a slow call counts as a failure", async () => {
    const breaker = new CircuitBreaker({ failures: 2, cooldownMs: 100, timeoutMs: 20 });
    await assert.rejects(breaker.run(() => new Promise(() => {})), /timed out after 20 ms/);
    await breaker.run(async () => "ok");
    await assert.rejects(breaker.run(() => new Promise(() => {})));
    assert.equal(breaker.isOpen, false);
  });
});

describe("when Redis fails", () => {
  let server: TestServer;
  let redis: Awaited<ReturnType<typeof breakableRedis>>;

  const answers = () => {
    const ping = server.services.redis.ping().then(() => true, () => false);
    return Promise.race([ping, new Promise<boolean>((resolve) => setTimeout(resolve, 500, false))]);
  };

  before(async () => {
    redis = await breakableRedis(1);
    server = await startTestServer(1, redis.url);
  });
  after(async () => {
    await server.stop();
    redis.close();
  });
  beforeEach(async () => {
    redis.restore();
    await until(answers);
    server.services.cache.breaker.reset();
  });

  test("redirects, new links and click counts keep working with Redis gone", async () => {
    const owner = server.browser();
    const old = await owner.link({ destination: "https://example.com/old" });
    redis.cut();
    await until(() => !server.services.redis.isReady);

    assert.deepEqual(await owner.visit(old.slug), { status: 302, to: "https://example.com/old" });
    const created = await owner.link({ destination: "https://example.com/new" });
    assert.deepEqual(await owner.visit(created.slug), { status: 302, to: "https://example.com/new" });

    await server.services.recorder.flush();
    assert.equal((await owner.api("GET", `/links/${created.id}`)).body.clicks, 1);
    assert.equal((await owner.api("GET", "/status")).body.redis, "down");
  });

  test("a Redis that hangs is given up on after three redirects", async () => {
    const owner = server.browser();
    const link = await owner.link();
    const { breaker } = server.services.cache;
    breaker.reset();
    redis.hang();
    for (const open of [false, false, true, true]) {
      assert.deepEqual(await owner.visit(link.slug), { status: 302, to: "https://example.com/" });
      assert.equal(breaker.isOpen, open);
    }
  });

  test("a limit holds when Redis fails halfway", async () => {
    const eager = server.browser();
    const signIn = async () => (await eager.api("POST", "/auth/sign-in", { email: "a@example.com", password: "x" })).status;
    for (let i = 0; i < 6; i++) assert.equal(await signIn(), 401);
    redis.cut();
    await until(() => !server.services.redis.isReady);
    for (let i = 0; i < 4; i++) assert.equal(await signIn(), 401);
    assert.equal(await signIn(), 429);
  });

  test("a link edited during an outage does not serve its old destination afterwards", async () => {
    const owner = server.browser();
    const link = await owner.link({ destination: "https://example.com/before" });
    assert.equal((await owner.visit(link.slug)).to, "https://example.com/before");

    redis.cut();
    await until(() => !server.services.redis.isReady);
    assert.equal((await owner.api("PATCH", `/links/${link.id}`, { destination: "https://example.com/after" })).status, 200);
    redis.restore();
    await until(() => server.services.redis.isReady);

    assert.equal((await owner.visit(link.slug)).to, "https://example.com/after");
    // The entry another server would read is gone or new as well.
    await until(async () => !(await server.services.redis.get(`wasla:link:${link.slug}`))?.includes("before"));
  });

  test("a slow reader cannot overwrite a newer value", async () => {
    const patient = new CircuitBreaker({ failures: 3, cooldownMs: 1, timeoutMs: 5_000 });
    const cache = new LinkCache(redisStore(server.services.redis), patient);
    const record = (destination: string): LinkRecord => ({
      id: "1", workspaceId: "1", destination, rules: [], paused: false, hasPassword: false, expiresAt: null, maxClicks: null, openHours: null,
    });
    await cache.put("race", record("https://example.com/new"));
    await cache.fill("race", record("https://example.com/old"));
    const read = await cache.get("race");
    assert.equal(read.status === "hit" && read.record?.destination, "https://example.com/new");
  });
});
