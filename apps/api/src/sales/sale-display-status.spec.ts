import {
  saleDisplayStatus,
  type SaleDisplayStatusInput,
} from "./sale-display-status";

const base: SaleDisplayStatusInput = {
  status: "posted",
  offlineSyncState: null,
  refundWaiting: false,
  paymentIssue: false,
};

describe("saleDisplayStatus", () => {
  it("reads a plain sale as paid, including one sent from offline and accepted", () => {
    expect(saleDisplayStatus(base)).toBe("paid");
    expect(saleDisplayStatus({ ...base, offlineSyncState: "accepted" })).toBe(
      "paid",
    );
  });

  it("shows settled refunds", () => {
    expect(saleDisplayStatus({ ...base, status: "partially_refunded" })).toBe(
      "part_refunded",
    );
    expect(saleDisplayStatus({ ...base, status: "refunded" })).toBe("refunded");
  });

  it("shows an offline sale the server hasn't finished with as not sent", () => {
    expect(saleDisplayStatus({ ...base, offlineSyncState: "held" })).toBe(
      "not_sent",
    );
    expect(
      saleDisplayStatus({ ...base, offlineSyncState: "pending_stock_posting" }),
    ).toBe("not_sent");
  });

  it("puts open work ahead of settled states", () => {
    expect(
      saleDisplayStatus({
        ...base,
        status: "partially_refunded",
        refundWaiting: true,
      }),
    ).toBe("refund_waiting");
    expect(
      saleDisplayStatus({
        ...base,
        offlineSyncState: "held",
        refundWaiting: true,
      }),
    ).toBe("refund_waiting");
    expect(
      saleDisplayStatus({ ...base, refundWaiting: true, paymentIssue: true }),
    ).toBe("payment_issue");
  });

  it("lets voided outrank everything", () => {
    expect(
      saleDisplayStatus({
        status: "voided",
        offlineSyncState: "held",
        refundWaiting: true,
        paymentIssue: true,
      }),
    ).toBe("voided");
  });
});
