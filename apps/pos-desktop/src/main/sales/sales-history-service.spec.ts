import { randomUUID } from "node:crypto";
import { ApiError, type ApiSession } from "../api/api-client";
import type { TerminalService } from "../terminal/terminal-service";
import { SalesHistoryService } from "./sales-history-service";

const branchId = randomUUID();
const saleId = randomUUID();
const shiftId = randomUUID();
const approverId = randomUUID();
const approvalId = randomUUID();

type Sent = { method: string; path: string; body: any; branchId?: string };
let sent: Sent[];
let printed: { ok: boolean; error: string | null };
let printedStatus: string | null = null;
let reprintFails: boolean;
let saleShiftId: string | null;
let saleStatus: string;
let pinWrong: boolean;
let executed: unknown[][];
let openShift: { workSessionId: string; shiftNumber: string | null } | null;

const rawSale = {
  id: saleId,
  invoiceNo: "INV-MAIN-12747",
  status: "posted",
  soldAt: "2026-12-21T09:01:00.000Z",
  subtotal: "3355.00",
  taxTotal: "0.00",
  discountTotal: "0.00",
  grandTotal: "3355.00",
  amountPaid: "3355.00",
  changeDue: "0.00",
  items: [{ qty: 1, unitPrice: "3355.00", lineTotal: "3355.00", product: { name: "Digital thermometer" } }],
  payments: [{ method: "card", amount: "3355.00", reference: "4821" }],
  seller: { fullName: "Dinesh W." },
  customer: { fullName: "Nimali Perera" },
};

function service() {
  const api = {
    request: async (method: string, path: string, opts: { body?: any; branchId?: string } = {}) => {
      sent.push({ method, path, body: opts.body, branchId: opts.branchId });
      if (path.startsWith("/sales/history?"))
        return {
          total: 1,
          items: [
            {
              id: saleId,
              invoiceNo: "INV-MAIN-12747",
              soldAt: "2026-12-21T09:01:00.000Z",
              grandTotal: "3355.00",
              itemCount: 1,
              summary: "1× Digital thermometer",
              paymentMethods: ["card"],
              sellerName: "Dinesh W.",
              customerName: null,
              displayStatus: "paid",
              status: "posted",
              register: { label: "Counter 2" },
              terminal: null,
            },
          ],
        };
      if (path.startsWith("/sales/pos/by-invoice")) {
        if (path.includes("NOPE")) throw new ApiError(404, "NOT_FOUND", "Not found");
        return { ...rawSale, status: saleStatus, shiftId: saleShiftId };
      }
      if (path === `/sales/history/${saleId}/activity`)
        return [{ id: "a1", kind: "sale.posted", at: "2026-12-21T09:01:00.000Z", actor: { fullName: "Dinesh W." }, details: {} }];
      if (path === `/sales/${saleId}/receipt-reprints`) {
        if (reprintFails) throw new Error("offline");
        return { count: 1 };
      }
      if (path === `/sales/${saleId}/notes`)
        return { id: "n1", kind: "sale.note", at: "2026-12-21T09:30:00.000Z", actor: { fullName: "Dinesh W." }, body: opts.body.body, details: {} };
      if (path === "/sales/pos/void-approvers") return [{ id: approverId, fullName: "Sanduni F.", hasPosPin: true }];
      if (path === `/sales/${saleId}/void-approvals`) {
        if (pinWrong) throw new ApiError(403, "APPROVER_PIN_INCORRECT", "That PIN isn't right.");
        return { approvalId, approverName: "Sanduni F.", expiresAt: "2026-12-21T09:40:00.000Z" };
      }
      throw new Error(`unexpected ${method} ${path}`);
    },
  } as unknown as ApiSession;
  const terminal = {
    current: () => ({ identity: { branchId }, staff: { staffUserId: randomUUID() } }),
  } as unknown as TerminalService;
  return new SalesHistoryService({
    api,
    terminal,
    commands: {
      execute: async (...args: unknown[]) => {
        executed.push(args);
        return { result: { type: "sale.voided", saleId, paidBack: [], effect: "applied" } };
      },
    } as never,
    openShift: () => openShift,
    counterLabel: () => "Counter 2",
    print: async (_sale, _printer, status) => {
      printedStatus = status;
      return printed;
    },
    now: () => new Date(2026, 11, 21, 15, 0),
  });
}

beforeEach(() => {
  sent = [];
  printed = { ok: true, error: null };
  reprintFails = false;
  saleShiftId = shiftId;
  saleStatus = "posted";
  pinWrong = false;
  executed = [];
  openShift = { workSessionId: shiftId, shiftNumber: "S-0215" };
});

describe("SalesHistoryService", () => {
  it("lists this shift's sales by the open shift, at this branch", async () => {
    const page = await service().list({ scope: "shift" });
    const params = new URLSearchParams(sent[0]!.path.split("?")[1]);
    expect(params.get("shiftId")).toBe(shiftId);
    expect(params.get("from")).toBeNull();
    expect(sent[0]!.branchId).toBe(branchId);
    expect(page).toMatchObject({ total: 1, shiftNumber: "S-0215" });
    expect(page.sales[0]).toMatchObject({ displayStatus: "paid", counterLabel: "Counter 2" });
  });

  it("reads the whole branch today when asked or with no shift open", async () => {
    await service().list({ scope: "today" });
    openShift = null;
    await service().list({ scope: "shift" });
    for (const call of sent) {
      const params = new URLSearchParams(call.path.split("?")[1]);
      expect(params.get("from")).toBe("2026-12-21");
      expect(params.get("to")).toBe("2026-12-21");
      expect(params.get("shiftId")).toBeNull();
    }
  });

  it("searches every day at the branch, not only this shift or today", async () => {
    await service().list({ scope: "shift", q: "0771234567" });
    const params = new URLSearchParams(sent[0]!.path.split("?")[1]);
    expect(params.get("q")).toBe("0771234567");
    expect(params.get("shiftId")).toBeNull();
    expect(params.get("from")).toBeNull();
  });

  it("opens a sale with what happened to it", async () => {
    const detail = await service().detail("INV-MAIN-12747");
    expect(detail.sale.invoiceNo).toBe("INV-MAIN-12747");
    expect(detail.customerName).toBe("Nimali Perera");
    expect(detail.activity[0]).toMatchObject({ kind: "sale.posted", actorName: "Dinesh W." });
    await expect(service().detail("NOPE")).rejects.toMatchObject({ code: "SALE_NOT_FOUND" });
  });

  it("records a reprint only after the receipt printed, with this counter's name", async () => {
    expect(await service().reprint("INV-MAIN-12747", "EPSON")).toEqual({ ok: true, error: null });
    // The copy carries the sale's status now, so a voided sale's copy says so.
    expect(printedStatus).toBe("posted");
    const record = sent.find((call) => call.path.endsWith("/receipt-reprints"))!;
    expect(record.body).toEqual({ counterLabel: "Counter 2" });

    sent = [];
    printed = { ok: false, error: "Printer offline" };
    expect(await service().reprint("INV-MAIN-12747", "EPSON")).toEqual(printed);
    expect(sent.some((call) => call.path.endsWith("/receipt-reprints"))).toBe(false);
  });

  it("says so when the copy printed but couldn't be recorded", async () => {
    reprintFails = true;
    const result = await service().reprint("INV-MAIN-12747", "EPSON");
    expect(result.ok).toBe(true);
    expect(result.error).toMatch(/couldn't be recorded/);
  });

  it("offers a void only on a paid sale from the shift still open here", async () => {
    const canVoid = async () => (await service().detail("INV-MAIN-12747")).canVoid;
    expect(await canVoid()).toBe(true);
    saleStatus = "partially_refunded";
    expect(await canVoid()).toBe(false);
    saleStatus = "posted";
    saleShiftId = randomUUID();
    expect(await canVoid()).toBe(false);
    // A sale with no shift never matches a till with none open.
    saleShiftId = null;
    openShift = null;
    expect(await canVoid()).toBe(false);
  });

  it("voids with a manager's PIN: approved first, then signed without the PIN", async () => {
    expect(await service().voidApprovers()).toEqual([{ userId: approverId, fullName: "Sanduni F.", hasPin: true }]);
    const coSign = { approverUserId: approverId, pin: "2468" };
    const input = { saleId, reason: "Rung up by mistake", reversalConfirmed: true, coSign };
    const voided = await service().voidSale(input);
    expect(voided.approverName).toBe("Sanduni F.");
    expect(sent.at(-1)!.body).toEqual({ reason: "Rung up by mistake", coSign });
    expect(executed).toEqual([
      ["POST /api/v1/sales/:id/void", { saleId, reason: "Rung up by mistake", reversalConfirmed: true }, approvalId],
    ]);

    executed = [];
    pinWrong = true;
    await expect(service().voidSale(input)).rejects.toMatchObject({ code: "APPROVER_PIN_INCORRECT" });
    expect(executed).toEqual([]);
  });

  it("adds a note", async () => {
    const note = await service().addNote(saleId, "Customer called back");
    expect(note).toMatchObject({ kind: "sale.note", body: "Customer called back", actorName: "Dinesh W." });
  });
});
