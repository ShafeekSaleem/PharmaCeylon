import { Logger } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { EmailDeliveryError, sendEmail, type OutgoingEmail } from "./send-email";

const email: OutgoingEmail = {
  to: "someone@example.com",
  subject: "Hello",
  text: "Hi",
  html: "<p>Hi</p>",
  consoleLine: "console line",
  label: "Test",
};

function configWith(settings: Record<string, string>) {
  return { get: (key: string) => settings[key] } as unknown as ConfigService;
}

const resend = configWith({
  EMAIL_DELIVERY_MODE: "resend",
  RESEND_API_KEY: "key",
  EMAIL_FROM: "PharmaCeylon <no-reply@example.com>",
});

describe("sendEmail", () => {
  const logger = new Logger("test");
  let fetchMock: jest.Mock;

  beforeEach(() => {
    jest.spyOn(logger, "error").mockImplementation(() => undefined);
    jest.spyOn(logger, "log").mockImplementation(() => undefined);
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it("sends the idempotency key and returns the provider's message id", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ id: "msg-1" }) });

    const result = await sendEmail(resend, logger, email, { idempotencyKey: "email-outbox/row-1" });

    expect(result).toEqual({ messageId: "msg-1" });
    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers["Idempotency-Key"]).toBe("email-outbox/row-1");
  });

  it("counts a send with an unreadable body as sent", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, text: async () => "" });
    await expect(sendEmail(resend, logger, email)).resolves.toEqual({ messageId: null });
  });

  it.each([
    [429, true],
    [500, true],
    [503, true],
    [400, false],
    [403, false],
    [422, false],
  ])("marks HTTP %i as retryable=%s", async (status, retryable) => {
    fetchMock.mockResolvedValue({ ok: false, status, text: async () => "" });
    const error = await sendEmail(resend, logger, email).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(EmailDeliveryError);
    expect((error as EmailDeliveryError).retryable).toBe(retryable);
    expect((error as EmailDeliveryError).getStatus()).toBe(503);
  });

  it("treats a network failure as retryable", async () => {
    fetchMock.mockRejectedValue(new Error("socket hang up"));
    const error = await sendEmail(resend, logger, email).catch((caught: unknown) => caught);
    expect((error as EmailDeliveryError).retryable).toBe(true);
  });

  it("logs instead of sending in console mode", async () => {
    const result = await sendEmail(configWith({ EMAIL_DELIVERY_MODE: "console" }), logger, email);
    expect(result).toEqual({ messageId: null });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logger.log).toHaveBeenCalledWith("console line");
  });

  it("refuses console mode in production", async () => {
    const config = configWith({ EMAIL_DELIVERY_MODE: "console", NODE_ENV: "production" });
    const error = await sendEmail(config, logger, email).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(EmailDeliveryError);
    expect((error as EmailDeliveryError).retryable).toBe(false);
  });

  it("refuses an unknown delivery mode", async () => {
    const error = await sendEmail(configWith({ EMAIL_DELIVERY_MODE: "pigeon" }), logger, email).catch(
      (caught: unknown) => caught,
    );
    expect((error as Error).message).toBe("Unsupported email delivery mode");
  });
});
