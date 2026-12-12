import { Logger, ServiceUnavailableException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";

export type OutgoingEmail = {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** What `console` mode logs instead of sending. */
  consoleLine: string;
  /** Names the kind of email in errors and logs. */
  label: string;
  /** Extra headers, such as List-Unsubscribe on notification emails. */
  headers?: Record<string, string>;
};

/**
 * One delivery path for every email the API sends (verification codes, invitations, password
 * resets, notification emails). `EMAIL_DELIVERY_MODE=console` logs instead of sending and is
 * refused under NODE_ENV=production, so a misconfigured deploy fails loudly instead of silently
 * dropping mail; `resend` posts to Resend with `RESEND_API_KEY` and `EMAIL_FROM`.
 */
export async function sendEmail(
  config: ConfigService,
  logger: Logger,
  input: OutgoingEmail,
): Promise<void> {
  const mode = (config.get<string>("EMAIL_DELIVERY_MODE") ?? "console").toLowerCase();

  if (mode === "console") {
    if ((config.get<string>("NODE_ENV") ?? "development") === "production") {
      throw new ServiceUnavailableException("Email delivery is not configured");
    }
    logger.log(input.consoleLine);
    return;
  }

  if (mode !== "resend") {
    throw new ServiceUnavailableException("Unsupported email delivery mode");
  }

  const apiKey = config.get<string>("RESEND_API_KEY");
  const from = config.get<string>("EMAIL_FROM");
  if (!apiKey || !from) {
    throw new ServiceUnavailableException("Email delivery is not configured");
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [input.to],
      subject: input.subject,
      text: input.text,
      html: input.html,
      ...(input.headers ? { headers: input.headers } : {}),
    }),
  });

  if (!response.ok) {
    logger.error(`${input.label} email provider returned HTTP ${response.status}`);
    throw new ServiceUnavailableException(`${input.label} email could not be sent`);
  }
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const replacements: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;",
    };
    return replacements[char] ?? char;
  });
}

/** The web app's address, for links in emails. */
export function publicWebUrl(config: ConfigService): string {
  return (config.get<string>("PUBLIC_WEB_URL") ?? "http://localhost:3000").replace(/\/$/, "");
}
