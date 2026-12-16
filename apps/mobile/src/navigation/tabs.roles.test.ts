import roles from "../../../../packages/shared/fixtures/built-in-role-permissions.json";
import { visibleTabs } from "./tabs";

/**
 * M2 #398 Phase 5: each built-in role's tabs, from the same permission lists the API gives out.
 * The fixture is written from the API's permission catalog, and an API test fails when they drift.
 */
const builtIn = roles as Record<string, string[]>;

describe("tabs for every built-in role and a custom role (M2 #398 Phase 5)", () => {
  it("covers exactly the five built-in roles", () => {
    expect(Object.keys(builtIn).sort()).toEqual([
      "cashier",
      "inventory_clerk",
      "manager",
      "owner",
      "pharmacist",
    ]);
  });

  it.each(["owner", "manager"])("gives %s the Approvals tab", (role) => {
    expect(visibleTabs(builtIn[role])).toEqual(["today", "work", "approvals", "stock", "alerts"]);
  });

  it.each(["pharmacist", "cashier", "inventory_clerk"])("keeps Approvals from %s", (role) => {
    expect(visibleTabs(builtIn[role])).toEqual(["today", "work", "stock", "alerts"]);
  });

  it("gives a custom role Approvals when it may approve just one kind", () => {
    const transfersLead = [...builtIn.inventory_clerk, "transfers.approve"];
    expect(visibleTabs(transfersLead)).toEqual(["today", "work", "approvals", "stock", "alerts"]);
  });

  it("keeps Approvals from a custom role that can only view", () => {
    const viewer = builtIn.manager.filter((key) => key.endsWith(".view"));
    expect(viewer.length).toBeGreaterThan(0);
    expect(visibleTabs(viewer)).toEqual(["today", "work", "stock", "alerts"]);
  });
});
