import type {
  CashPayoutAtCounter,
  CashPayoutExecuted,
  CounterMismatchInput,
  CounterWorkItem,
  HeldWriteOffAtCounter,
  ImportPostInput,
  ReceiveTransferInput,
  RefundAtCounter,
  RefundExecuted,
  StockCaseAtCounter,
  StockCaseResolved,
} from "../../shared/ipc-contract";
import {
  counterCountStep,
  type CounterCount,
} from "@pharmaceylon/shared";
import type {
  CounterMismatchReport,
  CounterWorkDetail,
  CounterWorkImportDetail,
  CounterUndoableImport,
  SupplierCashPayoutView,
} from "@pharmaceylon/shared";
import { ApiError, type ApiSession } from "../api/api-client";
import { ActionFailure, type TerminalService } from "./terminal-service";
import type { SignedCommandService } from "./signed-commands";

type RawRefundRequest = {
  id: string;
  requestNumber: string;
  invoiceNo: string | null;
  amount: string;
  refundMethod: string | null;
  reason: string;
  executionApprovalId: string | null;
  readyAtCounter: boolean;
  requester: { id: string; fullName: string } | null;
  approver: { id: string; fullName: string } | null;
  approvalRequired: boolean;
  requestedAt?: string;
  approvedAt?: string | null;
};

/**
 * Work prepared and approved remotely that only the counter may execute (revised D10). The list
 * shows who asked and who approved; executing records the signed-in person as the executor.
 */
export class CounterWorkService {
  constructor(
    private readonly deps: {
      api: ApiSession;
      terminal: TerminalService;
      commands: SignedCommandService;
    },
  ) {}

  private branchId() {
    const current = this.deps.terminal.current();
    if (!current)
      throw new ActionFailure(
        "NOT_SIGNED_IN",
        "Sign in at this counter first.",
      );
    return current.identity.branchId;
  }

  /**
   * Everything approved on the web and waiting here, each with who asked, who approved which
   * version and whether it still matches. Someone the server won't show counter work to (no
   * `terminal.execute`) has nothing waiting. A server from before `GET /counter-work` still
   * lists its refunds, so refund execution keeps working through an upgrade.
   */
  async list(): Promise<CounterWorkItem[]> {
    const branchId = this.branchId();
    let items: CounterWorkItem[] = [];
    try {
      items = await this.deps.api.request<CounterWorkItem[]>(
        "GET",
        "/counter-work",
        { branchId },
      );
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (error.status === 403) items = [];
      else if (error.status === 404) {
        items = (await this.readyRefunds(branchId)).map(
          (r): CounterWorkItem => ({
            kind: "refund",
            id: r.id,
            reference: r.requestNumber,
            subject: r.invoiceNo,
            lineCount: 0,
            amount: r.amount,
            readyAt: r.approvedAt ?? r.requestedAt ?? new Date(0).toISOString(),
            requested: r.requester
              ? { name: r.requester.fullName, at: r.requestedAt ?? null }
              : null,
            approved: r.approver
              ? { name: r.approver.fullName, at: r.approvedAt ?? null }
              : null,
            dispatched: null,
            approval: {
              evidenceId: r.executionApprovalId,
              approvedVersion: null,
              currentVersion: null,
              state: r.executionApprovalId ? "matches" : "not_needed",
              changes: [],
            },
          }),
        );
      } else throw error;
    }
    const supplement = await this.heldWriteOffRows();
    return this.mergeHeldWriteOffs(items, supplement);
  }

  /**
   * The lines behind one waiting item. The server shows it only while it waits in this branch's
   * Counter work, so a document that moved on answers "not found" rather than stale lines.
   */
  async detail(kind: string, id: string): Promise<CounterWorkDetail> {
    const branchId = this.branchId();
    try {
      return await this.deps.api.request<CounterWorkDetail>(
        "GET",
        `/counter-work/${kind}/${id}`,
        { branchId },
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 404)
        throw new ActionFailure(
          "NOT_WAITING",
          "That is not waiting at this counter any more.",
        );
      throw error;
    }
  }

  /**
   * Decision 1: say what doesn't match an approved document. Nothing posts and no stock moves;
   * the approver sees it in Daily work. A resend with the same key returns the same report.
   */
  async reportMismatch(input: CounterMismatchInput): Promise<CounterMismatchReport> {
    const { idempotencyKey, ...body } = input;
    try {
      return await this.deps.api.request<CounterMismatchReport>(
        "POST",
        "/counter-work/mismatches",
        {
          body,
          branchId: this.branchId(),
          headers: { "Idempotency-Key": idempotencyKey },
        },
      );
    } catch (error) {
      // The API gives every 409 here the same code, so the document-moved one is told by its
      // words; any other conflict (already waiting for approval, a reused key) shows as it is.
      if (error instanceof ApiError && error.status === 409)
        throw new ActionFailure(
          /changed since you opened it/i.test(error.message) ? "CHANGED_SINCE_OPENED" : "CONFLICT",
          error.message,
        );
      throw error;
    }
  }

  /**
   * Post an approved receiving (a prepared receipt, or a held delivery after its decision) as
   * one signed command. The document is read again first so the approval pinned to the command
   * is the server's current one; a changed or withdrawn approval, or an open mismatch report,
   * stops it here before anything is signed. The counter never sends quantities or batches.
   */
  async postReceipt(kind: "prepared_receipt" | "held_delivery", id: string) {
    const detail = await this.detail(kind, id);
    const { approval } = detail;
    if (approval.state === "changed" || approval.state === "revoked")
      throw new ActionFailure(
        approval.state === "changed" ? "APPROVAL_STALE" : "APPROVAL_INVALID",
        approval.state === "changed"
          ? "This changed since it was approved. Ask for it to be approved again on the web."
          : "The approval was withdrawn on the web.",
      );
    if (!approval.evidenceId)
      throw new ActionFailure("APPROVAL_REQUIRED", "Approve this on the web before posting.");
    if (detail.mismatches.some((m) => m.holding))
      throw new ActionFailure(
        "MISMATCH_REPORTED",
        "Sent to the approver as not matching. It waits for a corrected version.",
      );
    const receipt =
      kind === "prepared_receipt"
        ? await this.deps.commands.execute(
            "POST /api/v1/purchasing/prepared-receipts/:id/post",
            { preparedReceiptId: id },
            approval.evidenceId,
          )
        : await this.deps.commands.execute(
            "POST /api/v1/purchasing/held-deliveries/:id/post",
            { heldDeliveryId: id },
            approval.evidenceId,
          );
    return {
      kind,
      reference: detail.reference,
      goodsReceiptId: receipt.result.goodsReceiptId,
      alreadyApplied: receipt.result.effect === "already_applied",
      requestedBy: detail.requested?.name ?? null,
      approvedBy: detail.approved?.name ?? null,
      postedAt: new Date(receipt.recordedAt).toISOString(),
    };
  }

  /**
   * Dispatch an approved transfer out from this branch as one signed command. The pick list is
   * fixed by the approval (it names the batches), so the body names only the transfer. The
   * document is read again first: a changed or withdrawn approval, or an open "Can't pick all of
   * it" report, stops it before anything is signed. Under a waived dispatch policy the transfer
   * has no approval and the command carries none.
   */
  async dispatchTransfer(id: string) {
    const detail = await this.detail("transfer_ship", id);
    const { approval } = detail;
    if (approval.state === "changed" || approval.state === "revoked")
      throw new ActionFailure(
        approval.state === "changed" ? "APPROVAL_STALE" : "APPROVAL_INVALID",
        approval.state === "changed"
          ? "This transfer changed since it was approved. Ask for it to be approved again on the web."
          : "The approval was withdrawn on the web.",
      );
    if (detail.mismatches.some((m) => m.holding))
      throw new ActionFailure(
        "MISMATCH_REPORTED",
        "Sent to the approver as not matching. It waits for a corrected version.",
      );
    const receipt = await this.deps.commands.execute(
      "POST /api/v1/transfers/:id/ship",
      { transferId: id },
      approval.state === "matches" ? approval.evidenceId : null,
    );
    return {
      reference: detail.reference,
      otherBranch: "otherBranch" in detail ? detail.otherBranch : null,
      dispatchedQty: receipt.result.dispatchedQty,
      alreadyApplied: receipt.result.effect === "already_applied",
      postedAt: new Date(receipt.recordedAt).toISOString(),
    };
  }

  /**
   * Receive a transfer in, as counted at this counter. The command carries no approval: the
   * dispatch it is pinned to travels in the body (`dispatchApprovalId`), and each line carries
   * the "already in" the counter saw, so the server refuses it if the dispatch changed or part of
   * a line was received since. Those are the counter's own figures, not a fresh read, on purpose.
   * The transfer is read again only to check the dispatch: a changed or withdrawn approval, or a
   * dispatch other than the one counted against, stops it here before anything is signed.
   */
  async receiveTransfer(input: ReceiveTransferInput) {
    if (!input.lines.length)
      throw new ActionFailure("NOTHING_TO_RECEIVE", "Count at least one line that arrived.");
    const { approval } = await this.detail("transfer_receive", input.transferId);
    if (approval.state === "changed" || approval.state === "revoked")
      throw new ActionFailure(
        approval.state === "changed" ? "APPROVAL_STALE" : "APPROVAL_INVALID",
        approval.state === "changed"
          ? "This transfer changed since it was dispatched. Open it again."
          : "The dispatch approval was withdrawn on the web.",
      );
    const current = approval.state === "matches" ? approval.evidenceId : null;
    if (current !== input.dispatchApprovalId)
      throw new ActionFailure(
        "APPROVAL_STALE",
        "This is not the dispatch you counted against. Open it again and count again.",
      );
    const receipt = await this.deps.commands.execute(
      "POST /api/v1/transfers/:id/receive",
      {
        transferId: input.transferId,
        dispatchApprovalId: input.dispatchApprovalId,
        lines: input.lines.map((l) => ({
          transferItemId: l.transferItemId,
          qty: l.qty,
          receivedQtyBefore: l.receivedQtyBefore,
        })),
      },
      null,
    );
    return {
      transferId: input.transferId,
      status: receipt.result.status,
      receivedQty: receipt.result.receivedQty,
      postedAt: new Date(receipt.recordedAt).toISOString(),
    };
  }

  /**
   * Decision 5: imports uploaded with their stock that this counter can still undo. The server
   * lists one only while its undo checks pass, so an import drops off once anything from it sells
   * or moves.
   */
  async undoableImports(): Promise<CounterUndoableImport[]> {
    return this.deps.api.request<CounterUndoableImport[]>("GET", "/counter-work/imports", {
      branchId: this.branchId(),
    });
  }

  /**
   * Undo an import uploaded with its stock, as one signed command naming only the import. The
   * list is read again first: an import that dropped off it (something sold or moved, or it was
   * undone elsewhere) is refused before anything is signed. The server checks again when it runs.
   */
  async undoImport(importId: string) {
    const listed = (await this.undoableImports()).find((i) => i.importId === importId);
    if (!listed)
      throw new ActionFailure(
        "NOT_UNDOABLE",
        "This import can't be undone any more: something from it has sold or moved, or it was undone already.",
      );
    const receipt = await this.deps.commands.execute(
      "POST /api/v1/products/import/:importId/undo-stock",
      { importId },
      null,
    );
    return {
      filename: listed.filename,
      batchesRemoved: receipt.result.batchesRemoved,
      productsRemoved: receipt.result.productsRemoved,
      productsLeftInPlace: receipt.result.productsLeftInPlace,
      undoneAt: new Date(receipt.recordedAt).toISOString(),
    };
  }

  /**
   * Post staged opening stock: one category, or every row still to post. Imports have no approval
   * step, so the post is pinned to the staged version the counter showed (`version`), never to a
   * newer one read here. The import is read again only to stop early: a re-staged import, a
   * category that is gone or already posted, or an import no longer waiting.
   */
  async postImportStock(input: ImportPostInput) {
    const detail = (await this.detail("import_stock", input.importId)) as CounterWorkImportDetail;
    if (detail.stockVersion !== input.version)
      throw new ActionFailure(
        "CHANGED_SINCE_OPENED",
        "This import was staged again since you opened it. Check it again before posting.",
      );
    const toPost = detail.categories.filter((c) => !c.posted);
    if (input.selection === "category") {
      const category = detail.categories.find((c) => c.categoryName === input.categoryName);
      if (!category)
        throw new ActionFailure("CHANGED_SINCE_OPENED", "That category is not in this import any more.");
      if (category.posted) throw new ActionFailure("ALREADY_POSTED", "That category is already posted.");
    }
    const receipt = await this.deps.commands.execute(
      "POST /api/v1/products/import/:importId/stock/post",
      {
        importId: input.importId,
        version: input.version,
        selection: input.selection,
        categoryName: input.selection === "all" ? null : input.categoryName,
      },
      null,
    );
    // Whether another category is still to post, so the import stays in Counter work. Read again
    // after posting: another counter may have posted the others meanwhile. If that read fails,
    // the pre-post read is the best guess and the next list read corrects it.
    const expected =
      input.selection === "category" && toPost.some((c) => c.categoryName !== input.categoryName);
    const remaining = !expected
      ? false
      : await this.detail("import_stock", input.importId).then(
          (after) => (after as CounterWorkImportDetail).categories.some((c) => !c.posted),
          (error: unknown) =>
            error instanceof ActionFailure && error.code === "NOT_WAITING" ? false : expected,
        );
    return {
      reference: detail.reference,
      batchesPosted: receipt.result.batchesPosted,
      unitsPosted: receipt.result.unitsPosted,
      alreadyApplied: receipt.result.effect === "already_applied",
      remaining,
      postedAt: new Date(receipt.recordedAt).toISOString(),
    };
  }

  /**
   * Post an approved stock count as one signed command. The counter posts the differences as
   * found at the count (decision 3); it never sends a count. The count is read again first, so the
   * approval pinned to the command is the server's current one, and a changed, withdrawn or
   * missing approval stops it before anything is signed. A stocktake has no waiver.
   */
  async postStocktake(id: string) {
    const detail = await this.detail("stocktake", id);
    const { approval } = detail;
    if (approval.state === "changed" || approval.state === "revoked")
      throw new ActionFailure(
        approval.state === "changed" ? "APPROVAL_STALE" : "APPROVAL_INVALID",
        approval.state === "changed"
          ? "This count changed since it was approved. Ask for it to be approved again on the web."
          : "The approval was withdrawn on the web.",
      );
    if (approval.state !== "matches" || !approval.evidenceId)
      throw new ActionFailure("APPROVAL_REQUIRED", "Approve this count on the web before posting.");
    const receipt = await this.deps.commands.execute(
      "POST /api/v1/stocktakes/:id/post",
      { stocktakeId: id },
      approval.evidenceId,
    );
    return {
      reference: detail.reference,
      alreadyApplied: receipt.result.effect === "already_applied",
      postedAt: new Date(receipt.recordedAt).toISOString(),
    };
  }

  /**
   * Hand an approved supplier return over and complete it as one signed command. The return is
   * read again first, so the approval pinned to the command is the server's current one, and a
   * changed, withdrawn or missing approval stops it before anything is signed. A supplier return
   * has no waiver. Completing takes the units out of stock and raises the debit note in the same
   * transaction (decision 4: the signed paper note is the hand-over record).
   */
  async completeReturn(id: string) {
    const { detail, evidenceId } = await this.approvedReturn(id, "handing it over");
    const receipt = await this.deps.commands.execute(
      "POST /api/v1/returns/:id/complete",
      { goodsReturnId: id },
      evidenceId,
    );
    return {
      reference: detail.reference,
      alreadyApplied: receipt.result.effect === "already_applied",
      debitNoteRaised: Boolean(receipt.result.debitNoteId),
      completedAt: new Date(receipt.recordedAt).toISOString(),
    };
  }

  /**
   * The return the rep signs for, read from the server. The note is the hand-over record
   * (decision 4), so it prints only for the version that was approved: a changed or withdrawn
   * approval refuses here exactly as handing over does.
   */
  async returnForNote(id: string) {
    return (await this.approvedReturn(id, "printing its note")).detail;
  }

  /** The supplier return as it stands, refused unless the server's approval matches it. */
  private async approvedReturn(id: string, before: string) {
    const detail = await this.detail("supplier_return", id);
    const { approval } = detail;
    if (approval.state === "changed" || approval.state === "revoked")
      throw new ActionFailure(
        approval.state === "changed" ? "APPROVAL_STALE" : "APPROVAL_INVALID",
        approval.state === "changed"
          ? "This return changed since it was approved. Ask for it to be approved again on the web."
          : "The approval was withdrawn on the web.",
      );
    if (approval.state !== "matches" || !approval.evidenceId)
      throw new ActionFailure("APPROVAL_REQUIRED", `Approve this return on the web before ${before}.`);
    return { detail, evidenceId: approval.evidenceId };
  }

  /**
   * W5 #67 (D-W3): the counts this counter can open, count or close. They aren't web-approved
   * work, so they come from the stocktake list rather than Counter work. Someone without
   * `stocktakes.use` here has none.
   */
  async openCounts(): Promise<CounterCount[]> {
    try {
      const rows = await this.deps.api.request<CounterCount[]>("GET", "/stocktakes", {
        branchId: this.branchId(),
      });
      return rows.filter((row) => counterCountStep(row.status) !== null);
    } catch (error) {
      if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return [];
      throw error;
    }
  }

  /** One count as the server has it now: blind counts arrive without expected quantities. */
  async count(id: string): Promise<CounterCount> {
    try {
      return await this.deps.api.request<CounterCount>("GET", `/stocktakes/${id}`, {
        branchId: this.branchId(),
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404)
        throw new ActionFailure("NOT_WAITING", "That count isn't at this branch any more.");
      throw error;
    }
  }

  /**
   * Save counted lines while the count is open. Each entry is recorded as counted by whoever is
   * signed in here, when the server received it; phones and the web add theirs the same way.
   * Nothing moves until the approved count is posted.
   */
  async saveCounts(id: string, lines: ReadonlyArray<{ batchId: string; countedQty: number }>) {
    if (!lines.length) throw new ActionFailure("NOTHING_TO_SAVE", "Enter at least one count.");
    try {
      return await this.deps.api.request<CounterCount>("PATCH", `/stocktakes/${id}/lines`, {
        branchId: this.branchId(),
        body: { lines: lines.map((l) => ({ batchId: l.batchId, countedQty: l.countedQty })) },
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 400)
        throw new ActionFailure("COUNT_CLOSED", error.message);
      throw error;
    }
  }

  /**
   * Open a count (freezes what the system expects), close it for review, or close a legacy count
   * posted before posting completed it — each one signed command naming only the count. The
   * count is read again first, so a step it is no longer ready for stops here unsigned.
   */
  async countStep(id: string, step: "start" | "submit" | "complete") {
    const count = await this.count(id);
    const ready = counterCountStep(count.status);
    const expected = step === "submit" ? "count" : step;
    if (ready !== expected)
      throw new ActionFailure(
        "CHANGED_SINCE_OPENED",
        step === "start"
          ? "This count is already open or closed. Open it again."
          : step === "submit"
            ? "This count isn't open for counting any more."
            : "This count can't be closed here.",
      );
    if (step === "submit" && count.lines.some((line) => line.countedQty == null))
      throw new ActionFailure("NOT_ALL_COUNTED", "Count every line before sending it for review.");
    const operation =
      step === "start"
        ? "POST /api/v1/stocktakes/:id/start"
        : step === "submit"
          ? "POST /api/v1/stocktakes/:id/submit"
          : "POST /api/v1/stocktakes/:id/complete";
    const receipt = await this.deps.commands.execute(operation, { stocktakeId: id }, null);
    return {
      reference: count.stocktakeNumber,
      step,
      alreadyApplied: receipt.result.effect === "already_applied",
      at: new Date(receipt.recordedAt).toISOString(),
    };
  }

  /**
   * W11 #145 (decision 7 Dec 2026): how many management tasks wait on the web for the person
   * signed in here. A number only; the counter never sees their titles. `null` when the server
   * predates the route or the check failed, so the page shows nothing rather than a wrong 0.
   */
  async webTaskCount(): Promise<{ count: number; asOf: string } | null> {
    const branchId = this.branchId();
    try {
      const res = await this.deps.api.request<{ count: number; asOf: string }>(
        "GET",
        "/dashboard/work/web-count",
        { branchId },
      );
      return { count: res.count, asOf: res.asOf };
    } catch (error) {
      if (error instanceof ApiError) return null;
      throw error;
    }
  }

  /** All held write-off rows the counter may read (for detail panes and post pin). */
  async heldWriteOffsAtCounter(): Promise<HeldWriteOffAtCounter[]> {
    return this.heldWriteOffRows();
  }

  async postHeldWriteOff(
    heldAdjustmentId: string,
    approvalEvidenceId: string | null,
  ): Promise<{
    heldAdjustmentId: string;
    stockReferenceId: string;
    alreadyApplied: boolean;
  }> {
    const rows = await this.heldWriteOffRows();
    const row = rows.find((r) => r.id === heldAdjustmentId);
    // Prefer the approval on the row just read from the server over what the screen sent.
    const evidence = row?.executionApprovalId ?? approvalEvidenceId ?? null;
    if (!evidence)
      throw new ActionFailure(
        "APPROVAL_REQUIRED",
        "Approve this write-off before posting.",
      );
    const receipt = await this.deps.commands.execute(
      "POST /api/v1/inventory/held-adjustments/:id/post",
      { heldAdjustmentId },
      evidence,
    );
    return {
      heldAdjustmentId,
      stockReferenceId: receipt.result.stockReferenceId,
      alreadyApplied: receipt.result.effect === "already_applied",
    };
  }

  private async heldWriteOffRows(): Promise<HeldWriteOffAtCounter[]> {
    try {
      return await this.deps.api.request<HeldWriteOffAtCounter[]>(
        "GET",
        "/inventory/held-adjustments",
        { branchId: this.branchId() },
      );
    } catch {
      return [];
    }
  }

  private mergeHeldWriteOffs(
    items: CounterWorkItem[],
    rows: HeldWriteOffAtCounter[],
  ): CounterWorkItem[] {
    const byId = new Map(rows.map((r) => [r.id, r]));
    const enriched = items.map((item) => {
      if (item.kind !== "held_adjustment") return item;
      const row = byId.get(item.id);
      if (!row) return item;
      return { ...item, heldAdjustmentStatus: row.status };
    });
    const existing = new Set(
      enriched.filter((i) => i.kind === "held_adjustment").map((i) => i.id),
    );
    const readOnly = rows
      .filter(
        (r) =>
          (r.status === "awaiting_approval" || r.status === "rejected") &&
          !existing.has(r.id),
      )
      .map((r) => this.heldRowToCounterItem(r));
    return [...enriched, ...readOnly].sort((a, b) =>
      b.readyAt.localeCompare(a.readyAt),
    );
  }

  private heldRowToCounterItem(row: HeldWriteOffAtCounter): CounterWorkItem {
    const approved =
      row.status === "approved" && row.executionApprovalId !== null;
    return {
      kind: "held_adjustment",
      id: row.id,
      reference: row.batch.batchNo,
      subject: row.product.name,
      lineCount: 1,
      amount: row.value,
      readyAt: row.decidedAt ?? row.requestedAt,
      requested: { name: row.requester.fullName, at: row.requestedAt },
      approved: row.decider
        ? { name: row.decider.fullName, at: row.decidedAt ?? null }
        : null,
      dispatched: null,
      approval: {
        evidenceId: row.executionApprovalId,
        approvedVersion: row.approvalReview.expectedVersion,
        currentVersion: row.approvalReview.expectedVersion,
        state:
          row.status === "rejected"
            ? "revoked"
            : approved
              ? "matches"
              : "not_needed",
        changes: [],
      },
      operation: "POST /api/v1/inventory/held-adjustments/:id/post",
      heldAdjustmentStatus: row.status,
    };
  }

  private async readyRefunds(branchId: string) {
    const rows = await this.deps.api.request<RawRefundRequest[]>(
      "GET",
      "/sales/refund-requests",
      { branchId },
    );
    return rows.filter((r) => r.readyAtCounter);
  }

  async refundsReady(): Promise<RefundAtCounter[]> {
    return (await this.readyRefunds(this.branchId()))
      .map((r) => ({
        refundRequestId: r.id,
        requestNumber: r.requestNumber,
        invoiceNo: r.invoiceNo,
        amount: r.amount,
        refundMethod: r.refundMethod,
        reason: r.reason,
        requestedBy: r.requester?.fullName ?? null,
        approvedBy: r.approver?.fullName ?? null,
        approvalEvidenceId: r.executionApprovalId,
      }));
  }

  async executeRefund(refundRequestId: string): Promise<RefundExecuted> {
    // Re-read so the approval evidence pinned to the command is the server's current one.
    const ready = (await this.refundsReady()).find(
      (r) => r.refundRequestId === refundRequestId,
    );
    if (!ready)
      throw new ActionFailure(
        "REFUND_NOT_READY",
        "That refund is not waiting at this counter any more.",
      );
    const receipt = await this.deps.commands.execute(
      "POST /api/v1/sales/refund-requests/:id/execute",
      { refundRequestId },
      ready.approvalEvidenceId,
    );
    const { result } = receipt;
    return {
      refundRequestId,
      requestNumber: ready.requestNumber,
      amountMinor: result.amountMinor,
      refundedTo: result.refundedTo.map((r) => ({
        method: r.method,
        amountMinor: r.amountMinor,
      })),
      alreadyApplied: result.effect === "already_applied",
      requestedBy: ready.requestedBy,
      approvedBy: ready.approvedBy,
    };
  }

  /** P5 #51: approved stock-case plans and the batches to count (never the system quantity). */
  async stockCasesReady(): Promise<StockCaseAtCounter[]> {
    return this.deps.api.request<StockCaseAtCounter[]>(
      "GET",
      "/offline-stock-cases/resolutions/ready",
      { branchId: this.branchId() },
    );
  }

  /**
   * Resolve an offline stock case here, with the plan approved on the web: count and correct,
   * post, or link, in one signed command. Refused unless the plan still matches its approval.
   */
  async resolveStockCase(
    resolutionId: string,
    counts: ReadonlyArray<{ batchId: string; countedQty: number }>,
  ): Promise<StockCaseResolved> {
    // Re-read so the approval pinned to the command is the server's current one.
    const ready = (await this.stockCasesReady()).find(
      (p) => p.resolutionId === resolutionId,
    );
    if (!ready)
      throw new ActionFailure(
        "STOCK_CASE_NOT_READY",
        "That stock case is not waiting at this counter any more.",
      );
    if (ready.approvalState !== "matches" || !ready.approvalEvidenceId)
      throw new ActionFailure(
        "APPROVAL_STALE",
        "This plan changed since it was approved. Ask for it to be approved again on the web.",
      );
    const receipt = await this.deps.commands.execute(
      "POST /api/v1/offline-stock-cases/resolutions/:id/execute",
      {
        resolutionId,
        counts:
          ready.kind === "count_and_correct"
            ? counts.map((c) => ({ batchId: c.batchId, countedQty: c.countedQty }))
            : [],
      },
      ready.approvalEvidenceId,
    );
    const { result } = receipt;
    return {
      invoiceNo: ready.invoiceNo,
      kind: result.kind,
      alreadyApplied: result.effect === "already_applied",
      batches: result.batches.map((b) => ({
        batchId: b.batchId,
        method: b.method,
        countedQty: b.countedQty,
        correctionQty: b.correctionQty,
        postedQty: b.postedQty,
        stillBlocked: b.stillBlocked,
      })),
      requestedBy: ready.requestedBy,
      approvedBy: ready.approvedBy,
    };
  }

  async cashPayoutsReady(): Promise<CashPayoutAtCounter[]> {
    const rows = await this.deps.api.request<SupplierCashPayoutView[]>(
      "GET",
      "/purchasing/cash-payouts?readyAtCounter=true",
      { branchId: this.branchId() },
    );
    return rows.map((row) => ({
      cashPayoutId: row.id,
      payoutNumber: row.payoutNumber,
      supplierName: row.supplier?.name ?? null,
      purchaseOrderNumber: row.purchaseOrder?.poNumber ?? null,
      amount: row.amount,
      paidOn: row.paidOn,
      reference: row.reference,
      notes: row.notes,
      allocations: row.allocations.map((part) => ({
        invoiceId: part.invoiceId,
        amount: part.amount,
      })),
      executionApprovalId: row.executionApprovalId,
      requestedBy: row.requester?.fullName ?? null,
      approvedBy: row.approver?.fullName ?? null,
    }));
  }

  async executeCashPayout(cashPayoutId: string): Promise<CashPayoutExecuted> {
    const ready = (await this.cashPayoutsReady()).find((r) => r.cashPayoutId === cashPayoutId);
    if (!ready)
      throw new ActionFailure(
        "PAYOUT_NOT_READY",
        "That payout is not waiting at this counter any more.",
      );
    const receipt = await this.deps.commands.execute(
      "POST /api/v1/purchasing/cash-payouts/:id/execute",
      { cashPayoutId },
      ready.executionApprovalId,
    );
    const { result } = receipt;
    const movementReason = ready.purchaseOrderNumber
      ? `Supplier payout · ${ready.purchaseOrderNumber}`
      : `Supplier payout · ${ready.payoutNumber}`;
    return {
      payoutNumber: ready.payoutNumber,
      amountMinor: result.amountMinor,
      supplierPaymentId: result.supplierPaymentId,
      supplierPaymentNo: result.supplierPaymentNo ?? null,
      executedAt: new Date(receipt.recordedAt).toISOString(),
      alreadyApplied: result.effect === "already_applied",
      requestedBy: ready.requestedBy,
      approvedBy: ready.approvedBy,
      movementReason,
      supplierName: ready.supplierName,
      expectedCashMinorAfter: null,
    };
  }
}
