import type { Prisma, Sale, SaleItem, SalePayment } from "@prisma/client";

/** What a void approval covers: the whole sale as it was rung up, and the shift it belongs to. */
export function saleVoidMaterial(
  sale: Pick<Sale, "invoiceNo" | "shiftId" | "grandTotal" | "changeDue"> & {
    items: Pick<SaleItem, "id" | "productId" | "batchId" | "qty" | "lineTotal">[];
    payments: Pick<SalePayment, "id" | "method" | "amount">[];
  },
): Prisma.InputJsonObject {
  return {
    invoiceNo: sale.invoiceNo,
    shiftId: sale.shiftId,
    grandTotal: sale.grandTotal.toFixed(2),
    changeDue: sale.changeDue.toFixed(2),
    items: sale.items.map((line) => ({
      id: line.id,
      productId: line.productId,
      batchId: line.batchId,
      qty: line.qty,
      lineTotal: line.lineTotal.toFixed(2),
    })),
    payments: sale.payments.map((payment) => ({
      id: payment.id,
      method: payment.method,
      amount: payment.amount.toFixed(2),
    })),
  };
}
