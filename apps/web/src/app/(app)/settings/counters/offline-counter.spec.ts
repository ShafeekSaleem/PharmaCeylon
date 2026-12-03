import type {
  OfflineAssignmentView,
  TerminalCounterView,
} from "@pharmaceylon/shared";
import { ApiError } from "@/lib/api-error";
import {
  chooseBlocker,
  mayAuthorize,
  offlineRole,
  refusal,
  waitingAuthorization,
} from "./offline-counter";

const counter = (
  enrollmentId: string | null,
  over: Partial<TerminalCounterView> = {},
) =>
  ({
    registerId: `r-${enrollmentId}`,
    tillId: "t",
    label: "Front",
    isActive: true,
    hasHistory: true,
    hasOpenShift: false,
    openShift: null,
    terminal: {
      terminalId: "pc",
      label: "FRONT-PC",
      enrollmentId,
      enrolledAt: 0,
      lastSeenAt: null,
      appVersion: null,
      hasOpenSession: false,
      offlineGrantExpiresAt: null,
      revokedKey: null,
    },
    ...over,
  }) as TerminalCounterView;

const view = (
  over: Partial<OfflineAssignmentView> = {},
): OfflineAssignmentView => ({
  branchId: "b",
  nomination: null,
  nominationVersion: 0,
  delegations: [],
  authorizations: [],
  ...over,
});

const auth = (
  targetEnrollmentId: string,
  status: "authorized" | "consumed" | "revoked",
) =>
  ({
    authorizationId: `a-${targetEnrollmentId}-${status}`,
    targetEnrollmentId,
    status,
  }) as never;

const delegation = (managerUserId: string, revokedAt: number | null) =>
  ({ delegationId: "d", managerUserId, revokedAt }) as never;

describe("who may choose the offline counter (revised D13)", () => {
  it("is an owner, or a manager with a live delegation here", () => {
    expect(mayAuthorize(view(), "me", true)).toBe(true);
    expect(mayAuthorize(view(), "me", false)).toBe(false);
    expect(
      mayAuthorize(
        view({ delegations: [delegation("me", null)] }),
        "me",
        false,
      ),
    ).toBe(true);
    expect(
      mayAuthorize(view({ delegations: [delegation("me", 5)] }), "me", false),
    ).toBe(false);
    expect(
      mayAuthorize(
        view({ delegations: [delegation("other", null)] }),
        "me",
        false,
      ),
    ).toBe(false);
  });
});

describe("a counter's offline role", () => {
  const v = view({
    nomination: { enrollmentId: "e1" } as never,
    authorizations: [auth("e2", "authorized"), auth("e3", "consumed")],
  });

  it("follows the counter's current key", () => {
    expect(offlineRole(counter("e1"), v)).toBe("offline_counter");
    expect(offlineRole(counter("e2"), v)).toBe("waiting");
    expect(offlineRole(counter("e3"), v)).toBeNull();
    expect(offlineRole(counter(null), v)).toBeNull();
    expect(offlineRole(counter("e1"), null)).toBeNull();
  });

  it("only treats an outstanding authorization as waiting", () => {
    expect(
      waitingAuthorization(view({ authorizations: [auth("e3", "revoked")] })),
    ).toBeNull();
  });

  it("says why a counter can't be chosen", () => {
    expect(chooseBlocker(counter("e1"), v)).toBe(
      "It is already the offline counter.",
    );
    expect(chooseBlocker(counter("e2"), v)).toBe(
      "It is already waiting for activation.",
    );
    expect(chooseBlocker(counter(null), v)).toMatch(/key was revoked/);
    expect(chooseBlocker(counter("e9", { terminal: null }), v)).toBe(
      "It has no computer enrolled.",
    );
    expect(chooseBlocker(counter("e9"), v)).toBeNull();
  });
});

describe("refusals", () => {
  const api = (code: string) => new ApiError("raw", 409, { code });

  it("are said in staff words, and flag when the page should re-read", () => {
    expect(refusal(api("NOMINATION_VERSION_CHANGED"), "x")).toEqual({
      text: expect.stringMatching(/changed while you were choosing/),
      stale: true,
    });
    expect(refusal(api("OFFLINE_ASSIGNMENT_NOT_DELEGATED"), "x").stale).toBe(
      false,
    );
    expect(refusal(api("SOMETHING_ELSE"), "x")).toEqual({
      text: "raw",
      stale: false,
    });
    expect(refusal("?", "fallback")).toEqual({
      text: "fallback",
      stale: false,
    });
  });
});
