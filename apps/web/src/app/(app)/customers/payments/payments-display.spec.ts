import { creditPlan, creditRoom, paymentPlan, toCents, unpaidSales } from "./payments-display";

const sales = [
  { id: "s1", invoiceNo: "INV-1", unpaidAmount: "1000.00" },
  { id: "s2", invoiceNo: "INV-2", unpaidAmount: "2500.00" },
];

describe("toCents", () => {
  it("reads typed amounts in whole cents", () => {
    expect(toCents("1,500")).toBe(150000);
    expect(toCents("0.1")).toBe(10);
    expect(toCents("12.345")).toBeNull();
    expect(toCents("abc")).toBeNull();
  });
});

describe("paymentPlan", () => {
  it("sends the amount alone when paying the oldest sales first", () => {
    expect(paymentPlan("oldest", "1800", "3500.00", sales, {})).toEqual({ amount: "1800.00" });
  });

  it("refuses more than is owed, and nothing at all", () => {
    expect(paymentPlan("oldest", "3500.01", "3500.00", sales, {})).toEqual({ problem: "That's more than the 3500.00 they owe." });
    expect(paymentPlan("oldest", "", "3500.00", sales, {})).toHaveProperty("problem");
    expect(paymentPlan("oldest", "10", "0.00", sales, {})).toEqual({ problem: "They owe nothing on credit." });
  });

  it("adds up the amounts typed against chosen sales", () => {
    expect(paymentPlan("choose", "", "3500.00", sales, { s1: "", s2: "0.1" })).toEqual({
      amount: "0.10",
      allocations: [{ saleId: "s2", amount: "0.10" }],
    });
    expect(paymentPlan("choose", "", "3500.00", sales, { s1: "1000", s2: "200.20" })).toEqual({
      amount: "1200.20",
      allocations: [
        { saleId: "s1", amount: "1000.00" },
        { saleId: "s2", amount: "200.20" },
      ],
    });
  });

  it("keeps each chosen sale within what's left on it", () => {
    expect(paymentPlan("choose", "", "3500.00", sales, { s1: "1000.01" })).toEqual({ problem: "INV-1 has 1000.00 left to pay." });
    expect(paymentPlan("choose", "", "3500.00", sales, {})).toEqual({ problem: "Enter an amount against at least one sale." });
  });
});

describe("creditPlan", () => {
  it("turns credit off, on with no limit, or on with a limit", () => {
    expect(creditPlan(false, "5000")).toEqual({ creditAllowed: false, creditLimit: null });
    expect(creditPlan(true, " ")).toEqual({ creditAllowed: true, creditLimit: null });
    expect(creditPlan(true, "25,000")).toEqual({ creditAllowed: true, creditLimit: "25000.00" });
    expect(creditPlan(true, "lots")).toHaveProperty("problem");
  });
});

describe("creditRoom", () => {
  it("says what is left of the limit, and when it is nearly gone or passed", () => {
    expect(creditRoom("5000.00", "25000.00")).toEqual({ percent: 20, amount: "20000.00", over: false, close: false });
    expect(creditRoom("24204.00", "25000.00")).toEqual({ percent: 97, amount: "796.00", over: false, close: true });
    expect(creditRoom("26000.00", "25000.00")).toEqual({ percent: 100, amount: "1000.00", over: true, close: true });
    expect(creditRoom("5000.00", null)).toBeNull();
  });

  it("takes a limit of 0 as a limit, so any debt is over it", () => {
    expect(creditRoom("5000.00", "0.00")).toEqual({ percent: 100, amount: "5000.00", over: true, close: true });
    expect(creditRoom("0.00", "0.00")).toEqual({ percent: 0, amount: "0.00", over: false, close: false });
  });
});

describe("unpaidSales", () => {
  it("lists what is still owed, oldest first", () => {
    const sale = (id: string, soldAt: string, unpaidAmount?: string) => ({ id, invoiceNo: id, soldAt, creditAmount: "900.00", unpaidAmount });
    const account = { creditSales: [sale("c", "2026-12-03"), sale("b", "2026-12-02", "0.00"), sale("a", "2026-12-01", "250.00")] };
    expect(unpaidSales(account).map((s) => [s.id, s.unpaidAmount])).toEqual([["a", "250.00"], ["c", "900.00"]]);
  });
});
