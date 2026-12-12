import type { TenantBranch } from "../api/permissions";
import {
  ALL_BRANCHES,
  overviewBranches,
  resolveScope,
  scopeBranchId,
  scopeLabel,
  scopeOptions,
  workSourceFor,
} from "./branch-scope";

const branch = (id: string, name: string): TenantBranch => ({
  id,
  code: id.toUpperCase(),
  name,
  city: null,
  timezone: "Asia/Colombo",
});
const three = [branch("b1", "Nugegoda"), branch("b2", "Kandy"), branch("b3", "Galle")];
const owner = three.map((b) => ({ branchId: b.id, role: "owner" }));
const managerOfTwo = [
  { branchId: "b1", role: "manager" },
  { branchId: "b2", role: "manager" },
];
const managerOfOne = [{ branchId: "b2", role: "manager" }];

describe("branch scope (M2 #398 Phase 1)", () => {
  it("starts an owner on all branches", () => {
    expect(resolveScope(null, three, owner)).toBe(ALL_BRANCHES);
    expect(scopeLabel(ALL_BRANCHES, three)).toBe("All branches · 3");
    expect(scopeBranchId(ALL_BRANCHES)).toBeNull();
  });

  it("offers all branches to a manager of two or more, as the web does", () => {
    const two = three.slice(0, 2);
    expect(scopeOptions(two, managerOfTwo).map((o) => o.label)).toEqual([
      "All branches · 2",
      "Nugegoda",
      "Kandy",
    ]);
  });

  it("keeps a manager of one branch on that branch", () => {
    const one = [three[1]!];
    expect(resolveScope(null, one, managerOfOne)).toBe("b2");
    expect(resolveScope(ALL_BRANCHES, one, managerOfOne)).toBe("b2");
    expect(scopeOptions(one, managerOfOne)).toEqual([{ scope: "b2", label: "Kandy" }]);
  });

  it("goes back to a saved branch, and drops one the person no longer works at", () => {
    expect(resolveScope("b2", three, owner)).toBe("b2");
    expect(scopeLabel("b2", three)).toBe("Kandy");
    expect(scopeBranchId("b2")).toBe("b2");
    expect(resolveScope("gone", three, owner)).toBe(ALL_BRANCHES);
  });

  it("offers no all-branches choice when there is only one branch", () => {
    expect(resolveScope(ALL_BRANCHES, [three[0]!], owner)).toBe("b1");
  });
});

describe("branches the tabs show (M2 #398 Phase 2)", () => {
  it("covers only branches where the person is an owner or a manager", () => {
    const roles = [
      { branchId: "b1", role: "manager" },
      { branchId: "b2", role: "manager" },
      { branchId: "b3", role: "pharmacist" },
    ];
    expect(overviewBranches(three, roles).map((b) => b.id)).toEqual(["b1", "b2"]);
  });

  it("asks Daily work for one branch, or for the overview through an overview branch", () => {
    expect(workSourceFor(null, three, owner)).toBeNull();
    expect(workSourceFor("b2", three, owner)).toEqual({ kind: "branch", branchId: "b2" });
    expect(workSourceFor(ALL_BRANCHES, three, owner)).toEqual({ kind: "overview", via: "b1" });
    expect(workSourceFor(ALL_BRANCHES, three, [])).toBeNull();
  });
});
