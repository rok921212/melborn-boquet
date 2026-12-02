import { Resend } from "resend";
import { env } from "./env.js";
import { logger } from "./logger.js";

export interface EmailMessage {
  to: string | string[];
  subject: string;
  html: string;
  text: string;
}

let resend: Resend | null = null;

/** Sent emails in test/dev-without-key mode, so tests can assert on them. */
export const outbox: EmailMessage[] = [];

/**
 * Sends through Resend when RESEND_API_KEY is set; otherwise logs the email.
 * Never throws: a failed email must not fail a payment webhook or an order update.
 */
export async function sendEmail(msg: EmailMessage): Promise<void> {
  if (!env.RESEND_API_KEY) {
    outbox.push(msg);
    if (outbox.length > 200) outbox.shift();
    logger.info({ to: msg.to, subject: msg.subject }, "Email (not sent: RESEND_API_KEY unset)");
    if (env.NODE_ENV === "development") logger.debug(msg.text);
    return;
  }
  try {
    resend ??= new Resend(env.RESEND_API_KEY);
    const { error } = await resend.emails.send({
      from: env.EMAIL_FROM,
      to: msg.to,
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
    });
    if (error) logger.error({ error, subject: msg.subject }, "Email send failed");
  } catch (err) {
    logger.error({ err, subject: msg.subject }, "Email send failed");
  }
}
