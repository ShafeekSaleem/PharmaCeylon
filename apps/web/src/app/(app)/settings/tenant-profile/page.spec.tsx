import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import TenantProfilePage from "./page";
import { fetchTenantProfile, saveTenantProfile } from "./api";

jest.mock("./api", () => ({ fetchTenantProfile: jest.fn(), saveTenantProfile: jest.fn() }));
let keys = ["tenant.profile_manage"];
jest.mock("@/lib/permissions", () => ({ usePermissions: () => ({ permissionKeys: keys, loading: false }) }));
jest.mock("@/components/ui", () => {
  const actual = jest.requireActual("@/components/ui");
  return {
    ...actual,
    PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
    ImageUpload: () => <div>logo upload</div>,
  };
});

const profile = {
  code: "PC-001",
  displayName: "City Pharmacy",
  legalName: "City Pharmacy (Pvt) Ltd",
  complianceRegion: "LK",
  timezone: "Asia/Colombo",
  currency: "LKR",
  dateFormat: "DD/MM/YYYY",
  fiscalYearStartMonth: 4,
  businessRegistrationNo: "PV 12345",
  logoUrl: null,
  addressLine1: "12 Galle Road",
  addressLine2: null,
  city: "Colombo",
  postalCode: "00300",
  email: null,
  phone: null,
  taxIdentificationNo: null,
  vatRegistrationNo: null,
};

beforeEach(() => {
  keys = ["tenant.profile_manage"];
  (fetchTenantProfile as jest.Mock).mockResolvedValue(profile);
  (saveTenantProfile as jest.Mock).mockImplementation(async (p) => ({ ...profile, ...p }));
});

it("groups the profile and shows fixed money and date facts", async () => {
  render(<TenantProfilePage />);
  expect(await screen.findByRole("region", { name: "Name and logo" })).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Registration" })).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Head office contact" })).toBeInTheDocument();
  expect(screen.getByText("PC-001")).toBeInTheDocument();
  expect(screen.getByText("Asia/Colombo")).toBeInTheDocument();
  expect(screen.getByLabelText("Financial year starts")).toHaveValue("4");
});

it("names what changed and sends stored currency and date format back unchanged", async () => {
  render(<TenantProfilePage />);
  fireEvent.change(await screen.findByLabelText("City"), { target: { value: "Kandy" } });
  fireEvent.change(screen.getByLabelText("Financial year starts"), { target: { value: "1" } });
  expect(screen.getByText("2 unsaved changes: city, financial year")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() =>
    expect(saveTenantProfile).toHaveBeenCalledWith(
      expect.objectContaining({ city: "Kandy", fiscalYearStartMonth: 1, currency: "LKR", dateFormat: "DD/MM/YYYY" }),
    ),
  );
  expect(await screen.findByText("Pharmacy profile saved.")).toBeInTheDocument();
});

it("is read-only for people who cannot manage the profile", async () => {
  keys = [];
  render(<TenantProfilePage />);
  expect(await screen.findByText("Only the owner can change the pharmacy profile.")).toBeInTheDocument();
  expect(screen.getByLabelText("City")).toBeDisabled();
  expect(screen.queryByRole("button", { name: /Save/ })).not.toBeInTheDocument();
});

it("explains a cleared name instead of saving", async () => {
  render(<TenantProfilePage />);
  fireEvent.change(await screen.findByLabelText("Name customers see"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(
    await screen.findByText("The pharmacy needs a name customers see and a legal name."),
  ).toBeInTheDocument();
  expect(saveTenantProfile).not.toHaveBeenCalled();
});
