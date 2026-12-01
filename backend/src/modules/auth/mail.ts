import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import nodemailer from "nodemailer";
import { frontendOrigin } from "../../middleware/trustedOrigin.js";

export function mailConfiguration() {
  const mode = process.env.MAIL_MODE ?? (process.env.NODE_ENV === "production" ? "" : "capture");
  if (mode === "capture" && process.env.NODE_ENV !== "production") return { mode } as const;
  if (mode === "brevo" && process.env.BREVO_API_KEY &&
      process.env.MAIL_FROM && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(process.env.MAIL_FROM)) {
    return { mode, key: process.env.BREVO_API_KEY, from: process.env.MAIL_FROM } as const;
  }
  if (mode !== "smtp" || !process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASSWORD ||
      !process.env.MAIL_FROM || !Number.isInteger(Number(process.env.SMTP_PORT)) || Number(process.env.SMTP_PORT) < 1) {
    throw new Error("Configure SMTP or Brevo HTTPS transport before starting authentication.");
  }
  return { mode, host: process.env.SMTP_HOST, user: process.env.SMTP_USER, password: process.env.SMTP_PASSWORD,
    from: process.env.MAIL_FROM, port: Number(process.env.SMTP_PORT), secure: process.env.SMTP_SECURE === "true" } as const;
}

async function deliver(to: string, subject: string, text: string) {
  const config = mailConfiguration();
  if (config.mode === "capture") {
    const dir = resolve(".local-mail");
    await mkdir(dir, { recursive: true });
    await writeFile(resolve(dir, `${Date.now()}-${randomUUID()}.json`), JSON.stringify({ to, subject, text }), { mode: 0o600, flag: "wx" });
    return;
  }
  if (config.mode === "brevo") {
    let response: Response;
    try {
      response = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "Content-Type": "application/json", "api-key": config.key },
        body: JSON.stringify({ sender: { email: config.from }, to: [{ email: to }], subject, textContent: text }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new Error("Email delivery unavailable");
    }
    if (!response.ok) throw new Error("Email delivery unavailable");
    return;
  }
  const transport = nodemailer.createTransport({ host: config.host, port: config.port, secure: config.secure,
    requireTLS: process.env.NODE_ENV === "production" && !["localhost", "127.0.0.1", "::1"].includes(config.host),
    auth: { user: config.user, pass: config.password } });
  await transport.sendMail({ from: config.from, to, subject, text });
}

export async function sendAccountMail(to: string, kind: "verify" | "reset" | "changed", token?: string) {
  const subject = kind === "verify" ? "Verify your CAFlow email" : kind === "reset" ? "Reset your CAFlow password" : "Your CAFlow password changed";
  const link = token ? `${frontendOrigin()}/${kind === "verify" ? "verify-email" : "reset-password"}#token=${encodeURIComponent(token)}` : "";
  const text = kind === "changed" ? "Your CAFlow password was changed. If this was not you, contact your administrator immediately."
    : `${subject}. Open this link: ${link}\nThis link expires in ${kind === "verify" ? "24 hours" : "15 minutes"}.`;
  await deliver(to, subject, text);
}

export async function sendInvitationMail(to: string, businessName: string, token: string) {
  const link = `${frontendOrigin()}/accept-invitation#token=${encodeURIComponent(token)}`;
  await deliver(to, "CAFlow team invitation", `You were invited to join ${businessName} on CAFlow. Open this link: ${link}\nThis link expires in 7 days. Sign in with this email address and verify it before accepting.`);
}
