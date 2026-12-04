import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@/lib/api-error";
import { fetchAdminBranches } from "../api";
import { fetchRegistrations, recordRegistration, revokeRegistration } from "./api";
import SlmcRegistrationsPage from "./page";
import { addDays, dayKey, type PharmacistRegistration } from "./registration-model";

let mockRoles: string[] = ["owner"];
jest.mock("@/lib/use-auth", () => ({
  useAuth: () => ({ branchId: "b1", user: { id: "owner-1", roles: mockRoles } }),
}));
jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));
jest.mock("../api", () => ({ fetchAdminBranches: jest.fn() }));
jest.mock("./api", () => ({
  fetchRegistrations: jest.fn(),
  recordRegistration: jest.fn(),
  revokeRegistration: jest.fn(),
}));
jest.mock("../hooks/use-admin-users", () => ({
  useAdminUsers: () => ({
    users: [
      { id: "owner-1", fullName: "Owner", email: "o@x.lk", isActive: true, createdAt: "", userBranchRoles: [{ id: "m0", branchId: "b1", role: "owner" }] },
      { id: "ph-1", fullName: "Dilini F.", email: "d@x.lk", isActive: true, createdAt: "", userBranchRoles: [{ id: "m1", branchId: "b1", role: "pharmacist" }] },
      { id: "ph-2", fullName: "Kasun J.", email: "k@x.lk", isActive: true, createdAt: "", userBranchRoles: [{ id: "m2", branchId: "b2", role: "pharmacist" }] },
    ],
    loading: false,
    error: null,
    reload: jest.fn(),
  }),
}));
// The calendar popover is tested on its own; here a plain input stands in for it.
jest.mock("@/components/ui", () => ({
  ...jest.requireActual("@/components/ui"),
  DatePicker: ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) => (
    <input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));

const today = dayKey(new Date());
const reg = (over: Partial<PharmacistRegistration> = {}): PharmacistRegistration => ({
  id: "r1",
  userId: "ph-1",
  fullName: "Dilini F.",
  email: "d@x.lk",
  accountActive: true,
  slmcNumber: "PH/100",
  expiresOn: addDays(today, 200),
  status: "current",
  recordedByUserId: "owner-1",
  recordedAt: "2026-01-02T08:00:00.000Z",
  revokedAt: null,
  revokedByUserId: null,
  revocationReason: null,
  ...over,
});

const rows = () => [
  reg(),
  reg({ id: "r2", userId: "ph-2", fullName: "Kasun J.", slmcNumber: "PH/200", expiresOn: addDays(today, 10) }),
  reg({ id: "r3", slmcNumber: "PH/050", status: "revoked", revokedAt: "2025-12-01T08:00:00.000Z", revokedByUserId: "owner-1", revocationReason: "Replaced by a newer registration" }),
];

beforeEach(() => {
  mockRoles = ["owner"];
  (fetchRegistrations as jest.Mock).mockResolvedValue(rows());
  (fetchAdminBranches as jest.Mock).mockResolvedValue([
    { id: "b1", name: "Colombo" },
    { id: "b2", name: "Galle" },
    { id: "b3", name: "Kandy" },
  ]);
  (recordRegistration as jest.Mock).mockReset();
  (revokeRegistration as jest.Mock).mockReset();
});

const row = (text: string) => screen.getAllByText(text)[0]!.closest("tr") as HTMLElement;

describe("SLMC registrations (#301)", () => {
  it("lists registrations with who recorded and revoked them, and what expires soon", async () => {
    render(<SlmcRegistrationsPage />);
    expect(await screen.findByText("PH/100")).toBeInTheDocument();
    expect(within(row("PH/050")).getByText(/Revoked .* by Owner: Replaced by a newer registration/)).toBeInTheDocument();
    expect(within(row("PH/200")).getByText("10 days left")).toBeInTheDocument();
    expect(screen.getByText(/Kasun J\.'s registration expires within 30 days/)).toBeInTheDocument();
  });

  it("warns about a branch where nobody holds a current registration", async () => {
    render(<SlmcRegistrationsPage />);
    expect(await screen.findByText(/Nobody at Kandy holds a current SLMC registration/)).toBeInTheDocument();
  });

  it("flags a registration on an inactive account", async () => {
    (fetchRegistrations as jest.Mock).mockResolvedValue([reg({ accountActive: false })]);
    render(<SlmcRegistrationsPage />);
    expect(await screen.findByText(/Account inactive/)).toBeInTheDocument();
    // Colombo's only registration doesn't count, so it is uncovered too.
    expect(screen.getByText(/3 branches have nobody/)).toBeInTheDocument();
  });

  it("shows managers the list without any way to change it", async () => {
    mockRoles = ["manager"];
    render(<SlmcRegistrationsPage />);
    await screen.findByText("PH/100");
    expect(screen.queryByRole("button", { name: /Record registration/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Renew" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Revoke" })).toBeNull();
    expect(screen.getByText("Only an owner can record, renew or revoke a registration.")).toBeInTheDocument();
  });

  it("records a registration for a staff member, normalising the number", async () => {
    (recordRegistration as jest.Mock).mockResolvedValue(reg({ id: "r9", userId: "ph-2", fullName: "Kasun J.", slmcNumber: "PH/300" }));
    render(<SlmcRegistrationsPage />);
    await screen.findByText("PH/100");
    fireEvent.click(screen.getByRole("button", { name: /Record registration/ }));
    const dialog = await screen.findByRole("dialog");
    const save = within(dialog).getByRole("button", { name: "Record registration" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/Staff member/), { target: { value: "ph-2" } });
    fireEvent.change(within(dialog).getByLabelText(/SLMC registration number/), { target: { value: " ph/300 " } });
    expect(within(dialog).getByText("Stored as PH/300")).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Expires on"), { target: { value: addDays(today, 365) } });
    fireEvent.click(save);
    await waitFor(() =>
      expect(recordRegistration).toHaveBeenCalledWith({ userId: "ph-2", slmcNumber: "PH/300", expiresOn: addDays(today, 365) }),
    );
    expect(await screen.findByText("Recorded Kasun J.'s registration PH/300.")).toBeInTheDocument();
  });

  it("renews with the staff member fixed, and shows the API's refusal", async () => {
    (recordRegistration as jest.Mock).mockRejectedValue(
      new ApiError("Another staff member's current registration has this SLMC number.", 409, { code: "SLMC_NUMBER_IN_USE" }),
    );
    render(<SlmcRegistrationsPage />);
    await screen.findByText("PH/100");
    fireEvent.click(within(row("PH/100")).getByRole("button", { name: "Renew" }));
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText(/Staff member/) as HTMLSelectElement).disabled).toBe(true);
    expect((within(dialog).getByLabelText(/SLMC registration number/) as HTMLInputElement).value).toBe("PH/100");
    fireEvent.change(within(dialog).getByLabelText("Expires on"), { target: { value: addDays(today, 400) } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Renew registration" }));
    expect(await within(dialog).findByText(/Another staff member's current registration/)).toBeInTheDocument();
    expect(recordRegistration).toHaveBeenCalledWith({ userId: "ph-1", slmcNumber: "PH/100", expiresOn: addDays(today, 400) });
  });

  it("revokes only with a reason", async () => {
    (revokeRegistration as jest.Mock).mockResolvedValue(reg({ status: "revoked" }));
    render(<SlmcRegistrationsPage />);
    await screen.findByText("PH/100");
    expect(within(row("PH/050")).queryByRole("button", { name: "Revoke" })).toBeNull();
    fireEvent.click(within(row("PH/100")).getByRole("button", { name: "Revoke" }));
    const dialog = await screen.findByRole("dialog");
    const revoke = within(dialog).getByRole("button", { name: "Revoke" }) as HTMLButtonElement;
    expect(revoke.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: "  Left the pharmacy " } });
    fireEvent.click(revoke);
    await waitFor(() => expect(revokeRegistration).toHaveBeenCalledWith("r1", "Left the pharmacy"));
    expect(await screen.findByText("Revoked Dilini F.'s registration PH/100.")).toBeInTheDocument();
  });
});
