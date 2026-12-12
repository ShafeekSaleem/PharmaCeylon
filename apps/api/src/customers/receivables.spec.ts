import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { allocateCustomerPayment } from "./receivables";

const d = (v: string) => new Prisma.Decimal(v);
const sales = [
  { saleId: "s1", invoiceNo: "INV-1", unpaid: d("1000.00") },
  { saleId: "s2", invoiceNo: "INV-2", unpaid: d("2500.00") },
  { saleId: "s3", invoiceNo: "INV-3", unpaid: d("300.00") },
];
const shown = (rows: Array<{ saleId: string; amount: Prisma.Decimal }>) => rows.map((r) => [r.saleId, r.amount.toFixed(2)]);
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    return ((error as BadRequestException).getResponse() as { code?: string }).code;
  }
  throw new Error("expected a refusal");
};

describe("allocateCustomerPayment", () => {
  it("pays the oldest sales first and stops when the money runs out", () => {
    expect(shown(allocateCustomerPayment(sales, d("1800.00")))).toEqual([
      ["s1", "1000.00"],
      ["s2", "800.00"],
    ]);
  });

  it("pays everything when the payment is exactly what's owed", () => {
    expect(shown(allocateCustomerPayment(sales, d("3800.00")))).toEqual([
      ["s1", "1000.00"],
      ["s2", "2500.00"],
      ["s3", "300.00"],
    ]);
  });

  it("refuses more than is owed, or a payment from someone who owes nothing", () => {
    expect(code(() => allocateCustomerPayment(sales, d("3800.01")))).toBe("CUSTOMER_PAYMENT_TOO_MUCH");
    expect(code(() => allocateCustomerPayment([], d("10.00")))).toBe("CUSTOMER_OWES_NOTHING");
  });

  it("uses the sales staff chose, in the amounts they chose", () => {
    const chosen = [
      { saleId: "s3", amount: d("300.00") },
      { saleId: "s2", amount: d("200.00") },
    ];
    expect(shown(allocateCustomerPayment(sales, d("500.00"), chosen))).toEqual([
      ["s3", "300.00"],
      ["s2", "200.00"],
    ]);
  });

  it("checks chosen sales: theirs, unpaid, within what's left, once each, adding up to the payment", () => {
    expect(code(() => allocateCustomerPayment(sales, d("10.00"), [{ saleId: "nope", amount: d("10.00") }]))).toBe(
      "CUSTOMER_PAYMENT_SALE",
    );
    expect(code(() => allocateCustomerPayment(sales, d("400.00"), [{ saleId: "s3", amount: d("400.00") }]))).toBe(
      "CUSTOMER_PAYMENT_SALE_TOO_MUCH",
    );
    expect(code(() => allocateCustomerPayment(sales, d("500.00"), [{ saleId: "s1", amount: d("400.00") }]))).toBe(
      "CUSTOMER_PAYMENT_SPLIT",
    );
    expect(() =>
      allocateCustomerPayment(sales, d("200.00"), [
        { saleId: "s1", amount: d("100.00") },
        { saleId: "s1", amount: d("100.00") },
      ]),
    ).toThrow("Choose each sale once.");
  });
});
