import { describe, expect, it } from "@jest/globals";
import type { SaleActivity } from "../../shared/ipc-contract";
import { activityTitle, activityWho, paymentWords, saleStatus } from "./sales-model";

const entry = (overrides: Partial<SaleActivity> = {}): SaleActivity => ({
  id: "a1",
  kind: "sale.posted",
  at: "2026-12-21T08:00:00.000Z",
  actorName: "Dinesh W.",
  body: null,
  details: {},
  ...overrides,
});

describe("sales model", () => {
  it("words each status as the web does", () => {
    expect(saleStatus("paid")).toEqual({ label: "Paid", tone: "ok" });
    expect(saleStatus("refund_waiting").tone).toBe("warn");
    expect(saleStatus("voided").label).toBe("Voided");
    expect(saleStatus("something_new").label).toBe("something new");
  });

  it("joins payment methods", () => {
    expect(paymentWords(["cash", "card"])).toBe("Cash + Card");
    expect(paymentWords([])).toBe("—");
  });

  it("counts reprinted copies from the original", () => {
    expect(activityTitle(entry({ kind: "sale.receipt_reprinted", details: { count: 1 } }))).toBe(
      "Receipt printed again (2nd copy)",
    );
    expect(activityTitle(entry({ kind: "sale.brand_new" }))).toBe("Brand new");
  });

  it("says who did it, where and why", () => {
    expect(activityWho(entry({ details: { counterLabel: "Counter 2" } }))).toBe("Dinesh W. at Counter 2");
    expect(activityWho(entry({ actorName: null, details: { reason: "Wrong item" } }))).toBe("“Wrong item”");
  });
});
