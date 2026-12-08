import { staffBranches, staffRoles } from "./staff-row-display";
import type { AdminUser } from "./types";

const user = (roles: AdminUser["userBranchRoles"]): AdminUser => ({
  id: "u1",
  email: "a@example.lk",
  fullName: "Dinesh Wickramasinghe",
  isActive: true,
  createdAt: "2026-01-01T00:00:00Z",
  userBranchRoles: roles,
});
const names: Record<string, string> = { b1: "Colombo — Main", b2: "Kandy — Branch 2", b3: "Galle — Branch 3" };

it("names each role once and the branches as on the board", () => {
  const two = user([
    { id: "m1", branchId: "b1", role: "cashier" },
    { id: "m2", branchId: "b2", role: "cashier" },
  ]);
  expect(staffRoles(two)).toBe("Cashier");
  expect(staffBranches(two, (id) => names[id], 3)).toEqual({ main: "Colombo — Main", sub: "Kandy — Branch 2" });
  const all = user(["b1", "b2", "b3"].map((b, i) => ({ id: `m${i}`, branchId: b, role: "owner" as const })));
  expect(staffBranches(all, (id) => names[id], 3)).toEqual({ main: "All 3 branches", sub: null });
  expect(staffRoles(user([]))).toBe("No role yet");
});
