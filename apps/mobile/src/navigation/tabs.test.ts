import { visibleTabs } from "./tabs";

describe("tabs from permissions (M2 #398 Phase 1)", () => {
  it("shows Approvals to someone who may approve any of the decisions", () => {
    for (const key of [
      "returns.approve",
      "purchasing.approve",
      "transfers.approve",
      "inventory.write_off",
      "suppliers.pay",
      "stocktakes.review",
    ]) {
      expect(visibleTabs(["sales.view", key])).toEqual(["today", "work", "approvals", "alerts"]);
      expect(visibleTabs(["inventory.view", key])).toEqual([
        "today",
        "work",
        "approvals",
        "stock",
        "alerts",
      ]);
    }
  });

  it("hides Approvals from someone who can't approve anything", () => {
    expect(visibleTabs(["sales.view", "inventory.view"])).toEqual([
      "today",
      "work",
      "stock",
      "alerts",
    ]);
    expect(visibleTabs([])).toEqual(["today", "work", "alerts"]);
  });

  it("shows Stock only to someone who may view stock (Dec 15)", () => {
    expect(visibleTabs(["inventory.view"])).toEqual(["today", "work", "stock", "alerts"]);
    expect(visibleTabs(["sales.view"])).toEqual(["today", "work", "alerts"]);
  });
});
