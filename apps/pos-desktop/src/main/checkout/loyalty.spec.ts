import { randomUUID } from "node:crypto";
import type { CustomerLoyaltyResponse } from "@pharmaceylon/shared";
import { ApiError, type ApiSession } from "../api/api-client";
import type { TerminalService } from "../terminal/terminal-service";
import { CounterLoyaltyService, pointsRefusal, toCounterLoyalty } from "./loyalty";

const branchId = randomUUID();
const workSessionId = randomUUID();
const customerId = randomUUID();
const codeId = randomUUID();

const response: CustomerLoyaltyResponse = {
  programEnabled: true,
  consentText: "I agree.",
  hasMobile: true,
  member: {
    memberId: randomUUID(),
    customerId,
    status: "active",
    enrolledAt: "2026-01-01T00:00:00.000Z",
    consentAt: "2026-01-01T00:00:00.000Z",
    leftAt: null,
    tier: { id: randomUUID(), name: "Gold", rank: 2 },
    reachedTier: null,
    tierSince: null,
    tierHeldUntil: null,
    override: null,
    perks: { earnMultiplier: "1.50", memberDiscountPercent: "0.00", freeDelivery: true, priority: true },
    pointsBalance: 1240,
    pointsValue: "1240.00",
    expiringSoon: { points: 200, firstOn: "2026-12-30" },
    qualifyingSpend: "80000.00",
    qualifyingVisits: 7,
    averageBasket: "2100.00",
    nextTier: null,
    consent: { text: "I agree.", takenBy: { id: randomUUID(), fullName: "Nimal" }, branch: null },
  },
  program: { pointValue: "1.00", minRedeemPoints: 100, maxRedeemPercent: 50, smsReady: true },
};

const codeView = {
  codeId,
  points: 300,
  value: "300.00",
  sentTo: "••• 4567",
  expiresAt: "2026-12-11T10:05:00.000Z",
  verified: false,
  attemptsLeft: 3,
  useBy: null,
};

function setup(reply: (method: string, path: string) => unknown) {
  const calls: { method: string; path: string; opts: { body?: unknown; branchId?: string; headers?: Record<string, string> } }[] = [];
  const api = {
    request: async (method: string, path: string, opts: (typeof calls)[number]["opts"] = {}) => {
      calls.push({ method, path, opts });
      return reply(method, path);
    },
  };
  const terminal = {
    current: () => ({
      identity: { branchId },
      staff: { workSessionId, staffUserId: randomUUID(), staffName: "Cashier", openedAt: "" },
    }),
  };
  const service = new CounterLoyaltyService({
    api: api as unknown as ApiSession,
    terminal: terminal as unknown as TerminalService,
  });
  return { service, calls };
}

describe("counter loyalty (C1 #397)", () => {
  it("cuts the membership down to what the counter shows, keeping the spending rules", () => {
    expect(toCounterLoyalty(response)).toEqual({
      programEnabled: true,
      consentText: "I agree.",
      hasMobile: true,
      member: {
        status: "active",
        tier: response.member!.tier,
        pointsBalance: 1240,
        pointsValue: "1240.00",
        expiringSoon: { points: 200, firstOn: "2026-12-30" },
        perks: { memberDiscountPercent: "0.00", freeDelivery: true, priority: true },
      },
      program: response.program,
    });
    // An older server sends no rules, so the counter offers no points.
    expect(toCounterLoyalty({ ...response, program: undefined, member: null })).toMatchObject({
      member: null,
      program: null,
    });
  });

  it("enrols at the counter's branch with the wording read out, then reads the membership back", async () => {
    const { service, calls } = setup(() => response);
    await expect(service.enrol(customerId, "I agree.")).resolves.toMatchObject({
      member: { pointsBalance: 1240 },
    });
    expect(calls.map((c) => [c.method, c.path])).toEqual([
      ["POST", `/customers/${customerId}/loyalty/enrol`],
      ["GET", `/customers/${customerId}/loyalty`],
    ]);
    expect(calls[0]!.opts).toMatchObject({ branchId, body: { consentText: "I agree.", branchId } });
  });

  it("asks for and checks a code as this counter's session, sending only the digits", async () => {
    const { service, calls } = setup((_m, path) =>
      path.endsWith("/verify") ? { ...codeView, verified: true, useBy: "2026-12-11T10:15:00.000Z" } : codeView,
    );
    await expect(service.requestCode(customerId, 300)).resolves.toEqual(codeView);
    await expect(service.verifyCode(customerId, codeId, " 12 34 56 ")).resolves.toMatchObject({ verified: true });
    expect(calls[0]).toMatchObject({
      path: `/customers/${customerId}/loyalty/redemption-codes`,
      opts: { body: { points: 300 }, headers: { "x-terminal-session": workSessionId } },
    });
    expect(calls[1]).toMatchObject({
      path: `/customers/${customerId}/loyalty/redemption-codes/${codeId}/verify`,
      opts: { body: { code: "123456" }, headers: { "x-terminal-session": workSessionId } },
    });
  });

  it("says the refusals the cashier can act on in plain words", async () => {
    const wrong = new ApiError(400, "LOYALTY_CODE_WRONG", "That code isn't right.", { attemptsLeft: 1 });
    expect(pointsRefusal(wrong)).toMatchObject({
      code: "LOYALTY_CODE_WRONG",
      message: "That code isn't right. 1 try left before it locks.",
    });
    expect(
      pointsRefusal(new ApiError(429, "LOYALTY_CODE_RATE_LIMIT", "x", { retryAfterSeconds: 42 })),
    ).toMatchObject({ message: "A code was sent a moment ago. Send another in 42 seconds." });
    expect(
      pointsRefusal(new ApiError(429, "LOYALTY_CODE_RATE_LIMIT", "x", { retryAfterSeconds: 600 })),
    ).toMatchObject({ message: "Too many codes were sent to this customer. Send another in 10 minutes." });
    expect(pointsRefusal(new ApiError(409, "LOYALTY_SMS_NOT_SET_UP", "x"))).toMatchObject({
      message: expect.stringContaining("hasn't set up text messages"),
    });
    // Anything else keeps the server's own words.
    const other = new ApiError(409, "LOYALTY_CODE_EXPIRED", "This code has expired. Send a new one.");
    expect(pointsRefusal(other)).toBe(other);

    const { service } = setup(() => {
      throw wrong;
    });
    await expect(service.verifyCode(customerId, codeId, "000000")).rejects.toMatchObject({
      code: "LOYALTY_CODE_WRONG",
    });
  });

  describe("who is in rewards among the customers found", () => {
    const ana = { customerId: randomUUID(), fullName: "Ana", phone: null };
    const nimal = { customerId: randomUUID(), fullName: "Nimal", phone: null };
    const kamal = { customerId: randomUUID(), fullName: "Kamal", phone: null };
    const gold = { id: randomUUID(), name: "Gold", rank: 2 };

    it("adds each one's tier, and says who isn't a member", async () => {
      const { service, calls } = setup(() => ({
        programEnabled: true,
        items: [
          { customerId: ana.customerId, status: "active", tier: gold },
          { customerId: kamal.customerId, status: "left", tier: null },
        ],
      }));
      await expect(service.withRewards([ana, nimal, kamal])).resolves.toEqual([
        { ...ana, rewards: { member: true, tier: gold } },
        { ...nimal, rewards: { member: false, tier: null } },
        { ...kamal, rewards: { member: false, tier: null } },
      ]);
      expect(calls[0]).toMatchObject({ method: "GET", opts: { branchId } });
      expect(calls[0]!.path).toContain("/loyalty/members?customerIds=");
    });

    it("leaves the names as they came when the programme is off or the server can't say", async () => {
      const off = setup(() => ({ programEnabled: false, items: [] }));
      await expect(off.service.withRewards([ana])).resolves.toEqual([ana]);
      const older = setup(() => {
        throw new ApiError(403, "FORBIDDEN", "Not a counter route");
      });
      await expect(older.service.withRewards([ana])).resolves.toEqual([ana]);
      await expect(older.service.withRewards([])).resolves.toEqual([]);
    });
  });
});
