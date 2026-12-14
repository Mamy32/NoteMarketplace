import { Resend } from 'resend';
import type { Logger } from 'pino';
import type { Env } from '../../config/env.js';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailSender {
  readonly name: string;
  send(msg: EmailMessage): Promise<void>;
}

export class ResendEmailSender implements EmailSender {
  readonly name = 'resend';
  private client: Resend;
  constructor(apiKey: string, private from: string) {
    this.client = new Resend(apiKey);
  }
  async send(msg: EmailMessage) {
    const { error } = await this.client.emails.send({ from: this.from, to: msg.to, subject: msg.subject, html: msg.html, text: msg.text });
    if (error) throw new Error(`Resend rejected the email: ${error.message}`);
  }
}

/** Development only: prints the email (including links) to the server log instead of sending it. */
export class ConsoleEmailSender implements EmailSender {
  readonly name = 'console';
  constructor(private log: Logger) {}
  async send(msg: EmailMessage) {
    this.log.warn({ to: msg.to, subject: msg.subject }, `[DEV EMAIL - NOT SENT]\n${msg.text}`);
  }
}

/** Tests: keeps messages in memory. */
export class MemoryEmailSender implements EmailSender {
  readonly name = 'memory';
  sent: EmailMessage[] = [];
  async send(msg: EmailMessage) {
    this.sent.push(msg);
  }
  last(to?: string) {
    const list = to ? this.sent.filter((m) => m.to === to) : this.sent;
    return list[list.length - 1];
  }
}

export function createEmailSender(env: Env, log: Logger): EmailSender {
  if (env.EMAIL_PROVIDER === 'resend') return new ResendEmailSender(env.RESEND_API_KEY!, env.EMAIL_FROM);
  if (env.EMAIL_PROVIDER === 'memory') return new MemoryEmailSender();
  return new ConsoleEmailSender(log);
}
