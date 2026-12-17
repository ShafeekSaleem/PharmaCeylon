import { canDecide, visibleTabs } from "./tabs";

describe("tabs from permissions (17 Dec 2026: Approvals joined Work)", () => {
  it("never shows an Approvals tab; deciding is part of Work", () => {
    for (const key of [
      "returns.approve",
      "purchasing.approve",
      "transfers.approve",
      "inventory.write_off",
      "suppliers.pay",
      "stocktakes.review",
    ]) {
      expect(visibleTabs(["sales.view", key])).toEqual(["today", "work", "alerts"]);
      expect(visibleTabs(["inventory.view", key])).toEqual(["today", "work", "stock", "alerts"]);
      expect(canDecide(["sales.view", key])).toBe(true);
    }
  });

  it("knows who can't decide anything", () => {
    expect(canDecide(["sales.view", "inventory.view"])).toBe(false);
    expect(visibleTabs([])).toEqual(["today", "work", "alerts"]);
  });

  it("shows Stock only to someone who may view stock (Dec 15)", () => {
    expect(visibleTabs(["inventory.view"])).toEqual(["today", "work", "stock", "alerts"]);
    expect(visibleTabs(["sales.view"])).toEqual(["today", "work", "alerts"]);
  });
});
