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

  it("shows team and sales lookup by the web pages' own permissions", () => {
    const ids = (keys: string[]) => ownerTools({ keys, roles: ["manager"] }).map((tool) => tool.id);
    expect(ids(["users.view", "sales.view"])).toEqual(expect.arrayContaining(["team", "sales"]));
    expect(ids([])).not.toContain("team");
    expect(ids([])).not.toContain("sales");
  });
});
