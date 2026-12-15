import type { ConfigService } from "@nestjs/config";
import {
  EmailOutboxService,
  OUTBOX_BACKOFF_MS,
  OUTBOX_MAX_ATTEMPTS,
} from "./email-outbox.service";
import type { OutgoingEmail } from "./send-email";

const email: OutgoingEmail = {
  to: "nimal@example.com",
  subject: "You're invited",
  text: "Accept: https://app.example.com/invite/secret",
  html: "<p>Accept</p>",
  consoleLine: "Staff invitation for nimal@example.com",
  label: "Invitation",
};

const resendSettings: Record<string, string> = {
  EMAIL_DELIVERY_MODE: "resend",
  RESEND_API_KEY: "key",
  EMAIL_FROM: "PharmaCeylon <no-reply@example.com>",
  PUBLIC_WEB_URL: "https://app.example.com",
};

function configWith(settings: Record<string, string>) {
  return { get: (key: string) => settings[key] } as unknown as ConfigService;
}

function dueRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "row-1",
    tenantId: "tenant-1",
    kind: "staff_invitation",
    toAddress: email.to,
    subject: email.subject,
    textBody: email.text,
    htmlBody: email.html,
    headers: null,
    status: "pending",
    attempts: 0,
    ...overrides,
  };
}

describe("EmailOutboxService", () => {
  let prisma: any;
  let fetchMock: jest.Mock;
  const now = new Date("2026-12-15T08:00:00Z");

  beforeEach(() => {
    prisma = {
      emailOutbox: {
        create: jest.fn().mockResolvedValue({ id: "row-1" }),
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };
    fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ id: "msg-1" }) });
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  const service = (settings = resendSettings) => new EmailOutboxService(prisma, configWith(settings));

  describe("enqueue", () => {
    it("queues the email for the pharmacy without sending it", async () => {
      await service().enqueue("tenant-1", "staff_invitation", email);

      expect(prisma.emailOutbox.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            tenantId: "tenant-1",
            kind: "staff_invitation",
            toAddress: email.to,
            textBody: email.text,
            htmlBody: email.html,
          }),
        }),
      );
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("refuses when email can't be sent from this deployment", async () => {
      const production = { NODE_ENV: "production", EMAIL_DELIVERY_MODE: "console" };
      await expect(service(production).enqueue("tenant-1", "staff_invitation", email)).rejects.toThrow(
        "Email delivery is not configured",
      );
      expect(prisma.emailOutbox.create).not.toHaveBeenCalled();
    });

    it("logs straight away in console mode, so links show in the log", async () => {
      await service({ EMAIL_DELIVERY_MODE: "console" }).enqueue("tenant-1", "staff_invitation", email);
      expect(prisma.emailOutbox.create).not.toHaveBeenCalled();
    });
  });

  describe("run", () => {
    it("claims a due row, sends it with its id as idempotency key, and clears the body", async () => {
      prisma.emailOutbox.findMany.mockResolvedValue([dueRow()]);

      const result = await service().run({ now });

      expect(result).toEqual({ sent: 1, retrying: 0, failed: 0 });
      expect(prisma.emailOutbox.updateMany.mock.calls[0][0]).toEqual(
        expect.objectContaining({
          where: { id: "row-1", tenantId: "tenant-1", status: "pending", attempts: 0 },
          data: expect.objectContaining({ status: "sending" }),
        }),
      );
      expect(fetchMock.mock.calls[0][1].headers["Idempotency-Key"]).toBe("email-outbox/row-1");
      const finished = prisma.emailOutbox.updateMany.mock.calls[1][0];
      expect(finished.where).toEqual({ id: "row-1", tenantId: "tenant-1", status: "sending" });
      expect(finished.data).toEqual(
        expect.objectContaining({ status: "sent", providerMessageId: "msg-1", textBody: null, htmlBody: null }),
      );
    });

    it("leaves a row another server already claimed", async () => {
      prisma.emailOutbox.findMany.mockResolvedValue([dueRow()]);
      prisma.emailOutbox.updateMany.mockResolvedValueOnce({ count: 0 });

      const result = await service().run({ now });

      expect(result).toEqual({ sent: 0, retrying: 0, failed: 0 });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("puts a row back with a growing wait after a provider outage", async () => {
      prisma.emailOutbox.findMany.mockResolvedValue([dueRow({ attempts: 1 })]);
      fetchMock.mockResolvedValue({ ok: false, status: 503, text: async () => "" });
      const before = Date.now();

      const result = await service().run({ now });

      expect(result).toEqual({ sent: 0, retrying: 1, failed: 0 });
      const back = prisma.emailOutbox.updateMany.mock.calls[1][0];
      expect(back.data.status).toBe("pending");
      expect(back.data.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(before + OUTBOX_BACKOFF_MS[1]!);
    });

    it("gives up at once when the provider refuses the request itself", async () => {
      prisma.emailOutbox.findMany.mockResolvedValue([dueRow()]);
      fetchMock.mockResolvedValue({ ok: false, status: 422, text: async () => "" });

      const result = await service().run({ now });

      expect(result).toEqual({ sent: 0, retrying: 0, failed: 1 });
      expect(prisma.emailOutbox.updateMany.mock.calls[1][0].data).toEqual(
        expect.objectContaining({ status: "failed", textBody: null, htmlBody: null }),
      );
    });

    it("gives up after the last try", async () => {
      prisma.emailOutbox.findMany.mockResolvedValue([dueRow({ attempts: OUTBOX_MAX_ATTEMPTS - 1 })]);
      fetchMock.mockRejectedValue(new Error("network down"));

      const result = await service().run({ now });

      expect(result).toEqual({ sent: 0, retrying: 0, failed: 1 });
    });

    it("retries a send that was interrupted, until it runs out of tries", async () => {
      prisma.emailOutbox.findMany.mockResolvedValue([
        dueRow({ id: "row-1", status: "sending", attempts: 2 }),
        dueRow({ id: "row-2", status: "sending", attempts: OUTBOX_MAX_ATTEMPTS }),
      ]);

      const result = await service().run({ now });

      expect(result).toEqual({ sent: 1, retrying: 0, failed: 1 });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("stays idle while email can't be sent", async () => {
      const result = await service({ NODE_ENV: "production", EMAIL_DELIVERY_MODE: "console" }).run({ now });
      expect(result).toBeNull();
      expect(prisma.emailOutbox.findMany).not.toHaveBeenCalled();
    });

    it("deletes finished rows older than 90 days", async () => {
      await service().run({ now });

      expect(prisma.emailOutbox.deleteMany).toHaveBeenCalledWith({
        where: {
          status: { in: ["sent", "failed"] },
          createdAt: { lt: new Date(now.getTime() - 90 * 24 * 60 * 60_000) },
        },
      });
    });
  });

  describe("record", () => {
    it("keeps only who, what and the outcome of an email sent straight away", async () => {
      await service().record("tenant-1", "password_reset", email, { messageId: "msg-9" });

      const data = prisma.emailOutbox.create.mock.calls[0][0].data;
      expect(data).toEqual(
        expect.objectContaining({ status: "sent", providerMessageId: "msg-9", toAddress: email.to }),
      );
      expect(data.textBody).toBeUndefined();
      expect(data.htmlBody).toBeUndefined();
    });

    it("never throws", async () => {
      prisma.emailOutbox.create.mockRejectedValue(new Error("db down"));
      await expect(
        service().record("tenant-1", "password_reset", email, { error: new Error("boom") }),
      ).resolves.toBeUndefined();
    });
  });
});
