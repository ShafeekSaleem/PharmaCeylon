import type { ErrorEvent } from "@sentry/react-native";
import { crashReportingDsn } from "./index";
import { maskText, pathOnly, scrubBreadcrumb, scrubEvent } from "./scrub";

jest.mock("@sentry/react-native", () => ({
  init: jest.fn(),
  wrap: (c: unknown) => c,
}));

describe("crash report scrubbing (M2 Phase 4)", () => {
  it("masks amounts, phone numbers, ids and email addresses, and keeps short numbers", () => {
    expect(
      maskText(
        "Refund of 2,450.00 for 0771234567 by nimal@example.lk on 3f2b1c9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f failed with 409 after 2 tries",
      ),
    ).toBe("Refund of # for # by [email] on [id] failed with # after 2 tries");
  });

  it("keeps an address's path and drops its query string", () => {
    expect(pathOnly("https://api.example.com/api/v1/refunds/123/approve?reason=x#top")).toBe(
      "https://api.example.com/api/v1/refunds/#/approve",
    );
  });

  it("removes the person, request details and extra data, and masks the error", () => {
    const event = {
      user: { id: "u1", email: "owner@example.lk" },
      extra: { body: "anything" },
      server_name: "phone",
      request: {
        url: "https://api.example.com/api/v1/sales?from=2026-12-01",
        data: { amount: 5000 },
        headers: { authorization: "Bearer secret" },
        cookies: { a: "b" },
      },
      message: "Customer 0779876543",
      exception: {
        values: [
          {
            type: "ApiError",
            value: "Total 12500.50 is over the limit",
            stacktrace: {
              frames: [{ filename: "app.js", vars: { total: 12500 } }],
            },
          },
        ],
      },
      breadcrumbs: [
        { category: "console", message: "token abc" },
        {
          category: "navigation",
          data: { from: "/alerts?open=42", to: "/decide?id=9" },
        },
      ],
    } as unknown as ErrorEvent;

    const scrubbed = scrubEvent(event);

    expect(scrubbed.user).toBeUndefined();
    expect(scrubbed.extra).toBeUndefined();
    expect(scrubbed.server_name).toBeUndefined();
    expect(scrubbed.request).toEqual({
      url: "https://api.example.com/api/v1/sales",
    });
    expect(scrubbed.message).toBe("Customer #");
    expect(scrubbed.exception?.values?.[0].value).toBe("Total # is over the limit");
    expect(scrubbed.exception?.values?.[0].stacktrace?.frames?.[0]).toEqual({
      filename: "app.js",
    });
    expect(scrubbed.breadcrumbs).toEqual([
      {
        type: undefined,
        category: "navigation",
        level: undefined,
        timestamp: undefined,
        data: { from: "/alerts", to: "/decide" },
      },
    ]);
  });

  it("keeps a network call's method, path and status only", () => {
    expect(
      scrubBreadcrumb({
        category: "fetch",
        type: "http",
        data: {
          method: "POST",
          url: "https://api.example.com/api/v1/refunds/77/reject?x=1",
          status_code: 409,
          request_body: '{"reason":"Customer asked"}',
        },
      }),
    ).toEqual({
      type: "http",
      category: "fetch",
      level: undefined,
      timestamp: undefined,
      data: {
        method: "POST",
        url: "https://api.example.com/api/v1/refunds/77/reject",
        status_code: 409,
      },
    });
  });

  it("is off without an https DSN", () => {
    expect(crashReportingDsn(undefined)).toBeNull();
    expect(crashReportingDsn("  ")).toBeNull();
    expect(crashReportingDsn("http://key@sentry.example.com/1")).toBeNull();
    expect(crashReportingDsn(" https://key@o1.ingest.sentry.io/2 ")).toBe(
      "https://key@o1.ingest.sentry.io/2",
    );
  });
});
