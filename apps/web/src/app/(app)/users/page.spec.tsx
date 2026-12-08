import { fireEvent, render, screen, within } from "@testing-library/react";
import UsersPage from "./page";
import type { AdminUser } from "./types";

const person = (id: string, role: string, isActive = true): AdminUser => ({
  id,
  email: `${id}@example.lk`,
  fullName: `Person ${id}`,
  isActive,
  createdAt: "2026-01-01T00:00:00Z",
  userBranchRoles: [{ id: `m-${id}`, branchId: "b1", role: role as AdminUser["userBranchRoles"][number]["role"] }],
});

const users: AdminUser[] = [
  person("p1", "pharmacist"),
  person("p2", "pharmacist"),
  person("p3", "pharmacist"),
  person("p4", "pharmacist", false),
  person("m1", "manager"),
  person("m2", "manager", false),
];

jest.mock("./hooks/use-admin-users", () => ({
  useAdminUsers: () => ({ users, loading: false, error: null, reload: jest.fn() }),
}));
jest.mock("./api", () => ({
  fetchAdminBranches: jest.fn(async () => [{ id: "b1", name: "Colombo" }]),
  fetchStaffInvitations: jest.fn(async () => []),
  resendStaffInvitation: jest.fn(),
  revokeStaffInvitation: jest.fn(),
}));
jest.mock("@/lib/use-auth", () => ({ useAuth: () => ({ user: { roles: ["owner"] } }) }));
jest.mock("@/lib/permissions", () => ({ usePermissions: () => ({ permissionKeys: [] }) }));
jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));
jest.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));

const chip = (name: RegExp) => within(screen.getByRole("group", { name: "Staff groups" })).getByRole("button", { name });
const count = (name: RegExp) => within(chip(name)).getByTestId("filter-chip-count").textContent;
const listed = () => users.filter((u) => screen.queryByText(u.fullName)).map((u) => u.id);

it("lists exactly the people each role chip counts: active staff only", async () => {
  render(<UsersPage />);
  expect(await screen.findByText("Person p1")).toBeInTheDocument();

  expect(count(/Pharmacists/)).toBe("3");
  fireEvent.click(chip(/Pharmacists/));
  expect(listed()).toEqual(["p1", "p2", "p3"]);

  expect(count(/Owners and managers/)).toBe("1");
  fireEvent.click(chip(/Owners and managers/));
  expect(listed()).toEqual(["m1"]);

  expect(count(/Deactivated/)).toBe("2");
  fireEvent.click(chip(/Deactivated/));
  expect(listed()).toEqual(["p4", "m2"]);

  fireEvent.click(chip(/^All/));
  expect(listed()).toHaveLength(6);
});
