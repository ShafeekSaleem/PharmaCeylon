import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import AuditPage from "./page";

const apiJson = jest.fn();
jest.mock("@/lib/auth-client", () => ({ apiJson: (path: string) => apiJson(path) }));
jest.mock("@/lib/use-auth", () => ({ useAuth: () => ({ branchId: "b1" }) }));
jest.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));

const row = {
  id: "e1",
  tenantId: "t",
  branchId: "b1",
  actorUserId: "u1",
  eventName: "sale.voided",
  entityName: "sale",
  entityId: "11111111-1111-4111-8111-111111111111",
  payload: {},
  createdAt: "2026-12-08T05:06:00Z",
  critical: true,
  actor: { id: "u1", fullName: "Dinesh Wickramasinghe", email: "d@example.com" },
  branch: { id: "b1", name: "Colombo — Main" },
  entityLabel: "INV-MAIN-12733",
  provenance: null,
};

beforeEach(() => {
  apiJson.mockReset();
  apiJson.mockImplementation((path: string) =>
    Promise.resolve(
      path.startsWith("/audit/events")
        ? { items: [row], total: 1 }
        : { eventsToday: 312, activeActors: 9, criticalActions: 3, failedLogins: 2 },
    ),
  );
});

it("sums up today in the header and points at what needs a look (UI1 Phase 5)", async () => {
  render(<AuditPage />);
  expect(await screen.findByText(/Today 312 events by 9 people/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "3 critical actions today" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "2 failed sign-ins today" }));
  await waitFor(() =>
    expect(apiJson).toHaveBeenCalledWith(expect.stringContaining("action=login_failed")),
  );
});

it("puts what happened, the document and where on one row", async () => {
  render(<AuditPage />);
  expect(await screen.findByRole("link", { name: "INV-MAIN-12733" })).toBeInTheDocument();
  expect(screen.getByText("Colombo — Main")).toBeInTheDocument();
  expect(screen.getAllByText("Critical")).toHaveLength(3); // chip, hidden column header and the row badge
  expect(screen.getByRole("group", { name: "Quick filters" })).toBeInTheDocument();
});
