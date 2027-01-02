import { act, fireEvent, render, screen } from "@testing-library/react";
import { fetchRegistrations } from "../../users/registrations/api";
import { fetchTenantSettings, savePrescriptionSettings } from "../lib/tenant-settings";
import PrescriptionSettingsPage from "./page";

let keys: string[] = [];
jest.mock("@/lib/permissions", () => ({ usePermissions: () => ({ permissionKeys: keys }) }));
jest.mock("../lib/tenant-settings", () => ({ fetchTenantSettings: jest.fn(), savePrescriptionSettings: jest.fn() }));
jest.mock("../../users/registrations/api", () => ({ fetchRegistrations: jest.fn() }));

const registration = {
  id: "r1", userId: "u1", fullName: "Anjali Fernando", email: "a@x.lk", accountActive: true, slmcNumber: "SLMC-PH-10021",
  expiresOn: "2099-12-18", status: "current", recordedByUserId: "o", recordedAt: "2026-12-18", revokedAt: null,
  revokedByUserId: null, revocationReason: null,
};

beforeEach(() => {
  keys = ["tenant.management", "users.view"];
  jest.mocked(fetchTenantSettings).mockResolvedValue({ prescriptionValidityMonths: 3 } as never);
  jest.mocked(savePrescriptionSettings).mockImplementation(async (dto) => dto as never);
  jest.mocked(fetchRegistrations).mockResolvedValue([registration, { ...registration, id: "r0", status: "revoked", fullName: "Gone" }] as never);
});

it("starts at three months and saves another length", async () => {
  render(<PrescriptionSettingsPage />);
  const months = await screen.findByLabelText("When the doctor wrote no end date");
  expect(months).toHaveValue("3");
  fireEvent.change(months, { target: { value: "6" } });
  expect(screen.getByText("1 unsaved change: end date")).toBeInTheDocument();
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Save changes" })));
  expect(savePrescriptionSettings).toHaveBeenCalledWith({ prescriptionValidityMonths: 6 });
  expect(screen.getByText("Prescription settings saved.")).toBeInTheDocument();
});

it("warns what having no end date means", async () => {
  render(<PrescriptionSettingsPage />);
  fireEvent.change(await screen.findByLabelText("When the doctor wrote no end date"), { target: { value: "0" } });
  expect(screen.getByText(/can be dispensed on however old it is/)).toBeInTheDocument();
});

it("names who may check prescriptions, without the revoked, and links to where that is recorded", async () => {
  render(<PrescriptionSettingsPage />);
  expect(await screen.findByText("Anjali Fernando")).toBeInTheDocument();
  expect(screen.getByText("SLMC PH-10021 · valid to 18 Dec 2099")).toBeInTheDocument();
  expect(screen.queryByText("Gone")).toBeNull();
  expect(screen.getByRole("link", { name: "Manage registrations" })).toHaveAttribute("href", "/users/registrations");
});

it("says when nobody can", async () => {
  jest.mocked(fetchRegistrations).mockResolvedValue([]);
  render(<PrescriptionSettingsPage />);
  expect(await screen.findByText("Nobody holds a current registration")).toBeInTheDocument();
});
