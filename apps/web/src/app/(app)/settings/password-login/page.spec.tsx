import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import PasswordLoginPage from "./page";
import { apiJson } from "@/lib/auth-client";
import { fetchTenantSettings, saveSecuritySettings } from "../lib/tenant-settings";
import { sessionHint, sessionLabel, type UserSession } from "./sessions-model";

jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));
jest.mock("@/lib/use-auth", () => ({ useAuth: () => ({ logoutAll: jest.fn() }) }));
let keys = ["tenant.management"];
jest.mock("@/lib/permissions", () => ({
  usePermissions: () => ({ permissionKeys: keys, backOfficeAccess: true, accessResolved: true }),
}));
jest.mock("@/lib/branch-rollout", () => ({ useBranchRollout: () => ({ rollout: { state: "not_live" } }) }));
jest.mock("../lib/tenant-settings", () => ({
  fetchTenantSettings: jest.fn(),
  saveSecuritySettings: jest.fn(),
}));
jest.mock("./components/change-password-modal", () => ({ ChangePasswordModal: () => null }));
jest.mock("@/components/ui", () => {
  const actual = jest.requireActual("@/components/ui");
  return { ...actual, PageHeader: ({ title }: { title: string }) => <h1>{title}</h1> };
});

const browser: UserSession = {
  id: "s-1",
  userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/120.0",
  ipAddress: "10.0.0.4",
  createdAt: "2026-12-07T10:00:00.000Z",
  lastUsedAt: null,
  expiresAt: "2026-12-21T10:00:00.000Z",
};
const counter: UserSession = {
  ...browser,
  id: "s-2",
  kind: "counter",
  counter: { label: "Counter 1", branchName: "Kandy", signedInAt: "2026-12-07T10:00:00.000Z" },
};

const phone: UserSession = { ...browser, id: "s-3", userAgent: "okhttp/4.12.0", kind: "phone" };

beforeEach(() => {
  keys = ["tenant.management"];
  (apiJson as jest.Mock).mockResolvedValue([browser, counter]);
  (fetchTenantSettings as jest.Mock).mockResolvedValue({ passwordMinLength: 10 });
  (saveSecuritySettings as jest.Mock).mockResolvedValue({ passwordMinLength: 12 });
});

it("labels browser and counter sign-ins in words", () => {
  expect(sessionLabel(browser)).toBe("Chrome on Windows");
  expect(sessionLabel(counter)).toBe("Counter 1 at Kandy");
  expect(sessionHint(browser)).toMatch(/^Last active .* · 10\.0\.0\.4$/);
  expect(sessionHint(counter)).toMatch(/· PharmaCeylon POS$/);
});

it("labels a phone app sign-in as a phone", () => {
  expect(sessionLabel(phone)).toBe("Phone");
  expect(sessionHint(phone)).toMatch(/^Last active .* · PharmaCeylon app$/);
});

it("lists each sign-in with its own Sign out", async () => {
  render(<PasswordLoginPage />);
  expect(await screen.findByText("Chrome on Windows")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sign out Counter 1 at Kandy" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sign out everywhere" })).toBeInTheDocument();
});

it("saves the password rule and names the change first", async () => {
  render(<PasswordLoginPage />);
  const input = await screen.findByLabelText("Minimum length");
  expect(input).toHaveValue(10);
  expect(screen.getByText(/At least 10 characters/)).toBeInTheDocument();
  fireEvent.change(input, { target: { value: "12" } });
  expect(screen.getByText("1 unsaved change: minimum length")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(saveSecuritySettings).toHaveBeenCalledWith({ passwordMinLength: 12 }));
  expect(await screen.findByText("Password rule saved.")).toBeInTheDocument();
});

it("hides the rule for everyone without the permission", async () => {
  keys = [];
  render(<PasswordLoginPage />);
  await screen.findByText("Chrome on Windows");
  expect(screen.queryByText("Password rule for everyone")).not.toBeInTheDocument();
  expect(fetchTenantSettings).not.toHaveBeenCalled();
});

it("shows the five latest sign-ins until asked for all", async () => {
  const many = Array.from({ length: 7 }, (_, i) => ({ ...browser, id: `s-${i}` }));
  (apiJson as jest.Mock).mockResolvedValue(many);
  render(<PasswordLoginPage />);
  expect(await screen.findAllByText("Chrome on Windows")).toHaveLength(5);
  fireEvent.click(screen.getByRole("button", { name: "Show all 7" }));
  expect(screen.getAllByText("Chrome on Windows")).toHaveLength(7);
});
