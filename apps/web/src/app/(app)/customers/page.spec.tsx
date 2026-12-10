import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import CustomersPage from "./page";
import { prescriptionLine } from "./customer-row-display";
import type { CustomerListItem } from "./types";

const apiJson = jest.fn();
jest.mock("@/lib/auth-client", () => ({ apiJson: (...args: unknown[]) => apiJson(...args) }));
jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock("@/lib/permissions", () => ({
  usePermissions: () => ({ permissionKeys: ["customers.create", "customers.manage"], loading: false }),
}));
jest.mock("./components/customer-detail-modal", () => ({ CustomerDetailModal: () => null }));
jest.mock("./components/customer-form-modal", () => ({ CustomerFormModal: () => null }));

function customer(overrides: Partial<CustomerListItem> = {}): CustomerListItem {
  return {
    id: "c1",
    fullName: "Gayani Silva",
    phone: "0771234513",
    email: null,
    address: null,
    notes: null,
    isActive: true,
    createdAt: "2026-01-05T00:00:00Z",
    _count: { sales: 43, prescriptions: 3 },
    lastVisitAt: "2026-12-08T04:00:00Z",
    spend: "112400.00",
    activePrescriptions: 2,
    nextPrescriptionEnd: "2026-12-15T00:00:00.000Z",
    ...overrides,
  };
}

beforeEach(() => {
  apiJson.mockReset();
  apiJson.mockResolvedValue({
    items: [customer(), customer({ id: "c2", fullName: "Dilani Gunasekara", isActive: false, _count: { sales: 0, prescriptions: 0 }, lastVisitAt: null, spend: "0.00", activePrescriptions: 0, nextPrescriptionEnd: null })],
    total: 2,
    page: 1,
    pageSize: 25,
  });
});

it("shows last visit, what they bought and prescriptions, as on the board", async () => {
  render(<CustomersPage />);
  expect(await screen.findByText("43 visits")).toBeInTheDocument();
  expect(screen.getByText("LKR 112,400.00 in total")).toBeInTheDocument();
  expect(screen.getByText("2 active")).toBeInTheDocument();
  expect(screen.getByText("Never")).toBeInTheDocument();
  expect(screen.getByText("No purchases")).toBeInTheDocument();
  expect(screen.getAllByText("Inactive")).toHaveLength(2); // the chip and the badge
  expect(screen.getByText(/2 customers · what they bought/)).toBeInTheDocument();
});

it("filters by status with chips", async () => {
  render(<CustomersPage />);
  await screen.findByText("43 visits");
  fireEvent.click(screen.getByRole("button", { name: /^Inactive/ }));
  await waitFor(() => expect(apiJson.mock.calls.at(-1)?.[0]).toContain("status=inactive"));
});

it("shows what a customer owes, and the Owes money chip filters to them (#365)", async () => {
  apiJson.mockResolvedValue({
    items: [customer({ owes: "14200.00" }), customer({ id: "c2", fullName: "Amaya Dias", owes: "0.00" })],
    total: 2,
    page: 1,
    pageSize: 25,
    owesCount: 6,
    owesTotal: "38400.00",
  });
  render(<CustomersPage />);
  expect(await screen.findByText("LKR 14,200.00")).toBeInTheDocument();
  expect(screen.getByText("—")).toBeInTheDocument();
  expect(screen.getByText(/LKR 38,400.00 owed on credit by 6 customers/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /^Owes money/ }));
  await waitFor(() => expect(apiJson.mock.calls.at(-1)?.[0]).toContain("status=owes"));
});

it("flags a prescription that runs out within two weeks only", () => {
  const today = new Date(2026, 11, 8);
  expect(prescriptionLine(customer(), today)).toEqual({ main: "2 active", runsOut: "Runs out 15 Dec" });
  expect(prescriptionLine(customer({ nextPrescriptionEnd: "2027-03-01T00:00:00.000Z" }), today).runsOut).toBeNull();
  expect(prescriptionLine(customer({ activePrescriptions: 0, nextPrescriptionEnd: null }), today).main).toBe("None active");
});
