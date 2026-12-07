/**
 * Counter work states for screenshot captures (#172 Stage 2). Not shipped in the Electron app —
 * built only into screenshot.html. `?page=work&state=ready|stale|offline` picks the state.
 */
import type {
  CounterWorkItem,
  RefundAtCounter,
} from "../../shared/ipc-contract";

export type WorkShotState = "ready" | "stale" | "offline";

export function workShotState(search: string): WorkShotState | null {
  const params = new URLSearchParams(search);
  if (params.get("page") !== "work") return null;
  const state = params.get("state");
  return state === "stale" || state === "offline" ? state : "ready";
}

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const today = (h: number, m: number) => {
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};

const task = (
  label: string,
  planned: boolean,
  stale = false,
): NonNullable<CounterWorkItem["task"]> => ({
  contractVersion: 1,
  stage: stale ? "blocked_approval" : "ready_for_execution",
  destinationStatus: planned ? "planned" : "available",
  nextAction: {
    label: stale
      ? "Approve again on the web"
      : planned
        ? `${label} (screen planned)`
        : label,
    executable: !planned && !stale,
  },
  blocker: stale
    ? {
        code: "APPROVAL_STALE",
        message: "This document changed since it was approved.",
      }
    : null,
  freshness: {
    asOf: today(14, 32),
    evidenceAt: "2026-10-29T05:10:00.000Z",
    stale,
  },
});

const person = (name: string, at: string) => ({ name, at });

function items(state: WorkShotState): CounterWorkItem[] {
  const refund: CounterWorkItem = {
    kind: "refund",
    id: id(3),
    reference: "RF-0031",
    subject: "INV-T1-1031-0412",
    lineCount: 1,
    amount: "1840.00",
    readyAt: today(11, 40),
    requested: person("Kasun Jayasinghe", "2026-10-29T03:42:00.000Z"),
    approved: person("Dilini Fernando", "2026-10-29T05:10:00.000Z"),
    dispatched: null,
    approval:
      state === "stale"
        ? {
            evidenceId: id(90),
            approvedVersion: 2,
            currentVersion: 3,
            state: "changed",
            changes: ["Amount Rs 1,640.00 → Rs 1,840.00"],
          }
        : {
            evidenceId: id(90),
            approvedVersion: 2,
            currentVersion: 2,
            state: "matches",
            changes: [],
          },
    task: task("Refund customer", false, state === "stale"),
  };
  const delivery: CounterWorkItem = {
    kind: "held_delivery",
    id: id(1),
    reference: "PO-2026-0187",
    subject: "Hemas Pharmaceuticals",
    lineCount: 12,
    amount: "184320.00",
    readyAt: today(13, 50),
    requested: person("Kasun Jayasinghe", "2026-10-29T03:42:00.000Z"),
    approved: person("Dilini Fernando", "2026-10-29T05:10:00.000Z"),
    dispatched: null,
    approval: {
      evidenceId: id(91),
      approvedVersion: 3,
      currentVersion: 3,
      state: "matches",
      changes: [],
    },
    task: task("Book in held delivery", true),
  };
  const transfer: CounterWorkItem = {
    kind: "transfer_receive",
    id: id(2),
    reference: "TR-0093",
    subject: "Bambalapitiya",
    lineCount: 6,
    amount: null,
    readyAt: today(12, 15),
    requested: person("Ruwan Perera", "2026-11-01T04:00:00.000Z"),
    approved: null,
    dispatched: person("Ashan Kumara", "2026-11-01T06:00:00.000Z"),
    approval: {
      evidenceId: null,
      approvedVersion: null,
      currentVersion: null,
      state: "not_needed",
      changes: [],
    },
    task: task("Receive transfer", true),
  };
  // The open item is the first one: the planned delivery when ready, the refund otherwise.
  return state === "ready"
    ? [delivery, transfer, refund]
    : [refund, delivery, transfer];
}

const refundDetail: RefundAtCounter = {
  refundRequestId: id(3),
  requestNumber: "RF-0031",
  invoiceNo: "INV-T1-1031-0412",
  amount: "1840.00",
  refundMethod: "card",
  reason: "Wrong strength",
  requestedBy: "Kasun Jayasinghe",
  approvedBy: "Dilini Fernando",
  approvalEvidenceId: id(90),
};

const receiptLine = (
  index: number,
  productName: string,
  packLabel: string,
  batchNo: string,
  expiryDate: string,
  receivedQty: number,
  extra: { freeQty?: number; damagedQty?: number; packs?: number } = {},
) => ({
  index,
  productId: id(300 + index),
  productName,
  packLabel,
  unitsPerPack: 1,
  batchId: id(400 + index),
  batchNo,
  expiryDate,
  packs: extra.packs ?? null,
  receivedQty,
  freeQty: extra.freeQty ?? 0,
  damagedQty: extra.damagedQty ?? 0,
  damagedReason: null,
  unitsToStock: receivedQty + (extra.freeQty ?? 0),
  packCost: null,
  unitCost: null,
});

/** The held delivery's lines and the approver's note (UI1 #205 receiving checklist). */
function deliveryDetail(state: WorkShotState) {
  const item = items(state).find((i) => i.kind === "held_delivery")!;
  return {
    kind: "held_delivery" as const,
    id: item.id,
    reference: item.reference,
    subject: item.subject,
    approval: item.approval,
    task: item.task!,
    requested: item.requested,
    approved: item.approved,
    dispatched: null,
    notes: [
      {
        label: "Approver's note",
        text: "Cold-chain items go straight into the fridge. KLORAXIN may come short: report it, I'll chase Hemas.",
        by: "Dilini Fernando",
        at: "2026-10-29T05:10:00.000Z",
      },
    ],
    mismatches: [],
    supplierDeliveryNote: "DN-55120",
    amount: item.amount,
    held: { reasons: [], detail: null, acceptOverDelivery: false, acceptPriceVariance: false, corrected: false },
    lines: [
      receiptLine(0, "HILIN 150", "Box of 100 capsules", "HL-2291", "2028-09-30", 400, { packs: 4 }),
      receiptLine(1, "KLORAXIN 250mg", "Pack of 50 tablets", "KX-7781", "2027-12-31", 500, { packs: 10 }),
      receiptLine(2, "ACTRAPID 1ML", "Vial · keep at 2–8 °C", "AC-0921", "2027-06-30", 20),
      receiptLine(3, "ABZ 400MG", "Strip of 10", "ABZ-1102", "2028-02-29", 300, { packs: 30, freeQty: 20 }),
      receiptLine(4, "CLINGEN 150", "Box of 100 capsules", "CG-5530", "2028-04-30", 500, { packs: 5 }),
      receiptLine(5, "E-200 NATURAL", "Bottle of 30", "EN-3310", "2027-11-30", 24, { damagedQty: 1 }),
      receiptLine(6, "MINOXIN", "Solution 60 ml", "MX-0410", "2028-01-31", 12),
    ],
  };
}

/** A `window.pos` that answers only what Counter work asks for. */
export function installCounterWorkFixture(state: WorkShotState) {
  const list = items(state);
  const ok = <T,>(value: T) => Promise.resolve({ ok: true as const, value });
  const pos = {
    counterWork: () => ok(list),
    refundsReady: () => ok([refundDetail]),
    stockCasesReady: () => ok([]),
    counterWorkDetail: () => ok(deliveryDetail(state)),
    pendingCommands: () => Promise.resolve([]),
  };
  Object.defineProperty(window, "pos", {
    value: pos,
    configurable: true,
    writable: true,
  });
  return list.length;
}
