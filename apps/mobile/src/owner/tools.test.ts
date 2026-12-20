import { isOwner, isOwnerOrManager, ownerTools } from "./tools";

describe("owner tools", () => {
  it("lists nothing for people who are neither owners nor managers", () => {
    expect(ownerTools({ keys: ["sales.view"], roles: ["pharmacist"] })).toEqual([]);
  });

  it("knows owners and managers", () => {
    expect(isOwner({ keys: [], roles: ["manager", "owner"] })).toBe(true);
    expect(isOwner({ keys: [], roles: ["manager"] })).toBe(false);
    expect(isOwnerOrManager({ keys: [], roles: ["manager"] })).toBe(true);
    expect(isOwnerOrManager({ keys: [], roles: ["cashier"] })).toBe(false);
  });

  it("shows payments due to owners only, and cash with the Counters permission", () => {
    const ids = (roles: string[], keys: string[]) => ownerTools({ keys, roles }).map((tool) => tool.id);
    expect(ids(["owner"], ["tenant.management"])).toEqual(
      expect.arrayContaining(["payments", "cash"]),
    );
    expect(ids(["manager"], ["tenant.management"])).toContain("cash");
    expect(ids(["manager"], ["tenant.management"])).not.toContain("payments");
    expect(ids(["manager"], [])).not.toContain("cash");
  });

  it("shows targets with sales and expiry with stock", () => {
    const ids = (keys: string[]) => ownerTools({ keys, roles: ["owner"] }).map((tool) => tool.id);
    expect(ids(["sales.view", "inventory.view"])).toEqual(
      expect.arrayContaining(["targets", "expiry"]),
    );
    expect(ids([])).not.toContain("expiry");
  });

  it("shows the weekly report with reports", () => {
    const ids = (keys: string[]) => ownerTools({ keys, roles: ["manager"] }).map((tool) => tool.id);
    expect(ids(["reports.view"])).toContain("weekly");
    expect(ids(["sales.view"])).not.toContain("weekly");
  });

  it("shows team and sales lookup by the web pages' own permissions", () => {
    const ids = (keys: string[]) => ownerTools({ keys, roles: ["manager"] }).map((tool) => tool.id);
    expect(ids(["users.view", "sales.view"])).toEqual(expect.arrayContaining(["team", "sales"]));
    expect(ids([])).not.toContain("team");
    expect(ids([])).not.toContain("sales");
  });

  it("shows loyalty lookup with both the loyalty and customer permissions", () => {
    const ids = (keys: string[]) => ownerTools({ keys, roles: ["manager"] }).map((tool) => tool.id);
    expect(ids(["loyalty.view", "customers.view"])).toContain("loyalty");
    expect(ids(["loyalty.view"])).not.toContain("loyalty");
    expect(ids(["customers.view"])).not.toContain("loyalty");
    const order = ownerTools({
      keys: ["sales.view", "loyalty.view", "customers.view"],
      roles: ["owner"],
    });
    const at = (id: string) => order.findIndex((tool) => tool.id === id);
    expect(at("loyalty")).toBe(at("sales") + 1);
  });

  it("offers approval cover to owners", () => {
    const ids = (roles: string[]) => ownerTools({ keys: [], roles }).map((tool) => tool.id);
    expect(ids(["owner"])).toContain("cover");
    expect(ids(["manager"])).not.toContain("cover");
  });
});
