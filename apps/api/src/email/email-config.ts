import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

type Config = Pick<ConfigService, "get">;

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1", "[::1]"]);

/**
 * Why email can't be sent from this deployment, or null when it can. Outside production the
 * `console` mode is fine (it logs). In production every email needs Resend, a key, a sender, and
 * a public web address that isn't this machine, or links in emails lead nowhere.
 */
export function emailConfigProblem(config: Config): string | null {
  const production = (config.get<string>("NODE_ENV") ?? "development") === "production";
  const mode = (config.get<string>("EMAIL_DELIVERY_MODE") ?? "console").toLowerCase();
  if (!production) {
    return mode === "console" || mode === "resend" ? null : `Unsupported EMAIL_DELIVERY_MODE "${mode}"`;
  }
  if (mode !== "resend") return "Production needs EMAIL_DELIVERY_MODE=resend";
  if (!config.get<string>("RESEND_API_KEY")) return "Production needs RESEND_API_KEY";
  if (!config.get<string>("EMAIL_FROM")) return "Production needs EMAIL_FROM";
  const url = config.get<string>("PUBLIC_WEB_URL");
  if (!url) return "Production needs PUBLIC_WEB_URL (the web app's address, used in email links)";
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return `PUBLIC_WEB_URL "${url}" is not a web address`;
  }
  if (LOCAL_HOSTS.has(host)) return `PUBLIC_WEB_URL "${url}" points at this machine`;
  return null;
}

/**
 * Fail-closed start for real deployments (N1 review M2): under NODE_ENV=production the API
 * refuses to start while email can't be sent, instead of quietly failing every verification
 * code, invitation, password reset and critical alert. `EMAIL_REQUIRED=false` lets a local
 * Docker release run without email; the notification email sender then stays idle.
 */
@Injectable()
export class EmailConfigStartupValidator implements OnModuleInit {
  private readonly logger = new Logger(EmailConfigStartupValidator.name);

  constructor(private readonly config: ConfigService) {}

  onModuleInit(): void {
    const problem = emailConfigProblem(this.config);
    if (!problem) return;
    const production = (this.config.get<string>("NODE_ENV") ?? "development") === "production";
    if (production && this.config.get<string>("EMAIL_REQUIRED") !== "false") {
      throw new Error(`Email is not configured: ${problem}. Set EMAIL_REQUIRED=false only for a local release.`);
    }
    this.logger.warn(`Email is not configured: ${problem}. Emails will not be sent.`);
  }
}
