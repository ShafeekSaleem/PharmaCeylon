// Temporary: the counter's own receipt, rendered from made-up sale figures.
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { onlineReceiptSale, renderSaleReceiptHtml } from "../../apps/pos-desktop/src/main/printing/receipt-html";

writeFileSync(
  resolve(__dirname, "receipt.html"),
  renderSaleReceiptHtml(
    onlineReceiptSale({
      invoiceNo: "KOL-2026-004182", soldAt: new Date().toISOString(), subtotal: "1380.00", discountTotal: "69.00", taxTotal: "0.00",
      grandTotal: "1311.00", amountPaid: "1311.00", changeDue: "0.00", sellerName: "Sachini Rathnayake",
      lines: [
        { name: "Siddhalepa Balm 25g", qty: 3, unitPrice: "310.00", discountAmount: "46.50", memberDiscountAmount: "46.50", lineTotal: "883.50" },
        { name: "Dettol Antiseptic 125ml", qty: 1, unitPrice: "450.00", discountAmount: "22.50", memberDiscountAmount: "22.50", lineTotal: "427.50" },
      ],
      payments: [
        { method: "loyalty_points", amount: "400.00", reference: null },
        { method: "cash", amount: "911.00", reference: null },
      ],
      loyalty: { tierName: "Gold", pointsUsed: 400, pointsEarned: 13, balance: 853, mobile: "077***4504" },
    }),
    { branchName: "Kollupitiya", counterLabel: "Counter 2", accent: "#0f766e" },
  ),
);
