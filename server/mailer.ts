import nodemailer from 'nodemailer';

export interface EmailSendResult {
  configured: boolean;
  sent: boolean;
  messageId?: string;
  error?: string;
}

export interface SmtpVerifyResult {
  configured: boolean;
  ok: boolean;
  host: string | null;
  port: number | null;
  secure: boolean;
  from_configured: boolean;
  error?: string;
}

export function isSmtpConfigured(): boolean {
  return Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
}

export function getAppBaseUrl(requestOrigin?: string): string {
  const envUrl = process.env.APP_BASE_URL?.trim() || process.env.APP_URL?.trim();
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  if (requestOrigin && /^https?:\/\//i.test(requestOrigin)) {
    return requestOrigin.replace(/\/+$/, '');
  }
  return 'http://localhost:3000';
}

export function sanitizeSmtpError(err: unknown): string {
  let msg = err instanceof Error ? err.message : String(err || 'Unable to communicate with SMTP server.');
  const secrets = [process.env.SMTP_PASS?.trim(), process.env.SMTP_USER?.trim()].filter(
    (s): s is string => Boolean(s && s.length > 0)
  );
  for (const secret of secrets) {
    msg = msg.split(secret).join('[REDACTED]');
    const b64 = Buffer.from(secret, 'utf8').toString('base64');
    if (b64.length >= 6) {
      msg = msg.split(b64).join('[REDACTED]');
    }
  }
  return msg.slice(0, 300);
}

function getSmtpConnectionOptions() {
  const host = process.env.SMTP_HOST?.trim() || '';
  const port = Number(process.env.SMTP_PORT || 587);
  const secure =
    String(process.env.SMTP_SECURE || '').trim().toLowerCase() === 'true' || port === 465;
  const user = process.env.SMTP_USER?.trim() || '';
  const pass = process.env.SMTP_PASS?.trim() || '';
  return { host, port, secure, user, pass };
}

function createTransporter() {
  const { host, port, secure, user, pass } = getSmtpConnectionOptions();

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
}

export async function verifySmtpConnection(): Promise<SmtpVerifyResult> {
  if (!isSmtpConfigured()) {
    return {
      configured: false,
      ok: false,
      host: process.env.SMTP_HOST?.trim() || null,
      port: process.env.SMTP_PORT ? Number(process.env.SMTP_PORT) : null,
      secure: String(process.env.SMTP_SECURE || '').trim().toLowerCase() === 'true',
      from_configured: Boolean(process.env.SMTP_FROM?.trim()),
      error: 'SMTP environment variables (SMTP_HOST, SMTP_USER, SMTP_PASS) are not configured on the server.',
    };
  }

  const { host, port, secure } = getSmtpConnectionOptions();
  try {
    const transporter = createTransporter();
    await transporter.verify();
    return {
      configured: true,
      ok: true,
      host,
      port,
      secure,
      from_configured: Boolean(process.env.SMTP_FROM?.trim()),
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      host,
      port,
      secure,
      from_configured: Boolean(process.env.SMTP_FROM?.trim()),
      error: sanitizeSmtpError(err),
    };
  }
}

export async function sendAppEmail(options: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}): Promise<EmailSendResult> {
  if (!isSmtpConfigured()) {
    return {
      configured: false,
      sent: false,
      error: 'SMTP email service is not configured on the server.',
    };
  }

  try {
    const transporter = createTransporter();
    const from =
      process.env.SMTP_FROM?.trim() ||
      `SARADHA GANGADHARAN COLLEGE - Campus Resource Hub <${process.env.SMTP_USER?.trim()}>`;
    const info = await transporter.sendMail({
      from,
      to: options.to,
      subject: options.subject,
      text: options.text,
      html: options.html,
    });
    return { configured: true, sent: true, messageId: info?.messageId };
  } catch (err) {
    return {
      configured: true,
      sent: false,
      error: sanitizeSmtpError(err),
    };
  }
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
