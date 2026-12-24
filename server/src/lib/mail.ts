import { createTransport } from "nodemailer";
import type { Config } from "../config.ts";
import { log } from "./log.ts";

export interface Email {
  to: string;
  subject: string;
  text: string;
  html: string;
}
export interface Mailer {
  send(email: Email): Promise<void>;
}

/** Null when this server cannot send email. Whatever depends on it is then switched off and hidden. */
export function createMailer({ mail, production }: Config): Mailer | null {
  if (mail) return smtpMailer(mail);
  return production ? null : logMailer;
}

/** For trying things out without a mail account. Never used in production: whoever reads the log could use the links. */
const logMailer: Mailer = {
  async send({ to, subject, text }) {
    log("info", "Email is not set up, so this message was not sent", { to, subject, text });
  },
};

export function smtpMailer({ url, from }: { url: string; from: string }, { timeoutMs = 20_000 } = {}): Mailer {
  // Settings in the address win, so ?requireTLS=false still allows a local mail catcher.
  const transport = createTransport({ requireTLS: true, url });
  return {
    async send(email) {
      try {
        await transport.sendMail({ ...email, from: { name: "Wasla", address: from }, signal: AbortSignal.timeout(timeoutMs) });
      } catch (error) {
        // Mail servers like to repeat the recipient or the link in their refusals, and this ends up in the log.
        const { code = "unknown", message } = error as { code?: string; message: string };
        throw new Error(`${code}: ${message.replace(/[^\s<>]+@[^\s<>]+/g, "[address]").replace(/#[\w-]+/g, "#[token]")}`);
      }
    },
  };
}
