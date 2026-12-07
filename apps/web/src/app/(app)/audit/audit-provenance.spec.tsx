import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import AuditPage from "./page";
import { buildQuery } from "./hooks/use-audit-events";
import { DEFAULT_FILTERS } from "./constants";
import { auditCounterText, auditPeopleText } from "./utils";

const apiJson = jest.fn();
jest.mock("@/lib/auth-client", () => ({ apiJson: (path: string) => apiJson(path) }));
jest.mock("@/lib/use-auth", () => ({ useAuth: () => ({ branchId: "b1" }) }));
jest.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));

const T = "11111111-1111-4111-8111-111111111111";
const S = "22222222-2222-4222-8222-222222222222";
const U = "33333333-3333-4333-8333-333333333333";

const row = {
  id: "e1",
  tenantId: "t",
  branchId: "b1",
  actorUserId: U,
  eventName: "till_shift.closed",
  entityName: "till_shift",
  entityId: S,
  payload: { closeKind: "assisted", assistanceReason: "Cashier went home ill" },
  createdAt: "2026-12-07T06:00:00Z",
  critical: false,
  actor: { id: U, fullName: "Asha Perera", email: "a@example.com" },
  branch: { id: "b1", name: "Main" },
  entityLabel: null,
  provenance: {
    terminal: { id: T, label: "Front PC" },
    enrollmentId: null,
    shift: { id: S, number: "S-0412" },
    commandId: null,
    requestedBy: null,
    approvedBy: null,
    executedBy: { id: U, name: "Asha Perera" },
  },
};

beforeEach(() => {
  apiJson.mockImplementation((path: string) =>
    Promise.resolve(
      path.startsWith("/audit/events")
        ? { items: [row], total: 1 }
        : { eventsToday: 0, activeActors: 0, criticalActions: 0, failedLogins: 0 },
    ),
  );
});

describe("audit log counter provenance (W10 #72)", () => {
  it("shows counter, shift and who closed it, and filters by the shift when it is clicked", async () => {
    render(<AuditPage />);
    expect(await screen.findByRole("button", { name: "Front PC" })).toBeInTheDocument();
    expect(screen.getByText("Assisted close: Cashier went home ill")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "S-0412" }));
    await waitFor(() =>
      expect(apiJson).toHaveBeenCalledWith(expect.stringContaining(`shiftId=${S}`)),
    );
    expect(screen.getByText("Shift: S-0412")).toBeInTheDocument();
  });

  it("sends one provenance filter as its query parameter", () => {
    const qs = buildQuery(
      { ...DEFAULT_FILTERS, module: "counters", provenance: { kind: "person", id: U, label: "Asha" } },
      1,
    );
    expect(qs).toContain(`personUserId=${U}`);
    expect(qs).toContain("module=counters");
  });

  it("summarises counter and people for export", () => {
    expect(auditCounterText(row.provenance)).toBe("Front PC · S-0412");
    expect(auditPeopleText(row.provenance)).toBe("Done by Asha Perera");
    expect(auditCounterText(undefined)).toBeNull();
  });
});
