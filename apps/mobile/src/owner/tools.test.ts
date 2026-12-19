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

  it("shows targets with sales and expiry with stock", () => {
    const ids = (keys: string[]) => ownerTools({ keys, roles: ["owner"] }).map((tool) => tool.id);
    expect(ids(["sales.view", "inventory.view"])).toEqual(
      expect.arrayContaining(["targets", "expiry"]),
    );
    expect(ids([])).not.toContain("expiry");
  });
});
