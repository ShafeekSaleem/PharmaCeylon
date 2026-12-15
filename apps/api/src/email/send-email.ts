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

export type SendOptions = {
  /** Sent as the provider's idempotency key, so a retried send is delivered once. */
  idempotencyKey?: string;
};

export type SendResult = {
  /** The provider's id for the message, when it gives one (none in `console` mode). */
  messageId: string | null;
};

/**
 * A send that did not go out. `retryable` is false when sending the same email again cannot
 * work (the provider rejected the request itself, such as an invalid address or an unverified
 * sender), and true for outages, rate limits and network errors. The HTTP status stays 503, so
 * request paths that send straight away behave as before.
 */
export class EmailDeliveryError extends ServiceUnavailableException {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

/**
 * One email provider. Only Resend exists today; another (Amazon SES, ZeptoMail) is one more
 * entry in `EMAIL_PROVIDERS`, named by `EMAIL_DELIVERY_MODE`.
 */
export type EmailProvider = (
  config: ConfigService,
  logger: Logger,
  input: OutgoingEmail,
  options: SendOptions,
) => Promise<SendResult>;

const resendProvider: EmailProvider = async (config, logger, input, options) => {
  const apiKey = config.get<string>("RESEND_API_KEY");
  const from = config.get<string>("EMAIL_FROM");
  if (!apiKey || !from) {
    throw new EmailDeliveryError("Email delivery is not configured", false);
  }

  let response: Response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        ...(options.idempotencyKey ? { "Idempotency-Key": options.idempotencyKey } : {}),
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
  } catch {
    logger.error(`${input.label} email provider could not be reached`);
    throw new EmailDeliveryError(`${input.label} email could not be sent`, true);
  }

  if (!response.ok) {
    logger.error(`${input.label} email provider returned HTTP ${response.status}`);
    // 429 and 5xx are worth another try; any other 4xx is a request the provider will refuse again.
    const retryable = response.status === 429 || response.status >= 500;
    throw new EmailDeliveryError(`${input.label} email could not be sent`, retryable);
  }

  return { messageId: await messageIdFrom(response) };
};

/** Resend answers `{ "id": "..." }`. A body that can't be read still counts as sent. */
async function messageIdFrom(response: Response): Promise<string | null> {
  if (typeof response.json !== "function") return null;
  try {
    const body = (await response.json()) as { id?: unknown } | null;
    return typeof body?.id === "string" ? body.id.slice(0, 120) : null;
  } catch {
    return null;
  }
}

export const EMAIL_PROVIDERS: Record<string, EmailProvider> = {
  resend: resendProvider,
};

/**
 * One delivery path for every email the API sends (verification codes, invitations, password
 * resets, notification emails). `EMAIL_DELIVERY_MODE=console` logs instead of sending and is
 * refused under NODE_ENV=production, so a misconfigured deploy fails loudly instead of silently
 * dropping mail; any other mode names a provider in `EMAIL_PROVIDERS`.
 */
export async function sendEmail(
  config: ConfigService,
  logger: Logger,
  input: OutgoingEmail,
  options: SendOptions = {},
): Promise<SendResult> {
  const mode = (config.get<string>("EMAIL_DELIVERY_MODE") ?? "console").toLowerCase();

  if (mode === "console") {
    if ((config.get<string>("NODE_ENV") ?? "development") === "production") {
      throw new EmailDeliveryError("Email delivery is not configured", false);
    }
    logger.log(input.consoleLine);
    return { messageId: null };
  }

  const provider = EMAIL_PROVIDERS[mode];
  if (!provider) {
    throw new EmailDeliveryError("Unsupported email delivery mode", false);
  }
  return provider(config, logger, input, options);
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
