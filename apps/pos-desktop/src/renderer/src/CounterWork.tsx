import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  CounterWorkItem,
  CounterWorkKind,
  Printer,
  RefundAtCounter,
  RefundExecuted,
  StockCaseAtCounter,
  StockCaseResolved,
} from "../../shared/ipc-contract";
import type { CounterCount, CounterUndoableImport } from "@pharmaceylon/shared";
import styles from "./CounterWork.module.css";
import { ImportUndoDetail, uploadedLine } from "./ImportUndoPane";
import { CountCard, StocktakeCountDetail } from "./StocktakeCountPane";
import { dayMonthYear, time } from "./format";
import { CounterDocumentPane } from "./CounterDocumentPane";
import { Icon, type IconName } from "./Icon";
import { invoke } from "./invoke";
import { KeyHint } from "./KeyHint";
import { useKeyBinding } from "./keymap";
import { minor, money } from "./sell-model";
import ui from "./ui.module.css";
import { cx } from "./useAction";
import {
  HeldWriteOffBody,
  postHeldWriteOffItem,
  useHeldWriteOffState,
} from "./HeldWriteOffPane";
import { canPostHeldWriteOff, isReadOnlyHeldWriteOff } from "./held-writeoff-model";

const POLL_MS = 30_000;

/** Kinds the counter can post from this page. */
const POSTS_AT_COUNTER: ReadonlySet<CounterWorkKind> = new Set([
  "prepared_receipt",
  "held_delivery",
  "transfer_ship",
  "transfer_receive",
  "stocktake",
  "supplier_return",
  "import_stock",
]);

/** Kinds whose approved lines the counter can read and report a mismatch on (decision 1). */
const DOCUMENT_KINDS: ReadonlySet<CounterWorkKind> = new Set([
  "prepared_receipt",
  "held_delivery",
  "transfer_ship",
  "transfer_receive",
  "stocktake",
  "supplier_return",
  "import_stock",
]);

export type WorkTab = "all" | "receive" | "transfers" | "refunds" | "stock" | "imports" | "counts";
type Pending = {
  commandId: string;
  operation: string;
  createdAt: string;
  staffName: string | null;
};

/** How each kind of work reads on the page: its tab, name, icon and colour, and what the counter does. */
const KINDS: Record<
  CounterWorkKind,
  {
    tab: Exclude<WorkTab, "all" | "imports" | "counts">;
    title: string;
    icon: IconName;
    tone: string;
    /** The pill on its card while it matches its approval. */
    ready: { label: string; tone: string };
    /** The third step: what the person at the counter is doing. */
    doing: string;
  }
> = {
  prepared_receipt: {
    tab: "receive",
    title: "Receive goods",
    icon: "package-check",
    tone: styles.accent!,
    ready: { label: "Ready to receive", tone: ui.ok! },
    doing: "Receiving",
  },
  held_delivery: {
    tab: "receive",
    title: "Held delivery",
    icon: "package-check",
    tone: styles.accent!,
    ready: { label: "Accepted · book it in", tone: ui.ok! },
    doing: "Receiving",
  },
  transfer_receive: {
    tab: "transfers",
    title: "Transfer in",
    icon: "arrow-left-right",
    tone: styles.cyan!,
    ready: { label: "On the way", tone: ui.info! },
    doing: "Receiving",
  },
  transfer_ship: {
    tab: "transfers",
    title: "Transfer out",
    icon: "upload",
    tone: styles.indigo!,
    ready: { label: "Ready to pick", tone: ui.neutral! },
    doing: "Dispatching",
  },
  refund: {
    tab: "refunds",
    title: "Refund",
    icon: "rotate-ccw",
    tone: styles.rose!,
    ready: { label: "Inspect returned goods", tone: ui.warn! },
    doing: "Refunding",
  },
  held_adjustment: {
    tab: "stock",
    title: "Write-off",
    icon: "alert-triangle",
    tone: styles.amber!,
    ready: { label: "Ready to write off", tone: ui.warn! },
    doing: "Writing off",
  },
  stocktake: {
    tab: "stock",
    title: "Stocktake",
    icon: "clipboard-list",
    tone: styles.emerald!,
    ready: { label: "Approved · post the count", tone: ui.info! },
    doing: "Posting",
  },
  supplier_return: {
    tab: "stock",
    title: "Supplier return",
    icon: "package",
    tone: styles.violet!,
    ready: { label: "Ready to send back", tone: ui.neutral! },
    doing: "Sending back",
  },
  import_stock: {
    tab: "stock",
    title: "Opening stock",
    icon: "file-text",
    tone: styles.blue!,
    ready: { label: "Ready to post", tone: ui.neutral! },
    doing: "Posting",
  },
  // P5 #51: an offline sale's stock, waiting on a manager-approved plan.
  stock_case: {
    tab: "stock",
    title: "Offline sale stock",
    icon: "wifi-off",
    tone: styles.amber!,
    ready: { label: "Approved · settle it here", tone: ui.warn! },
    doing: "Settling",
  },
  supplier_cash_payout: {
    tab: "receive",
    title: "Supplier cash payout",
    icon: "banknote",
    tone: styles.indigo!,
    ready: { label: "Pay from drawer", tone: ui.ok! },
    doing: "Paying out",
  },
};

const TABS: { tab: WorkTab; label: string }[] = [
  { tab: "all", label: "All" },
  { tab: "receive", label: "Receive" },
  { tab: "transfers", label: "Transfers" },
  { tab: "refunds", label: "Refunds" },
  { tab: "stock", label: "Stock" },
  // Decision 5: not approved work, so it is left out of All and the badge, and shown only when an
  // import can still be undone here.
  { tab: "imports", label: "Imports" },
  // W5 #67 (D-W3): counts to open, count and send for review. Not approved work either, so left
  // out of All and the badge, and shown only when there is one.
  { tab: "counts", label: "Counts" },
];

/** Signed operations in words, for actions sent from here that are waiting to be confirmed. */
const OPERATIONS: Record<string, string> = {
  "POST /api/v1/sales/refund-requests/:id/execute": "Refund",
  "POST /api/v1/purchasing/prepared-receipts/:id/post": "Receive goods",
  "POST /api/v1/purchasing/held-deliveries/:id/post": "Held delivery",
  "POST /api/v1/transfers/:id/ship": "Transfer out",
  "POST /api/v1/transfers/:id/receive": "Transfer in",
  "POST /api/v1/stocktakes/:id/post": "Stocktake",
  "POST /api/v1/stocktakes/:id/start": "Open a count",
  "POST /api/v1/stocktakes/:id/submit": "Send a count for review",
  "POST /api/v1/stocktakes/:id/complete": "Close a count",
  "POST /api/v1/inventory/held-adjustments/:id/post": "Write-off",
  "POST /api/v1/inventory/adjustments": "Stock adjustment",
  "POST /api/v1/returns/:id/complete": "Supplier return",
  "POST /api/v1/products/import/:importId/stock/post": "Opening stock",
  "POST /api/v1/products/import/:importId/undo-stock": "Undo opening stock",
  "POST /api/v1/prescriptions": "Prescription",
  "POST /api/v1/offline-stock-cases/resolutions/:id/execute": "Offline sale stock",
  "POST /api/v1/purchasing/cash-payouts/:id/execute": "Supplier cash payout",
};
export const operationName = (operation: string) =>
  OPERATIONS[operation] ?? "Counter action";

const rs = (amount: string) => `Rs ${money(minor(amount))}`;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "Dilini Fernando" → "Dilini F.", as the mockup writes people on a card. */
export function shortName(name: string | null) {
  if (!name) return "—";
  const words = name.trim().split(/\s+/);
  return words.length > 1
    ? `${words[0]} ${words[words.length - 1]!.charAt(0)}.`
    : words[0]!;
}

function sameDay(a: Date, b: Date) {
  return dayMonthYear(a) === dayMonthYear(b);
}

/** "13:50" today, "Yesterday", else "29 Oct 2026". */
export function when(iso: string, now = new Date()) {
  const date = new Date(iso);
  if (sameDay(date, now)) return time(date);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, yesterday)) return "Yesterday";
  return dayMonthYear(date);
}

/** "29 Oct 2026, 10:40" for a step in the trail. */
const at = (iso: string | null) =>
  iso ? `${dayMonthYear(new Date(iso))}, ${time(new Date(iso))}` : null;

function describe(item: CounterWorkItem, refund?: RefundAtCounter) {
  const lines = plural(item.lineCount, "line");
  const amount = item.amount ? rs(item.amount) : null;
  switch (item.kind) {
    case "prepared_receipt":
    case "held_delivery":
    case "supplier_return":
      return [item.subject, lines, amount].filter(Boolean).join(" · ");
    case "transfer_receive":
      return `From ${item.subject ?? "another branch"} · ${lines}`;
    case "transfer_ship":
      return `To ${item.subject ?? "another branch"} · ${lines} · pick and dispatch`;
    case "refund":
      return [
        item.subject ? `Sale ${item.subject}` : null,
        amount &&
          (refund?.refundMethod
            ? `${amount} back to ${refund.refundMethod}`
            : amount),
      ]
        .filter(Boolean)
        .join(" · ");
    case "held_adjustment":
      return [item.subject, `batch ${item.reference}`, amount && `${amount} at cost`]
        .filter(Boolean)
        .join(" · ");
    case "stocktake":
      return [item.subject, lines].filter(Boolean).join(" · ");
    case "import_stock":
      return `${plural(item.lineCount, "batch")} of opening stock`.replace(
        "batchs",
        "batches",
      );
    case "stock_case":
      return [`Sale ${item.reference}`, item.subject, plural(item.lineCount, "batch").replace("batchs", "batches")]
        .filter(Boolean)
        .join(" · ");
    case "supplier_cash_payout":
      return [item.subject, amount].filter(Boolean).join(" · ");
  }
}

/** What a plan asks the counter to do, in words. */
const PLAN_KINDS: Record<StockCaseAtCounter["kind"], { title: string; help: string }> = {
  post_now: {
    title: "Post the sale",
    help: "Stock now covers this offline sale. Settling it takes its units off the batches below.",
  },
  count_and_correct: {
    title: "Count and correct",
    help: "Count every unit of each batch here, on the shelf and in the back, held or not. The batch is corrected to your count once, then the sale's units come off — nothing is taken off twice.",
  },
  link_existing_settlement: {
    title: "Link what already settled it",
    help: "A stocktake or write-off after the sale already took these units off. Settling links it once; no stock moves now.",
  },
};

function byLine(item: CounterWorkItem) {
  if (item.kind === "transfer_receive")
    return item.dispatched
      ? `Dispatched by ${shortName(item.dispatched.name)}`
      : null;
  if (item.kind === "import_stock")
    return `Staged by ${shortName(item.requested?.name ?? null)}`;
  if (!item.approved) return "No approval needed";
  return `${item.kind === "refund" ? "Authorized" : "Approved"} by ${shortName(item.approved.name)}`;
}

function statePill(item: CounterWorkItem) {
  if (item.kind === "held_adjustment" && item.heldAdjustmentStatus === "awaiting_approval")
    return { label: "Waiting for approval", tone: ui.warn! };
  if (item.kind === "held_adjustment" && item.heldAdjustmentStatus === "rejected")
    return { label: "Rejected", tone: ui.bad! };
  if (item.approval.state === "changed")
    return { label: "Changed since approval", tone: ui.warn! };
  if (item.approval.state === "revoked")
    return { label: "Approval withdrawn", tone: ui.bad! };
  return KINDS[item.kind].ready;
}

/** Held like a changed approval when the server says its evidence is stale (#172), too. */
const blocked = (item: CounterWorkItem) =>
  item.approval.state === "changed" ||
  item.approval.state === "revoked" ||
  item.task?.freshness.stale === true;

/** What the counter does next, in the server's words when it sent them (#172). */
export function nextAction(item: CounterWorkItem) {
  const label = item.task?.nextAction.label.replace(/\s*\(screen planned\)$/, "");
  return label || KINDS[item.kind].title;
}

function QueueCard({
  item,
  refund,
  selected,
  onSelect,
}: {
  item: CounterWorkItem;
  refund?: RefundAtCounter;
  selected: boolean;
  onSelect: () => void;
}) {
  const kind = KINDS[item.kind];
  const pill = statePill(item);
  const by = byLine(item);
  return (
    <button
      type="button"
      className={styles.card}
      aria-current={selected ? "true" : undefined}
      onClick={onSelect}
    >
      <span className={cx(ui.kind, styles.kind, kind.tone)}>
        <Icon name={kind.icon} />
      </span>
      <span className={styles.cardMain}>
        <span className={styles.cardTop}>
          <b>{kind.title}</b>
          <span className={cx(ui.mono, styles.ref)}>{item.reference}</span>
          <span className={styles.when}>{when(item.readyAt)}</span>
        </span>
        <span className={styles.desc}>
          {describe(item, refund)}
        </span>
        <span className={styles.cardFoot}>
          <span className={cx(ui.pill, pill.tone)}>{pill.label}</span>
          {by && <span className={styles.by}>{by}</span>}
        </span>
      </span>
    </button>
  );
}

/** An import that can still be undone, in the Imports filter (decision 5). */
function ImportCard({
  imp,
  selected,
  onSelect,
}: {
  imp: CounterUndoableImport;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button type="button" className={styles.card} aria-current={selected ? "true" : undefined} onClick={onSelect}>
      <span className={cx(ui.kind, styles.kind)}>
        <Icon name="rotate-ccw" />
      </span>
      <span className={styles.cardMain}>
        <span className={styles.cardTop}>
          <b>Undo an import</b>
          <span className={cx(ui.mono, styles.ref)}>{imp.filename}</span>
        </span>
        <span className={styles.desc}>
          {plural(imp.lines.length, "row")} · {plural(imp.productsCreated, "new product")} · {plural(imp.units, "unit")}
        </span>
        <span className={styles.cardFoot}>
          <span className={cx(ui.pill, ui.brand)}>Can be undone</span>
          <span className={styles.by}>{uploadedLine(imp)}</span>
        </span>
      </span>
    </button>
  );
}

/** The trail every kind shares: who asked, who approved which version, and you. */
export function WorkHeader({
  item,
  you,
  counterLabel,
}: {
  item: CounterWorkItem;
  you: string;
  counterLabel: string | null;
}) {
  const kind = KINDS[item.kind];
  const { approval } = item;
  const middle =
    item.kind === "transfer_receive"
      ? {
          label: "Dispatched",
          person: item.dispatched,
          detail: "from the other branch",
        }
      : {
          label:
            approval.state === "not_needed"
              ? "Approval"
              : `Approved${approval.approvedVersion ? ` · v${approval.approvedVersion}` : ""}`,
          person: item.approved,
          detail: "on the web",
        };
  const middleTone =
    approval.state === "revoked"
      ? styles.badStep
      : approval.state === "changed"
        ? styles.warnStep
        : styles.done;
  return (
    <>
      <ol className={styles.trail} aria-label="Who asked, who approved and who is doing it">
        <li className={cx(styles.step, styles.done)}>
          <span className={styles.dot}>
            <Icon name="check" />
          </span>
          <div>
            <div className={styles.stepLabel}>
              {item.kind === "import_stock" ? "Staged" : "Requested"}
            </div>
            <b>{item.requested?.name ?? "—"}</b>
            <small>{at(item.requested?.at ?? null) ?? " "}</small>
          </div>
        </li>
        <li className={cx(styles.step, middleTone)}>
          <span className={styles.dot}>
            <Icon
              name={
                approval.state === "revoked"
                  ? "x"
                  : approval.state === "changed"
                    ? "alert-triangle"
                    : "check"
              }
            />
          </span>
          <div>
            <div className={styles.stepLabel}>{middle.label}</div>
            <b>
              {middle.person?.name ??
                (approval.state === "not_needed" ? "Not needed" : "—")}
            </b>
            <small>
              {middle.person?.at
                ? `${middle.detail} · ${at(middle.person.at)}`
                : " "}
            </small>
          </div>
        </li>
        <li className={cx(styles.step, styles.now)}>
          <span className={styles.dot}>
            <Icon name={kind.icon} />
          </span>
          <div>
            <div className={styles.stepLabel}>{kind.doing}</div>
            <b>You · {you}</b>
            <small>
              {counterLabel ? `${counterLabel} · ` : ""}at the counter · now
            </small>
          </div>
        </li>
      </ol>
      <ApprovalNote item={item} />
    </>
  );
}

function ApprovalNote({ item }: { item: CounterWorkItem }) {
  const { approval } = item;
  if (approval.state === "matches")
    return (
      <p className={styles.trailNote} role="status">
        <Icon name="shield-check" />
        Matches the approved version — nothing has changed since approval.
      </p>
    );
  if (approval.state === "not_needed")
    return (
      <p className={cx(styles.trailNote, styles.waived)} role="status">
        <Icon name="info" />
        {item.kind === "import_stock"
          ? "Opening stock from an import needs no approval."
          : item.kind === "transfer_receive"
            ? "Sent without an approval step: branch transfers don't need one here."
            : "No approval was needed for this."}
      </p>
    );
  if (approval.state === "revoked")
    return (
      <p className={cx(styles.trailNote, styles.revoked)} role="alert">
        <Icon name="alert-triangle" />
        The approval was withdrawn on the web. It can&apos;t be done here until
        someone approves it again.
      </p>
    );
  return (
    <div className={cx(styles.trailNote, styles.changed)} role="alert">
      <Icon name="alert-triangle" />
      <div>
        Changed since approval
        {approval.approvedVersion !== null && approval.currentVersion !== null
          ? ` (approved v${approval.approvedVersion}, now v${approval.currentVersion})`
          : ""}
        . Ask for it to be approved again on the web before doing it here.
        {approval.changes.length > 0 && (
          <ul aria-label="What changed">
            {approval.changes.map((change) => (
              <li key={change}>{change}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Detail({
  item,
  refund,
  you,
  counterLabel,
  busy,
  canRefund,
  onRefund,
  stockCase,
  onResolve,
  error,
  online,
  staleError,
  onStaleError,
  onPosted,
  onOpenSupplierPayout,
  printer,
}: {
  item: CounterWorkItem;
  refund?: RefundAtCounter;
  stockCase?: StockCaseAtCounter;
  onResolve: (resolutionId: string, counts: Array<{ batchId: string; countedQty: number }>) => void;
  you: string;
  counterLabel: string | null;
  busy: boolean;
  /** Only when nothing is waiting to be confirmed: never do a second thing while one is unknown. */
  canRefund: boolean;
  onRefund: (id: string) => void;
  error: string | null;
  online: boolean;
  staleError: string | null;
  onStaleError: (message: string | null) => void;
  onPosted: () => void;
  onOpenSupplierPayout?: (cashPayoutId: string) => void;
  printer?: Printer | null;
}) {
  const kind = KINDS[item.kind];
  // `canRefund` is really "no unconfirmed action is waiting at this counter", whatever the action.
  const nothingUnconfirmed = canRefund;
  const ready = !blocked(item);
  const title = [item.reference, item.subject].filter(Boolean).join(" · ");
  const [counts, setCounts] = useState<Record<string, string>>({});
  const needsCounts = stockCase?.kind === "count_and_correct";
  const countList = (stockCase?.lines ?? []).map((line) => ({
    batchId: line.batchId,
    raw: counts[line.batchId] ?? "",
  }));
  const countsComplete =
    !needsCounts || countList.every((c) => /^\d{1,7}$/.test(c.raw.trim()));
  return (
    <section
      className={cx(ui.panel, styles.detail)}
      aria-label={`${kind.title} ${item.reference}`}
    >
      <div className={styles.dh}>
        <span className={cx(ui.kind, styles.kind, kind.tone)}>
          <Icon name={kind.icon} />
        </span>
        <div className={styles.dhMain}>
          <div className={ui.eyebrow}>{kind.title}</div>
          <h2>{title}</h2>
          <div className={styles.meta}>
            {item.kind === "refund" && item.subject && (
              <span>
                <Icon name="receipt" />
                Sale {item.subject}
              </span>
            )}
            {item.lineCount > 0 && (
              <span>
                <Icon name="package" />
                {plural(item.lineCount, item.kind === "import_stock" ? "batch" : "line").replace("batchs", "batches")}
              </span>
            )}
            {item.amount && (
              <span>
                <Icon name="dollar-sign" />
                {rs(item.amount)}
              </span>
            )}
          </div>
        </div>
        <div className={styles.dhRight}>
          <span className={cx(ui.pill, ready ? ui.brand : statePill(item).tone)}>
            <Icon name={ready ? "check" : "alert-triangle"} />
            {ready
              ? item.approval.state === "not_needed"
                ? "Waiting at the counter"
                : "Approved — waiting at the counter"
              : statePill(item).label}
          </span>
        </div>
      </div>

      <WorkHeader item={item} you={you} counterLabel={counterLabel} />

      {item.kind === "refund" ? (
        <RefundPane item={item} refund={refund} />
      ) : item.kind === "supplier_cash_payout" ? (
        <div className={styles.content}>
          <div className={cx(ui.note, styles.waiting)} role="note">
            <Icon name="banknote" />
            <div>
              Pay this approved supplier cash payout from the open shift drawer on Cash &amp; shift.
            </div>
          </div>
        </div>
      ) : item.kind === "stock_case" ? (
        <StockCasePane
          stockCase={stockCase}
          counts={counts}
          disabled={busy || !ready}
          onCount={(batchId, value) => setCounts((prev) => ({ ...prev, [batchId]: value }))}
        />
      ) : (
        <>
          <div className={styles.content}>
            <div className={cx(ui.note, styles.waiting)} role="note">
              <Icon name="clock" />
              <div>
                <b>Next: {nextAction(item)}</b>
                {POSTS_AT_COUNTER.has(item.kind)
                  ? `${kind.title} ${item.reference} is approved and waiting here. Check each line below, then post it.`
                  : `${kind.title} ${item.reference} is approved and waiting here. The screen for ${kind.doing.toLowerCase()} it at the counter comes next; until then nothing moves from this page.`}
              </div>
            </div>
          </div>
          {DOCUMENT_KINDS.has(item.kind) && (
            <CounterDocumentPane
              item={item}
              online={online}
              canPost={nothingUnconfirmed}
              onReported={onPosted}
              printer={printer}
            />
          )}
        </>
      )}

      {error && (
        <p role="alert" className={cx(ui.badText, styles.result)}>
          {error}
        </p>
      )}

      <div className={ui.dfoot}>
        <span className={styles.footText}>
          {item.kind === "refund" ? (
            <>
              <b>{item.amount ? rs(item.amount) : "—"}</b>
              {refund?.refundMethod
                ? `back to ${refund.refundMethod}`
                : "back the way the sale was paid"}
            </>
          ) : item.kind === "stock_case" ? (
            <>
              <b>{stockCase ? PLAN_KINDS[stockCase.kind].title : "Settle the sale"}</b>
              {needsCounts && !countsComplete ? "Enter a count for every batch" : "as approved on the web"}
            </>
          ) : item.kind === "supplier_cash_payout" ? (
            <>
              <b>{item.amount ? rs(item.amount) : "—"}</b> out of the drawer once you pay it out
            </>
          ) : POSTS_AT_COUNTER.has(item.kind) ? (
            <>
              <b>
                {item.kind === "transfer_ship"
                  ? "Dispatch below"
                  : item.kind === "transfer_receive"
                    ? "Count what arrived below"
                    : item.kind === "stocktake"
                      ? "Post the count below"
                      : item.kind === "supplier_return"
                        ? "Pack and hand it over below"
                      : item.kind === "import_stock"
                        ? "Post the opening stock below"
                        : "Post receiving below"}
              </b>
              Stock only moves when you{" "}
              {item.kind === "transfer_ship"
                ? "dispatch"
                : item.kind === "transfer_receive"
                  ? "receive"
                  : item.kind === "supplier_return"
                    ? "hand over"
                    : "post"}{" "}
              it.
            </>
          ) : (
            <>
              <b>Nothing to do here yet</b>
              Stock only moves when its screen posts it.
            </>
          )}
        </span>
        <span className={ui.grow} />
        {item.kind === "supplier_cash_payout" && onOpenSupplierPayout && (
          <button
            type="button"
            className={cx(ui.btn, ui.primary, ui.lg)}
            disabled={busy || !ready || !online}
            onClick={() => onOpenSupplierPayout(item.id)}
          >
            <Icon name="wallet" />
            Open on Cash &amp; shift
          </button>
        )}
        {item.kind === "refund" && (
          <button
            type="button"
            className={cx(ui.btn, ui.primary, ui.lg)}
            disabled={busy || !ready || !refund || !canRefund || !online}
            onClick={() => onRefund(item.id)}
          >
            <Icon name="rotate-ccw" />
            Refund now
            <KeyHint keys="F12" onPrimary spaced />
          </button>
        )}
        {item.kind === "stock_case" && (
          <button
            type="button"
            className={cx(ui.btn, ui.primary, ui.lg)}
            disabled={busy || !ready || !stockCase || !canRefund || !countsComplete || !online}
            onClick={() =>
              onResolve(
                item.id,
                needsCounts ? countList.map((c) => ({ batchId: c.batchId, countedQty: Number(c.raw.trim()) })) : [],
              )
            }
          >
            <Icon name="check" />
            Settle stock
          </button>
        )}
      </div>
    </section>
  );
}

function HeldAdjustmentDetail({
  item,
  you,
  counterLabel,
  busy,
  canRefund,
  online,
  staleError,
  onStaleError,
  onPosted,
  error,
}: {
  item: CounterWorkItem;
  you: string;
  counterLabel: string | null;
  busy: boolean;
  canRefund: boolean;
  online: boolean;
  staleError: string | null;
  onStaleError: (message: string | null) => void;
  onPosted: () => void;
  error: string | null;
}) {
  const kind = KINDS.held_adjustment;
  const ready = !blocked(item);
  const title = `${item.reference} · Over-limit write-off`;
  const heldState = useHeldWriteOffState(item, staleError, onStaleError);
  const readOnly = isReadOnlyHeldWriteOff(heldState.status);
  const canPost =
    heldState.detail !== null &&
    canPostHeldWriteOff(heldState.status, item, online) &&
    !blocked(item) &&
    canRefund;

  async function postHeld() {
    if (!canPost || readOnly) return;
    if (heldState.phase === "ready") {
      heldState.setPhase("confirm");
      return;
    }
    if (heldState.phase !== "confirm") return;
    heldState.setPhase("processing");
    heldState.setError(null);
    const result = await postHeldWriteOffItem(item, heldState.detail, onStaleError);
    if (!result.ok) {
      heldState.setPhase("ready");
      heldState.setError(result.message);
      return;
    }
    heldState.setPhase("success");
    onPosted();
    heldState.load();
  }

  useKeyBinding("Ctrl+Enter", () => void postHeld(), {
    enabled:
      canPost &&
      !readOnly &&
      heldState.phase !== "processing" &&
      heldState.phase !== "success" &&
      !busy,
  });

  const pill = statePill(item);
  return (
    <section className={cx(ui.panel, styles.detail)} aria-label={`Write-off ${item.reference}`}>
      <div className={styles.dh}>
        <span className={cx(ui.kind, styles.kind, kind.tone)}>
          <Icon name={kind.icon} />
        </span>
        <div className={styles.dhMain}>
          <div className={ui.eyebrow}>Stock · Held write-off</div>
          <h2>{title}</h2>
        </div>
        <div className={styles.dhRight}>
          <span className={cx(ui.pill, pill.tone)}>
            <Icon name="alert-triangle" />
            {pill.label}
          </span>
        </div>
      </div>
      <WorkHeader item={item} you={you} counterLabel={counterLabel} />
      <HeldWriteOffBody item={item} state={heldState} staleError={staleError} online={online} />
      {error && (
        <p role="alert" className={cx(ui.badText, styles.result)}>
          {error}
        </p>
      )}
      <div className={ui.dfoot}>
        <span className={styles.footText}>
          <b>
            {readOnly
              ? "Read only — approve or reject on the web"
              : ready
                ? "Approved — post at the counter"
                : "Blocked until approval matches"}
          </b>
        </span>
        <span className={ui.grow} />
        <button
          type="button"
          className={cx(ui.btn, ui.primary, ui.lg)}
          disabled={
            busy ||
            !canPost ||
            readOnly ||
            heldState.phase === "processing" ||
            heldState.phase === "success"
          }
          onClick={() => void postHeld()}
        >
          <Icon name="trash" />
          {heldState.phase === "processing" ? "Posting…" : "Post write-off"}
          {canPost && !readOnly && <KeyHint keys="Ctrl+Enter" onPrimary spaced />}
        </button>
      </div>
    </section>
  );
}

function RefundPane({
  item,
  refund,
}: {
  item: CounterWorkItem;
  refund?: RefundAtCounter;
}) {
  return (
    <div className={styles.content}>
      <div className={cx(ui.kvs, styles.facts)}>
        <div className={ui.kv}>
          Sale<b>{item.subject ?? "—"}</b>
        </div>
        <div className={ui.kv}>
          Amount<b>{item.amount ? rs(item.amount) : "—"}</b>
        </div>
        <div className={ui.kv}>
          Back to<b>{refund?.refundMethod ?? "How the sale was paid"}</b>
        </div>
        <div className={ui.kv}>
          Reason<b>{refund?.reason ?? "—"}</b>
        </div>
      </div>
      <div className={cx(ui.note, styles.waiting)} role="note">
        <Icon name="info" />
        <div>
          Check the returned goods against the sale before refunding. Cash
          comes out of this drawer.
        </div>
      </div>
    </div>
  );
}

/** The approved plan: the batches it covers, and a count box for each when it is a count. */
function StockCasePane({
  stockCase,
  counts,
  disabled,
  onCount,
}: {
  stockCase?: StockCaseAtCounter;
  counts: Record<string, string>;
  disabled: boolean;
  onCount: (batchId: string, value: string) => void;
}) {
  if (!stockCase)
    return (
      <div className={styles.content}>
        <div className={cx(ui.note, styles.waiting)} role="note">
          <Icon name="clock" />
          <div>Loading the approved plan…</div>
        </div>
      </div>
    );
  const plan = PLAN_KINDS[stockCase.kind];
  const counting = stockCase.kind === "count_and_correct";
  return (
    <div className={styles.content}>
      <div className={cx(ui.kvs, styles.facts)}>
        <div className={ui.kv}>
          Sale<b>{stockCase.invoiceNo}</b>
        </div>
        <div className={ui.kv}>
          Plan<b>{plan.title}</b>
        </div>
        {stockCase.note && (
          <div className={ui.kv}>
            Note<b>{stockCase.note}</b>
          </div>
        )}
      </div>
      <div className={cx(ui.note, styles.waiting)} role="note">
        <Icon name="info" />
        <div>{plan.help}</div>
      </div>
      <div aria-label="Batches in this plan">
        {stockCase.lines.map((line) => (
          <div key={line.batchId} className={ui.f}>
            <label className={ui.label}>
              <span>
                {line.productName} · batch {line.batchNo}
                {line.expiryDate ? ` · exp ${line.expiryDate}` : ""} · {line.soldQuantity} sold offline
              </span>
              {counting && (
                <input
                  className={ui.in}
                  inputMode="numeric"
                  aria-label={`Units of ${line.productName} batch ${line.batchNo} counted`}
                  value={counts[line.batchId] ?? ""}
                  disabled={disabled}
                  onChange={(e) => onCount(line.batchId, e.target.value)}
                />
              )}
            </label>
          </div>
        ))}
      </div>
    </div>
  );
}

function PendingCard({
  pending,
  only,
  onConfirm,
  error,
}: {
  pending: Pending[];
  only: boolean;
  onConfirm: (commandId: string) => void;
  error: string | null;
}) {
  return (
    <div className={cx(styles.card, styles.unconfirmed)} role="alert">
      <h3>
        <Icon name="alert-triangle" />
        Sent but not confirmed
      </h3>
      <p>
        An action was sent but not confirmed. Confirm it before doing it again.
      </p>
      {pending.map((p) => (
        <div key={p.commandId} className={styles.pendingRow}>
          <span>
            {operationName(p.operation)}
            <small>
              Sent at {time(new Date(p.createdAt))}
              {p.staffName ? ` by ${p.staffName}` : ""}
            </small>
          </span>
          <button
            type="button"
            className={cx(ui.btn, ui.outline, ui.sm)}
            onClick={() => onConfirm(p.commandId)}
          >
            Confirm action from {time(new Date(p.createdAt))}
            {only && <KeyHint keys="Ctrl+Enter" spaced />}
          </button>
        </div>
      ))}
      {error && <p className={ui.badText}>{error}</p>}
    </div>
  );
}

/**
 * Counter work: what was approved on the web and waits for this branch's counter, in tabs, with
 * one item open beside the list. Every kind shares the same header (who asked, who approved which
 * version, you, and whether it still matches). Refunds execute here; the other kinds show their
 * header and wait for their own screens (P6). Actions sent from here without an answer stay at
 * the top until confirmed.
 */
export function CounterWork({
  onActivity,
  onCount,
  reloadKey = 0,
  poll = false,
  online = true,
  you = "",
  counterLabel = null,
  onOpenSupplierPayout,
  printer,
}: {
  onActivity?: () => void;
  /** How many items are waiting, for the rail's badge. */
  onCount?: (count: number) => void;
  reloadKey?: number;
  /** Check again every so often, so work approved on the web turns up without a new sign-in. */
  poll?: boolean;
  online?: boolean;
  /** The signed-in person, who executes whatever is opened here. */
  you?: string;
  counterLabel?: string | null;
  /** Deep-link an approved supplier payout to Cash & shift → Pay out. */
  onOpenSupplierPayout?: (cashPayoutId: string) => void;
  /** This counter's receipt printer, for the supplier return note. */
  printer?: Printer | null;
} = {}) {
  const [items, setItems] = useState<CounterWorkItem[] | null>(null);
  const [refunds, setRefunds] = useState<RefundAtCounter[]>([]);
  const [stockCases, setStockCases] = useState<StockCaseAtCounter[]>([]);
  const [resolved, setResolved] = useState<StockCaseResolved | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [tab, setTab] = useState<WorkTab>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [done, setDone] = useState<RefundExecuted | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [staleError, setStaleError] = useState<string | null>(null);
  /** When the list on screen was last checked: the server's `asOf` when it sent one (#172). */
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [checkFailed, setCheckFailed] = useState(false);
  const [imports, setImports] = useState<CounterUndoableImport[]>([]);
  const [undone, setUndone] = useState<string | null>(null);
  const [counts_, setCounts] = useState<CounterCount[]>([]);

  const load = useCallback(
    (quiet = false) => {
      // A failed check keeps the list it had: a network blip shouldn't empty the page or the badge.
      // That list is then last-known only, so the page goes read-only until a check succeeds.
      void invoke(() => window.pos.counterWork()).then((result) => {
        setItems((list) => (result.ok ? result.value : (list ?? [])));
        setCheckFailed(!result.ok);
        if (result.ok)
          setCheckedAt(
            result.value.find((i) => i.task)?.task?.freshness.asOf ??
              new Date().toISOString(),
          );
      });
      void invoke(() => window.pos.refundsReady()).then((result) => {
        if (result.ok) setRefunds(result.value);
      });
      void invoke(() => window.pos.stockCasesReady()).then((result) => {
        if (result.ok) setStockCases(result.value);
      });
      void invoke(() => window.pos.undoableImports()).then((result) => {
        if (result.ok) setImports(result.value);
      });
      void invoke(() => window.pos.counterCounts()).then((result) => {
        if (result.ok) setCounts(result.value);
      });
      void window.pos
        .pendingCommands()
        .then((list) => {
          setPending(list);
          if (!quiet) onActivity?.();
        })
        .catch(() => undefined);
    },
    [onActivity],
  );
  // Reloaded when a signed command is sent elsewhere (a prescription), so one left unconfirmed
  // shows here with its confirm button.
  useEffect(() => load(), [load, reloadKey]);
  useEffect(() => {
    if (!poll) return;
    const timer = window.setInterval(() => load(true), POLL_MS);
    return () => window.clearInterval(timer);
  }, [poll, load]);
  useEffect(() => {
    onCount?.((items?.length ?? 0) + pending.length);
  }, [items, pending, onCount]);

  const counts = useMemo(() => {
    const all = items ?? [];
    const by = (t: WorkTab) =>
      t === "imports"
        ? imports.length
        : t === "counts"
          ? counts_.length
        : t === "all"
          ? all.length
          : all.filter((i) => KINDS[i.kind].tab === t).length;
    return Object.fromEntries(TABS.map(({ tab: t }) => [t, by(t)])) as Record<
      WorkTab,
      number
    >;
  }, [items, imports, counts_]);
  const shown = useMemo(
    () =>
      tab === "imports" || tab === "counts"
        ? []
        : (items ?? []).filter((i) => tab === "all" || KINDS[i.kind].tab === tab),
    [items, tab],
  );
  // The open item stays open while it is listed; otherwise the first one in the tab.
  const selected =
    shown.find((i) => i.id === selectedId) ?? shown[0] ?? null;
  const openImport =
    tab === "imports" ? (imports.find((i) => i.importId === selectedId) ?? imports[0] ?? null) : null;
  const openCount =
    tab === "counts" ? (counts_.find((c) => c.id === selectedId) ?? counts_[0] ?? null) : null;
  const tabs = TABS.filter(
    (t) =>
      (t.tab !== "imports" || imports.length > 0 || tab === "imports") &&
      (t.tab !== "counts" || counts_.length > 0 || tab === "counts"),
  );

  useEffect(() => {
    if (!staleError || !selected) return;
    if (selected.approval.state === "matches" || selected.approval.state === "not_needed")
      setStaleError(null);
  }, [items, selected, staleError]);

  const refundFor = (item: CounterWorkItem) =>
    item.kind === "refund"
      ? refunds.find((r) => r.refundRequestId === item.id)
      : undefined;

  async function execute(id: string) {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const result = await invoke(() =>
        window.pos.executeRefund({ refundRequestId: id }),
      );
      if (result.ok) setDone(result.value);
      else setError(result.error.message);
    } finally {
      setBusy(false);
      load();
    }
  }

  async function resolve(resolutionId: string, counts: Array<{ batchId: string; countedQty: number }>) {
    setBusy(true);
    setError(null);
    setDone(null);
    setResolved(null);
    try {
      const result = await invoke(() => window.pos.resolveStockCase({ resolutionId, counts }));
      if (result.ok) setResolved(result.value);
      else setError(result.error.message);
    } finally {
      setBusy(false);
      load();
    }
  }

  async function confirm(commandId: string) {
    setConfirmError(null);
    const result = await invoke(() => window.pos.retryCommand({ commandId }));
    if (!result.ok) setConfirmError(result.error.message);
    load();
  }

  function select(id: string) {
    setSelectedId(id);
    setError(null);
    setStaleError(null);
  }

  // Counter work is online only (#172): offline, or when the last check failed, the list on
  // screen is last-known and nothing on it can be done until a fresh one arrives.
  const live = online && !checkFailed;

  // Ctrl+Enter confirms an unconfirmed action first, so nothing is done twice. Otherwise F12 or
  // Ctrl+Enter refunds the open refund.
  const onlyPending = pending.length === 1 ? pending[0] : null;
  const openRefund =
    live &&
    !pending.length &&
    !busy &&
    selected?.kind === "refund" &&
    !blocked(selected) &&
    refundFor(selected)
      ? selected
      : null;
  useKeyBinding("Ctrl+Enter", () => void confirm(onlyPending!.commandId), {
    enabled: Boolean(onlyPending),
  });
  useKeyBinding(["F12", "Ctrl+Enter"], () => void execute(openRefund!.id), {
    enabled: Boolean(openRefund),
  });
  // Up and down move through the list.
  const listIds =
    tab === "imports" ? imports.map((i) => i.importId) : tab === "counts" ? counts_.map((c) => c.id) : shown.map((i) => i.id);
  const openId =
    tab === "imports" ? (openImport?.importId ?? null) : tab === "counts" ? (openCount?.id ?? null) : (selected?.id ?? null);
  const move = (step: number) => {
    if (!listIds.length) return false;
    const index = openId ? listIds.indexOf(openId) : -1;
    const next = listIds[Math.min(listIds.length - 1, Math.max(0, index + step))];
    if (next) select(next);
  };
  useKeyBinding("ArrowDown", () => move(1), { enabled: listIds.length > 1 });
  useKeyBinding("ArrowUp", () => move(-1), { enabled: listIds.length > 1 });

  if (items === null) return null;
  return (
    <div className={styles.page}>
      <div className={cx(ui.pageH, styles.head)}>
        <div>
          <h1>Counter work</h1>
          <p>
            Approved on the web and waiting for this branch. Stock and cash
            only move when you finish it here.
          </p>
          {live && checkedAt && (
            <p className={styles.checked}>
              Checked {when(checkedAt)}
            </p>
          )}
        </div>
        <div className={cx(ui.seg, styles.tabs)} role="group" aria-label="Kind of work">
          {tabs.map(({ tab: t, label }) => (
            <button
              key={t}
              type="button"
              aria-pressed={tab === t}
              onClick={() => {
                // "Undone …" (and a count sent for review) belongs to its filter: it doesn't follow you.
                if (t !== tab) setUndone(null);
                setTab(t);
              }}
            >
              {label} <i>{counts[t]}</i>
            </button>
          ))}
        </div>
      </div>
      {!live && (
        <div className={cx(ui.note, styles.lastKnown)} role="alert">
          <Icon name="wifi-off" />
          <div>
            <b>
              {online ? "Couldn't check for new work" : "Offline"}
              {checkedAt ? ` · showing the list from ${when(checkedAt)}` : ""}
            </b>
            Nothing here can be done until the counter checks again online.
            Approvals may have changed on the web since then.
          </div>
        </div>
      )}
      <div className={styles.body}>
        <div className={styles.queue} aria-label="Waiting at the counter">
          {pending.length > 0 && (
            <PendingCard
              pending={pending}
              only={Boolean(onlyPending)}
              onConfirm={(id) => void confirm(id)}
              error={confirmError}
            />
          )}
          {done && (
            <p role="status" className={styles.doneHere}>
              <Icon name="check-circle" />
              <span>
                {done.alreadyApplied ? "Already refunded" : "Refunded"}{" "}
                {done.requestNumber}:{" "}
                {done.refundedTo
                  .map((r) => `Rs ${money(r.amountMinor)} ${r.method}`)
                  .join(", ") || `Rs ${money(done.amountMinor)}`}
                . Requested by {done.requestedBy ?? "—"}, approved by{" "}
                {done.approvedBy ?? "not needed"}, executed by you.
              </span>
            </p>
          )}
          {resolved && (
            <p role="status" className={styles.doneHere}>
              <Icon name="check-circle" />
              <span>
                {resolved.alreadyApplied ? "Already settled" : "Settled"} the stock of offline sale{" "}
                {resolved.invoiceNo}:{" "}
                {resolved.batches
                  .map((b) =>
                    b.method === "linked"
                      ? "linked"
                      : `${b.correctionQty ? `corrected ${b.correctionQty > 0 ? "+" : ""}${b.correctionQty}, ` : ""}${b.postedQty} posted`,
                  )
                  .join("; ")}
                {resolved.batches.some((b) => b.stillBlocked)
                  ? ". Another offline sale still holds a batch, so it stays paused."
                  : "."}{" "}
                Requested by {resolved.requestedBy ?? "—"}, approved by {resolved.approvedBy ?? "—"}, done by you.
              </span>
            </p>
          )}
          {undone && (
            <p role="status" className={styles.doneHere}>
              <Icon name="check-circle" />
              <span>{undone}</span>
            </p>
          )}
          {tab === "imports" &&
            imports.map((imp) => (
              <ImportCard
                key={imp.importId}
                imp={imp}
                selected={imp === openImport}
                onSelect={() => select(imp.importId)}
              />
            ))}
          {tab === "counts" &&
            counts_.map((c) => (
              <CountCard key={c.id} count={c} selected={c === openCount} onSelect={() => select(c.id)} />
            ))}
          {shown.map((item) => (
            <QueueCard
              key={item.id}
              item={item}
              refund={refundFor(item)}
              selected={item === selected}
              onSelect={() => select(item.id)}
            />
          ))}
          {!shown.length && !(tab === "imports" && imports.length) && !(tab === "counts" && counts_.length) && (
            <div className={styles.queueEmpty}>
              <Icon name="inbox" />
              {tab === "all"
                ? "Nothing is waiting at this counter."
                : tab === "imports"
                  ? "No import here can still be undone."
                : tab === "counts"
                  ? "No stock count is waiting to be opened or counted."
                : `No ${TABS.find((t) => t.tab === tab)!.label.toLowerCase()} work is waiting.`}
            </div>
          )}
        </div>
        {tab === "counts" ? (
          openCount ? (
            <StocktakeCountDetail
              key={openCount.id}
              countId={openCount.id}
              online={live}
              canAct={!pending.length}
              onDone={(message) => {
                setUndone(message);
                load();
              }}
              onRefused={() => load()}
            />
          ) : (
            <section className={ui.panel} aria-label="Nothing open">
              <div className={styles.noSelection}>
                <Icon name="clipboard-list" />
                A stock count planned on the web shows here to be opened, counted and sent for review.
              </div>
            </section>
          )
        ) : tab === "imports" ? (
          openImport ? (
            <ImportUndoDetail
              key={openImport.importId}
              imp={openImport}
              online={live}
              canUndo={!pending.length}
              onUndone={(message) => {
                setUndone(message);
                load();
              }}
              onRefused={() => load()}
            />
          ) : (
            <section className={ui.panel} aria-label="Nothing open">
              <div className={styles.noSelection}>
                <Icon name="inbox" />
                An import uploaded with its stock shows here while it can still be undone.
              </div>
            </section>
          )
        ) : selected?.kind === "held_adjustment" ? (
          <HeldAdjustmentDetail
            key={selected.id}
            item={selected}
            you={you}
            counterLabel={counterLabel}
            busy={busy}
            canRefund={!pending.length}
            online={live}
            staleError={staleError}
            onStaleError={setStaleError}
            onPosted={() => {
              setError(null);
              setStaleError(null);
              load();
            }}
            error={error}
          />
        ) : selected ? (
          <Detail
            key={selected.id}
            item={selected}
            refund={refundFor(selected)}
            you={you}
            counterLabel={counterLabel}
            busy={busy}
            canRefund={!pending.length}
            onRefund={(id) => void execute(id)}
            stockCase={stockCases.find((p) => p.resolutionId === selected.id)}
            onResolve={(id, counts) => void resolve(id, counts)}
            error={error}
            online={live}
            staleError={staleError}
            onStaleError={setStaleError}
            onPosted={() => {
              setError(null);
              load();
            }}
            onOpenSupplierPayout={onOpenSupplierPayout}
            printer={printer}
          />
        ) : (
          <section className={ui.panel} aria-label="Nothing open">
            <div className={styles.noSelection}>
              <Icon name="inbox" />
              When something is approved on the web for this branch, it
              opens here.
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
