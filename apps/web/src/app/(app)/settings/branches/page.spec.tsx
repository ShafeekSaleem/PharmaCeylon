import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import BranchesPage from "./page";
import { fetchAllBranches, updateBranch } from "./api";
import type { Branch } from "./types";

const replace = jest.fn();
let query = "";
jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams(query),
}));
jest.mock("./api", () => ({ fetchAllBranches: jest.fn(), updateBranch: jest.fn(), createBranch: jest.fn() }));
jest.mock("./components/branch-hours-panel", () => ({
  BranchHoursPanel: ({ branchId, canEdit }: { branchId: string; canEdit: boolean }) => (
    <div>hours for {branchId} {canEdit ? "editable" : "read-only"}</div>
  ),
}));
jest.mock("./components/branch-targets-section", () => ({ BranchTargetsSection: () => <div>targets</div> }));
let keys = ["tenant.branches_manage"];
let roles: Array<{ branchId: string; role: string }> = [];
jest.mock("@/lib/permissions", () => ({ usePermissions: () => ({ permissionKeys: keys, loading: false }) }));
jest.mock("@/lib/use-auth", () => ({ useAuth: () => ({ user: { branchRoles: roles }, refreshUser: jest.fn() }) }));
jest.mock("@/lib/auth-client", () => ({ notifyBranchesChanged: jest.fn() }));
jest.mock("@/components/ui", () => {
  const actual = jest.requireActual("@/components/ui");
  return { ...actual, PageHeader: ({ title }: { title: string }) => <h1>{title}</h1> };
});

function branch(id: string, name: string, extra: Partial<Branch> = {}): Branch {
  return {
    id, code: id.toUpperCase(), name, city: "Colombo", addressLine1: null, addressLine2: null, district: null,
    postalCode: null, phone: null, email: null, pharmacyLicenceNo: "PL-1", pharmacyLicenceExpiry: "2099-03-31T00:00:00.000Z",
    responsiblePharmacist: null, pharmacistSlmcNo: null, legacyOpeningHours: null, operatingHoursOrigin: "editor",
    operatingHoursVersion: 1, timezone: "Asia/Colombo", isActive: true, ...extra,
  };
}

beforeEach(() => {
  query = "";
  keys = ["tenant.branches_manage"];
  roles = [{ branchId: "kdy", role: "manager" }];
  replace.mockReset();
  (fetchAllBranches as jest.Mock).mockResolvedValue([
    branch("col", "Colombo Main"),
    branch("kdy", "Kandy", { operatingHoursOrigin: null, pharmacyLicenceExpiry: "2020-01-31T00:00:00.000Z" }),
  ]);
  (updateBranch as jest.Mock).mockImplementation(async (id, input) => ({ ...branch(id, "Kandy"), ...input }));
});

it("lists branches beside the chosen one, with its hours on the same page", async () => {
  query = "branch=kdy";
  render(<BranchesPage />);
  expect(await screen.findByRole("heading", { name: "Kandy" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Kandy KDY · Colombo · No hours set/ })).toHaveAttribute("aria-current", "true");
  expect(screen.getByText("hours for kdy editable")).toBeInTheDocument();
  expect(screen.getByText("Expired on 31 Jan 2020")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Colombo Main/ }));
  expect(replace).toHaveBeenCalledWith("/settings/branches?branch=col", { scroll: false });
});

it("is read-only for a manager of another branch", async () => {
  render(<BranchesPage />);
  expect(await screen.findByRole("heading", { name: "Colombo Main" })).toBeInTheDocument();
  expect(screen.getByLabelText("City")).toBeDisabled();
  expect(screen.getByText("hours for col read-only")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Save/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Rename or deactivate" })).not.toBeInTheDocument();
});

it("saves only the changed details, without name or code", async () => {
  query = "branch=kdy";
  render(<BranchesPage />);
  fireEvent.change(await screen.findByLabelText("Phone"), { target: { value: "081 222 3344" } });
  expect(screen.getByText("1 unsaved change: phone")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(updateBranch).toHaveBeenCalledWith("kdy", { phone: "081 222 3344" }));
  expect(await screen.findByText("Branch details saved.")).toBeInTheDocument();
});
