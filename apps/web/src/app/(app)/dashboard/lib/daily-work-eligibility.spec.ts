import { isDailyWorkBranchesOverviewEligible } from "./daily-work-eligibility";

describe("daily work branches eligibility", () => {
  it("hides overview for a single readable branch", () => {
    expect(
      isDailyWorkBranchesOverviewEligible([
        { branchId: "a", role: "manager" },
      ]),
    ).toBe(false);
  });

  it("allows owners with two overview-eligible branches", () => {
    expect(
      isDailyWorkBranchesOverviewEligible([
        { branchId: "a", role: "owner" },
        { branchId: "b", role: "manager" },
      ]),
    ).toBe(true);
  });

  it("requires two manager branches for non-owners", () => {
    expect(
      isDailyWorkBranchesOverviewEligible([
        { branchId: "a", role: "manager" },
        { branchId: "b", role: "manager" },
      ]),
    ).toBe(true);
    expect(
      isDailyWorkBranchesOverviewEligible([
        { branchId: "a", role: "manager" },
        { branchId: "b", role: "cashier" },
      ]),
    ).toBe(false);
  });
});