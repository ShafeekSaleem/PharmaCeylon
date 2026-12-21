import { render, screen } from "@testing-library/react";
import { SupplierPaymentsDueWidget } from "./supplier-payments-due";
import type { DashboardData } from "../hooks/use-dashboard-data";

jest.mock("@/lib/permissions", () => ({
  usePermissions: () => ({ permissionKeys: ["suppliers.pay"], accessResolved: true }),
}));

const base = {
  canViewReports: true,
  loading: false,
  branchName: "Colombo — Main",
  failedSections: new Set<string>(),
};

const financial = {
  receivablesOutstanding: 0,
  receivablesCustomerCount: 0,
  receivablesNote: "",
  payablesOutstanding: 312840,
  payablesSupplierCount: 4,
  payablesInvoiceCount: 6,
  payablesDue: { overdue: 48200, nextSevenDays: 96500, later: 168140 },
};

it("shows what this branch owes and what more the business owes as a whole", () => {
  render(
    <SupplierPaymentsDueWidget
      data={{
        ...base,
        financial: {
          ...financial,
          scope: "branch",
          payablesBusinessWide: { outstanding: 41000, supplierCount: 1 },
        },
      } as unknown as DashboardData}
    />,
  );
  expect(screen.getByRole("heading", { name: "Supplier payments" })).toBeInTheDocument();
  expect(screen.getByText("Invoices for this branch only")).toBeInTheDocument();
  expect(screen.getByText("Owed by Colombo — Main")).toBeInTheDocument();
  expect(screen.getByText("4 suppliers · 6 open invoices")).toBeInTheDocument();
  expect(screen.getByText("Overdue")).toBeInTheDocument();
  expect(screen.getByText("Due in 7 days")).toBeInTheDocument();
  expect(screen.getByText(/more is owed for the business as a whole/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Supplier invoices/ })).toHaveAttribute(
    "href",
    "/purchasing/invoices?status=outstanding",
  );
});

it("says company-wide and leaves out the extra line when the figures cover the whole business", () => {
  render(
    <SupplierPaymentsDueWidget
      data={{
        ...base,
        financial: { ...financial, scope: "tenant", payablesBusinessWide: null },
      } as unknown as DashboardData}
    />,
  );
  expect(screen.getByText("Company-wide")).toBeInTheDocument();
  expect(screen.getByText("Owed to suppliers")).toBeInTheDocument();
  expect(screen.queryByText(/business as a whole/)).not.toBeInTheDocument();
});

it("shows nothing without the reports permission", () => {
  const { container } = render(
    <SupplierPaymentsDueWidget
      data={{ ...base, canViewReports: false } as unknown as DashboardData}
    />,
  );
  expect(container).toBeEmptyDOMElement();
});
