import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { TenantTransactionContext } from "../prisma/tenant-transaction-context.service";
import { tenantTransactionStorage } from "../prisma/tenant-transaction.store";
import { emailConfigProblem } from "./email-config";
import { EmailDeliveryError, sendEmail, type OutgoingEmail } from "./send-email";

/** How often the outbox is looked at when nothing has just been queued. */
export const DEFAULT_OUTBOX_INTERVAL_MS = 30_000;
/** Emails sent per run. */
export const OUTBOX_BATCH = 50;
/** Tries per email before it is left as failed. */
export const OUTBOX_MAX_ATTEMPTS = 5;
/** Wait before the 2nd, 3rd, 4th and 5th try. */
export const OUTBOX_BACKOFF_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000];
/** A row still "sending" this long after it was claimed was interrupted (the API stopped). */
export const OUTBOX_STUCK_MS = 10 * 60_000;
/** Sent and failed rows are kept this long as a delivery record, then deleted. */
export const OUTBOX_RETENTION_MS = 90 * 24 * 60 * 60_000;
/** How often old rows are deleted. */
export const OUTBOX_PRUNE_EVERY_MS = 60 * 60_000;

/** What the outbox records about each email. Bodies are never part of the record. */
export type EmailKind =
  | "staff_invitation"
  | "password_reset"
  | "password_changed";

type DueRow = {
  id: string;
  tenantId: string;
  kind: string;
  toAddress: string;
  subject: string;
  textBody: string | null;
  htmlBody: string | null;
  headers: Prisma.JsonValue;
  status: string;
  attempts: number;
};

/**
 * The email outbox. Emails that belong to a pharmacy (invitations, security notices) are written
 * to `email_outbox` and sent by this worker, so a provider outage or a restart doesn't lose them:
 * each is tried up to 5 times with growing gaps, and the provider is given the row id as an
 * idempotency key, so a retry after an unclear failure is delivered once.
 *
 * - The body is kept only until the email is sent or given up on, then cleared. Rows stay 90
 *   days as a record of what was sent to whom and when, then are deleted.
 * - A row is claimed through its status and attempt count, so two API servers never send it twice.
 * - Under `EMAIL_DELIVERY_MODE=console` (development) emails are logged straight away instead of
 *   queued, so links still appear in the log.
 * - `EMAIL_OUTBOX_INTERVAL_MS` sets the interval; 0 turns the worker off. Off under Jest.
 *
 * Sign-up verification codes don't belong to a pharmacy yet and stay outside the outbox.
 */
@Injectable()
export class EmailOutboxService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmailOutboxService.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  private rerun = false;
  private lastPrune = 0;
  private lastConfigWarning = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Optional() private readonly tenantTx?: TenantTransactionContext,
  ) {}

  intervalMs(): number {
    const configured = this.config?.get<string>("EMAIL_OUTBOX_INTERVAL_MS");
    if (configured !== undefined && configured !== "") {
      const value = Number(configured);
      return Number.isFinite(value) && value > 0 ? value : 0;
    }
    return process.env.NODE_ENV === "test" ? 0 : DEFAULT_OUTBOX_INTERVAL_MS;
  }

  onModuleInit(): void {
    if (typeof this.prisma?.emailOutbox?.findMany !== "function") return;
    const interval = this.intervalMs();
    if (!interval) return;
    this.timer = setInterval(() => void this.run(), interval);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /**
   * Queues one email for a pharmacy and starts a send in the background. Throws (503) when email
   * can't be sent from this deployment, as sending straight away did, so the person asking learns
   * it now instead of waiting for an email that never comes. Inside a tenant transaction the row
   * is part of it, so it is only queued if the rest of the request commits.
   */
  async enqueue(tenantId: string, kind: EmailKind, email: OutgoingEmail): Promise<void> {
    const problem = emailConfigProblem(this.config);
    if (problem) throw new EmailDeliveryError("Email delivery is not configured", false);

    if (this.mode() === "console") {
      await sendEmail(this.config, this.logger, email);
      return;
    }

    await this.inTenant(tenantId, (db) =>
      db.emailOutbox.create({
        data: {
          tenantId,
          kind,
          toAddress: email.to,
          subject: clip(email.subject, 300),
          textBody: email.text,
          htmlBody: email.html,
          ...(email.headers ? { headers: email.headers } : {}),
        },
        select: { id: true },
      }),
    );
    this.kick();
  }

  /**
   * Records an email that was sent straight away (a password reset, where the person is waiting
   * on the page). Only who, what and the outcome are kept. Never throws: the email already went,
   * or already failed in front of the person.
   */
  async record(
    tenantId: string,
    kind: EmailKind,
    email: Pick<OutgoingEmail, "to" | "subject">,
    outcome: { messageId?: string | null; error?: unknown },
  ): Promise<void> {
    if (this.mode() === "console") return;
    const failed = outcome.error !== undefined;
    try {
      await this.inTenant(tenantId, (db) =>
        db.emailOutbox.create({
          data: {
            tenantId,
            kind,
            toAddress: email.to,
            subject: clip(email.subject, 300),
            status: failed ? "failed" : "sent",
            attempts: 1,
            providerMessageId: outcome.messageId ?? null,
            lastError: failed ? clip(errorText(outcome.error), 300) : null,
            sentAt: failed ? null : new Date(),
          },
          select: { id: true },
        }),
      );
    } catch (error) {
      this.logger.warn(`Could not record a ${kind} email: ${errorText(error)}`);
    }
  }

  /** One pass: sends what is due, then deletes old rows about once an hour. Never throws. */
  async run(opts: { now?: Date } = {}) {
    if (this.running) {
      this.rerun = true;
      return null;
    }
    const problem = emailConfigProblem(this.config);
    if (problem) {
      // Leave everything queued, so it goes out once email is configured.
      if (Date.now() - this.lastConfigWarning > 60 * 60_000) {
        this.lastConfigWarning = Date.now();
        this.logger.error(`Queued emails are paused: ${problem}.`);
      }
      return null;
    }
    this.running = true;
    try {
      return await tenantTransactionStorage.exit(async () => {
        const now = opts.now ?? new Date();
        const result = await this.sendDue(now);
        await this.pruneIfDue(now);
        return result;
      });
    } catch (error) {
      this.logger.error(`Email outbox run failed: ${errorText(error)}`);
      return null;
    } finally {
      this.running = false;
      if (this.rerun) {
        this.rerun = false;
        this.kick();
      }
    }
  }

  /** Sends due rows. Returns how many were sent, put back for a retry, and failed for good. */
  async sendDue(now: Date) {
    /*
     * tenant-scope: system-auth — interval sender across every tenant, not a request path. Each
     * row carries its tenant, and every later write is bound to that tenant.
     */
    const rows: DueRow[] = await this.prisma.emailOutbox.findMany({
      where: {
        // "sending" rows come back here only once their claim has run out (an interrupted send).
        status: { in: ["pending", "sending"] },
        nextAttemptAt: { lte: now },
      },
      orderBy: { nextAttemptAt: "asc" },
      take: OUTBOX_BATCH,
      select: {
        id: true,
        tenantId: true,
        kind: true,
        toAddress: true,
        subject: true,
        textBody: true,
        htmlBody: true,
        headers: true,
        status: true,
        attempts: true,
      },
    });

    const result = { sent: 0, retrying: 0, failed: 0 };
    for (const row of rows) {
      const outcome = await this.sendOne(row, now);
      if (outcome) result[outcome] += 1;
    }
    return result;
  }

  private async sendOne(row: DueRow, now: Date): Promise<"sent" | "retrying" | "failed" | null> {
    // Claim it in the state it was read in, so a second API server leaves it alone.
    const claimed = await this.inTenant(row.tenantId, (db) =>
      db.emailOutbox.updateMany({
        where: { id: row.id, tenantId: row.tenantId, status: row.status, attempts: row.attempts },
        data: {
          status: "sending",
          attempts: { increment: 1 },
          nextAttemptAt: new Date(now.getTime() + OUTBOX_STUCK_MS),
        },
      }),
    );
    if (claimed.count !== 1) return null;
    const attempts = row.attempts + 1;

    if (row.attempts >= OUTBOX_MAX_ATTEMPTS || !row.textBody || !row.htmlBody) {
      await this.finish(row, { status: "failed", lastError: "Gave up: too many interrupted tries or no body" });
      return "failed";
    }

    try {
      const sent = await sendEmail(
        this.config,
        this.logger,
        {
          to: row.toAddress,
          subject: row.subject,
          text: row.textBody,
          html: row.htmlBody,
          headers: headersOf(row.headers),
          label: row.kind,
          consoleLine: `Queued ${row.kind} email to ${row.toAddress}`,
        },
        { idempotencyKey: `email-outbox/${row.id}` },
      );
      await this.finish(row, { status: "sent", providerMessageId: sent.messageId, sentAt: new Date() });
      return "sent";
    } catch (error) {
      const retryable = !(error instanceof EmailDeliveryError) || error.retryable;
      if (retryable && attempts < OUTBOX_MAX_ATTEMPTS) {
        const wait = OUTBOX_BACKOFF_MS[Math.min(attempts - 1, OUTBOX_BACKOFF_MS.length - 1)]!;
        await this.inTenant(row.tenantId, (db) =>
          db.emailOutbox.updateMany({
            where: { id: row.id, tenantId: row.tenantId, status: "sending" },
            data: {
              status: "pending",
              nextAttemptAt: new Date(Date.now() + wait),
              lastError: clip(errorText(error), 300),
            },
          }),
        );
        return "retrying";
      }
      await this.finish(row, { status: "failed", lastError: clip(errorText(error), 300) });
      this.logger.error(`A ${row.kind} email was given up after ${attempts} tries: ${errorText(error)}`);
      return "failed";
    }
  }

  /** Marks a claimed row done and clears its body, which may hold a link that signs someone in. */
  private finish(
    row: DueRow,
    data: { status: "sent" | "failed"; providerMessageId?: string | null; sentAt?: Date; lastError?: string },
  ) {
    return this.inTenant(row.tenantId, (db) =>
      db.emailOutbox.updateMany({
        where: { id: row.id, tenantId: row.tenantId, status: "sending" },
        data: { ...data, textBody: null, htmlBody: null, headers: Prisma.DbNull },
      }),
    );
  }

  private async pruneIfDue(now: Date) {
    if (now.getTime() - this.lastPrune < OUTBOX_PRUNE_EVERY_MS) return;
    this.lastPrune = now.getTime();
    const before = new Date(now.getTime() - OUTBOX_RETENTION_MS);
    // tenant-scope: system-auth — retention job across every tenant; deletes only finished rows past 90 days.
    const removed = await this.prisma.emailOutbox.deleteMany({
      where: { status: { in: ["sent", "failed"] }, createdAt: { lt: before } },
    });
    if (removed.count) this.logger.log(`Deleted ${removed.count} email records older than 90 days`);
  }

  /** Starts a run soon, without waiting for the interval. Off when the worker is off. */
  private kick() {
    if (!this.intervalMs()) return;
    const handle = setImmediate(() => void this.run());
    handle.unref?.();
  }

  private mode() {
    return (this.config.get<string>("EMAIL_DELIVERY_MODE") ?? "console").toLowerCase();
  }

  /** Runs one pharmacy's writes in its tenant transaction (plain calls in unit tests). */
  private inTenant<T>(
    tenantId: string,
    work: (db: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.tenantTx ? this.tenantTx.run({ tenantId }, (client) => work(client)) : work(this.prisma);
  }
}

function headersOf(value: Prisma.JsonValue): Record<string, string> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const headers: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string") headers[key] = entry;
  }
  return Object.keys(headers).length ? headers : undefined;
}

function clip(value: string, length: number) {
  return value.length > length ? value.slice(0, length) : value;
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
