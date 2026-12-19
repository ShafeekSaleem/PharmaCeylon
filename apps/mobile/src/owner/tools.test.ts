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
});
