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

<<<<<<< HEAD
  it("offers approval cover to owners", () => {
    const ids = (roles: string[]) => ownerTools({ keys: [], roles }).map((tool) => tool.id);
    expect(ids(["owner"])).toContain("cover");
    expect(ids(["manager"])).not.toContain("cover");
=======
  it("shows payments due to owners only, and cash with the Counters permission", () => {
    const ids = (roles: string[], keys: string[]) => ownerTools({ keys, roles }).map((tool) => tool.id);
    expect(ids(["owner"], ["tenant.management"])).toEqual(
      expect.arrayContaining(["payments", "cash"]),
    );
    expect(ids(["manager"], ["tenant.management"])).toContain("cash");
    expect(ids(["manager"], ["tenant.management"])).not.toContain("payments");
    expect(ids(["manager"], [])).not.toContain("cash");
>>>>>>> origin/develop
  });
});
