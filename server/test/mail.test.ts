import assert from "node:assert/strict";
import { createServer, type AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { resetEmail } from "../src/api/resetEmail.ts";
import { loadConfig } from "../src/config.ts";
import { createMailer, smtpMailer } from "../src/lib/mail.ts";

const MESSAGE = { to: "person@example.com", subject: "Hello", text: "Plain text", html: "<p>Rich text</p>" };
const FROM = "sender@example.com";

/** Just enough of an SMTP server to accept one message, or to refuse it where a test says so. */
async function mailServer(t: TestContext, refuse: Record<string, string> = {}) {
  const heard: string[] = [];
  const server = createServer((socket) => {
    let inMessage = false;
    let pending = "";
    socket.on("error", () => {});
    socket.write("220 mail.test ESMTP\r\n");
    socket.on("data", (data) => {
      pending += data.toString();
      for (let end; (end = pending.indexOf("\r\n")) >= 0; ) {
        const line = pending.slice(0, end);
        pending = pending.slice(end + 2);
        heard.push(line);
        if (inMessage && line !== ".") continue;
        const verb = line.split(" ")[0]!.toUpperCase();
        const answer = refuse[verb] ?? ({ EHLO: "250-mail.test\r\n250 AUTH PLAIN", AUTH: "235 Welcome", DATA: "354 Go on" }[verb] ?? "250 OK");
        inMessage = verb === "DATA" && answer.startsWith("354");
        socket.write(`${answer}\r\n`);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return { heard, address: `127.0.0.1:${(server.address() as AddressInfo).port}` };
}

test("a message goes out with the login and the address from the settings", async (t) => {
  const { heard, address } = await mailServer(t);
  // The login of a mail provider is often an address itself, so its @ arrives as %40.
  await smtpMailer({ url: `smtp://login%40relay.test:secret-key@${address}?requireTLS=false`, from: FROM }).send(MESSAGE);
  const login = heard.find((line) => line.startsWith("AUTH PLAIN "))!.split(" ")[2]!;
  assert.equal(Buffer.from(login, "base64").toString(), "\0login@relay.test\0secret-key");
  assert.ok(heard.some((line) => line.startsWith("MAIL FROM:<sender@example.com>")));
  assert.ok(heard.includes("RCPT TO:<person@example.com>"));
  for (const line of ["From: Wasla <sender@example.com>", "To: person@example.com", "Subject: Hello", "Plain text", "<p>Rich text</p>"]) {
    assert.ok(heard.includes(line), line);
  }
});

test("the login is never sent over a connection that is not encrypted", async (t) => {
  const { heard, address } = await mailServer(t, { STARTTLS: "502 Not here" });
  await assert.rejects(smtpMailer({ url: `smtp://login:secret-key@${address}`, from: FROM }).send(MESSAGE));
  assert.ok(heard.includes("STARTTLS"));
  assert.ok(!heard.some((line) => line.startsWith("AUTH")));
});

test("a refusal names the server's reason, and never the key or the person", async (t) => {
  const { address } = await mailServer(t, { RCPT: "550 5.7.1 <person@example.com> sender is not verified" });
  const url = `smtp://login:secret-key@${address}?requireTLS=false`;
  await assert.rejects(smtpMailer({ url, from: FROM }).send(MESSAGE), (error: Error) => {
    assert.match(error.message, /sender is not verified/);
    assert.doesNotMatch(error.message, /secret-key|person@/);
    return true;
  });
});

test("a refusal that quotes the message does not put a working reset link in the log", async (t) => {
  const { address } = await mailServer(t, { DATA: "554 Blocked: https://wasla.example/app/account/reset#pZj6M-lkHB_c2Mf1HD90uOsvZgll6q91gFVT3CuqSrw" });
  await assert.rejects(smtpMailer({ url: `smtp://${address}?requireTLS=false`, from: FROM }).send(MESSAGE), (error: Error) => {
    assert.match(error.message, /Blocked: https:\/\/wasla\.example/);
    assert.doesNotMatch(error.message, /pZj6M/);
    return true;
  });
});

test("a server that never answers is given up on", async (t) => {
  const silent = createServer((socket) => void socket.on("error", () => {}));
  await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
  t.after(() => silent.close());
  const url = `smtp://127.0.0.1:${(silent.address() as AddressInfo).port}`;
  await assert.rejects(smtpMailer({ url, from: FROM }, { timeoutMs: 100 }).send(MESSAGE));
});

test("production has no mail until both settings are there, and half of them is refused", () => {
  const production = { NODE_ENV: "production", APP_SECRET: "x".repeat(32) };
  const SMTP_URL = "smtp://login:secret-key@relay.test:2525?requireTLS=true";
  assert.equal(createMailer(loadConfig(production)), null);
  assert.ok(createMailer(loadConfig({ ...production, SMTP_URL, MAIL_FROM: FROM })));
  assert.throws(() => loadConfig({ ...production, SMTP_URL }), /MAIL_FROM/);
  assert.throws(() => loadConfig({ ...production, MAIL_FROM: FROM }), /SMTP_URL/);
  assert.throws(() => loadConfig({ ...production, SMTP_URL, MAIL_FROM: "not an address" }), /MAIL_FROM/);
});

test("a mail address that cannot work stops the start, without repeating the key", () => {
  for (const SMTP_URL of ["https://login:secret-key@relay.test", "smtp-relay.test:2525", "smtp://login@relay.test:secret-key@relay.test:x"]) {
    assert.throws(() => loadConfig({ SMTP_URL, MAIL_FROM: FROM }), (error: Error) => {
      assert.match(error.message, /SMTP_URL/);
      assert.doesNotMatch(error.message, /secret-key/);
      return true;
    });
  }
});

test("on a developer's machine messages go to the log", () => {
  assert.ok(createMailer(loadConfig({})));
});

test("the reset email reads correctly in both languages and carries the link as text and as a button", () => {
  const link = "https://wasla.example/app/account/reset#a_token-123";
  const english = resetEmail("person@example.com", link, "en");
  const arabic = resetEmail("person@example.com", link, "ar");
  for (const email of [english, arabic]) {
    assert.equal(email.to, "person@example.com");
    assert.ok(email.text.includes(link));
    assert.ok(email.html.includes(`href="${link}"`));
    assert.ok(email.subject.length > 0 && !email.subject.includes("\n"));
  }
  assert.match(english.html, /<html lang="en" dir="ltr">/);
  assert.match(arabic.html, /<html lang="ar" dir="rtl">/);
  assert.match(arabic.subject, /كلمة مرور/);
});
