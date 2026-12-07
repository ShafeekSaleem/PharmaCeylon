import { render, screen } from "@testing-library/react";
import { cashierChannelsText } from "./cashier-performance-section";
import { CardReferenceNote } from "./payment-methods-section";

jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));

describe("counter attribution in sales reports (W10 #72)", () => {
  it("shows counter / offline / web sales and discounts approved by others", () => {
    expect(cashierChannelsText({ counter: 12, offline: 3, web: 0, discountsApprovedByOthers: 0 })).toBe("12 / 3 / 0");
    expect(cashierChannelsText({ counter: 1, offline: 0, web: 0, discountsApprovedByOthers: 2 })).toBe(
      "1 / 0 / 0 · 2 discounts approved by others",
    );
  });

  it("counts card payments with and without the card machine's reference", () => {
    render(
      <CardReferenceNote
        methods={[
          { method: "cash", revenue: "10", transactions: 1, avgTicket: "10", refundedAtThisMethod: "0", references: { withReference: 0, withoutReference: 1, withoutReferenceAmount: "10" } },
          { method: "card", revenue: "140", transactions: 2, avgTicket: "70", refundedAtThisMethod: "0", references: { withReference: 1, withoutReference: 1, withoutReferenceAmount: "40" } },
        ]}
      />,
    );
    const list = screen.getByRole("list", { name: "External payment references" });
    expect(list).toHaveTextContent("1 with the machine's reference, 1 without");
    expect(list).not.toHaveTextContent("Cash");
  });
});
