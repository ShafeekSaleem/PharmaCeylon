import type { SignedOperationResult } from "@pharmaceylon/shared";
import type {
  ApproverView,
  CompletedSale,
  CounterSaleRow,
  IpcInput,
  SaleActivity,
} from "../../shared/ipc-contract";
import { ApiError, type ApiSession } from "../api/api-client";
import { toSale, type RawSale } from "../checkout/checkout-service";
import { localDateKey } from "../returns/returns-service";
import { SALE_VOID } from "../shifts/shift-posting-from-execute";
import type { SignedCommandService } from "../terminal/signed-commands";
import { ActionFailure, type TerminalService } from "../terminal/terminal-service";

type RawHistoryRow = {
  id: string;
  invoiceNo: string;
  soldAt: string;
  grandTotal: string;
  itemCount: number;
  summary: string;
  paymentMethods: string[];
  sellerName: string | null;
  customerName: string | null;
  displayStatus?: string;
  status: string;
  register: { label: string } | null;
  terminal: { label: string } | null;
};

type RawActivity = {
  id: string;
  kind: string;
  at: string;
  actor: { fullName: string } | null;
  body?: string;
  details: Record<string, unknown>;
};

type RawSaleDetail = RawSale & {
  status: string;
  shiftId?: string | null;
  customer: { fullName: string } | null;
};

const PAGE_SIZE = 100;

const toActivity = (row: RawActivity): SaleActivity => ({
  id: row.id,
  kind: row.kind,
  at: new Date(row.at).toISOString(),
  actorName: row.actor?.fullName ?? null,
  body: row.body ?? null,
  details: row.details ?? {},
});

/**
 * SH1 #530 PR 10: the counter's Sales page. Reads the branch's sales from the server
 * (`GET /sales/history`) for this shift or for the day, opens one by its receipt number, prints
 * any receipt again and records that it did, and adds notes. Refunds stay on the Returns page.
 * PR 11: a sale from the shift still open here can be voided with a manager's PIN.
 */
export class SalesHistoryService {
  constructor(
    private readonly deps: {
      api: ApiSession;
      terminal: TerminalService;
      commands: Pick<SignedCommandService, "execute">;
      /** The shift open on this till, if any; its id is the server's shift id. */
      openShift: () => { workSessionId: string; shiftNumber: string | null } | null;
      /** This counter's label, printed on the reprint record. */
      counterLabel: () => string | null;
      print: (
        sale: CompletedSale,
        printerName: string,
        /** The sale's status now, printed on the copy (voided, refunded). */
        status: string,
      ) => Promise<{ ok: boolean; error: string | null }>;
      now?: () => Date;
    },
  ) {}

  private current() {
    const current = this.deps.terminal.current();
    if (!current) throw new ActionFailure("NOT_SIGNED_IN", "Sign in at this counter first.");
    return current;
  }

  private request<T>(method: "GET" | "POST", path: string, body?: unknown) {
    return this.deps.api.request<T>(method, path, {
      branchId: this.current().identity.branchId,
      ...(body === undefined ? {} : { body }),
    });
  }

  async list(
    input: IpcInput<"salesList">,
  ): Promise<{ sales: CounterSaleRow[]; total: number; shiftNumber: string | null }> {
    const shift = input.scope === "shift" ? this.deps.openShift() : null;
    const today = localDateKey((this.deps.now ?? (() => new Date()))());
    const params = new URLSearchParams({ pageSize: String(PAGE_SIZE) });
    // A search looks at every day at this branch: last week's receipt is the usual return or
    // reprint, and it must not hide behind This shift or Today.
    if (input.q) params.set("q", input.q);
    else if (shift) params.set("shiftId", shift.workSessionId);
    else {
      params.set("from", today);
      params.set("to", today);
    }
    const page = await this.request<{ items: RawHistoryRow[]; total: number }>("GET", `/sales/history?${params}`);
    const sales: CounterSaleRow[] = page.items.map((row) => ({
      saleId: row.id,
      invoiceNo: row.invoiceNo,
      soldAt: new Date(row.soldAt).toISOString(),
      grandTotal: row.grandTotal,
      itemCount: row.itemCount,
      summary: row.summary,
      paymentMethods: row.paymentMethods,
      sellerName: row.sellerName,
      customerName: row.customerName,
      displayStatus: row.displayStatus ?? row.status,
      counterLabel: row.register?.label ?? row.terminal?.label ?? null,
    }));
    return { sales, total: page.total, shiftNumber: shift?.shiftNumber ?? null };
  }

  private async byInvoice(invoiceNo: string): Promise<RawSaleDetail> {
    try {
      return await this.request<RawSaleDetail>(
        "GET",
        `/sales/pos/by-invoice?${new URLSearchParams({ invoiceNo })}`,
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 404)
        throw new ActionFailure(
          "SALE_NOT_FOUND",
          `No sale at this branch matches ${invoiceNo.trim()}. Check the number on the receipt.`,
        );
      throw error;
    }
  }

  async detail(invoiceNo: string) {
    const sale = await this.byInvoice(invoiceNo);
    const activity = await this.request<RawActivity[]>("GET", `/sales/history/${sale.id}/activity`);
    return {
      sale: toSale(sale),
      status: sale.status,
      customerName: sale.customer?.fullName ?? null,
      activity: activity.map(toActivity),
      // The server decides again; this only keeps the button away from sales it would refuse.
      canVoid:
        sale.status === "posted" &&
        Boolean(sale.shiftId) &&
        sale.shiftId === this.deps.openShift()?.workSessionId,
    };
  }

  async voidApprovers(): Promise<ApproverView[]> {
    const rows = await this.request<{ id: string; fullName: string; hasPosPin: boolean }[]>(
      "GET",
      "/sales/pos/void-approvers",
    );
    return rows.map((row) => ({ userId: row.id, fullName: row.fullName, hasPin: row.hasPosPin }));
  }

  /**
   * Voids a sale in two steps: the manager's PIN approves this sale and reason, then this counter
   * signs the void that spends the approval. A PIN refused stops before anything is signed, and a
   * void the server never answered waits with the other counter actions to be confirmed.
   */
  async voidSale(
    input: IpcInput<"voidSale">,
  ): Promise<{ approverName: string; result: SignedOperationResult[typeof SALE_VOID] }> {
    const { saleId, reason, reversalConfirmed, coSign } = input;
    const approval = await this.request<{ approvalId: string; approverName: string }>(
      "POST",
      `/sales/${saleId}/void-approvals`,
      { reason, coSign },
    );
    const { result } = await this.deps.commands.execute(
      SALE_VOID,
      { saleId, reason, reversalConfirmed },
      approval.approvalId,
    );
    return { approverName: approval.approverName, result };
  }

  /**
   * Prints the receipt again, marked REPRINT, then records it on the sale so a second receipt is
   * never silent. A print that fails records nothing. A record that fails after the receipt
   * printed is reported, so the cashier knows the copy isn't on the sale's history.
   */
  async reprint(invoiceNo: string, printerName: string): Promise<{ ok: boolean; error: string | null }> {
    const sale = await this.byInvoice(invoiceNo);
    const printed = await this.deps.print(toSale(sale), printerName, sale.status);
    if (!printed.ok) return printed;
    try {
      await this.request("POST", `/sales/${sale.id}/receipt-reprints`, {
        ...(this.deps.counterLabel() ? { counterLabel: this.deps.counterLabel() } : {}),
      });
      return { ok: true, error: null };
    } catch {
      return {
        ok: true,
        error: "The receipt printed, but the reprint couldn't be recorded on the sale. Add a note so the team knows.",
      };
    }
  }

  async addNote(saleId: string, body: string): Promise<SaleActivity> {
    const row = await this.request<RawActivity>("POST", `/sales/${saleId}/notes`, { body });
    return toActivity(row);
  }
}
