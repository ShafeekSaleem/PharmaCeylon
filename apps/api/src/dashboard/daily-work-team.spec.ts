import { ownerLabelsForTeamWork } from "./daily-work-team";

describe("ownerLabelsForTeamWork", () => {
  it("narrows built-in roles to their teams", () => {
    expect(ownerLabelsForTeamWork(["cashier"]).sort()).toEqual(["Counter team", "Receiving team"]);
  });

  it("gives a custom role every label, since its permissions already gate the rows", () => {
    expect(ownerLabelsForTeamWork(["goods-in-a1b2"])).toEqual(ownerLabelsForTeamWork(["manager"]));
    expect(ownerLabelsForTeamWork(["custom"])).toContain("Branch approvers");
  });

  it("gives nobody without a role at the branch a Team group", () => {
    expect(ownerLabelsForTeamWork([])).toEqual([]);
    expect(ownerLabelsForTeamWork(undefined)).toEqual([]);
  });
});
