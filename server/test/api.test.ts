import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import type { Span } from "../../shared/types.ts";
import { endpoints } from "../src/api/routes.ts";
import { ApiKey, Session, Workspace } from "../src/db/models.ts";
import { startTestServer, until, type TestServer } from "./helpers.ts";

let server: TestServer;
before(async () => void (server = await startTestServer(3)));
after(() => server.stop());

describe("workspaces", () => {
  test("a visitor gets a private workspace with the first link, and none for looking around", async () => {
    const visitor = server.browser();
    assert.deepEqual((await visitor.api("GET", "/me")).body, { id: null, email: null, linkCount: 0, hasSampleData: false, passwordReset: true });
    assert.equal(visitor.cookie, "");
    assert.equal((await visitor.api("GET", "/links")).status, 401);
    await visitor.link();
    assert.equal((await visitor.api("GET", "/me")).body.linkCount, 1);
  });

  test("nobody can read, change, trace or delete someone else's link", async () => {
    const [alice, bob] = [server.browser(), server.browser()];
    const link = await alice.link({ title: "private" });
    await bob.link();
    const attempts = [
      bob.api("GET", `/links/${link.id}`),
      bob.api("PATCH", `/links/${link.id}`, { destination: "https://evil.example.com" }),
      bob.api("DELETE", `/links/${link.id}`),
      bob.api("POST", `/links/${link.id}/restore`),
      bob.api("GET", `/links/${link.id}/stats`),
      bob.api("POST", `/links/${link.id}/trace`, {}),
    ];
    assert.deepEqual((await Promise.all(attempts)).map((r) => r.status), [404, 404, 404, 404, 404, 404]);
    assert.equal((await bob.api("GET", "/links?search=private")).body.total, 0);
  });

  test("tokens are stored only as hashes and the cookie is out of reach for scripts", async () => {
    const visitor = server.browser();
    const response = await visitor.fetch("/api/v1/links", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ destination: "example.com" }),
    });
    assert.match(response.headers.get("set-cookie")!, /HttpOnly; SameSite=Lax/);
    const token = visitor.cookie.split("=")[1]!;
    assert.equal(await Session.countDocuments({ tokenHash: token }), 0);
  });
});

describe("accounts", () => {
  const account = { email: "Person@Example.com", password: "correct horse battery" };

  test("registering keeps the guest's links and replaces the session", async () => {
    const guest = server.browser();
    const link = await guest.link();
    const before = guest.cookie;
    const { status, body } = await guest.api("POST", "/auth/register", account);
    assert.deepEqual([status, body.email, body.linkCount], [201, "person@example.com", 1]);
    assert.notEqual(guest.cookie, before);

    const thief = server.browser();
    thief.cookie = before;
    assert.equal((await thief.api("GET", `/links/${link.id}`)).status, 401);
  });

  test("signing in brings links made as a guest along", async () => {
    const guest = server.browser();
    const link = await guest.link({ slug: "made-as-guest" });
    const { status, body } = await guest.api("POST", "/auth/sign-in", { ...account, email: "person@example.com" });
    assert.deepEqual([status, body.moved, body.workspace.linkCount], [200, 1, 2]);
    assert.equal((await guest.api("GET", `/links/${link.id}`)).status, 200);

    assert.equal((await guest.api("POST", "/auth/sign-out")).status, 204);
    assert.equal((await guest.api("GET", "/me")).body.id, null);
  });

  test("a key made as a guest does not become a key to the account signed in to", async () => {
    const guest = server.browser();
    await guest.link();
    const { body: key } = await guest.api("POST", "/keys", { name: "left behind" });
    assert.equal((await guest.api("POST", "/auth/sign-in", { ...account, email: "person@example.com" })).status, 200);
    const bearer = { authorization: `Bearer ${key.token}` };
    assert.equal((await server.browser().api("GET", "/links", undefined, bearer)).status, 401);
  });

  test("wrong credentials look the same for known and unknown emails, and attempts are limited", async () => {
    const visitor = server.browser();
    const known = await visitor.api("POST", "/auth/sign-in", { email: "person@example.com", password: "nope" });
    const unknown = await visitor.api("POST", "/auth/sign-in", { email: "nobody@example.com", password: "nope" });
    assert.deepEqual([known.status, known.body], [401, unknown.body]);
    for (let i = 0; i < 8; i++) await visitor.api("POST", "/auth/sign-in", { email: `${i}@example.com`, password: "x" });
    const limited = await visitor.api("POST", "/auth/sign-in", { email: "person@example.com", password: "nope" });
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get("retry-after")) > 0);
  });

  test("an email can be registered once", async () => {
    const results = await Promise.all([1, 2, 3].map(() => server.browser().api("POST", "/auth/register", { email: "race@example.com", password: "correct horse" })));
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409]);
    assert.equal(await Workspace.countDocuments({ email: "race@example.com" }), 1);
  });
});

describe("API keys", () => {
  test("a key works without cookies, is stored hashed, cannot manage the account, and can be revoked", async () => {
    const owner = server.browser();
    await owner.link();
    const { body: key } = await owner.api("POST", "/keys", { name: "CI" });
    assert.match(key.token, /^wsl_/);
    assert.doesNotMatch(JSON.stringify(await ApiKey.find().lean()), new RegExp(key.token.slice(12)));

    const program = server.browser();
    const bearer = { authorization: `Bearer ${key.token}` };
    assert.equal((await program.api("POST", "/links", { destination: "example.org" }, bearer)).status, 201);
    assert.equal((await program.api("GET", "/links", undefined, bearer)).body.total, 2);
    assert.equal((await program.api("GET", "/keys", undefined, bearer)).status, 403);
    assert.equal((await program.api("POST", "/auth/register", { email: "x@example.com", password: "0123456789" }, bearer)).status, 403);

    assert.equal((await owner.api("DELETE", `/keys/${key.id}`)).status, 204);
    assert.equal((await program.api("GET", "/links", undefined, bearer)).status, 401);
  });
});

describe("requests from elsewhere", () => {
  test("another site cannot use a visitor's cookie", async () => {
    const victim = server.browser();
    const link = await victim.link();
    const evil = { origin: "https://evil.example" };
    assert.equal((await victim.api("DELETE", `/links/${link.id}`, undefined, evil)).body.error.code, "cross_site");
    assert.equal((await victim.api("POST", "/links", { destination: "example.com" }, { origin: "null" })).status, 403);
    assert.equal((await victim.api("DELETE", `/links/${link.id}`, undefined, { origin: "http://wasla.test" })).status, 204);
  });

  test("a form post is not accepted as JSON", async () => {
    const response = await server.browser().fetch("/api/v1/links", { method: "POST", headers: { "content-type": "text/plain" }, body: '{"destination":"example.com"}' });
    assert.equal(response.status, 415);
  });
});

describe("links", () => {
  test("problems name the field and a stable code", async () => {
    const owner = server.browser();
    await owner.link({ slug: "taken-already" });
    const cases: [Record<string, unknown>, number, string, string | undefined][] = [
      [{ destination: "https://???" }, 400, "url_invalid", "destination"],
      [{ destination: "http://127.0.0.1" }, 400, "url_private", "destination"],
      [{ destination: "http://wasla.test/abc" }, 400, "url_self", "destination"],
      [{ destination: "example.com", slug: "app" }, 400, "slug_reserved", "slug"],
      [{ destination: "example.com", slug: "taken-already" }, 409, "slug_taken", "slug"],
      [{ destination: "example.com", expiresAt: "2020-01-01T00:00:00Z" }, 400, "expiry_past", "expiresAt"],
      [{ destination: "example.com", maxClicks: 0 }, 400, "invalid", "maxClicks"],
      [{ destination: "example.com", openHours: { from: "09:00", to: "17:00", days: [], timeZone: "UTC" } }, 400, "invalid", "openHours.days"],
      [{ destination: "example.com", openHours: { from: "9", to: "17:00", days: [1], timeZone: "UTC" } }, 400, "invalid", "openHours.from"],
      [{ destination: "example.com", openHours: { from: "09:00", to: "17:00", days: [1], timeZone: "Mars/Base" } }, 400, "invalid", "openHours.timeZone"],
      [{ destination: "example.com", workspaceId: "x" }, 400, "invalid", undefined],
      [{ destination: "example.com", rules: [{ id: "a", when: [{ kind: "share", percent: 50 }], to: "javascript:alert(1)" }] }, 400, "url_scheme", "rules.0.to"],
      [{}, 400, "invalid", "destination"],
    ];
    for (const [input, status, code, field] of cases) {
      const response = await owner.api("POST", "/links", input);
      assert.deepEqual([response.status, response.body.error.code, response.body.error.field], [status, code, field], JSON.stringify(input));
    }
  });

  test("two people asking for the same alias: one gets it", async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => server.browser().api("POST", "/links", { destination: "example.com", slug: "same-alias" })));
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409, 409, 409]);
  });

  test("search treats input as text, and filters combine", async () => {
    const owner = server.browser();
    await owner.link({ title: "Sale (50%)", tags: ["shop"] });
    await owner.link({ title: "Docs", tags: ["shop", "help"], maxClicks: 1 });
    const paused = await owner.link({ title: "Old" });
    await owner.api("PATCH", `/links/${paused.id}`, { paused: true });
    const titles = async (query: string) => (await owner.api("GET", `/links?${query}`)).body.items.map((link: { title: string }) => link.title);
    assert.deepEqual(await titles("search=(50%25)"), ["Sale (50%)"]);
    assert.deepEqual(await titles("search=.*"), []);
    assert.deepEqual(await titles("tag=shop&sort=newest"), ["Docs", "Sale (50%)"]);
    assert.deepEqual(await titles("state=paused"), ["Old"]);
    assert.deepEqual(await titles("state=active&pageSize=1&page=2"), ["Sale (50%)"]);
  });

  test("links outside their opening hours have a state of their own", async () => {
    const owner = server.browser();
    const hours = (days: number[]) => ({ from: "00:00", to: "00:00", days, timeZone: "UTC" });
    const later = [(new Date().getUTCDay() + 3) % 7];
    const shop = await owner.link({ title: "Shop", openHours: hours(later) });
    await owner.link({ title: "Always", openHours: hours([0, 1, 2, 3, 4, 5, 6]) });
    await owner.link({ title: "Plain" });
    const paused = await owner.link({ title: "Paused", openHours: hours(later) });
    await owner.api("PATCH", `/links/${paused.id}`, { paused: true });
    assert.deepEqual([shop.state, shop.openHours, paused.openHours], ["closed", hours(later), hours(later)]);
    const titles = async (state: string) => (await owner.api("GET", `/links?state=${state}`)).body.items.map((link: { title: string }) => link.title);
    assert.deepEqual(await titles("closed"), ["Shop"]);
    assert.deepEqual(await titles("active"), ["Plain", "Always"]);
    assert.deepEqual(await titles("paused"), ["Paused"]);
  });

  test("an import reports each row, and the export is safe for spreadsheets", async () => {
    const owner = server.browser();
    const { body } = await owner.api("POST", "/links/import", {
      rows: [{ destination: "example.com", slug: "import-1", title: "=1+1" }, { destination: "nope" }, { destination: "example.com", slug: "import-1" }],
    });
    assert.equal(body.created.length, 1);
    assert.deepEqual(body.failed, [{ row: 2, code: "url_invalid" }, { row: 3, code: "slug_taken" }]);
    const csv = await (await owner.fetch("/api/v1/links/export.csv")).text();
    assert.match(csv, /http:\/\/wasla\.test\/import-1,https:\/\/example\.com\/,'=1\+1/);
  });

  test("creation is limited", async () => {
    const eager = server.browser();
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) statuses.push((await eager.api("POST", "/links", { destination: "example.com" })).status);
    assert.deepEqual([statuses[29], statuses[30]], [201, 429]);
  });
});

test("sample data is marked, loads once, and can be removed without touching real links", async () => {
  const owner = server.browser();
  await owner.link();
  await owner.api("POST", "/sample-data");
  await owner.api("POST", "/sample-data");
  const { body } = await owner.api("GET", "/links");
  assert.deepEqual([body.total, body.items.filter((link: { sample: boolean }) => link.sample).length], [5, 4]);
  await owner.api("DELETE", "/sample-data");
  assert.deepEqual((await owner.api("GET", "/me")).body.linkCount, 1);
});

describe("insight", () => {
  test("live clicks reach their owner and nobody else", async () => {
    const [alice, bob] = [server.browser(), server.browser()];
    const link = await alice.link();
    await bob.link();
    const listen = async (browser: typeof alice) => {
      const abort = new AbortController();
      const response = await browser.fetch("/api/v1/live", { signal: abort.signal });
      let text = "";
      const reading = (async () => {
        for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) text += chunk;
      })().catch(() => {});
      return { text: () => text, close: async () => (abort.abort(), reading) };
    };
    const [a, b] = await Promise.all([listen(alice), listen(bob)]);
    await server.browser({ language: "ar" }).visit(link.slug);
    await until(() => a.text().includes("event: click"));
    assert.match(a.text(), new RegExp(`data: .*"slug":"${link.slug}".*"language":"ar"`));
    assert.doesNotMatch(b.text(), /event: click/);
    await Promise.all([a.close(), b.close()]);
  });

  test("the X-ray runs the real path: a miss then a hit, and an open circuit after three timeouts", async () => {
    const owner = server.browser();
    const link = await owner.link();
    const trace = async (scenario: string) => (await owner.api("POST", `/links/${link.id}/trace`, { scenario })).body;
    const served = (result: { runs: { servedFrom: string }[] }) => result.runs.map((run) => run.servedFrom);

    // A busy machine can miss the 50 ms budget, which correctly falls back to MongoDB. Allow a few tries.
    const settles = async (scenario: string, expected: string[]) =>
      until(async () => {
        server.services.cache.breaker.reset();
        return isDeepStrictEqual(served(await trace(scenario)), expected);
      });
    await settles("warm", ["redis"]);
    await settles("cold", ["mongo", "redis"]);
    server.services.cache.breaker.reset();
    const down = await trace("redis_down");
    assert.deepEqual(served(down), Array(5).fill("mongo"));
    const get = (run: { spans: Span[] }) => run.spans.find((span) => span.name === "redis_get")!;
    assert.deepEqual(down.runs.map((run: { spans: Span[] }) => get(run).status), ["timeout", "timeout", "timeout", "skipped", "skipped"]);
    assert.ok(get(down.runs[0]).duration >= 45, "a timeout really waits for its budget");
    assert.ok(get(down.runs[4]).duration < 45, "an open circuit does not wait");

    assert.equal(server.services.cache.breaker.isOpen, false, "the real cache is unaffected");
    await server.services.recorder.flush();
    assert.equal((await owner.api("GET", `/links/${link.id}`)).body.clicks, 0, "a trace is not a click");
    assert.equal((await server.browser().api("POST", "/showcase/trace", { scenario: "cold" })).status, 200);
  });
});

test("the API document describes every endpoint, and only those", async () => {
  const { body } = await server.browser().api("GET", "/openapi.json");
  const documented = Object.entries(body.paths).flatMap(([path, methods]) => Object.keys(methods as object).map((method) => `${method} ${path}`));
  const mounted = endpoints.map((endpoint) => `${endpoint.method} ${endpoint.path.replace(/:(\w+)/g, "{$1}")}`);
  assert.deepEqual(documented.sort(), mounted.sort());
  assert.deepEqual(body.paths["/links"].post.requestBody.content["application/json"].schema.required, ["destination"]);
});

test("security headers are set and the framework is not advertised", async () => {
  const response = await server.browser().fetch("/health/live");
  assert.equal(response.headers.get("x-powered-by"), null);
  const page = await server.browser().fetch("/no-such-link");
  assert.match(page.headers.get("content-security-policy")!, /script-src 'self'.*frame-ancestors 'none'/);
  assert.equal(page.headers.get("x-content-type-options"), "nosniff");
});
