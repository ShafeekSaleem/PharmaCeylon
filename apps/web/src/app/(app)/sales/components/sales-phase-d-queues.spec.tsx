import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QUEUE_DEEP_LINK_NOT_FOUND } from "../lib/use-queue-deep-link";
import { apiJson } from "@/lib/auth-client";
import { ApiError } from "@/lib/api-error";
import { SALES_QUEUE_ACCESS_DENIED } from "./sales-queue-access";
import SalesIncidentNotes from "./sales-incident-notes";
import SalesPaymentRecovery from "./sales-payment-recovery";
import SalesCollectedMoney from "./sales-collected-money";
import type {
  CollectedMoneyRow,
  PaymentRecoveryRow,
  SaleIncidentNoteRow,
} from "../types";

jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));

let mockSearchParams = new URLSearchParams();
const searchListeners = new Set<() => void>();

function applyHref(href: string) {
  const query = href.includes("?") ? href.slice(href.indexOf("?") + 1) : "";
  mockSearchParams = new URLSearchParams(query);
  searchListeners.forEach((listener) => listener());
}

const mockReplace = jest.fn((href: string) => applyHref(href));

jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace }),
  useSearchParams: () => {
    const [, setTick] = React.useState(0);
    React.useEffect(() => {
      const bump = () => setTick((value) => value + 1);
      searchListeners.add(bump);
      return () => {
        searchListeners.delete(bump);
      };
    }, []);
    return mockSearchParams;
  },
}));

let branchId: string | null = "branch-a";
jest.mock("@/lib/use-auth", () => ({ useAuth: () => ({ branchId }) }));

const incidentRow = (overrides: Partial<SaleIncidentNoteRow> = {}): SaleIncidentNoteRow => ({
  id: "note-1",
  recordId: "INC-0042",
  branchId: "branch-a",
  terminalId: "term-1",
  terminalLabel: "Till 1",
  registerLabel: "Counter 1",
  status: "accepted",
  heldReason: null,
  incidentCategory: "Card",
  description: "Drawer wouldn't open",
  recordedAt: "2026-11-20T10:00:00.000Z",
  receivedAt: "2026-11-17T06:00:00.000Z",
  recordedBy: { id: "u1", fullName: "Nimal Perera" },
  sale: { id: "sale-1", invoiceNo: "C1R-000186" },
  offlineCommandId: "cmd-1",
  href: "/sales/sale-1",
  ...overrides,
});

const paymentRow = (overrides: Partial<PaymentRecoveryRow> = {}): PaymentRecoveryRow => ({
  attemptId: "att-1",
  branchId: "branch-a",
  terminalId: "term-1",
  terminalLabel: "Counter 1",
  heldReason: "card_payment_mismatch",
  explanation: "Approved amount differs from collected.",
  amountMinor: 125000,
  providerReference: "REF-88",
  approvalCode: "A1",
  cardState: "Approved, amount mismatch",
  recordedAt: "2026-11-20T11:00:00.000Z",
  receivedAt: "2026-11-20T11:01:00.000Z",
  sale: { id: "sale-2", invoiceNo: "C1R-000187" },
  offlineCommandId: "cmd-2",
  clearsOnUpload: true,
  ...overrides,
});

const moneyRow = (overrides: Partial<CollectedMoneyRow> = {}): CollectedMoneyRow => ({
  id: "money-1",
  branchId: "branch-a",
  amountMinor: 365800,
  method: "card",
  providerReference: "PR-1",
  approvalCode: "77",
  approvedAt: "2026-11-20T09:00:00.000Z",
  collectedAt: "2026-11-20T09:05:00.000Z",
  shiftId: "shift-1",
  shiftNumber: "S-0042",
  staffUserId: "u1",
  staffName: "Ruwan Jayasuriya",
  settlementId: "set-1",
  journalReviewId: "rev-1",
  offlineCommandId: null,
  receiptNumber: null,
  status: "unresolved",
  ...overrides,
});

function incidentCalls(): URLSearchParams[] {
  return jest
    .mocked(apiJson)
    .mock.calls.map(([path]) => String(path))
    .filter((path) => path.startsWith("/sales/incident-notes?"))
    .map((path) => new URLSearchParams(path.split("?")[1]));
}

beforeEach(() => {
  branchId = "branch-a";
  mockSearchParams = new URLSearchParams();
  mockReplace.mockReset();
  mockReplace.mockImplementation((href: string) => applyHref(href));
  jest.mocked(apiJson).mockReset();
});

describe("incident notes queue", () => {
  it("shows a calm no-access state on 403, not a red error", async () => {
    jest.mocked(apiJson).mockRejectedValueOnce(new ApiError("Forbidden", 403, {}));
    render(<SalesIncidentNotes />);
    expect(await screen.findByText("Insufficient permissions")).toBeInTheDocument();
    expect(screen.getByText(SALES_QUEUE_ACCESS_DENIED)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("does not show a sort-order footer label", async () => {
    jest.mocked(apiJson).mockResolvedValue({
      items: [incidentRow()],
      total: 1,
      page: 1,
      pageSize: 25,
      asOf: "2026-11-20T12:00:00.000Z",
    });
    render(<SalesIncidentNotes />);
    await screen.findByText("Till 1");
    expect(screen.queryByText("Oldest first")).not.toBeInTheDocument();
  });

  it("requests open notes by default and switches to held on the status toggle", async () => {
    jest.mocked(apiJson).mockResolvedValue({
      items: [incidentRow()],
      total: 1,
      page: 1,
      pageSize: 25,
      asOf: "2026-11-20T12:00:00.000Z",
    });
    render(<SalesIncidentNotes />);
    await waitFor(() => expect(incidentCalls().at(-1)?.get("status")).toBe("open"));

    jest.mocked(apiJson).mockResolvedValueOnce({
      items: [
        incidentRow({
          status: "held",
          heldReason: "shift_unverified",
          description: "Shift never closed",
        }),
      ],
      total: 1,
      page: 1,
      pageSize: 25,
      asOf: "2026-11-20T12:00:00.000Z",
    });
    fireEvent.click(screen.getByRole("tab", { name: "Held" }));
    await waitFor(() => expect(incidentCalls().at(-1)?.get("status")).toBe("held"));
    expect(incidentCalls().at(-1)?.get("page")).toBe("1");
    fireEvent.click(screen.getAllByText("Till 1")[0]!);
    expect(
      within(screen.getByRole("dialog")).getByText(
        "Waiting for the shift this record cites to reach the server.",
      ),
    ).toBeInTheDocument();
  });

  it("lists rows, opens the drawer, and shows empty and error states", async () => {
    jest.mocked(apiJson).mockResolvedValueOnce({
      items: [incidentRow()],
      total: 1,
      page: 1,
      pageSize: 25,
      asOf: "2026-11-20T12:00:00.000Z",
    });
    render(<SalesIncidentNotes />);
    expect(await screen.findByText("3 days late")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Till 1"));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("Actions come later.")).toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).getByText("Terminal")).toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).getByText("Drawer wouldn't open")).toBeInTheDocument();

    jest.mocked(apiJson).mockRejectedValueOnce(new Error("Queue unavailable"));
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("Queue unavailable")).toBeInTheDocument();

    jest.mocked(apiJson).mockResolvedValueOnce({ items: [], total: 0, page: 1, pageSize: 25, asOf: "" });
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("No incident notes to review")).toBeInTheDocument();
  });

  it("opens from recordId deep link and selects held when status=held", async () => {
    mockSearchParams = new URLSearchParams(
      "view=incident-notes&recordId=INC-0042&status=held",
    );
    jest.mocked(apiJson).mockResolvedValue({
      items: [incidentRow({ status: "held", heldReason: "payment_uncertain" })],
      total: 1,
      page: 1,
      pageSize: 25,
      asOf: "2026-11-20T12:00:00.000Z",
    });
    render(<SalesIncidentNotes />);
  const heldCalls = () =>
    incidentCalls().filter((p) => p.get("status") === "held");
    await waitFor(() => expect(heldCalls().length).toBeGreaterThan(0));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Incident INC-0042/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getAllByRole("button", { name: "Close" }).at(-1)!);
    expect(mockReplace).toHaveBeenCalledWith("/sales?view=incident-notes&status=held");
  });

  it("falls back calmly when recordId is unknown", async () => {
    mockSearchParams = new URLSearchParams(
      "view=incident-notes&recordId=missing-id",
    );
    jest.mocked(apiJson).mockImplementation((path) => {
      const value = String(path);
      if (value === "/sales/incident-notes/missing-id") {
        return Promise.reject(new ApiError("Not found", 404, {}));
      }
      return Promise.resolve({
        items: [incidentRow()],
        total: 1,
        page: 1,
        pageSize: 25,
        asOf: "2026-11-20T12:00:00.000Z",
      });
    });
    const view = render(<SalesIncidentNotes />);
    await screen.findByText("Till 1");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(mockSearchParams.get("recordId")).toBeNull());
    expect(await screen.findByText(QUEUE_DEEP_LINK_NOT_FOUND)).toBeInTheDocument();
    view.rerender(<SalesIncidentNotes />);
    expect(screen.getByText(QUEUE_DEEP_LINK_NOT_FOUND)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(QUEUE_DEEP_LINK_NOT_FOUND)).not.toBeInTheDocument();
  });

  it("opens the drawer from by-id when recordId is off the loaded page", async () => {
    mockSearchParams = new URLSearchParams(
      "view=incident-notes&recordId=INC-OFF-PAGE",
    );
    jest.mocked(apiJson).mockImplementation((path) => {
      const value = String(path);
      if (value === "/sales/incident-notes/INC-OFF-PAGE") {
        return Promise.resolve(
          incidentRow({
            recordId: "INC-OFF-PAGE",
            terminalLabel: "By-id terminal",
          }),
        );
      }
      return Promise.resolve({
        items: [incidentRow()],
        total: 1,
        page: 1,
        pageSize: 25,
        asOf: "2026-11-20T12:00:00.000Z",
      });
    });
    render(<SalesIncidentNotes />);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("By-id terminal")).toBeInTheDocument();
  });

  it("shows no-access when by-id fetch returns 403", async () => {
    mockSearchParams = new URLSearchParams(
      "view=incident-notes&recordId=INC-FORBIDDEN",
    );
    jest.mocked(apiJson).mockImplementation((path) => {
      const value = String(path);
      if (value === "/sales/incident-notes/INC-FORBIDDEN") {
        return Promise.reject(new ApiError("Forbidden", 403, {}));
      }
      return Promise.resolve({
        items: [],
        total: 0,
        page: 1,
        pageSize: 25,
        asOf: "",
      });
    });
    render(<SalesIncidentNotes />);
    expect(await screen.findByText(SALES_QUEUE_ACCESS_DENIED)).toBeInTheDocument();
    await waitFor(() => expect(mockSearchParams.get("recordId")).toBeNull());
  });

  it("clears a deep-link notice when the status tab changes", async () => {
    mockSearchParams = new URLSearchParams(
      "view=incident-notes&recordId=missing-id",
    );
    jest.mocked(apiJson).mockImplementation((path) => {
      const value = String(path);
      if (value === "/sales/incident-notes/missing-id") {
        return Promise.reject(new ApiError("Not found", 404, {}));
      }
      return Promise.resolve({
        items: [incidentRow()],
        total: 1,
        page: 1,
        pageSize: 25,
        asOf: "2026-11-20T12:00:00.000Z",
      });
    });
    const view = render(<SalesIncidentNotes />);
    await screen.findByText(QUEUE_DEEP_LINK_NOT_FOUND);
    jest.mocked(apiJson).mockResolvedValue({
      items: [incidentRow({ status: "held" })],
      total: 1,
      page: 1,
      pageSize: 25,
      asOf: "2026-11-20T12:00:00.000Z",
    });
    fireEvent.click(screen.getByRole("tab", { name: "Held" }));
    view.rerender(<SalesIncidentNotes />);
    await waitFor(() =>
      expect(screen.queryByText(QUEUE_DEEP_LINK_NOT_FOUND)).not.toBeInTheDocument(),
    );
  });

  it("clears a prior not-found notice when a new deep link arrives", async () => {
    mockSearchParams = new URLSearchParams(
      "view=incident-notes&recordId=missing-id",
    );
    jest.mocked(apiJson).mockImplementation((path) => {
      const value = String(path);
      if (value === "/sales/incident-notes/missing-id") {
        return Promise.reject(new ApiError("Not found", 404, {}));
      }
      if (value === "/sales/incident-notes/INC-0042") {
        return Promise.resolve(incidentRow());
      }
      return Promise.resolve({
        items: [incidentRow()],
        total: 1,
        page: 1,
        pageSize: 25,
        asOf: "2026-11-20T12:00:00.000Z",
      });
    });
    const view = render(<SalesIncidentNotes />);
    await screen.findByText(QUEUE_DEEP_LINK_NOT_FOUND);
    applyHref("/sales?view=incident-notes&recordId=INC-0042");
    view.rerender(<SalesIncidentNotes />);
    await screen.findByRole("dialog");
    expect(screen.queryByText(QUEUE_DEEP_LINK_NOT_FOUND)).not.toBeInTheDocument();
  });

  it("selects Held when a held deep link arrives after mount", async () => {
    jest.mocked(apiJson).mockResolvedValue({
      items: [incidentRow({ status: "held", heldReason: "payment_uncertain" })],
      total: 1,
      page: 1,
      pageSize: 25,
      asOf: "2026-11-20T12:00:00.000Z",
    });
    mockSearchParams = new URLSearchParams("view=incident-notes");
    const view = render(<SalesIncidentNotes />);
    await waitFor(() => expect(incidentCalls().at(-1)?.get("status")).toBe("open"));
    applyHref("/sales?view=incident-notes&recordId=INC-0042&status=held");
    view.rerender(<SalesIncidentNotes />);
    await waitFor(() =>
      expect(screen.getByRole("tab", { name: "Held" })).toHaveAttribute("aria-selected", "true"),
    );
    await screen.findByRole("dialog");
    const byIdCalls = jest
      .mocked(apiJson)
      .mock.calls.filter(([path]) => String(path).startsWith("/sales/incident-notes/"));
    expect(byIdCalls.length).toBe(0);
  });

  it("fetches by id once when a held deep link arrives after mount and the row is off the list", async () => {
    jest.mocked(apiJson).mockImplementation((path) => {
      const value = String(path);
      if (value === "/sales/incident-notes/INC-HELD-LATE") {
        return Promise.resolve(
          incidentRow({
            recordId: "INC-HELD-LATE",
            status: "held",
            heldReason: "payment_uncertain",
            terminalLabel: "Held by-id",
          }),
        );
      }
      const status = new URLSearchParams(value.split("?")[1]).get("status");
      return Promise.resolve({
        items:
          status === "held"
            ? []
            : [incidentRow({ recordId: "INC-OTHER", status: "accepted" })],
        total: status === "held" ? 0 : 1,
        page: 1,
        pageSize: 25,
        asOf: "2026-11-20T12:00:00.000Z",
      });
    });
    mockSearchParams = new URLSearchParams("view=incident-notes");
    const view = render(<SalesIncidentNotes />);
    await waitFor(() => expect(incidentCalls().at(-1)?.get("status")).toBe("open"));
    applyHref("/sales?view=incident-notes&recordId=INC-HELD-LATE&status=held");
    view.rerender(<SalesIncidentNotes />);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Held by-id")).toBeInTheDocument();
    const byIdCalls = jest
      .mocked(apiJson)
      .mock.calls.filter(([path]) => path === "/sales/incident-notes/INC-HELD-LATE");
    expect(byIdCalls.length).toBe(1);
  });

  it("shows the not-found notice on a 400 by-id response and clears the id", async () => {
    mockSearchParams = new URLSearchParams(
      "view=incident-notes&recordId=not-a-uuid",
    );
    jest.mocked(apiJson).mockImplementation((path) => {
      const value = String(path);
      if (value === "/sales/incident-notes/not-a-uuid") {
        return Promise.reject(new ApiError("Validation failed (uuid is expected)", 400, {}));
      }
      return Promise.resolve({
        items: [],
        total: 0,
        page: 1,
        pageSize: 25,
        asOf: "",
      });
    });
    render(<SalesIncidentNotes />);
    expect(await screen.findByText(QUEUE_DEEP_LINK_NOT_FOUND)).toBeInTheDocument();
    await waitFor(() => expect(mockSearchParams.get("recordId")).toBeNull());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("surfaces a generic error on 5xx by-id and clears the id", async () => {
    mockSearchParams = new URLSearchParams(
      "view=payment-recovery&attemptId=att-server-error",
    );
    jest.mocked(apiJson).mockImplementation((path) => {
      const value = String(path);
      if (value === "/sales/payment-recovery/att-server-error") {
        return Promise.reject(new ApiError("Internal error", 503, {}));
      }
      return Promise.resolve({
        items: [],
        total: 0,
        page: 1,
        pageSize: 25,
        asOf: "",
      });
    });
    render(<SalesPaymentRecovery />);
    expect(await screen.findByText("Couldn't load that item")).toBeInTheDocument();
    await waitFor(() => expect(mockSearchParams.get("attemptId")).toBeNull());
  });

  it("surfaces a generic error on a network by-id failure and clears the id", async () => {
    mockSearchParams = new URLSearchParams(
      "view=unresolved-money&paymentId=money-net-fail",
    );
    jest.mocked(apiJson).mockImplementation((path) => {
      const value = String(path);
      if (value === "/sales/collected-money/money-net-fail") {
        return Promise.reject(new TypeError("Failed to fetch"));
      }
      return Promise.resolve({
        items: [],
        total: 0,
        page: 1,
        pageSize: 25,
        asOf: "",
      });
    });
    render(<SalesCollectedMoney />);
    expect(await screen.findByText("Couldn't load that item")).toBeInTheDocument();
    await waitFor(() => expect(mockSearchParams.get("paymentId")).toBeNull());
  });

  it("does not open the drawer when a by-id response arrives after the branch changes", async () => {
    mockSearchParams = new URLSearchParams(
      "view=incident-notes&recordId=INC-LATE",
    );
    let resolveById: (value: unknown) => void = () => {};
    jest.mocked(apiJson).mockImplementation((path) => {
      const value = String(path);
      if (value === "/sales/incident-notes/INC-LATE") {
        return new Promise((resolve) => {
          resolveById = resolve;
        });
      }
      return Promise.resolve({
        items: [],
        total: 0,
        page: 1,
        pageSize: 25,
        asOf: "",
      });
    });
    const view = render(<SalesIncidentNotes />);
    jest.mocked(apiJson).mockResolvedValue({
      items: [incidentRow({ terminalLabel: "Branch B till" })],
      total: 1,
      page: 1,
      pageSize: 25,
      asOf: "2026-11-20T12:00:00.000Z",
    });
    branchId = "branch-b";
    view.rerender(<SalesIncidentNotes />);
    await act(async () => {
      resolveById(
        incidentRow({ recordId: "INC-LATE", terminalLabel: "Stale by-id" }),
      );
    });
    await waitFor(() => expect(screen.getByText("Branch B till")).toBeInTheDocument());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("Stale by-id")).not.toBeInTheDocument();
  });

  it("syncs the Open tab to the URL on the first click during a held deep link", async () => {
    mockSearchParams = new URLSearchParams(
      "view=incident-notes&recordId=INC-0042&status=held",
    );
    jest.mocked(apiJson).mockResolvedValue({
      items: [incidentRow({ status: "held", heldReason: "payment_uncertain" })],
      total: 1,
      page: 1,
      pageSize: 25,
      asOf: "2026-11-20T12:00:00.000Z",
    });
    const view = render(<SalesIncidentNotes />);
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("tab", { name: "Open" }));
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith("/sales?view=incident-notes"),
    );
    view.rerender(<SalesIncidentNotes />);
    expect(screen.getByRole("tab", { name: "Open" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("clears the drawer and ignores stale responses when the branch changes", async () => {
    let resolveBranchA: (value: unknown) => void = () => {};
    jest.mocked(apiJson).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveBranchA = resolve;
        }),
    );

    const view = render(<SalesIncidentNotes />);

    jest.mocked(apiJson).mockResolvedValue({
      items: [incidentRow({ terminalLabel: "Till B" })],
      total: 1,
      page: 1,
      pageSize: 25,
      asOf: "2026-11-20T12:00:00.000Z",
    });

    branchId = "branch-b";
    view.rerender(<SalesIncidentNotes />);

    await act(async () => {
      resolveBranchA({
        items: [incidentRow({ terminalLabel: "Till stale" })],
        total: 1,
        page: 1,
        pageSize: 25,
        asOf: "2026-11-20T12:00:00.000Z",
      });
    });

    await waitFor(() =>
      expect(screen.getByText("Till B")).toBeInTheDocument(),
    );
    expect(screen.queryByText("Till stale")).not.toBeInTheDocument();
  });
});

describe("payment recovery queue", () => {
  it("shows clears on upload pill and drawer fields", async () => {
    jest.mocked(apiJson).mockResolvedValue({
      items: [paymentRow()],
      total: 1,
      page: 1,
      pageSize: 25,
      asOf: "",
    });
    render(<SalesPaymentRecovery />);
    await screen.findByText("Counter 1");
    expect(screen.getByText(/linked sale holds no card payment/i)).toBeInTheDocument();
    expect(screen.getAllByText("Clears on upload").length).toBeGreaterThan(1);
    fireEvent.click(screen.getByText("Counter 1"));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Approved, amount mismatch")).toBeInTheDocument();
  });

  it("opens from attemptId deep link", async () => {
    mockSearchParams = new URLSearchParams(
      "view=payment-recovery&attemptId=att-1",
    );
    jest.mocked(apiJson).mockResolvedValue({
      items: [paymentRow()],
      total: 1,
      page: 1,
      pageSize: 25,
      asOf: "",
    });
    render(<SalesPaymentRecovery />);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getAllByRole("button", { name: "Close" }).at(-1)!);
    expect(mockReplace).toHaveBeenCalledWith("/sales?view=payment-recovery");
  });

  it("opens from by-id when attemptId is off the loaded page", async () => {
    mockSearchParams = new URLSearchParams(
      "view=payment-recovery&attemptId=att-off-page",
    );
    jest.mocked(apiJson).mockImplementation((path) => {
      const value = String(path);
      if (value === "/sales/payment-recovery/att-off-page") {
        return Promise.resolve(
          paymentRow({ attemptId: "att-off-page", terminalLabel: "By-id counter" }),
        );
      }
      return Promise.resolve({
        items: [paymentRow()],
        total: 1,
        page: 1,
        pageSize: 25,
        asOf: "",
      });
    });
    render(<SalesPaymentRecovery />);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("By-id counter")).toBeInTheDocument();
  });

  it("falls back calmly when attemptId is not in the queue", async () => {
    mockSearchParams = new URLSearchParams(
      "view=payment-recovery&attemptId=missing-attempt",
    );
    jest.mocked(apiJson).mockImplementation((path) => {
      const value = String(path);
      if (value === "/sales/payment-recovery/missing-attempt") {
        return Promise.reject(new ApiError("Not found", 404, {}));
      }
      return Promise.resolve({
        items: [paymentRow()],
        total: 1,
        page: 1,
        pageSize: 25,
        asOf: "",
      });
    });
    const view = render(<SalesPaymentRecovery />);
    await screen.findByText("Counter 1");
    await waitFor(() => expect(mockSearchParams.get("attemptId")).toBeNull());
    expect(await screen.findByText(QUEUE_DEEP_LINK_NOT_FOUND)).toBeInTheDocument();
    view.rerender(<SalesPaymentRecovery />);
    expect(screen.getByText(QUEUE_DEEP_LINK_NOT_FOUND)).toBeInTheDocument();
  });

  it("shows no-access when payment recovery by-id returns 403", async () => {
    mockSearchParams = new URLSearchParams(
      "view=payment-recovery&attemptId=att-forbidden",
    );
    jest.mocked(apiJson).mockImplementation((path) => {
      const value = String(path);
      if (value === "/sales/payment-recovery/att-forbidden") {
        return Promise.reject(new ApiError("Forbidden", 403, {}));
      }
      return Promise.resolve({
        items: [],
        total: 0,
        page: 1,
        pageSize: 25,
        asOf: "",
      });
    });
    render(<SalesPaymentRecovery />);
    expect(await screen.findByText(SALES_QUEUE_ACCESS_DENIED)).toBeInTheDocument();
  });

  it("resets when the branch changes", async () => {
    jest.mocked(apiJson).mockResolvedValue({
      items: [paymentRow()],
      total: 1,
      page: 1,
      pageSize: 25,
      asOf: "",
    });
    const view = render(<SalesPaymentRecovery />);
    await screen.findByText("Counter 1");
    fireEvent.click(screen.getByText("Counter 1"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    branchId = "branch-b";
    view.rerender(<SalesPaymentRecovery />);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});

describe("collected money queue", () => {
  it("marks every row unresolved and opens the drawer", async () => {
    jest.mocked(apiJson).mockResolvedValue({
      items: [moneyRow()],
      total: 1,
      page: 1,
      pageSize: 25,
      asOf: "",
    });
    render(<SalesCollectedMoney />);
    await screen.findByText("Ruwan Jayasuriya");
    expect(screen.getAllByText("Unresolved").length).toBeGreaterThan(0);
    expect(screen.getByText("Card")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Ruwan Jayasuriya"));
    await waitFor(() => expect(screen.getByText("Receipt number")).toBeInTheDocument());
  });

  it("opens by id after page 1 misses instead of paging the list", async () => {
    jest.mocked(apiJson).mockImplementation((path) => {
      const value = String(path);
      if (value === "/sales/collected-money/money-26") {
        return Promise.resolve(
          moneyRow({ id: "money-26", staffName: "Target staff" }),
        );
      }
      return Promise.resolve({
        items: Array.from({ length: 25 }, (_, i) =>
          moneyRow({ id: `fill-${i}`, staffName: `Staff ${i}` }),
        ),
        total: 26,
        page: 1,
        pageSize: 25,
        asOf: "",
      });
    });
    mockSearchParams = new URLSearchParams(
      "view=unresolved-money&paymentId=money-26",
    );
    render(<SalesCollectedMoney />);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Target staff")).toBeInTheDocument();
    const pages = jest
      .mocked(apiJson)
      .mock.calls.map(([path]) => new URLSearchParams(String(path).split("?")[1]).get("page"))
      .filter(Boolean);
    expect(pages).toEqual(["1"]);
    expect(
      jest.mocked(apiJson).mock.calls.some(([path]) => path === "/sales/collected-money/money-26"),
    ).toBe(true);
  });

  it("shows a notice when paymentId is not in the queue", async () => {
    mockSearchParams = new URLSearchParams(
      "view=unresolved-money&paymentId=missing-payment",
    );
    jest.mocked(apiJson).mockImplementation((path) => {
      const value = String(path);
      if (value === "/sales/collected-money/missing-payment") {
        return Promise.reject(new ApiError("Not found", 404, {}));
      }
      return Promise.resolve({
        items: [moneyRow()],
        total: 1,
        page: 1,
        pageSize: 25,
        asOf: "",
      });
    });
    const view = render(<SalesCollectedMoney />);
    await screen.findByText("Ruwan Jayasuriya");
    await waitFor(() => expect(mockSearchParams.get("paymentId")).toBeNull());
    expect(await screen.findByText(QUEUE_DEEP_LINK_NOT_FOUND)).toBeInTheDocument();
    view.rerender(<SalesCollectedMoney />);
    expect(screen.getByText(QUEUE_DEEP_LINK_NOT_FOUND)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(QUEUE_DEEP_LINK_NOT_FOUND)).not.toBeInTheDocument();
  });

  it("opens from by-id when paymentId is off the loaded page", async () => {
    mockSearchParams = new URLSearchParams(
      "view=unresolved-money&paymentId=money-off-queue",
    );
    jest.mocked(apiJson).mockImplementation((path) => {
      const value = String(path);
      if (value === "/sales/collected-money/money-off-queue") {
        return Promise.resolve(
          moneyRow({ id: "money-off-queue", staffName: "By-id staff" }),
        );
      }
      return Promise.resolve({
        items: [moneyRow()],
        total: 1,
        page: 1,
        pageSize: 25,
        asOf: "",
      });
    });
    render(<SalesCollectedMoney />);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("By-id staff")).toBeInTheDocument();
    expect(
      jest.mocked(apiJson).mock.calls.some(([path]) => path === "/sales/collected-money/money-off-queue"),
    ).toBe(true);
  });

  it("shows no-access when collected-money by-id returns 403", async () => {
    mockSearchParams = new URLSearchParams(
      "view=unresolved-money&paymentId=money-forbidden",
    );
    jest.mocked(apiJson).mockImplementation((path) => {
      const value = String(path);
      if (value === "/sales/collected-money/money-forbidden") {
        return Promise.reject(new ApiError("Forbidden", 403, {}));
      }
      return Promise.resolve({
        items: [],
        total: 0,
        page: 1,
        pageSize: 25,
        asOf: "",
      });
    });
    render(<SalesCollectedMoney />);
    expect(await screen.findByText(SALES_QUEUE_ACCESS_DENIED)).toBeInTheDocument();
  });

  it("clears a prior not-found notice when a new payment deep link arrives", async () => {
    mockSearchParams = new URLSearchParams(
      "view=unresolved-money&paymentId=missing-payment",
    );
    jest.mocked(apiJson).mockImplementation((path) => {
      const value = String(path);
      if (value === "/sales/collected-money/missing-payment") {
        return Promise.reject(new ApiError("Not found", 404, {}));
      }
      if (value === "/sales/collected-money/money-1") {
        return Promise.resolve(moneyRow());
      }
      return Promise.resolve({
        items: [moneyRow()],
        total: 1,
        page: 1,
        pageSize: 25,
        asOf: "",
      });
    });
    const view = render(<SalesCollectedMoney />);
    await screen.findByText(QUEUE_DEEP_LINK_NOT_FOUND);
    applyHref("/sales?view=unresolved-money&paymentId=money-1");
    view.rerender(<SalesCollectedMoney />);
    await screen.findByRole("dialog");
    expect(screen.queryByText(QUEUE_DEEP_LINK_NOT_FOUND)).not.toBeInTheDocument();
  });

  it("opens from paymentId deep link", async () => {
    mockSearchParams = new URLSearchParams(
      "view=unresolved-money&paymentId=money-1",
    );
    jest.mocked(apiJson).mockResolvedValue({
      items: [moneyRow()],
      total: 1,
      page: 1,
      pageSize: 25,
      asOf: "",
    });
    render(<SalesCollectedMoney />);
    const dialog = await screen.findByRole("dialog");
    await waitFor(() =>
      expect(within(dialog).getByText("Receipt number")).toBeInTheDocument(),
    );
    fireEvent.click(within(dialog).getAllByRole("button", { name: "Close" }).at(-1)!);
    expect(mockReplace).toHaveBeenCalledWith("/sales?view=unresolved-money");
  });

  it("resets when the branch changes", async () => {
    jest.mocked(apiJson).mockResolvedValue({
      items: [moneyRow()],
      total: 1,
      page: 1,
      pageSize: 25,
      asOf: "",
    });
    const view = render(<SalesCollectedMoney />);
    await screen.findByText("Ruwan Jayasuriya");
    fireEvent.click(screen.getByText("Ruwan Jayasuriya"));
    branchId = "branch-b";
    view.rerender(<SalesCollectedMoney />);
    await waitFor(() => expect(screen.queryByText("Receipt number")).not.toBeInTheDocument());
  });

  it("clears paymentId from the URL when the branch changes", async () => {
    branchId = "branch-a";
    mockSearchParams = new URLSearchParams(
      "view=unresolved-money&paymentId=money-1",
    );
    jest.mocked(apiJson).mockResolvedValue({
      items: [moneyRow()],
      total: 1,
      page: 1,
      pageSize: 25,
      asOf: "",
    });
    const view = render(<SalesCollectedMoney />);
    await screen.findByRole("dialog");
    branchId = "branch-b";
    view.rerender(<SalesCollectedMoney />);
    await waitFor(() => expect(mockSearchParams.get("paymentId")).toBeNull());
    expect(mockReplace).toHaveBeenCalledWith("/sales?view=unresolved-money");
  });
});
