import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import ApprovalRulesPage from "./page";
import {
  fetchApprovalRoles,
  fetchTenantSettings,
  saveApprovalsSettings,
} from "../lib/tenant-settings";

let grantedKeys = ["tenant.management", "tenant.approval_rules"];
jest.mock("@/lib/permissions", () => ({
  usePermissions: () => ({ permissionKeys: grantedKeys, loading: false, hasLoadedOnce: true }),
}));
jest.mock("../lib/tenant-settings", () => ({
  fetchTenantSettings: jest.fn(),
  fetchApprovalRoles: jest.fn(),
  saveApprovalsSettings: jest.fn(),
}));

const settings = {
  approvalRequiredPurchaseOrderThreshold: null,
  approvalRequiredForBranchTransfers: true,
  approvalRequiredReturnThreshold: null,
  approvalRequiredWriteOffThreshold: null,
  selfApprovalRoleKeys: ["owner", "manager"],
};

beforeEach(() => {
  grantedKeys = ["tenant.management", "tenant.approval_rules"];
  (fetchTenantSettings as jest.Mock).mockResolvedValue(settings);
  (fetchApprovalRoles as jest.Mock).mockResolvedValue([
    { key: "owner", name: "Owner", isSystem: true },
    { key: "manager", name: "Manager", isSystem: true },
    { key: "inventory_clerk", name: "Inventory Clerk", isSystem: true },
    { key: "senior_clerk", name: "Senior Clerk", isSystem: false },
  ]);
  (saveApprovalsSettings as jest.Mock).mockImplementation(async (dto) => ({ ...settings, ...dto }));
});

it("shows the counter and buying rules, with owners and managers approving their own by default", async () => {
  render(<ApprovalRulesPage />);
  expect(await screen.findByRole("region", { name: "At the counter" })).toBeInTheDocument();
  expect(screen.getByText("Always on")).toBeInTheDocument();
  expect(screen.getByRole("switch", { name: "Approval for every transfer between branches" })).toBeChecked();
  expect(screen.getByRole("radio", { name: "Owners and managers" })).toBeChecked();
  // Per-role switches only appear for a mix the presets don't cover.
  expect(screen.queryByRole("switch", { name: "Owner may approve their own requests" })).not.toBeInTheDocument();
});

it("saves a preset", async () => {
  render(<ApprovalRulesPage />);
  fireEvent.click(await screen.findByRole("radio", { name: "Owners only" }));
  expect(screen.getByText("1 unsaved change: approving your own")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() =>
    expect(saveApprovalsSettings).toHaveBeenCalledWith(expect.objectContaining({ selfApprovalRoleKeys: ["owner"] })),
  );
  expect(await screen.findByText("Approval rules saved.")).toBeInTheDocument();
});

it("saves the roles chosen, including custom roles", async () => {
  render(<ApprovalRulesPage />);
  fireEvent.click(await screen.findByRole("radio", { name: /Roles I choose/ }));
  expect(screen.getByText(/Custom role/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("switch", { name: "Manager may approve their own requests" }));
  fireEvent.click(screen.getByRole("switch", { name: "Senior Clerk may approve their own requests" }));
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

  await waitFor(() =>
    expect(saveApprovalsSettings).toHaveBeenCalledWith(
      expect.objectContaining({ selfApprovalRoleKeys: ["owner", "senior_clerk"] }),
    ),
  );
});

it("opens on chosen roles when the saved mix is not a preset", async () => {
  (fetchTenantSettings as jest.Mock).mockResolvedValue({ ...settings, selfApprovalRoleKeys: ["owner", "senior_clerk"] });
  render(<ApprovalRulesPage />);
  expect(await screen.findByRole("radio", { name: /Roles I choose · Owner and Senior Clerk/ })).toBeChecked();
  expect(screen.getByRole("switch", { name: "Senior Clerk may approve their own requests" })).toBeChecked();
});

it("warns when no role may self-approve", async () => {
  render(<ApprovalRulesPage />);
  fireEvent.click(await screen.findByRole("radio", { name: "Nobody" }));
  expect(screen.getByText(/Nobody can approve their own requests/)).toBeInTheDocument();
});

it("leaves the rule read-only for a manager, who is the one it holds to a second approver", async () => {
  grantedKeys = ["tenant.management"];
  render(<ApprovalRulesPage />);
  expect(await screen.findByRole("radio", { name: "Owners only" })).toBeDisabled();
  expect(screen.getByText(/Only the owner can change this/)).toBeInTheDocument();
});

it("lets a manager save the thresholds without touching who approves their own requests", async () => {
  grantedKeys = ["tenant.management"];
  render(<ApprovalRulesPage />);
  fireEvent.click(await screen.findByRole("switch", { name: "Approval for refunds over an amount" }));
  expect(screen.getByLabelText("Refunds over")).toHaveValue(5000);
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

  await waitFor(() => expect(saveApprovalsSettings).toHaveBeenCalled());
  const sent = (saveApprovalsSettings as jest.Mock).mock.calls.at(-1)[0];
  expect(sent).not.toHaveProperty("selfApprovalRoleKeys");
  expect(sent.approvalRequiredReturnThreshold).toBe(5000);
});
