import type { ConfigService } from "@nestjs/config";
import {
  DESKTOP_APP_OWNER_TEXT,
  DESKTOP_APP_STAFF_TEXT,
  VerificationEmailService,
} from "./verification-email.service";

describe("VerificationEmailService desktop app copy (W3 #65)", () => {
  const settings: Record<string, string> = {
    EMAIL_DELIVERY_MODE: "resend",
    RESEND_API_KEY: "key",
    EMAIL_FROM: "PharmaCeylon <no-reply@example.com>",
    PUBLIC_WEB_URL: "https://app.example.com",
  };
  const config = {
    get: (key: string) => settings[key],
  } as unknown as ConfigService;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    fetchMock = jest
      .fn()
      .mockResolvedValue({ ok: true, status: 200, text: async () => "" });
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  const sentBody = () =>
    JSON.parse(fetchMock.mock.calls[0][1].body as string) as {
      text: string;
      html: string;
    };

  it("tells a new owner that counters run on PharmaCeylon POS", async () => {
    await new VerificationEmailService(config).sendOwnerVerification({
      email: "owner@example.com",
      firstName: "Asha",
      code: "123456",
    });
    const body = sentBody();
    expect(body.text).toContain(DESKTOP_APP_OWNER_TEXT);
    expect(body.html).toContain(DESKTOP_APP_OWNER_TEXT);
  });

  it("tells invited staff they sign in at the counter in PharmaCeylon POS", async () => {
    await new VerificationEmailService(config).sendStaffInvitation({
      email: "staff@example.com",
      fullName: "Nimal",
      pharmacyName: "City Pharmacy",
      invitedByName: "Asha",
      token: "t",
    });
    const body = sentBody();
    expect(body.text).toContain(DESKTOP_APP_STAFF_TEXT);
    expect(body.html).toContain(DESKTOP_APP_STAFF_TEXT);
  });
});
