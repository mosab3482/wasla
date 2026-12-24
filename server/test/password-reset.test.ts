import assert from "node:assert/strict";
import { once } from "node:events";
import { connect } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { ApiKey, Link, PasswordReset, Session } from "../src/db/models.ts";
import type { Email } from "../src/lib/mail.ts";
import { startTestServer, until, type TestServer } from "./helpers.ts";

const OLD = "correct horse battery";
const NEW = "a different password";

let server: TestServer;
let outbox: Email[];
before(async () => void (server = await startTestServer(5)));
after(() => server.stop());
beforeEach(() => {
  outbox = [];
  server.services.mail = { send: async (email) => void outbox.push(email) };
});

let people = 0;
/** A person with an account and one link, signed in. */
async function person() {
  const email = `person-${++people}@example.com`;
  const browser = server.browser();
  const link = await browser.link();
  assert.equal((await browser.api("POST", "/auth/register", { email, password: OLD })).status, 201);
  return { email, browser, link };
}

const ask = (email: string, language?: string) =>
  server.browser().api("POST", "/auth/forgot-password", { email, ...(language && { language }) });
const signIn = (email: string, password: string) => server.browser().api("POST", "/auth/sign-in", { email, password });
const reset = (token: string, password = NEW) => server.browser().api("POST", "/auth/reset-password", { token, password });

/** Asks for a link and returns the token from the email. */
async function tokenFor(email: string): Promise<string> {
  const before = outbox.length;
  assert.equal((await ask(email)).status, 202);
  await until(() => outbox.length > before);
  return /#(\S+)/.exec(outbox.at(-1)!.text)![1]!;
}

test("a forgotten password is replaced through the emailed link, and the links stay", async () => {
  const { email, link } = await person();
  assert.equal((await ask(email.toUpperCase())).status, 202);
  await until(() => outbox.length === 1);
  assert.equal(outbox[0]!.to, email);
  // The address comes from the configuration, never from the request.
  const token = /http:\/\/wasla\.test\/app\/account\/reset#([\w-]{43})\s/.exec(outbox[0]!.text)?.[1];
  assert.ok(token, outbox[0]!.text);

  assert.equal((await reset(token)).status, 204);
  assert.equal((await signIn(email, OLD)).status, 401);
  const browser = server.browser();
  assert.equal((await browser.api("POST", "/auth/sign-in", { email, password: NEW })).status, 200);
  assert.equal((await browser.api("GET", `/links/${link.id}`)).status, 200);
});

test("the email is in the language the person was reading", async () => {
  const { email } = await person();
  await ask(email, "ar");
  await until(() => outbox.length === 1);
  assert.match(outbox[0]!.html, /dir="rtl"/);
});

test("a link works once, even when it is used twice at the same moment", async () => {
  const { email } = await person();
  const token = await tokenFor(email);
  const results = await Promise.all([reset(token, "first password"), reset(token, "second password")]);
  assert.deepEqual(results.map((r) => r.status).sort(), [204, 400]);
  const refused = await reset(token);
  assert.deepEqual([refused.status, refused.body.error.code], [400, "reset_invalid"]);
});

test("changing the password ends every other link that was sent", async () => {
  const { email } = await person();
  const [first, second] = [await tokenFor(email), await tokenFor(email)];
  assert.equal((await reset(second)).status, 204);
  assert.equal((await reset(first)).body.error.code, "reset_invalid");
});

test("a link stops working after an hour", async () => {
  const { email } = await person();
  const token = await tokenFor(email);
  const stored = await PasswordReset.findOne().sort({ _id: -1 }).lean();
  const minutes = (stored!.expiresAt.getTime() - Date.now()) / 60_000;
  assert.ok(minutes > 59 && minutes <= 60, `${minutes} minutes`);
  await PasswordReset.updateOne({ _id: stored!._id }, { expiresAt: new Date(Date.now() - 1) });
  assert.equal((await reset(token)).body.error.code, "reset_invalid");
  assert.equal((await signIn(email, OLD)).status, 200);
});

test("whoever was in the account is out: sessions and API keys end", async () => {
  const { email, browser, link } = await person();
  const { body: key } = await browser.api("POST", "/keys", { name: "intruder" });
  const other = await person();
  await other.browser.api("POST", "/keys", { name: "somebody else" });

  assert.equal((await reset(await tokenFor(email))).status, 204);
  assert.equal((await browser.api("GET", `/links/${link.id}`)).status, 401);
  assert.equal((await server.browser().api("GET", "/links", undefined, { authorization: `Bearer ${key.token}` })).status, 401);
  // Only this account is affected.
  assert.equal((await other.browser.api("GET", `/links/${other.link.id}`)).status, 200);
  assert.equal((await other.browser.api("GET", "/keys")).body.length, 1);
  assert.equal(await ApiKey.countDocuments({ name: "intruder" }), 0);
});

test("a password that is too short is refused without using up the link", async () => {
  const { email } = await person();
  const token = await tokenFor(email);
  const refused = await reset(token, "short");
  assert.deepEqual([refused.status, refused.body.error.field], [400, "password"]);
  assert.equal((await reset(token)).status, 204);
});

test("the answer is the same whether or not the email has an account", async () => {
  const { email } = await person();
  const [known, unknown] = [await ask(email), await ask("nobody@example.com")];
  assert.deepEqual([known.status, known.body], [unknown.status, unknown.body]);
  await until(() => outbox.length === 1);
  await sleep(100);
  assert.deepEqual(outbox.map((message) => message.to), [email]);
});

test("one mailbox gets at most three messages an hour, whoever asks", async () => {
  const { email } = await person();
  const answers = [];
  for (let i = 0; i < 5; i++) answers.push((await ask(i % 2 ? email : email.toUpperCase())).status);
  assert.deepEqual(answers, [202, 202, 202, 202, 202]);
  await until(() => outbox.length === 3);
  await sleep(100);
  assert.equal(outbox.length, 3);
});

test("one network can ask only so often", async () => {
  const visitor = server.browser();
  const statuses = [];
  for (let i = 0; i < 11; i++) statuses.push((await visitor.api("POST", "/auth/forgot-password", { email: `${i}@example.com` })).status);
  assert.deepEqual([statuses[9], statuses[10]], [202, 429]);
});

test("tokens are stored only as hashes", async () => {
  const { email } = await person();
  const token = await tokenFor(email);
  assert.doesNotMatch(JSON.stringify(await PasswordReset.find().lean()), new RegExp(token));
});

test("asking changes nothing until the link is used", async () => {
  const { email, browser, link } = await person();
  await tokenFor(email);
  assert.equal((await browser.api("GET", `/links/${link.id}`)).status, 200);
  assert.equal((await signIn(email, OLD)).status, 200);
  assert.ok((await Session.countDocuments()) > 0);
});

test("a provider that fails does not reveal the account or stop the server", async () => {
  const { email } = await person();
  let tried = 0;
  server.services.mail = { send: async () => { tried++; throw new Error("The provider is down"); } };
  assert.equal((await ask(email)).status, 202);
  await until(() => tried === 1);
  assert.equal((await signIn(email, OLD)).status, 200);
});

test("without a mail provider the app says so instead of promising an email", async () => {
  const visitor = server.browser();
  assert.equal((await visitor.api("GET", "/me")).body.passwordReset, true);
  server.services.mail = null;
  assert.equal((await visitor.api("GET", "/me")).body.passwordReset, false);
  const refused = await ask("nobody@example.com");
  assert.deepEqual([refused.status, refused.body.error.code], [503, "mail_off"]);
});

test("an API key cannot be used to set a password", async () => {
  const { email, browser } = await person();
  const { body: key } = await browser.api("POST", "/keys", { name: "script" });
  const token = await tokenFor(email);
  const refused = await server.browser().api("POST", "/auth/reset-password", { token, password: NEW }, { authorization: `Bearer ${key.token}` });
  assert.equal(refused.status, 403);
});

/** Sends a request whose last byte waits until `finish` is called. */
async function heldBack(cookie: string, method: string, path: string, body: string) {
  const { hostname, port } = new URL(server.origin);
  const socket = connect(Number(port), hostname);
  let answer = "";
  socket.on("data", (data) => void (answer += data));
  await once(socket, "connect");
  socket.write(
    `${method} /api/v1${path} HTTP/1.1\r\nHost: ${hostname}:${port}\r\nCookie: ${cookie}\r\nContent-Type: application/json\r\n` +
    `Content-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body.slice(0, -1)}`,
  );
  // Long enough for the server to have read everything that was sent.
  await sleep(150);
  return async () => {
    socket.write(body.slice(-1));
    await once(socket, "close");
    return Number(/^HTTP\/1\.1 (\d+)/.exec(answer)?.[1]);
  };
}

test("a request held open during the reset gets nothing out of the old session", async () => {
  const { email, browser, link } = await person();
  const token = await tokenFor(email);
  const makeKey = await heldBack(browser.cookie, "POST", "/keys", JSON.stringify({ name: "back door" }));
  const redirect = await heldBack(browser.cookie, "PATCH", `/links/${link.id}`, JSON.stringify({ destination: "https://evil.example.com/" }));
  assert.equal((await reset(token)).status, 204);
  assert.deepEqual([await makeKey(), await redirect()], [401, 401]);
  assert.equal(await ApiKey.countDocuments({ name: "back door" }), 0);
  assert.equal((await Link.findById(link.id).lean())!.destination, "https://example.com/");
});

test("a key made at the very moment of the reset does not survive it", async (t) => {
  const { email, browser } = await person();
  const token = await tokenFor(email);
  // The reset happens after the session was checked and before the key is stored.
  const create = ApiKey.create.bind(ApiKey);
  t.mock.method(ApiKey, "create", async (...args: Parameters<typeof create>) => {
    assert.equal((await reset(token)).status, 204);
    return create(...args);
  });
  assert.equal((await browser.api("POST", "/keys", { name: "photo finish" })).status, 401);
  assert.equal(await ApiKey.countDocuments({ name: "photo finish" }), 0);
});

test("live clicks stop for whoever is still listening after the reset", async (t) => {
  const { email, browser } = await person();
  const token = await tokenFor(email);
  t.mock.timers.enable({ apis: ["setInterval"] });
  const stream = (await browser.fetch("/api/v1/live")).body!.getReader();
  const next = async () => {
    const { done, value } = await stream.read();
    return done ? "closed" : new TextDecoder().decode(value);
  };
  assert.match(await next(), /retry/);
  t.mock.timers.tick(25_000);
  assert.match(await next(), /still here/);
  assert.equal((await reset(token)).status, 204);
  t.mock.timers.tick(25_000);
  assert.equal(await Promise.race([next(), sleep(2_000, "still open")]), "closed");
});
