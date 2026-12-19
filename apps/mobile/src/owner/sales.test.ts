import { itemLine, paymentLine, saleSearchOf, searchHint, statusWord } from "./sales";

describe("sales lookup", () => {
  it("tells a phone number from an invoice number", () => {
    expect(saleSearchOf("071 482 0937")).toEqual({ by: "phone", text: "0714820937" });
    expect(saleSearchOf("+94 71 482 0937")).toEqual({ by: "phone", text: "94714820937" });
    expect(saleSearchOf("KDY-0001234")).toEqual({ by: "invoice", text: "KDY-0001234" });
    expect(saleSearchOf("1234")).toEqual({ by: "invoice", text: "1234" });
    expect(saleSearchOf("12")).toBeNull();
    expect(saleSearchOf("  ")).toBeNull();
  });

  it("explains what to type", () => {
    expect(searchHint(null, "")).toBe("Type an invoice number, or a customer's phone number.");
    expect(searchHint(null, "1")).toBe("Type at least 3 characters of the invoice number.");
    expect(searchHint({ by: "phone", text: "0714820937" }, "0714820937")).toBe(
      "Looking for this customer's sales.",
    );
  });

  it("reads lines and payments", () => {
    expect(statusWord("partially_refunded")).toBe("Part refunded");
    expect(
      itemLine({
        id: "i",
        qty: 2,
        unitPrice: "60.00",
        lineTotal: "120.00",
        product: { id: "p", name: "Panadol" },
        batch: { id: "b", batchNo: "B1", expiryDate: "2027-01-01" },
      }),
    ).toBe("Panadol × 2 · LKR 120.00");
    expect(paymentLine({ id: "p", method: "cash", amount: "500.00" })).toBe("Cash LKR 500.00");
    expect(paymentLine({ id: "p", method: "card", amount: "-120.00" })).toBe(
      "Card refunded LKR 120.00",
    );
  });
});
