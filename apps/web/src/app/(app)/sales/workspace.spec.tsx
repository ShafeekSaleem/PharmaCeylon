import { render, screen } from "@testing-library/react";
import SalesPage from "./page";

let mockKeys = ["sales.view", "returns.approve", "tenant.management"];
let mockParams = new URLSearchParams();
const replace = jest.fn();
jest.mock("next/navigation", () => ({
  useSearchParams: () => mockParams,
  useRouter: () => ({ replace, push: jest.fn() }),
}));
jest.mock("@/lib/permissions", () => ({
  usePermissions: () => ({ permissionKeys: mockKeys, loading: false, hasLoadedOnce: true }),
}));
jest.mock("@/lib/use-auth", () => ({ useAuth: () => ({ branchId: "branch-a" }) }));
jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn().mockResolvedValue({ total: 0, items: [] }) }));
jest.mock("./sales-history", () => ({
  __esModule: true,
  default: (props: { showNeedsLook: boolean; initialView?: string; initialItem?: string | null; linkedSale?: string | null }) => (
    <div>
      <p>History content</p>
      <p>Tab {props.initialView}</p>
      <p>{props.showNeedsLook ? "Needs a look offered" : "No needs a look"}</p>
      <p>Item {props.initialItem ?? "none"}</p>
      <p>Sale {props.linkedSale ?? "none"}</p>
    </div>
  ),
}));

beforeEach(() => {
  mockKeys = ["sales.view", "returns.approve", "tenant.management"];
  mockParams = new URLSearchParams();
  replace.mockReset();
});

it("shows the sales history, with Needs a look for someone who can act on it", () => {
  render(<SalesPage />);
  expect(screen.getByText("History content")).toBeInTheDocument();
  expect(screen.getByText("Needs a look offered")).toBeInTheDocument();
  // The four queue boxes are gone: the work is one chip now.
  expect(screen.queryByRole("link", { name: /Refunds to approve/ })).not.toBeInTheDocument();
});

it("doesn't offer Needs a look to a history-only role", () => {
  mockKeys = ["sales.view"];
  render(<SalesPage />);
  expect(screen.getByText("No needs a look")).toBeInTheDocument();
});

it.each([
  ["view=pending-approvals&request=r-1", "/sales?tab=needs-look&item=refund%3Ar-1"],
  ["request=r-2", "/sales?tab=needs-look&item=refund%3Ar-2"],
  ["view=payment-recovery&attemptId=a-1", "/sales?tab=needs-look&item=payment_recovery%3Aa-1"],
  ["view=unresolved-money&paymentId=p-1", "/sales?tab=needs-look&item=collected_money%3Ap-1"],
  ["view=incident-notes&recordId=n-1&status=held", "/sales?tab=needs-look&item=incident%3An-1"],
  ["view=incident-notes", "/sales?tab=needs-look"],
])("sends the old queue link %s to the same record in Needs a look", (query, target) => {
  mockParams = new URLSearchParams(query);
  render(<SalesPage />);
  expect(replace).toHaveBeenCalledWith(target, { scroll: false });
  expect(screen.queryByText("History content")).not.toBeInTheDocument();
});

it("passes the record a link names to the list", () => {
  mockParams = new URLSearchParams("tab=needs-look&item=refund:r-9");
  render(<SalesPage />);
  expect(screen.getByText("Tab needs-look")).toBeInTheDocument();
  expect(screen.getByText("Item refund:r-9")).toBeInTheDocument();
});

it("passes the sale a link names to the list", () => {
  mockParams = new URLSearchParams("sale=sale-9");
  render(<SalesPage />);
  expect(screen.getByText("Sale sale-9")).toBeInTheDocument();
  expect(replace).not.toHaveBeenCalled();
});

it("gives an approver who can't read sales only the work, never the history", async () => {
  mockKeys = ["returns.approve"];
  render(<SalesPage />);
  expect(screen.queryByText("History content")).not.toBeInTheDocument();
  expect(await screen.findByText("All clear")).toBeInTheDocument();
});

it("opens the list on the chip named in the link, and ignores one it doesn't know", () => {
  mockParams = new URLSearchParams("tab=refunds");
  const view = render(<SalesPage />);
  expect(screen.getByText("Tab refunds")).toBeInTheDocument();
  mockParams = new URLSearchParams("tab=everything");
  view.rerender(<SalesPage />);
  expect(screen.getByText("Tab all")).toBeInTheDocument();
});
