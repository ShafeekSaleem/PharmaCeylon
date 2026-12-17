import { expiringText, sendExpiringRoute } from "./expiry-plan";

const batch = {
  productId: "p1",
  productName: "Panadol 500mg",
  available: 40,
  excess: 30,
  busierBranch: { id: "b2", name: "Kandy", soldLast90Days: 60 },
};

describe("Expiry plan (phone Work phase 3b)", () => {
  it("says how much may not sell in time", () => {
    expect(expiringText(batch)).toBe("30 of 40 may not sell in time");
    expect(expiringText({ available: 12, excess: 12 })).toBe("All 12 may not sell in time");
  });

  it("sends the extra to the busier branch, filled in", () => {
    expect(sendExpiringRoute(batch, "b1")).toEqual({
      pathname: "/new-work",
      params: {
        kind: "send",
        branch: "b1",
        to: "b2",
        toName: "Kandy",
        product: "p1",
        name: "Panadol 500mg",
        qty: "30",
      },
    });
  });
});
