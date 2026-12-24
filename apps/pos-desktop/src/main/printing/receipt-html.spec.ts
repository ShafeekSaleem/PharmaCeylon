import { describe, expect, it } from "@jest/globals";
import { formatDisplayDateTime, type CounterWorkReturnDetail } from "@pharmaceylon/shared";
import {
  onlineReceiptSale,
  renderCustomerPaymentReceiptHtml,
  renderSaleReceiptHtml,
  renderSupplierCashPayoutReceiptHtml,
  renderSupplierReturnNoteHtml,
  type ReceiptSale,
} from "./receipt-html";

const sale: ReceiptSale = {
  invoiceNo: "C1R-000186",
  soldAt: "2026-11-19T09:41:00.000Z",
  subtotal: "96.00",
  discountTotal: "0.00",
  taxTotal: "0.00",
  grandTotal: "96.00",
  amountPaid: "100.00",
  changeDue: "4.00",
  sellerName: "Ana Perera",
  lines: [
    {
      name: "Panadol 500mg Tablets",
      qty: 1,
      unitPrice: "96.00",
      lineTotal: "96.00",
    },
  ],
  payments: [{ method: "cash", amount: "100.00", reference: null }],
};
const place = { branchName: "Kollupitiya", counterLabel: "Counter 2" };

describe("sale receipt", () => {
  it("writes the date day-first and the time 24-hour, whatever Windows is set to", () => {
    // Jest runs in UTC (jest.config.js); a US-English Windows printed 11/19/2026, 9:41:00 AM.
    const html = renderSaleReceiptHtml(sale, place);
    expect(html).toContain("19 Nov 2026, 09:41");
    expect(html).not.toContain("11/19/2026");
  });

  it("names a points payment, never printing it as cash (C1 #397)", () => {
    const html = renderSaleReceiptHtml(
      {
        ...sale,
        payments: [
          { method: "loyalty_points", amount: "30.00", reference: null },
          { method: "cash", amount: "70.00", reference: null },
        ],
      },
      place,
    );
    expect(html).toContain("<td>Points</td><td>30.00</td>");
    expect(html).toContain("<td>Cash</td><td>70.00</td>");
  });

  it("prints the original with no reprint mark", () => {
    expect(renderSaleReceiptHtml(sale, place)).not.toContain("REPRINT");
  });

  it("marks a copy of a receipt already printed, with the same invoice number", () => {
    const html = renderSaleReceiptHtml(sale, place, { reprint: true });
    expect(html).toContain("REPRINT");
    expect(html).toContain("C1R-000186");
  });

  it("says on a copy that the sale was voided or refunded since", () => {
    expect(renderSaleReceiptHtml(sale, place, { reprint: true, status: "voided" })).toContain(
      "REPRINT · SALE VOIDED · NOT PROOF OF PAYMENT",
    );
    expect(renderSaleReceiptHtml(sale, place, { reprint: true, status: "refunded" })).toContain(
      "REPRINT · SALE REFUNDED",
    );
  });

  it("draws the header in the pharmacy's accent", () => {
    const html = renderSaleReceiptHtml(sale, { ...place, accent: "#1D5FA8" });
    expect(html).toContain(
      '<header class="brand" style="color: #1d5fa8; border-bottom: 2px solid #1d5fa8;">',
    );
    expect(html).toContain("<h1>Kollupitiya</h1>");
  });

  it("leaves anything but a plain colour out of the header style", () => {
    const html = renderSaleReceiptHtml(sale, {
      ...place,
      accent: 'red;" onload="x',
    });
    expect(html).toContain('<header class="brand">');
    expect(html).not.toContain("onload");
  });
});

describe("supplier cash payout receipt", () => {
  const payout = {
    payoutNumber: "SCP-0042",
    amountMinor: 1_250_000,
    supplierPaymentId: "44444444-4444-4444-8444-444444444444",
    supplierPaymentNo: "SP-0012",
    supplierName: "Hemas",
    movementReason: "Supplier payout · SCP-0042",
    executedAt: "2026-11-14T12:30:00.000Z",
  };

  it("prints the supplier payment number and applied time", () => {
    const html = renderSupplierCashPayoutReceiptHtml(payout, place);
    expect(html).toContain("SP-0012");
    expect(html).toContain(formatDisplayDateTime(payout.executedAt));
    expect(html).not.toContain("44444444-4444");
  });

  it("falls back to the payment id prefix when supplierPaymentNo is absent", () => {
    const html = renderSupplierCashPayoutReceiptHtml(
      { ...payout, supplierPaymentNo: null },
      place,
    );
    expect(html).toContain("44444444");
    expect(html).not.toContain("SP-0012");
  });
});

describe("supplier return note", () => {
  const detail = {
    kind: "supplier_return",
    id: "00000000-0000-4000-8000-000000000012",
    reference: "RT-0012",
    subject: "Hemas <Pharma>",
    approved: { name: "Dilini Fernando", at: null },
    notes: [{ label: "Reason", text: "Expired and damaged", by: null, at: null }],
    amount: "6210.00",
    lines: [
      { itemId: "a", productName: "Augmentin 625mg", batchNo: "AUG-7781", expiryDate: "2027-12-31", qty: 28, quarantined: true },
      { itemId: "b", productName: "Cetirizine 10mg", batchNo: "CTZ-0990", expiryDate: null, qty: 600, quarantined: false },
    ],
  } as unknown as CounterWorkReturnDetail;
  const printedAt = new Date("2026-11-27T10:00:00.000Z");

  it("names the return, the supplier, each line and the copy, with places to sign", () => {
    const html = renderSupplierReturnNoteHtml(detail, place, { copy: "Supplier copy", printedAt });
    expect(html).toContain("SUPPLIER RETURN NOTE · SUPPLIER COPY");
    expect(html).toContain("RT-0012");
    expect(html).toContain("Hemas &#60;Pharma&#62;");
    expect(html).toContain("Expired and damaged");
    expect(html).toContain("Dilini Fernando");
    expect(html).toContain("AUG-7781 · exp 2027-12 · quarantine");
    expect(html).toContain("CTZ-0990 · shelf");
    expect(html).toContain("628");
    expect(html).toContain("Rs 6,210.00");
    expect(html).toContain("Received by (rep)");
    expect(html).toContain(formatDisplayDateTime(printedAt));
  });

  it("leaves the value out when the counter may not see costs", () => {
    const html = renderSupplierReturnNoteHtml({ ...detail, amount: null }, place, { copy: "Branch copy", printedAt });
    expect(html).toContain("BRANCH COPY");
    expect(html).not.toContain("Value at cost");
  });
});

describe("sale receipt rewards box (C1 #397 phase 6)", () => {
  const member = onlineReceiptSale({
    ...sale,
    subtotal: "6000.00",
    discountTotal: "500.00",
    grandTotal: "5500.00",
    amountPaid: "5500.00",
    changeDue: "0.00",
    lines: [
      { name: "Cetaphil Cleanser", qty: 1, unitPrice: "4000.00", discountAmount: "400.00", memberDiscountAmount: "200.00", lineTotal: "3600.00" },
      { name: "Vaseline Lotion", qty: 1, unitPrice: "2000.00", discountAmount: "100.00", memberDiscountAmount: "100.00", lineTotal: "1900.00" },
    ],
    payments: [
      { method: "loyalty_points", amount: "2000.00", reference: null },
      { method: "cash", amount: "3500.00", reference: null },
    ],
    loyalty: { tierName: "Gold", discountTierName: "Gold", pointsUsed: 2000, pointsEarned: 73, balance: 2933, mobile: "077***4521" },
  });

  it("names the member discount on its own row, under the cashier's own discount", () => {
    const html = renderSaleReceiptHtml(member, place);
    expect(html).toContain("<td>  1 x 4000.00</td><td>4000.00</td>");
    expect(html).toContain("<td>  Discount</td><td>-200.00</td>");
    expect(html).toContain("<td>  Gold discount 5%</td><td>-200.00</td>");
    expect(html).toContain("<td>  Gold discount 5%</td><td>-100.00</td>");
    expect(html).not.toContain("<td>  Discount</td><td>-100.00</td>");
    // The totals split the same way: Rs 500 off is Rs 200 of the cashier's and Rs 300 of the tier's.
    expect(html).toContain("<td>Discount</td><td>-200.00</td>");
    expect(html).toContain("<td>Gold discount</td><td>-300.00</td>");
    expect(html).toContain("<td>TOTAL Rs</td><td>5500.00</td>");
  });

  it("prints the tier, points used and earned, the new balance and the masked mobile", () => {
    const html = renderSaleReceiptHtml(member, place);
    expect(html).toContain("<td>Points (2,000)</td><td>2000.00</td>");
    expect(html).toContain('<div class="rewards">');
    expect(html).toContain("<h2>Rewards · Gold</h2>");
    expect(html).toContain("<td>Points used</td><td>-2,000</td>");
    expect(html).toContain("<td>Points earned</td><td>+73</td>");
    expect(html).toContain("<td>Balance</td><td>2,933</td>");
    expect(html).toContain("You saved Rs 300.00 as a member");
    expect(html).toContain("077***4521");
  });

  it("prints the box on a copy too, with the balance named as today's", () => {
    const at = new Date("2026-12-24T09:40:00.000Z");
    const html = renderSaleReceiptHtml(member, place, { reprint: true, reprintedAt: at, status: "posted" });
    expect(html).toContain(`REPRINT · ${formatDisplayDateTime(at)}`);
    expect(html).toContain("<h2>Rewards · Gold</h2>");
    expect(html).toContain("<td>Balance now</td><td>2,933</td>");
  });

  it("names the tier the discount came from, not the one the sale moved them up to", () => {
    const box = (discountTierName?: string) =>
      renderSaleReceiptHtml(
        { ...member, loyalty: { kind: "online", tierName: "Platinum", discountTierName, pointsUsed: 0, pointsEarned: 73, balance: 2933, mobile: null } },
        place,
      );
    expect(box("Gold")).toContain("<td>  Gold discount 5%</td><td>-200.00</td>");
    expect(box("Gold")).toContain("<h2>Rewards · Platinum</h2>");
    expect(box("Gold")).not.toContain("Platinum discount");
    // An older server doesn't say which tier it was.
    expect(box()).toContain("<td>  Member discount 5%</td><td>-200.00</td>");
  });

  it("shows a taxed line before tax, as the subtotal does, with the percent of that", () => {
    const html = renderSaleReceiptHtml(
      {
        ...member,
        subtotal: "2000.00",
        discountTotal: "100.00",
        taxTotal: "342.00",
        grandTotal: "2242.00",
        lines: [
          { name: "Cetaphil Cleanser", qty: 2, unitPrice: "1000.00", discountAmount: "100.00", memberDiscountAmount: "100.00", lineTotal: "2242.00" },
        ],
      },
      place,
    );
    expect(html).toContain("<td>  2 x 1000.00</td><td>2000.00</td>");
    expect(html).toContain("<td>  Gold discount 5%</td><td>-100.00</td>");
    expect(html).toContain("<td>Tax</td><td>342.00</td>");
  });

  it("calls the balance today's only when the sale was read again for the copy", () => {
    // A second print of a sale just made still holds the balance from the sale.
    const html = renderSaleReceiptHtml(member, place, { reprint: true });
    expect(html).toContain("<td>Balance</td><td>2,933</td>");
    expect(html).not.toContain("Balance now");
  });

  it("leaves the points off a copy of a voided or refunded sale, which gave them back", () => {
    const at = new Date("2026-12-24T09:40:00.000Z");
    for (const status of ["voided", "refunded", "partially_refunded"] as const) {
      const html = renderSaleReceiptHtml(member, place, { reprint: true, reprintedAt: at, status });
      expect(html).not.toContain("Points earned");
      expect(html).not.toContain("<td>Points used</td>");
      expect(html).not.toContain("You saved");
      expect(html).toContain("<td>Balance now</td><td>2,933</td>");
    }
  });

  it("leaves the box off when the sale came back without one", () => {
    const html = renderSaleReceiptHtml(onlineReceiptSale({ ...sale, loyalty: null }), place);
    expect(html).not.toContain('<div class="rewards">');
  });

  it("offline: only the masked mobile and that points come at sync, never a balance", () => {
    const html = renderSaleReceiptHtml({ ...sale, loyalty: { kind: "offline", mobile: "077***4521" } }, place);
    expect(html).toContain("<td>Member</td><td>077***4521</td>");
    expect(html).toContain("Points will be added at sync.");
    expect(html).not.toMatch(/balance/i);
  });

  it("prints a sale's credit as On account", () => {
    const html = renderSaleReceiptHtml(
      { ...sale, payments: [{ method: "credit", amount: sale.payments[0]!.amount, reference: null }] },
      place,
    );
    expect(html).toContain("On account");
  });

  it("prints a customer payment: what it paid, against which sales, and what is still owed", () => {
    const html = renderCustomerPaymentReceiptHtml(
      {
        customerPaymentId: "6f3f2f1e-1d2c-4b5a-8c7d-0e9f8a7b6c5d",
        paymentNo: "CPAY-000003",
        customerName: "Kamal <Perera>",
        method: "mobile_wallet",
        amountMinor: 300_000,
        owesMinor: 150_000,
        reference: "FRIMI-77",
        takenAt: "2026-12-12T09:00:00.000Z",
        takenBy: "Sachini R",
        allocations: [
          { invoiceNo: "C1R-000101", amountMinor: 200_000 },
          { invoiceNo: "C1R-000140", amountMinor: 100_000 },
        ],
        settledInvoiceNos: ["C1R-000101"],
        alreadyApplied: false,
        expectedCashMinorAfter: null,
      },
      place,
    );
    expect(html).toContain("PAYMENT RECEIVED");
    expect(html).toContain("CPAY-000003");
    expect(html).toContain("Mobile wallet");
    expect(html).toContain("FRIMI-77");
    expect(html).toContain("C1R-000140");
    expect(html).toContain("Still owed");
    expect(html).not.toContain("<Perera>");
  });
});
