import { counterPinLine, lastActiveLine, staffBranches, staffRoles } from "./staff-row-display";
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

it("shows last active and the counter PIN as on the board (#365)", () => {
  const now = new Date("2026-12-10T10:00:00Z");
  const base = user([]);
  expect(lastActiveLine({ ...base, lastActiveAt: undefined }, now)).toBeNull();
  expect(lastActiveLine({ ...base, lastActiveAt: null }, now)).toEqual({ label: "Never signed in", stale: false });
  expect(lastActiveLine({ ...base, lastActiveAt: "2026-12-08T05:12:00Z" }, now)?.label).toMatch(/^8 Dec, \d{2}:12$/);
  expect(lastActiveLine({ ...base, lastActiveAt: "2026-11-02T05:00:00Z" }, now)).toEqual({ label: "2 Nov", stale: true });
  expect(counterPinLine({ ...base, counterPin: "set" })?.label).toBe("Counter PIN set");
  expect(counterPinLine({ ...base, counterPin: "none" })?.label).toBe("No PIN yet");
  expect(counterPinLine({ ...base, counterPin: "off" })?.tone).toBe("warn");
  expect(counterPinLine(base)).toBeNull();
});
