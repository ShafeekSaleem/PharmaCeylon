import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { apiJson } from "@/lib/auth-client";
import type {
  NeedsLookItem,
  PaymentRecoveryRow,
  SaleRefundRequest,
} from "../types";
import {
  NeedsLookDetails,
  NeedsLookTable,
  needsLookDetail,
  needsLookItemFromLegacy,
  waitingFor,
} from "./needs-look";

jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));
let mockCanSelfApprove = false;
let mockPermissions = ["returns.approve"];
jest.mock("@/lib/use-auth", () => ({
  useAuth: () => ({ branchId: "branch-a", user: { id: "manager" } }),
}));
jest.mock("@/lib/permissions", () => ({
  usePermissions: () => ({
    permissionKeys: mockPermissions,
    canSelfApprove: mockCanSelfApprove,
    loading: false,
    hasLoadedOnce: true,
  }),
}));

const NOW = Date.parse("2026-12-21T09:00:00Z");

function item(overrides: Partial<NeedsLookItem> = {}): NeedsLookItem {
  return {
    id: "refund:refund-1",
    kind: "refund",
    status: "prepared",
    detail: "Asked by Kamal Silva · Wrong strength dispensed",
    reference: "refund-1",
    branchId: "branch-b",
    createdAt: "2026-12-21T08:35:00Z",
    sale: { id: "sale-1", invoiceNo: "INV-MAIN-12745" },
    amount: 4200,
    ...overrides,
  };
}

const request: SaleRefundRequest = {
  id: "refund-1",
  requestNumber: "RFR-00001",
  saleId: "sale-1",
  invoiceNo: "INV-MAIN-12745",
  status: "prepared",
  lines: [
    {
      productId: "product-1",
      batchId: "batch-1",
      productName: "Amoxicillin 500 mg",
      batchNo: "AMX-2311",
      qty: 2,
      unitPrice: "1450.00",
      disposition: "quarantine",
    },
  ],
  amount: "4200.00",
  refundMethod: null,
  reasonCode: null,
  reason: "Wrong strength dispensed",
  approvalRequired: true,
  executionApprovalId: null,
  approvalRevoked: false,
  readyAtCounter: false,
  approvalReview: { expectedVersion: 1, expectedDigest: "a".repeat(64) },
  approvalVersion: 1,
  requester: { id: "cashier", fullName: "Kamal Silva" },
  requestedAt: "2026-12-21T08:35:00Z",
  approver: null,
  approvedAt: null,
  executor: null,
  executedAt: null,
  goodsReturnId: null,
  cancelledBy: null,
  cancelledAt: null,
};

beforeEach(() => {
  mockCanSelfApprove = false;
  mockPermissions = ["returns.approve"];
  jest.mocked(apiJson).mockReset();
  Object.defineProperty(global.crypto, "randomUUID", {
    configurable: true,
    value: jest.fn(() => "approval-id"),
  });
});

describe("Needs a look list", () => {
  it("says what each record is, its sale, amount and the action it needs", () => {
    const onOpenSale = jest.fn();
    const onSelect = jest.fn();
    render(
      <NeedsLookTable
        items={[
          item(),
          item({
            id: "collected_money:p-1",
            kind: "collected_money",
            status: "unresolved",
            detail: "Ruwan · ••6610",
            reference: "p-1",
            sale: null,
            amount: null,
          }),
          item({
            id: "incident:n-1",
            kind: "incident_note",
            status: "held",
            sale: null,
            amount: null,
          }),
        ]}
        total={3}
        loading={false}
        error={null}
        onSelect={onSelect}
        onOpenSale={onOpenSale}
      />,
    );
    expect(
      screen.getByText("Refund over the counter limit"),
    ).toBeInTheDocument();
    // The receipt opens the sale; the rest of the row opens the record.
    fireEvent.click(screen.getByRole("button", { name: "INV-MAIN-12745" }));
    expect(onOpenSale).toHaveBeenCalledWith("sale-1");
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByText("LKR 4,200.00")).toBeInTheDocument();
    expect(screen.getByText("Card money with no sale")).toBeInTheDocument();
    expect(screen.getByText("No receipt")).toBeInTheDocument();
    expect(screen.getByText("Held incident note")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Match" }));
    expect(onSelect).toHaveBeenCalledWith("collected_money:p-1");
  });

  it("names each row's branch under All branches", () => {
    render(
      <NeedsLookTable
        items={[item()]}
        total={1}
        loading={false}
        error={null}
        branchNames={new Map([["branch-b", "Kandy"]])}
        onSelect={jest.fn()}
      />,
    );
    expect(screen.getByText(/^Kandy · Asked by Kamal Silva/)).toBeInTheDocument();
  });

  it("says all clear when nothing waits", () => {
    render(
      <NeedsLookTable
        items={[]}
        total={0}
        loading={false}
        error={null}
        onSelect={jest.fn()}
      />,
    );
    expect(screen.getByText("All clear")).toBeInTheDocument();
  });

  it("says the list is refunds first, and how much of it is shown", () => {
    render(
      <NeedsLookTable
        items={[item()]}
        total={240}
        loading={false}
        error={null}
        onSelect={jest.fn()}
      />,
    );
    const intro = screen.getByText(/Refunds first, then oldest\./);
    expect(intro).toHaveTextContent("Showing 1 of 240.");
    expect(intro).not.toHaveTextContent("the oldest");
  });

  it("reads how long a record has waited", () => {
    expect(waitingFor("2026-12-21T08:35:00Z", NOW)).toBe("25 min");
    expect(waitingFor("2026-12-21T07:50:00Z", NOW)).toBe("1 h 10 min");
    expect(waitingFor("2026-12-21T07:00:00Z", NOW)).toBe("2 h");
    expect(waitingFor("2026-12-18T09:00:00Z", NOW)).toBe("3 days");
  });

  it("maps the old queue links to the record they named", () => {
    const legacy = (query: string) =>
      needsLookItemFromLegacy(new URLSearchParams(query));
    expect(legacy("view=pending-approvals&request=r-1")).toBe("refund:r-1");
    expect(legacy("view=payment-recovery&attemptId=a-1")).toBe(
      "payment_recovery:a-1",
    );
    expect(legacy("view=unresolved-money&paymentId=p-1")).toBe(
      "collected_money:p-1",
    );
    expect(legacy("view=incident-notes&recordId=n-1")).toBe("incident:n-1");
    expect(legacy("view=incident-notes")).toBeNull();
    // Web notifications and mobile approvals link `/sales?request=<id>`.
    expect(legacy("request=r-2")).toBe("refund:r-2");
  });

  it("spells held-reason codes as words in the row", () => {
    expect(needsLookDetail("Front desk · card_not_used · REF-9")).toBe("Front desk · Card not used · REF-9");
    expect(needsLookDetail(null)).toBe("—");
  });
});

describe("Refund review over the list", () => {
  function renderRefund(onDecided = jest.fn()) {
    render(
      <NeedsLookDetails
        itemId="refund:refund-1"
        item={item()}
        branchId="branch-a"
        onClose={jest.fn()}
        onDecided={onDecided}
      />,
    );
    return onDecided;
  }

  it("approves with the evidence it was shown, at the request's own branch", async () => {
    jest.mocked(apiJson).mockImplementation(async (path: string) => {
      if (path.endsWith("/approve"))
        return { ...request, status: "approved", readyAtCounter: true };
      return request;
    });
    const onDecided = renderRefund();

    expect(
      await screen.findByText("Refund of LKR 4,200.00"),
    ).toBeInTheDocument();
    expect(screen.getByText("Amoxicillin 500 mg")).toBeInTheDocument();
    expect(screen.getByText(/goes to quarantine/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Approve refund" }));

    await waitFor(() => expect(onDecided).toHaveBeenCalled());
    const [path, init] = jest
      .mocked(apiJson)
      .mock.calls.find(([p]) => String(p).endsWith("/approve"))!;
    expect(path).toBe("/sales/refund-requests/refund-1/approve");
    expect(init?.headers).toEqual({ "x-branch-id": "branch-b" });
    expect(JSON.parse(String(init?.body))).toMatchObject({
      approvalId: "approval-id",
      expectedVersion: 1,
      expectedDigest: "a".repeat(64),
    });
    expect(await screen.findByText(/RFR-00001 approved/)).toBeInTheDocument();
  });

  it("declines only after a second, deliberate click", async () => {
    jest.mocked(apiJson).mockImplementation(async (path: string) => {
      if (path.endsWith("/cancel")) return { ...request, status: "cancelled" };
      return request;
    });
    renderRefund();
    await screen.findByText("Refund of LKR 4,200.00");

    fireEvent.click(screen.getByRole("button", { name: "Decline…" }));
    expect(screen.getByText(/cancelled for good/)).toBeInTheDocument();
    expect(
      jest
        .mocked(apiJson)
        .mock.calls.some(([p]) => String(p).endsWith("/cancel")),
    ).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Confirm decline" }));
    expect(await screen.findByText(/RFR-00001 declined/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Approve refund" }),
    ).not.toBeInTheDocument();
  });

  it("won't let you approve your own refund, but you may still decline it", async () => {
    jest
      .mocked(apiJson)
      .mockResolvedValue({
        ...request,
        requester: { id: "manager", fullName: "Me" },
      });
    renderRefund();
    expect(
      await screen.findByText(/Another approver must review it/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Approve refund" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Decline…" }),
    ).toBeInTheDocument();
  });

  it("shows the refund without actions to someone who can't approve", async () => {
    mockPermissions = [];
    jest.mocked(apiJson).mockResolvedValue(request);
    renderRefund();
    await screen.findByText("Refund of LKR 4,200.00");
    expect(
      screen.queryByRole("button", { name: "Decline…" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();
  });

  it("offers nothing to press where Approve will be until the refund has loaded", async () => {
    let show: (value: SaleRefundRequest) => void = () => {};
    jest.mocked(apiJson).mockReturnValue(
      new Promise<SaleRefundRequest>((resolve) => {
        show = resolve;
      }) as never,
    );
    renderRefund();
    expect(screen.getByRole("dialog", { name: "Refund to review" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Done" })).not.toBeInTheDocument();
    await act(async () => show(request));
    expect(screen.getByRole("button", { name: "Approve refund" })).toBeInTheDocument();
  });
});

it("shows what the counter sent about a card payment, read-only", async () => {
  const row = {
    attemptId: "a-1",
    terminalLabel: "Counter 1",
    heldReason: "manager_review",
    explanation: "Receipt printed, terminal declined",
    amountMinor: 125000,
    providerReference: "PR-1",
    approvalCode: null,
    cardState: "declined",
    recordedAt: "2026-12-21T07:52:00Z",
    receivedAt: "2026-12-21T07:53:00Z",
    sale: { id: "sale-9", invoiceNo: "INV-MAIN-12743" },
    clearsOnUpload: false,
  } as unknown as PaymentRecoveryRow;
  jest.mocked(apiJson).mockResolvedValue(row);
  render(
    <NeedsLookDetails
      itemId="payment_recovery:a-1"
      item={undefined}
      branchId="branch-a"
      onClose={jest.fn()}
      onDecided={jest.fn()}
    />,
  );
  expect(
    await screen.findByText("Receipt printed, terminal declined"),
  ).toBeInTheDocument();
  expect(jest.mocked(apiJson)).toHaveBeenCalledWith(
    "/sales/payment-recovery/a-1",
    { headers: { "x-branch-id": "branch-a" } },
  );
  // Without a way to see sales, the receipt number is only text.
  expect(screen.getByText("INV-MAIN-12743")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "INV-MAIN-12743" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("note")).toHaveTextContent(/Read-only for now/);
  expect(
    screen.queryByRole("button", { name: /Approve/ }),
  ).not.toBeInTheDocument();
});

it.each([
  ["payment_recovery", "payment_recovery:r-1", "/sales/payment-recovery/r-1"],
  ["collected_money", "collected_money:r-1", "/sales/collected-money/r-1"],
  ["incident_note", "incident:r-1", "/sales/incident-notes/r-1"],
] as const)(
  "opens another branch's %s record at that branch, not the top bar's",
  async (kind, id, path) => {
    jest.mocked(apiJson).mockRejectedValue(new Error("stop here"));
    render(
      <NeedsLookDetails
        itemId={id}
        item={item({ id, kind, reference: "r-1", branchId: "branch-b" })}
        branchId="branch-a"
        onClose={jest.fn()}
        onDecided={jest.fn()}
      />,
    );
    await screen.findByText("stop here");
    expect(jest.mocked(apiJson)).toHaveBeenCalledWith(path, {
      headers: { "x-branch-id": "branch-b" },
    });
  },
);
