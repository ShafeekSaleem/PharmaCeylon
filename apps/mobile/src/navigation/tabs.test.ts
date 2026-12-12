import { visibleTabs } from "./tabs";

describe("tabs from permissions (M2 #398 Phase 1)", () => {
  it("shows Approvals to someone who may approve any of the four decisions", () => {
    for (const key of [
      "returns.approve",
      "purchasing.approve",
      "transfers.approve",
      "inventory.write_off",
    ]) {
      expect(visibleTabs(["sales.view", key])).toEqual(["today", "work", "approvals", "alerts"]);
    }
  });

  it("hides Approvals from someone who can't approve anything", () => {
    expect(visibleTabs(["sales.view", "inventory.view"])).toEqual(["today", "work", "alerts"]);
    expect(visibleTabs([])).toEqual(["today", "work", "alerts"]);
  });
});
