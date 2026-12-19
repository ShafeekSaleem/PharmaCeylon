import { ApiError, type DailyWorkItem } from "@pharmaceylon/shared";
import { TIMEOUT_CODE } from "../api/client";
import { NoLongerWaitingError } from "./decisions";
import {
  CHANGED_MESSAGE,
  chipCounts,
  decisionErrorMessage,
  filterRows,
  mayApproveOwn,
  rejectReasonText,
  shouldReload,
  splitApprovals,
  TIMED_OUT_MESSAGE,
  waitingSummary,
  waitingText,
  webOnlyText,
} from "./presentation";

const HOUR = 60 * 60 * 1000;
const now = Date.parse("2026-12-12T12:00:00.000Z");

function item(id: string, kind: string, hoursAgo: number, approval = true): DailyWorkItem {
  return {
    id,
    kind,
    approval,
    createdAt: new Date(now - hoursAgo * HOUR).toISOString(),
  } as unknown as DailyWorkItem;
}

describe("Approvals presentation (M2 #398 Phase 3)", () => {
  const source = { kind: "branch", branchId: "b1" } as const;
  const items = [
    item("po:1", "purchase_order.approve", 2),
    item("refund:2", "sale_refund.approve", 30),
    item("delivery:3", "held_delivery.approve", 1),
    item("return:5", "goods_return.approve", 1),
    item("prepared:6", "prepared_receipt.approve", 1),
    item("mismatch:7", "counter_mismatch.review", 1),
    item("task:4", "stock.reorder", 1, false),
  ];

  it("keeps the phone decisions and counts the rest as web-only", () => {
    const { rows, webOnly } = splitApprovals(items, source);
    expect(rows.map((row) => row.target)).toEqual([
      { kind: "purchase_order.approve", entityId: "1", branchId: "b1" },
      { kind: "sale_refund.approve", entityId: "2", branchId: "b1" },
      { kind: "held_delivery.approve", entityId: "3", branchId: "b1" },
      { kind: "goods_return.approve", entityId: "5", branchId: "b1" },
      { kind: "prepared_receipt.approve", entityId: "6", branchId: "b1" },
    ]);
    expect(webOnly).toBe(1);
    expect(webOnlyText(webOnly)).toMatch(/^1 more approval is on the web/);
    expect(webOnlyText(0)).toBeNull();
  });

  it("counts and filters by chip", () => {
    const { rows } = splitApprovals(items, source);
    const counts = chipCounts(rows);
    expect(counts.all).toBe(5);
    expect(counts["purchase_order.approve"]).toBe(1);
    expect(counts["held_delivery.approve"]).toBe(1);
    expect(counts["goods_return.approve"]).toBe(1);
    expect(counts["prepared_receipt.approve"]).toBe(1);
    expect(counts["transfer.approve"]).toBe(0);
    expect(filterRows(rows, "sale_refund.approve")).toHaveLength(1);
    expect(filterRows(rows, "all")).toHaveLength(5);
  });

  it("shows long waits after a day", () => {
    expect(waitingText(new Date(now - 2 * HOUR).toISOString(), now).long).toBe(false);
    expect(waitingText(new Date(now - 25 * HOUR).toISOString(), now).long).toBe(true);
    const { rows } = splitApprovals(items, source);
    expect(waitingSummary(rows, now)).toMatch(/^5 waiting · oldest /);
    expect(waitingSummary([], now)).toBe("Nothing waiting");
  });

  it("builds the reject reason from the chip and note", () => {
    expect(rejectReasonText(null, "x")).toBeNull();
    expect(rejectReasonText("Not needed", "")).toBe("Not needed");
    expect(rejectReasonText("Amount is wrong", " too high ")).toBe("Amount is wrong: too high");
    expect(rejectReasonText("Other", "  ")).toBeNull();
    expect(rejectReasonText("Other", "Duplicate")).toBe("Duplicate");
    expect(rejectReasonText("Other", "x".repeat(400))).toHaveLength(300);
  });

  it("hides Approve on your own request unless your role may self-approve", () => {
    expect(mayApproveOwn("u1", "u2", false)).toBe(true);
    expect(mayApproveOwn("u1", "u1", false)).toBe(false);
    expect(mayApproveOwn("u1", "u1", true)).toBe(true);
    expect(mayApproveOwn("u1", null, false)).toBe(true);
  });

  it("explains refusals and reloads when the document moved on", () => {
    const stale = new ApiError("changed", 409, null);
    expect(decisionErrorMessage(stale)).toBe(CHANGED_MESSAGE);
    expect(shouldReload(stale)).toBe(true);
    expect(decisionErrorMessage(new ApiError("Not allowed", 403, null))).toBe("Not allowed");
    expect(shouldReload(new ApiError("Not allowed", 403, null))).toBe(false);
    expect(decisionErrorMessage(new NoLongerWaitingError())).toMatch(/no longer waiting/);
    expect(decisionErrorMessage(new ApiError("Can't reach the server.", 0, null))).toMatch(
      /^No connection/,
    );
  });

  it("reads a decision again when the call ran out of time, since it may have gone through", () => {
    const timedOut = new ApiError("slow", 0, { code: TIMEOUT_CODE });
    expect(decisionErrorMessage(timedOut)).toBe(TIMED_OUT_MESSAGE);
    expect(shouldReload(timedOut)).toBe(true);
    expect(shouldReload(new ApiError("Can't reach the server.", 0, null))).toBe(false);
  });
});
