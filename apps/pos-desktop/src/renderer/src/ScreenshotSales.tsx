/**
 * The real Sales page on fixture answers, for screenshot captures (SH1 #530 PR 10). Not shipped
 * in the Electron app — built only into screenshot.html. `?page=sales`: this shift's sales with
 * the first one open; Void sale on it opens the void dialog.
 */
import type { CounterSaleRow } from "../../shared/ipc-contract";

export function salesShot(search: string): boolean {
  return new URLSearchParams(search).get("page") === "sales";
}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

const row = (
  n: number,
  invoiceNo: string,
  summary: string,
  minutes: number,
  methods: string[],
  total: string,
  displayStatus = "paid",
): CounterSaleRow => ({
  saleId: id(n),
  invoiceNo,
  soldAt: minutesAgo(minutes),
  grandTotal: total,
  itemCount: 3,
  summary,
  paymentMethods: methods,
  sellerName: "Dinesh Wickramasinghe",
  customerName: null,
  displayStatus,
  counterLabel: "Counter 2",
});

const ROWS: CounterSaleRow[] = [
  row(1, "INV-MAIN-12747", "1× Digital thermometer, 2× Listerine 250 ml", 14, ["card"], "3355.00"),
  row(2, "INV-MAIN-12745", "2× Amoxicillin 500, 1× Augmentin 625", 47, ["cash"], "4620.00", "refund_waiting"),
  row(3, "INV-MAIN-12742", "3× Sun protect SPF50 200 ml", 108, ["cash", "card"], "5250.00"),
  row(4, "INV-MAIN-12741", "3× Energy multivitamin, 2× Depregdina", 134, ["cash"], "5670.00", "part_refunded"),
  row(5, "INV-MAIN-12736", "1× Ventolin inhaler", 181, ["mobile_wallet"], "1120.00"),
  row(6, "INV-MAIN-12735", "2× ORS sachets, 1× Zinc 20", 195, ["cash"], "310.00"),
  row(7, "INV-MAIN-12732", "1× Baby lotion 200 ml", 227, ["cash"], "890.00", "voided"),
  row(8, "INV-MAIN-12730", "2× Cetirizine 10, 1× Vicks", 264, ["card"], "760.00"),
  row(9, "INV-MAIN-12727", "1× Glucometer strips 50", 299, ["cash"], "4150.00"),
];

export function installSalesFixture() {
  const ok = <T,>(value: T) => Promise.resolve({ ok: true as const, value });
  const pos = {
    salesList: () => ok({ sales: ROWS, total: 38, shiftNumber: "S-0215" }),
    saleDetail: () =>
      ok({
        sale: {
          saleId: id(1),
          invoiceNo: "INV-MAIN-12747",
          soldAt: ROWS[0]!.soldAt,
          subtotal: "3355.00",
          taxTotal: "0.00",
          discountTotal: "0.00",
          grandTotal: "3355.00",
          amountPaid: "3355.00",
          changeDue: "0.00",
          sellerName: "Dinesh Wickramasinghe",
          discountApproverName: null,
          lines: [
            { name: "Digital thermometer", qty: 1, unitPrice: "2155.00", discountAmount: "0.00", lineTotal: "2155.00" },
            { name: "Listerine 250 ml", qty: 2, unitPrice: "600.00", discountAmount: "0.00", lineTotal: "1200.00" },
          ],
          payments: [{ method: "card", amount: "3355.00", reference: "4821" }],
        },
        status: "posted",
        customerName: "Nimali Perera",
        activity: [
          {
            id: "a3",
            kind: "sale.note",
            at: minutesAgo(3),
            actorName: "Kamal Silva",
            body: "Customer asked for a copy for her insurance claim.",
            details: {},
          },
          {
            id: "a2",
            kind: "sale.receipt_reprinted",
            at: minutesAgo(4),
            actorName: "Kamal Silva",
            body: null,
            details: { count: 1, counterLabel: "Counter 1" },
          },
          { id: "a1", kind: "sale.posted", at: ROWS[0]!.soldAt, actorName: "Dinesh Wickramasinghe", body: null, details: {} },
        ],
        canVoid: true,
      }),
    listVoidApprovers: () => ok([{ userId: id(71), fullName: "Sanduni Fernando", hasPin: true }]),
    voidSale: () =>
      ok({
        invoiceNo: "INV-MAIN-12747",
        approverName: "Sanduni Fernando",
        paidBack: [{ method: "card", amountMinor: 335500 }],
      }),
    listPrinters: () => Promise.resolve([{ name: "EPSON", displayName: "EPSON TM-T82III" }]),
    reprintSale: () => Promise.resolve({ ok: true, error: null }),
    addSaleNote: () => Promise.reject(new Error("fixture")),
  };
  Object.defineProperty(window, "pos", { value: pos, configurable: true, writable: true });
}
