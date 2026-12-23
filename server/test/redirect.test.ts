import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { Click, Link } from "../src/db/models.ts";
import { IPHONE, startTestServer, type Browser, type TestServer } from "./helpers.ts";

let server: TestServer;
let owner: Browser;
before(async () => {
  server = await startTestServer(2);
  owner = server.browser();
});
after(() => server.stop());

const clicksOf = async (id: string) => {
  await server.services.recorder.flush();
  return (await owner.api("GET", `/links/${id}`)).body.clicks;
};

describe("redirect", () => {
  test("sends visitors on, from the database and from the cache", async () => {
    const link = await owner.link({ destination: "example.com/page" });
    await server.services.cache.drop(link.slug);
    for (let i = 0; i < 2; i++) {
      assert.deepEqual(await server.browser().visit(link.slug), { status: 302, to: "https://example.com/page" });
    }
    assert.equal(await clicksOf(link.id), 2);
  });

  test("Arabic aliases work", async () => {
    const link = await owner.link({ slug: "عرض-الصيف" });
    assert.match(link.shortUrl, /^http:\/\/wasla\.test\/%D8/);
    assert.equal((await owner.visit("عرض-الصيف")).status, 302);
  });

  test("unknown slugs answer 404, also when remembered, until someone creates them", async () => {
    assert.equal((await owner.visit("later-on")).status, 404);
    assert.equal((await owner.visit("later-on")).status, 404);
    await owner.link({ slug: "later-on" });
    assert.equal((await owner.visit("later-on")).status, 302);
    assert.equal((await owner.visit("favicon.ico")).status, 404);
  });

  test("routing rules decide per visitor and are recorded with the click", async () => {
    const link = await owner.link({
      destination: "https://example.com/web",
      rules: [{ id: "ios", label: "iPhone", when: [{ kind: "os", in: ["ios"] }], to: "https://example.com/ios" }],
    });
    assert.equal((await server.browser({ userAgent: IPHONE }).visit(link.slug)).to, "https://example.com/ios");
    assert.equal((await server.browser().visit(link.slug)).to, "https://example.com/web");
    await server.services.recorder.flush();
    const clicks = await Click.find({ linkId: link.id }).sort({ ruleId: 1 }).lean();
    assert.deepEqual(clicks.map((click) => [click.ruleId, click.os]), [[null, "windows"], ["ios", "ios"]]);
  });

  test("bots, prefetches and HEAD requests are answered but not counted", async () => {
    const link = await owner.link();
    const bot = server.browser({ userAgent: "WhatsApp/2.23.20.0" });
    assert.equal((await bot.visit(link.slug)).status, 302);
    assert.equal((await owner.visit(link.slug, { method: "HEAD" })).status, 302);
    assert.equal((await owner.visit(link.slug, { headers: { "sec-purpose": "prefetch" } })).status, 302);
    assert.equal(await clicksOf(link.id), 0);
    await owner.visit(link.slug);
    assert.equal(await clicksOf(link.id), 1);
    assert.equal((await owner.api("GET", `/links/${link.id}/stats`)).body.bots, 2);
  });

  test("no address is stored with a click", async () => {
    const link = await owner.link();
    await server.browser({ ip: "203.0.113.77" }).visit(link.slug);
    await server.services.recorder.flush();
    const click = await Click.findOne({ linkId: link.id }).lean();
    assert.ok(click);
    assert.doesNotMatch(JSON.stringify(click), /203\.0\.113/);
  });
});

describe("closed links", () => {
  test("paused, expired and deleted links say so, and deletion can be undone", async () => {
    const link = await owner.link();
    await owner.api("PATCH", `/links/${link.id}`, { paused: true });
    assert.equal((await owner.visit(link.slug)).status, 403);
    await owner.api("PATCH", `/links/${link.id}`, { paused: false });
    assert.equal((await owner.visit(link.slug)).status, 302);

    assert.equal((await owner.api("DELETE", `/links/${link.id}`)).status, 204);
    assert.equal((await owner.visit(link.slug)).status, 404);
    assert.equal((await owner.api("POST", `/links/${link.id}/restore`)).status, 200);
    assert.equal((await owner.visit(link.slug)).status, 302);

    await Link.updateOne({ _id: link.id }, { expiresAt: new Date(Date.now() - 1000) });
    await server.services.cache.drop(link.slug);
    assert.equal((await owner.visit(link.slug)).status, 410);
  });

  test("a link expires on time even while it is cached", async () => {
    const link = await owner.link({ expiresAt: new Date(Date.now() + 400).toISOString() });
    assert.equal((await owner.visit(link.slug)).status, 302);
    await new Promise((resolve) => setTimeout(resolve, 450));
    assert.equal((await owner.visit(link.slug)).status, 410);
  });

  test("outside its opening hours a link says when it opens, and keeps its destination to itself", async () => {
    const today = new Date().getUTCDay();
    // Three days away, so the answer does not depend on when the test runs.
    const openHours = { from: "09:00", to: "17:00", days: [(today + 3) % 7], timeZone: "UTC" };
    const link = await owner.link({ destination: "https://example.com/hidden", password: "open sesame", openHours });
    const opens = (language: string) => new Intl.DateTimeFormat(language, { weekday: "long", timeZone: "UTC" }).format(Date.now() + 3 * 86_400_000);
    for (const path of [`/${link.slug}`, `/${link.slug}+`]) {
      for (const language of ["en", "ar"]) {
        const response = await server.browser({ language }).fetch(path);
        const html = await response.text();
        assert.equal(response.status, 403);
        assert.ok(html.includes(opens(language)) && html.includes("09:00"), html);
        assert.doesNotMatch(html, /hidden|password/);
      }
    }
    const unlock = await owner.fetch(`/${link.slug}/unlock`, {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "password=open+sesame",
    });
    assert.deepEqual([unlock.status, unlock.headers.get("location")], [403, null]);
    assert.equal(await clicksOf(link.id), 0);
  });

  test("changing or removing the opening hours takes effect on the next visit", async () => {
    const closed = { from: "09:00", to: "17:00", days: [(new Date().getUTCDay() + 3) % 7], timeZone: "UTC" };
    const link = await owner.link({ openHours: { ...closed, from: "00:00", to: "00:00", days: [0, 1, 2, 3, 4, 5, 6] } });
    assert.equal((await owner.visit(link.slug)).status, 302);
    await owner.api("PATCH", `/links/${link.id}`, { openHours: closed });
    assert.equal((await owner.visit(link.slug)).status, 403);
    await owner.api("PATCH", `/links/${link.id}`, { openHours: null });
    assert.equal((await owner.visit(link.slug)).status, 302);
  });

  test("exactly as many people as allowed get through, however many arrive at once", async () => {
    const link = await owner.link({ maxClicks: 3 });
    const visits = await Promise.all(Array.from({ length: 25 }, () => server.browser().visit(link.slug)));
    assert.equal(visits.filter((visit) => visit.status === 302).length, 3);
    assert.equal(visits.filter((visit) => visit.status === 410).length, 22);
    assert.equal(await clicksOf(link.id), 3);
    assert.equal((await owner.api("GET", `/links/${link.id}`)).body.state, "used_up");
  });

  test("a chat preview neither uses up a one-time link nor sees where it goes", async () => {
    const link = await owner.link({ maxClicks: 1, destination: "https://example.com/secret" });
    const response = await server.browser({ userAgent: "WhatsApp/2.23.20.0" }).fetch(`/${link.slug}`);
    assert.equal(response.status, 200);
    assert.doesNotMatch(await response.text(), /secret/);
    assert.equal((await owner.visit(link.slug)).to, "https://example.com/secret");
  });

  test("the preview page does not give away where a limited link goes, before or after its last visit", async () => {
    const link = await owner.link({
      maxClicks: 1, destination: "https://example.com/secret",
      rules: [{ id: "a", label: "", when: [{ kind: "share", percent: 50 }], to: "https://example.org/secret" }],
    });
    for (let i = 0; i < 2; i++) {
      assert.doesNotMatch(await (await server.browser().fetch(`/${link.slug}+`)).text(), /secret/);
      await owner.visit(link.slug);
    }
  });
});

describe("password", () => {
  const unlock = (browser: Browser, slug: string, password: string) =>
    browser.fetch(`/${slug}/unlock`, {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ password }).toString(),
    });

  test("asks for it, hides the destination, and counts only a correct one", async () => {
    const link = await owner.link({ destination: "https://example.com/hidden", password: "open sesame" });
    for (const path of [`/${link.slug}`, `/${link.slug}+`]) {
      const response = await owner.fetch(path);
      assert.equal(response.status, 200);
      assert.match(response.headers.get("content-security-policy")!, /form-action 'self' http: https:/);
      assert.doesNotMatch(await response.text(), /hidden/);
    }
    assert.equal((await unlock(owner, link.slug, "wrong")).status, 401);
    const response = await unlock(owner, link.slug, "open sesame");
    assert.deepEqual([response.status, response.headers.get("location")], [303, "https://example.com/hidden"]);
    assert.equal(await clicksOf(link.id), 1);
  });

  test("a link deleted behind the cache's back does not open with a wrong password", async () => {
    const link = await owner.link({ destination: "https://example.com/hidden", password: "open sesame" });
    await owner.fetch(`/${link.slug}`);
    await Link.deleteOne({ _id: link.id });
    const response = await unlock(owner, link.slug, "wrong");
    assert.deepEqual([response.status, response.headers.get("location")], [404, null]);
  });

  test("guessing is limited", async () => {
    const link = await owner.link({ password: "open sesame" });
    const guesser = server.browser();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await unlock(guesser, link.slug, `guess ${i}`)).status);
    assert.deepEqual([statuses.at(9), statuses.at(10)], [401, 429]);
  });
});

test("the preview page shows every destination, escaped, in the visitor's language", async () => {
  const link = await owner.link({
    destination: "https://example.com/?q='\"><script>alert(1)</script>",
    rules: [{ id: "a", label: "", when: [{ kind: "share", percent: 50 }], to: "https://example.org/other" }],
  });
  const response = await server.browser({ language: "ar-SA,ar;q=0.9" }).fetch(`/${link.slug}+`);
  const html = await response.text();
  assert.match(html, /<html lang="ar" dir="rtl">/);
  assert.match(html, /https:\/\/example\.org\/other/);
  assert.doesNotMatch(html, /<script/);
  assert.equal(await clicksOf(link.id), 0);
});
