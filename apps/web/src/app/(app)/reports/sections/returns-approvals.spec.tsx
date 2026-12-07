import { render, screen } from "@testing-library/react";
import { ApprovalAttribution } from "./returns-discounts-section";

jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));

describe("returns and discounts approvals (W10 #72)", () => {
  it("shows discount authority and where refunds were paid", () => {
    render(
      <ApprovalAttribution
        data={{
          days: 30,
          totalReturnValue: 55,
          returnedItemCount: 2,
          totalDiscount: 55,
          netSalesImpact: -110,
          topReasons: [],
          topDiscountLeakage: [],
          topReturnedProducts: [],
          trend: [],
          discountAuthority: {
            withinLimit: 5,
            sellerAuthority: 20,
            approvedByOthers: 30,
            approvers: [{ userId: "m", name: "Asha", amount: 30, lines: 1 }],
          },
          returnPlaces: { counter: { count: 1, value: 40 }, web: { count: 1, value: 15 } },
          returnApprovers: [{ userId: "m", name: "Asha", count: 1, value: 40 }],
        }}
      />,
    );
    const card = screen.getByLabelText("Approvals and where refunds were paid");
    expect(card).toHaveTextContent("approved by someone else (Asha");
    expect(card).toHaveTextContent("1 paid at a counter");
    expect(card).toHaveTextContent("approved by Asha (1)");
  });
});
