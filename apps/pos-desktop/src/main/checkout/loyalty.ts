import type {
  CustomerLoyaltyResponse,
  LoyaltyMemberBadge,
  LoyaltyRedemptionCodeView,
} from "@pharmaceylon/shared";
import type { CounterLoyalty, CustomerView, PointsCode } from "../../shared/ipc-contract";
import { ApiError, type ApiSession } from "../api/api-client";
import {
  ActionFailure,
  type TerminalService,
} from "../terminal/terminal-service";

/** The server's answer, cut down to what the counter shows. */
export function toCounterLoyalty(raw: CustomerLoyaltyResponse): CounterLoyalty {
  const member = raw.member;
  return {
    programEnabled: raw.programEnabled,
    consentText: raw.consentText,
    hasMobile: raw.hasMobile,
    member: member
      ? {
          status: member.status,
          tier: member.tier,
          pointsBalance: member.pointsBalance,
          pointsValue: member.pointsValue,
          expiringSoon: member.expiringSoon,
          perks: member.perks
            ? {
                memberDiscountPercent: member.perks.memberDiscountPercent,
                freeDelivery: member.perks.freeDelivery,
                priority: member.perks.priority,
              }
            : null,
        }
      : null,
    program: raw.program ?? null,
  };
}

const toCode = (raw: LoyaltyRedemptionCodeView): PointsCode => ({
  codeId: raw.codeId,
  points: raw.points,
  value: raw.value,
  sentTo: raw.sentTo,
  expiresAt: raw.expiresAt,
  verified: raw.verified,
  attemptsLeft: raw.attemptsLeft,
  useBy: raw.useBy,
});

const tries = (n: number) => (n === 1 ? "1 try" : `${n} tries`);

/** The server's refusals, said for the person at the till. Others keep the server's own words. */
export function pointsRefusal(error: unknown): unknown {
  if (!(error instanceof ApiError)) return error;
  const body = error.body;
  switch (error.code) {
    case "LOYALTY_CODE_WRONG": {
      const left = typeof body.attemptsLeft === "number" ? body.attemptsLeft : null;
      return new ActionFailure(
        error.code,
        left === null
          ? "That code isn't right. Ask the customer to read it again."
          : `That code isn't right. ${tries(left)} left before it locks.`,
      );
    }
    case "LOYALTY_CODE_RATE_LIMIT": {
      const wait = typeof body.retryAfterSeconds === "number" ? body.retryAfterSeconds : null;
      return new ActionFailure(
        error.code,
        wait === null
          ? "Too many codes were sent to this customer. Wait a little before sending another."
          : wait < 90
            ? `A code was sent a moment ago. Send another in ${wait} seconds.`
            : `Too many codes were sent to this customer. Send another in ${Math.ceil(wait / 60)} minutes.`,
      );
    }
    case "LOYALTY_SMS_NOT_SET_UP":
      return new ActionFailure(
        error.code,
        "Points can't be spent yet: the owner hasn't set up text messages for the codes.",
      );
    case "LOYALTY_MOBILE_REQUIRED":
      return new ActionFailure(
        error.code,
        "This customer has no mobile number. Add it on the customer's page first.",
      );
    default:
      return error;
  }
}

/**
 * C1 #397: loyalty at the online counter. Reading the customer's membership, signing them up with
 * the wording read to them, and the texted code that lets them spend points on this sale. The
 * sale itself carries the checked code (`CheckoutService`); the server takes the points in the
 * sale's own transaction. Nothing here is stored on this computer.
 */
export class CounterLoyaltyService {
  constructor(
    private readonly deps: { api: ApiSession; terminal: TerminalService },
  ) {}

  private counter() {
    const current = this.deps.terminal.current();
    if (!current)
      throw new ActionFailure("NOT_SIGNED_IN", "Sign in at this counter first.");
    return current;
  }

  async customer(customerId: string): Promise<CounterLoyalty> {
    const { identity } = this.counter();
    return toCounterLoyalty(
      await this.deps.api.request<CustomerLoyaltyResponse>(
        "GET",
        `/customers/${customerId}/loyalty`,
        { branchId: identity.branchId },
      ),
    );
  }

  /**
   * Search results with who is in rewards, and in which tier. It only adds to the list: an older
   * server, or one that doesn't answer, leaves the names as they came.
   */
  async withRewards(customers: CustomerView[]): Promise<CustomerView[]> {
    if (customers.length === 0) return customers;
    const { identity } = this.counter();
    try {
      const { programEnabled, items } = await this.deps.api.request<{
        programEnabled?: boolean;
        items: LoyaltyMemberBadge[];
      }>("GET", `/loyalty/members?${new URLSearchParams({ customerIds: customers.map((c) => c.customerId).join(",") })}`, {
        branchId: identity.branchId,
      });
      if (!programEnabled) return customers;
      const active = new Map(items.filter((i) => i.status === "active").map((i) => [i.customerId, i]));
      return customers.map((c) => ({
        ...c,
        rewards: { member: active.has(c.customerId), tier: active.get(c.customerId)?.tier ?? null },
      }));
    } catch {
      return customers;
    }
  }

  /** The counter's own branch is where they joined; the server takes it from the login. */
  async enrol(customerId: string, consentText: string): Promise<CounterLoyalty> {
    const { identity } = this.counter();
    try {
      await this.deps.api.request("POST", `/customers/${customerId}/loyalty/enrol`, {
        branchId: identity.branchId,
        body: { consentText, branchId: identity.branchId },
      });
    } catch (error) {
      throw pointsRefusal(error);
    }
    return this.customer(customerId);
  }

  async requestCode(customerId: string, points: number): Promise<PointsCode> {
    const { identity, staff } = this.counter();
    try {
      return toCode(
        await this.deps.api.request<LoyaltyRedemptionCodeView>(
          "POST",
          `/customers/${customerId}/loyalty/redemption-codes`,
          {
            branchId: identity.branchId,
            body: { points },
            headers: { "x-terminal-session": staff.workSessionId },
          },
        ),
      );
    } catch (error) {
      throw pointsRefusal(error);
    }
  }

  async verifyCode(customerId: string, codeId: string, code: string): Promise<PointsCode> {
    const { identity, staff } = this.counter();
    try {
      return toCode(
        await this.deps.api.request<LoyaltyRedemptionCodeView>(
          "POST",
          `/customers/${customerId}/loyalty/redemption-codes/${codeId}/verify`,
          {
            branchId: identity.branchId,
            body: { code: code.replace(/\s+/g, "") },
            headers: { "x-terminal-session": staff.workSessionId },
          },
        ),
      );
    } catch (error) {
      throw pointsRefusal(error);
    }
  }
}
