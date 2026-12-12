import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from "react";
import type {
  CatalogProduct,
  CheckoutDraftView,
  CompletedSale,
  CounterLoyalty,
  CustomerView,
  HeldCart,
  JournalSync,
  LocalShift,
  PrescriptionView,
  Printer,
  QuickKey,
  Tender,
} from "../../shared/ipc-contract";
import { saleTotalMinor } from "../../shared/sale-total";
import {
  DiscountSheet,
  type DiscountApprover,
  type LineDiscount,
} from "./Discount";
import { PrescriptionSheet, type RxLine } from "./Dispensing";
import { EnrolSheet, MemberLine, PointsSheet } from "./Loyalty";
import l from "./Loyalty.module.css";
import {
  memberDiscountLabel,
  memberDiscountMinor,
  pointsOffer,
  pointsPaymentText,
  type PointsPayment,
} from "./loyalty-model";
import { time } from "./format";
import { Icon } from "./Icon";
import { invoke, moneyInput } from "./invoke";
import { KeyHint } from "./KeyHint";
import { inField, KeyScope, SCAN_GAP_MS, useKeyBinding } from "./keymap";
import s from "./Sell.module.css";
import { SyncBlock } from "./Shell";
import type { ReconnectNotice } from "./reconnect-model";
import {
  discountFromInput,
  discountPercent,
  FIND_FILTERS,
  findProducts,
  highlight,
  isDiscountRefusal,
  overDiscountLimit,
  percentText,
  isSlmcRefusal,
  minor,
  money,
  moveSelection,
  plainMoney,
  quickTenders,
  scannedProduct,
  slmcRefusal,
  stockText,
  type FindFilter,
  type SlmcRefusal,
} from "./sell-model";
import { Avatar } from "./Shell";
import {
  durationText,
  longOpenShiftHours,
  readRecentSold,
  recentProducts,
  rememberSold,
  writeRecentSold,
} from "./sell-empty-model";
import ui from "./ui.module.css";
import { cx } from "./useAction";

type Line = {
  product: CatalogProduct;
  qty: number;
  discount: LineDiscount | null;
};

/** A line's discount in cents at its current quantity: a percent follows the quantity, an amount
 *  stays put but never exceeds the line. */
function discountMinorOf(line: Line): number {
  if (!line.discount) return 0;
  const gross = minor(line.product.unitPrice) * line.qty;
  return (
    discountFromInput(line.discount.mode, line.discount.value, gross) ?? gross
  );
}
type Method = "cash" | "card" | "split" | "credit";

/** This computer's storage, or null where there is none (it can throw when it's blocked). */
function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const productName = (p: CatalogProduct) =>
  p.strength && !p.name.includes(p.strength)
    ? `${p.name} ${p.strength}`
    : p.name;

/**
 * Sales sent but not confirmed: they can only be confirmed with the server, never sent again.
 * Anyone signed in here can confirm one. Its seller's confirmation resends it under their own key;
 * anyone else's only looks it up, so it stays the seller's sale and needs no co-sign PIN.
 */
function PendingCheckouts({
  reloadKey,
  onResolved,
  onCount,
}: {
  reloadKey: number;
  onResolved: (sale: CompletedSale) => void;
  onCount: (count: number) => void;
}) {
  const [drafts, setDrafts] = useState<CheckoutDraftView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pins, setPins] = useState<Record<string, string>>({});
  const [managerPins, setManagerPins] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    void window.pos
      .pendingCheckouts()
      .then((list) => {
        setDrafts(list);
        onCount(list.length);
      })
      .catch(() => undefined);
  }, [onCount]);
  useEffect(load, [load, reloadKey]);
  if (!drafts.length) return null;
  async function confirm(draft: CheckoutDraftView) {
    setError(null);
    setBusy(true);
    // Only the seller's own confirmation resends, so only it carries co-sign PINs.
    const pin = draft.ownSale ? pins[draft.draftId] : undefined;
    const managerPin = draft.ownSale ? managerPins[draft.draftId] : undefined;
    const result = await invoke(() =>
      window.pos.retryCheckout({
        draftId: draft.draftId,
        ...(draft.coSignerId && pin
          ? { coSign: { approverUserId: draft.coSignerId, pin } }
          : {}),
        ...(draft.discountCoSignerId && managerPin
          ? {
              discountCoSign: {
                approverUserId: draft.discountCoSignerId,
                pin: managerPin,
              },
            }
          : {}),
      }),
    );
    setBusy(false);
    setPins((current) => ({ ...current, [draft.draftId]: "" }));
    setManagerPins((current) => ({ ...current, [draft.draftId]: "" }));
    if (result.ok) onResolved(result.value);
    else setError(result.error.message);
    load();
  }
  return (
    <div className={cx(ui.note, ui.noteBad, s.ticketNote)} role="alert">
      <Icon name="alert-triangle" />
      <div>
        <b>
          {drafts.length === 1 ? "A sale was" : `${drafts.length} sales were`}{" "}
          sent but not confirmed.
        </b>{" "}
        Confirm before taking payment again — confirming never charges twice.
        <ul>
          {drafts.map((d) => (
            <li key={d.draftId}>
              <span>
                {d.lineCount} item{d.lineCount === 1 ? "" : "s"}, about{" "}
                {d.estimatedTotal}, {time(new Date(d.createdAt))}
                {d.ownSale
                  ? " · rung up by you"
                  : ` · started by ${d.staffName ?? "someone who has signed out"}. Confirming looks it up; it stays their sale`}
              </span>
              {d.ownSale && d.coSignerId && (
                <input
                  type="password"
                  autoComplete="off"
                  className={ui.in}
                  aria-label="Co-signing pharmacist's PIN"
                  placeholder="Pharmacist PIN, if asked"
                  value={pins[d.draftId] ?? ""}
                  onChange={(e) =>
                    setPins((current) => ({
                      ...current,
                      [d.draftId]: e.target.value,
                    }))
                  }
                />
              )}
              {d.ownSale && d.discountCoSignerId && (
                <input
                  type="password"
                  autoComplete="off"
                  className={ui.in}
                  aria-label="Approving manager's PIN"
                  placeholder="Manager PIN, if asked"
                  value={managerPins[d.draftId] ?? ""}
                  onChange={(e) =>
                    setManagerPins((current) => ({
                      ...current,
                      [d.draftId]: e.target.value,
                    }))
                  }
                />
              )}
              <button
                type="button"
                className={cx(ui.btn, ui.outline, ui.sm)}
                onClick={() => void confirm(d)}
                disabled={busy}
              >
                Confirm with server
              </button>
            </li>
          ))}
        </ul>
        {error && <p className={ui.badText}>{error}</p>}
      </div>
    </div>
  );
}

/** The customer on the sale: shown, changed or searched for in place. */
function CustomerStrip({
  customer,
  onChange,
  searching,
  onSearching,
  inputRef,
  onOpen,
  loyalty = null,
  loyaltyError = null,
  canEnrol = false,
  onEnrol,
}: {
  customer: CustomerView | null;
  onChange: (customer: CustomerView | null) => void;
  searching: boolean;
  onSearching: (searching: boolean) => void;
  inputRef: RefObject<HTMLInputElement>;
  onOpen: () => void;
  /** C1 #397: the customer's rewards membership, read when they're put on the sale. */
  loyalty?: CounterLoyalty | null;
  loyaltyError?: string | null;
  canEnrol?: boolean;
  onEnrol?: () => void;
}) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<CustomerView[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Closed from outside too (Esc on Sell): start the next search empty.
  useEffect(() => {
    if (searching) return;
    setFound([]);
    setQuery("");
    setError(null);
  }, [searching]);

  async function search(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!query.trim()) return;
    const result = await invoke(() => window.pos.searchCustomers({ q: query }));
    if (result.ok) setFound(result.value);
    else setError(result.error.message);
  }

  function close() {
    onSearching(false);
    setFound([]);
    setQuery("");
    setError(null);
  }

  if (searching)
    return (
      <form className={s.cust} onSubmit={search} role="search">
        <span className={s.walkIn}>
          <Icon name="search" />
        </span>
        <div className={s.custSearch}>
          <input
            ref={inputRef}
            className={ui.in}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Customer name or phone, then Enter"
            aria-label="Find a customer"
          />
          <button type="submit" className={cx(ui.btn, ui.outline)}>
            Find
          </button>
          <button
            type="button"
            className={cx(ui.btn, ui.ghost, s.iconBtn)}
            onClick={close}
            aria-label="Cancel"
          >
            <Icon name="x" />
          </button>
        </div>
        {(found.length > 0 || error) && (
          <ul className={s.custFound}>
            {found.map((c) => (
              <li key={c.customerId}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(c);
                    close();
                  }}
                >
                  {c.fullName}
                  <span>{c.phone ?? ""}</span>
                </button>
              </li>
            ))}
            {error && <li className={ui.badText}>{error}</li>}
          </ul>
        )}
      </form>
    );

  return (
    <div className={s.cust}>
      {customer ? (
        <Avatar id={customer.customerId} name={customer.fullName} />
      ) : (
        <span className={s.walkIn}>
          <Icon name="user" />
        </span>
      )}
      <div>
        <b>{customer ? customer.fullName : "Walk-in customer"}</b>
        <small>
          {customer
            ? (customer.phone ?? "No phone on file")
            : "Add a customer to find their prescriptions"}
        </small>
        {customer && onEnrol && (
          <MemberLine
            loyalty={loyalty}
            error={loyaltyError}
            canEnrol={canEnrol}
            onEnrol={onEnrol}
          />
        )}
      </div>
      <span className={ui.grow} />
      {customer && (
        <button
          type="button"
          className={cx(ui.btn, ui.ghost, ui.sm)}
          onClick={() => onChange(null)}
        >
          Remove
        </button>
      )}
      <button
        type="button"
        className={cx(ui.btn, ui.outline, ui.sm)}
        onClick={onOpen}
      >
        {customer ? "Change customer" : "Add customer"}
        <KeyHint keys="F7" small />
      </button>
    </div>
  );
}

/**
 * Sell (screen=sell): find, the ticket and pay. Online checkout at this counter: prices and totals
 * are the server's; this only collects choices. Prescriptions are taken in the sheet over it.
 *
 * Keys (keymap.ts; the page's `<KeyScope>` is in App): F3 signs the customer up for rewards, F4 pays
 * with points, F6 search, F7 customer, F8 hold, F10 the prescription sheet, F12 or Ctrl+Enter complete, Esc closes what's open, ↑/↓ move through the
 * results, + / − / Del change the selected line, and number keys type into cash received. Focus
 * stays in the search field, so a barcode scan always lands there.
 */
export function Sell({
  onActivity,
  onCommandSent,
  online = true,
  syncPause = null,
  syncNotice = null,
  syncExtra = null,
  shift = null,
  onCloseShift,
  onStartReturn,
  onSaleOpenChange,
}: {
  onActivity?: () => void;
  onCommandSent?: () => void;
  /** Whether the server answers. Discounts need it: offline, F9 is off and says why. */
  online?: boolean;
  /**
   * Set while synchronisation pauses new sales (P5 #51). The block covers the page and holds its
   * unconfirmed sales: the drain waits for them, so they must stay confirmable under it.
   */
  syncPause?: JournalSync | null;
  /** What the block says about this counter's offline sales (P4 #50, `d-drain` / `d-review`). */
  syncNotice?: ReconnectNotice | null;
  /** Shown in the block above the unconfirmed sales: the last offline sale and its reprint. */
  syncExtra?: ReactNode;
  /** The shift open on this till, for the long-open strip on an empty sale. */
  shift?: LocalShift | null;
  /** Opens Cash & shift, where the shift is closed. */
  onCloseShift?: () => void;
  /** Opens Returns, from the empty sale. */
  onStartReturn?: () => void;
  /** N1 #391 (D2): a sale is open, so the critical banner waits until it is finished. */
  onSaleOpenChange?: (open: boolean) => void;
} = {}) {
  const [catalog, setCatalog] = useState<CatalogProduct[] | null>(null);
  const [vatRatePercent, setVatRatePercent] = useState(0);
  const [maxDiscountPercent, setMaxDiscountPercent] = useState(10);
  const [pendingKey, setPendingKey] = useState(0);
  // The cart whose sale may already have gone through: it can't be sent again, only confirmed
  // above or cleared to start a different sale.
  const [awaiting, setAwaiting] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FindFilter>("all");
  const [resultIndex, setResultIndex] = useState(0);
  const [lines, setLines] = useState<Line[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [method, setMethod] = useState<Method>("cash");
  const [cash, setCash] = useState("");
  const [card, setCard] = useState("");
  const [cardReference, setCardReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sale, setSale] = useState<CompletedSale | null>(null);
  const [lastSale, setLastSale] = useState<CompletedSale | null>(null);
  const [holds, setHolds] = useState<HeldCart[]>([]);
  const [menu, setMenu] = useState<"held" | "more" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [customer, setCustomer] = useState<CustomerView | null>(null);
  const [customerSearching, setCustomerSearching] = useState(false);
  // C1 #397: the customer's rewards membership, the sign-up sheet (F3) and points as payment (F4).
  const [loyalty, setLoyalty] = useState<CounterLoyalty | null>(null);
  const [loyaltyError, setLoyaltyError] = useState<string | null>(null);
  const [enrolOpen, setEnrolOpen] = useState(false);
  const [pointsOpen, setPointsOpen] = useState(false);
  const [pointsPayment, setPointsPayment] = useState<PointsPayment | null>(
    null,
  );
  const [prescription, setPrescription] = useState<PrescriptionView | null>(
    null,
  );
  const [approverId, setApproverId] = useState("");
  const [approverName, setApproverName] = useState("");
  const [pin, setPin] = useState("");
  const [sheetOpen, setSheetOpen] = useState(false);
  // The sheet opens by itself once per sale, when the first prescription item goes on.
  const [sheetOffered, setSheetOffered] = useState(false);
  const [refusal, setRefusal] = useState<SlmcRefusal | null>(null);
  const [refusedApproverIds, setRefusedApproverIds] = useState<string[]>([]);
  const [printers, setPrinters] = useState<Printer[]>([]);
  const [printer, setPrinter] = useState("");
  const [printMessage, setPrintMessage] = useState<string | null>(null);
  // P2b #103: the line discount sheet (F9) and the manager's co-sign, which covers every line of
  // the sale over the limit. Their PIN is kept only until the next completion attempt.
  const [discountFor, setDiscountFor] = useState<string | null>(null);
  const [discountApprover, setDiscountApprover] =
    useState<DiscountApprover>(null);
  const [discountPin, setDiscountPin] = useState("");
  const [discountRefusal, setDiscountRefusal] = useState<string | null>(null);
  // UI1 #205: what this computer sold last, offered while search is empty.
  const [recentIds, setRecentIds] = useState<string[]>(() =>
    readRecentSold(safeStorage()),
  );
  const [reprintMessage, setReprintMessage] = useState<string | null>(null);
  // UI1 #205, decision 2: the branch's quick keys, Ctrl + 1–6, read with the product list.
  const [quickKeys, setQuickKeys] = useState<QuickKey[]>([]);

  const searchRef = useRef<HTMLInputElement>(null);
  const ticketLinesRef = useRef<HTMLDivElement>(null);
  const cashRef = useRef<HTMLInputElement>(null);
  const printReceiptRef = useRef<HTMLButtonElement>(null);
  const nextSaleRef = useRef<HTMLButtonElement>(null);
  const customerRef = useRef<HTMLInputElement>(null);
  const pinRef = useRef<HTMLInputElement>(null);
  const discountPinRef = useRef<HTMLInputElement>(null);

  const rxProducts = lines.filter((l) => l.product.needsPharmacist);
  const needsPrescription = rxProducts.length > 0;
  const hasControlled = lines.some((l) => l.product.isControlled);
  const dispensing = {
    ...(customer ? { customerId: customer.customerId } : {}),
    ...(prescription && needsPrescription
      ? { prescriptionId: prescription.prescriptionId }
      : {}),
  };

  function resetSale() {
    setLines([]);
    setSelectedId(null);
    setCustomer(null);
    setCustomerSearching(false);
    setPrescription(null);
    setApproverId("");
    setApproverName("");
    setPin("");
    setMethod("cash");
    setCash("");
    setCard("");
    setCardReference("");
    setAwaiting(false);
    setSheetOpen(false);
    setSheetOffered(false);
    setRefusal(null);
    setDiscountFor(null);
    setDiscountApprover(null);
    setDiscountPin("");
    setDiscountRefusal(null);
    setPointsPayment(null);
    setPointsOpen(false);
    setEnrolOpen(false);
  }

  const loadHolds = useCallback(() => {
    void invoke(() => window.pos.listHolds()).then((result) =>
      setHolds(result.ok ? result.value : []),
    );
  }, []);
  useEffect(loadHolds, [loadHolds]);

  // Windows' printers, reread after each sale so one plugged in since shows up. The choice stays.
  const loadPrinters = useCallback(() => {
    void window.pos
      .listPrinters()
      .then((list) => {
        setPrinters(list);
        setPrinter((current) =>
          list.some((p) => p.name === current)
            ? current
            : (list[0]?.name ?? ""),
        );
      })
      .catch(() => undefined);
  }, []);
  useEffect(loadPrinters, [loadPrinters]);

  const refresh = useCallback(() => {
    setError(null);
    void invoke(() => window.pos.catalog()).then((result) => {
      if (!result.ok) return setError(result.error.message);
      setCatalog(result.value.products);
      setVatRatePercent(result.value.vatRatePercent);
      setMaxDiscountPercent(result.value.maxDiscountPercent);
      setQuickKeys(result.value.quickKeys ?? []);
    });
  }, []);
  useEffect(refresh, [refresh]);

  const results = useMemo(
    () => findProducts(catalog ?? [], query, filter),
    [catalog, query, filter],
  );
  useEffect(() => setResultIndex(0), [query, filter]);

  // C1 #397 phase 5c: a member's tier discount on retail lines, online only, apart from the
  // cashier's own discount and outside its limit.
  const memberMinorOf = (l: Line) =>
    memberDiscountMinor(
      loyalty,
      l.product,
      minor(l.product.unitPrice) * l.qty,
      discountMinorOf(l),
      online,
    );
  const memberTotalMinor = lines.reduce((sum, l) => sum + memberMinorOf(l), 0);
  const totals = saleTotalMinor(
    lines.map((l) => ({
      unitPriceMinor: minor(l.product.unitPrice),
      qty: l.qty,
      discountMinor: discountMinorOf(l) + memberMinorOf(l),
    })),
    vatRatePercent,
  );
  // Lines whose discount is over the branch's limit: the sale needs a manager's approval for them.
  const overLimit = lines.filter((l) =>
    overDiscountLimit(
      discountMinorOf(l),
      minor(l.product.unitPrice) * l.qty,
      maxDiscountPercent,
    ),
  );
  const discountApproved =
    overLimit.length === 0 ||
    discountApprover?.kind === "self" ||
    (discountApprover?.kind === "manager" && discountPin.length >= 4);
  // Points pay first; cash and card cover what is left.
  const pointsMinor = pointsPayment?.amountMinor ?? 0;
  const dueMinor = Math.max(0, totals.totalMinor - pointsMinor);
  const cashMinor = method !== "card" && method !== "credit" && cash ? minor(cash) : 0;
  const cardMinor =
    method === "card"
      ? dueMinor
      : method === "split" && card
        ? minor(card)
        : 0;
  // Customer payments: "On account" puts what is left after points on the customer's credit.
  // It needs the server and a customer on the sale; the server checks their credit and limit.
  const creditOffReason = !online
    ? "Credit sales need the server."
    : !customer
      ? "Choose the customer to put this sale on their account."
      : null;
  const creditMinor = method === "credit" && !creditOffReason ? dueMinor : 0;
  // Taking the customer off the sale, or losing the server, takes the sale off their account.
  useEffect(() => {
    if (method === "credit" && creditOffReason) setMethod("cash");
  }, [method, creditOffReason]);
  const tenderedMinor = cashMinor + cardMinor + pointsMinor + creditMinor;
  const tenderShort = tenderedMinor < totals.totalMinor;
  const offer = pointsOffer(loyalty, totals.totalMinor, online);
  const canUsePoints =
    offer.on && lines.length > 0 && !busy && !awaiting && !sale;
  const canEnrol =
    online &&
    !busy &&
    !sale &&
    customer !== null &&
    loyalty !== null &&
    loyalty.programEnabled &&
    loyalty.member?.status !== "active";

  // C1 #397: read the customer's membership when they're put on the sale. A different customer
  // takes any points payment off: its code was texted to the one before.
  const loyaltyCustomerId = customer?.customerId ?? null;
  useEffect(() => {
    setPointsPayment(null);
    setLoyalty(null);
    setLoyaltyError(null);
    if (!loyaltyCustomerId || !online) return;
    let live = true;
    void invoke(() =>
      window.pos.customerLoyalty({ customerId: loyaltyCustomerId }),
    ).then((result) => {
      if (!live) return;
      if (result.ok) setLoyalty(result.value);
      // A role without rewards access just doesn't see it.
      else if (result.error.code !== "PERMISSION_DENIED")
        setLoyaltyError(result.error.message);
    });
    return () => {
      live = false;
    };
  }, [loyaltyCustomerId, online]);

  // The bill shrank below the points on it: take them off rather than send a sale the server
  // refuses. The checked code still works for fewer points through F4.
  useEffect(() => {
    if (pointsPayment && pointsPayment.amountMinor > totals.totalMinor) {
      setPointsPayment(null);
      setNotice("The bill changed, so the points came off. Press F4 to add them again.");
    }
  }, [pointsPayment, totals.totalMinor]);
  const units = lines.reduce((sum, l) => sum + l.qty, 0);

  /** Closes the finished sale's receipt and refreshes stock, as "New sale" always has. */
  function dismissReceipt() {
    setSale(null);
    setPrintMessage(null);
    refresh();
    searchRef.current?.focus();
  }

  function add(product: CatalogProduct) {
    if (sale) dismissReceipt();
    setNotice(null);
    setLines((current) => {
      const existing = current.find(
        (l) => l.product.productId === product.productId,
      );
      if (existing)
        return current.map((l) =>
          l === existing
            ? { ...l, qty: Math.min(l.qty + 1, product.available) }
            : l,
        );
      return [...current, { product, qty: 1, discount: null }];
    });
    setSelectedId(product.productId);
    setQuery("");
    // Back to search for the next scan; a sheet that opens takes focus from there.
    searchRef.current?.focus();
    if (product.needsPharmacist && !prescription && !sheetOffered) {
      setSheetOffered(true);
      setSheetOpen(true);
    }
  }

  function setQty(productId: string, raw: number) {
    // Whole units only, never more than is available.
    const qty = Number.isFinite(raw) ? Math.floor(raw) : 0;
    setLines((current) =>
      qty <= 0
        ? current.filter((l) => l.product.productId !== productId)
        : current.map((l) =>
            l.product.productId === productId
              ? { ...l, qty: Math.min(qty, l.product.available) }
              : l,
          ),
    );
    if (qty <= 0 && selectedId === productId) setSelectedId(null);
  }

  // ---- counter actions (bound to keys below) ----

  function focusSearch() {
    searchRef.current?.focus();
    searchRef.current?.select();
  }

  function openCustomer() {
    setCustomerSearching(true);
  }
  useEffect(() => {
    if (customerSearching) customerRef.current?.focus();
  }, [customerSearching]);

  function moveResult(delta: number) {
    setResultIndex((i) => moveSelection(i, delta, results.length));
  }

  function changeQty(delta: number) {
    const line = lines.find((l) => l.product.productId === selectedId);
    if (line) setQty(line.product.productId, line.qty + delta);
  }

  function removeLine() {
    if (selectedId) setQty(selectedId, 0);
  }

  function openPharmacist() {
    if (!needsPrescription) return;
    setSheetOpen(true);
  }

  function closeSheet() {
    setSheetOpen(false);
  }

  // The sheet puts the PIN under the pharmacist's fingers when it opens on them or they're chosen.
  useEffect(() => {
    if (sheetOpen && approverId) pinRef.current?.focus();
  }, [sheetOpen, approverId]);

  // Restore the scan field once the prescription sheet has closed.
  const sheetWasOpen = useRef(false);
  useEffect(() => {
    if (sheetOpen) {
      sheetWasOpen.current = true;
      return;
    }
    if (!sheetWasOpen.current) return;
    sheetWasOpen.current = false;
    searchRef.current?.focus();
  }, [sheetOpen]);

  useEffect(() => {
    if (!sale) return;
    const printReceipt = printReceiptRef.current;
    const action = printReceipt && !printReceipt.disabled
      ? printReceipt
      : nextSaleRef.current;
    action?.focus();
  }, [sale]);

  // Closing the customer search puts the cursor back in search.
  const customerWasSearching = useRef(false);
  useEffect(() => {
    if (customerSearching) customerWasSearching.current = true;
    else if (customerWasSearching.current) {
      customerWasSearching.current = false;
      searchRef.current?.focus();
    }
  }, [customerSearching]);

  function continueToPayment() {
    setSheetOpen(false);
    setRefusal(null);
  }

  // Discounts need the server: it reads the limit and checks the manager. Offline they're off.
  const discountOffReason = !online
    ? "Discounts need the server. They're off while the counter is offline."
    : null;
  const canDiscount =
    !busy && !awaiting && !sale && lines.length > 0 && !discountOffReason;

  function openDiscount(productId: string | null = selectedId) {
    if (!online) return;
    const line =
      lines.find((l) => l.product.productId === productId) ?? lines[0];
    if (!line) return;
    setSelectedId(line.product.productId);
    setDiscountFor(line.product.productId);
  }

  function applyDiscount(discount: LineDiscount | null) {
    setLines((current) =>
      current.map((l) =>
        l.product.productId === discountFor ? { ...l, discount } : l,
      ),
    );
    setDiscountRefusal(null);
    setDiscountFor(null);
  }

  // Closing the discount sheet puts the cursor back in search, for the next scan.
  const discountWasOpen = useRef(false);
  useEffect(() => {
    if (discountFor) discountWasOpen.current = true;
    else if (discountWasOpen.current) {
      discountWasOpen.current = false;
      searchRef.current?.focus();
    }
  }, [discountFor]);
  // Going offline closes it: the approval it would ask for can't be checked.
  useEffect(() => {
    if (!online) setDiscountFor(null);
  }, [online]);

  /** The lines as the counter sends them: ids, quantities and each line's discount in cents.
   *  A sale also sends the member discount; a hold doesn't, since it's worked out again on recall. */
  const saleLines = (withMember = false) =>
    lines.map((l) => {
      const discountMinor = discountMinorOf(l);
      const member = withMember ? memberMinorOf(l) : 0;
      return {
        productId: l.product.productId,
        qty: l.qty,
        ...(discountMinor > 0 ? { discountMinor } : {}),
        ...(member > 0 ? { memberDiscountMinor: member } : {}),
      };
    });

  async function hold() {
    if (busy || awaiting || !lines.length) return;
    setError(null);
    const result = await invoke(() =>
      window.pos.holdCart({
        // A held discount keeps its amount; a manager's approval is asked for again on recall.
        lines: saleLines(),
        dispensing,
      }),
    );
    if (result.ok) {
      resetSale();
      setNotice(`Held as ${result.value.holdRef}.`);
      loadHolds();
      searchRef.current?.focus();
    } else setError(result.error.message);
  }

  async function recall(holdId: string) {
    setMenu(null);
    setError(null);
    // Recalling claims the hold on the server, so price it against a fresh product list first:
    // lines that can't be matched would otherwise be lost with the hold.
    const fresh = await invoke(() => window.pos.catalog());
    if (!fresh.ok) return setError(fresh.error.message);
    setCatalog(fresh.value.products);
    setVatRatePercent(fresh.value.vatRatePercent);
    setMaxDiscountPercent(fresh.value.maxDiscountPercent);
    setQuickKeys(fresh.value.quickKeys ?? []);
    const result = await invoke(() => window.pos.recallHold({ holdId }));
    loadHolds();
    if (!result.ok) return setError(result.error.message);
    if (sale) dismissReceipt();
    const byId = new Map(fresh.value.products.map((p) => [p.productId, p]));
    const held = result.value;
    setCustomer(held.customer);
    setPrescription(held.prescription);
    const restored = held.lines.flatMap((l) => {
      const product = byId.get(l.productId);
      return product && product.available > 0
        ? [
            {
              product,
              qty: Math.min(l.qty, product.available),
              discount: l.discountMinor
                ? {
                    mode: "amount" as const,
                    value: plainMoney(l.discountMinor),
                  }
                : null,
            },
          ]
        : [];
    });
    setLines(restored);
    setSelectedId(restored[0]?.product.productId ?? null);
    searchRef.current?.focus();
    const short = held.lines.length - restored.length;
    setNotice(
      short > 0
        ? `${short} held item${short === 1 ? " is" : "s are"} out of stock and ${short === 1 ? "was" : "were"} left out.`
        : null,
    );
  }

  function tender(): Tender {
    const points = pointsPayment
      ? {
          loyalty: {
            codeId: pointsPayment.code.codeId,
            amount: plainMoney(pointsPayment.amountMinor),
          },
        }
      : {};
    if (method === "card")
      return dueMinor > 0
        ? { cardAmount: plainMoney(dueMinor), cardReference, ...points }
        : points;
    if (method === "credit")
      return dueMinor > 0 ? { creditAmount: plainMoney(dueMinor), ...points } : points;
    if (method === "split")
      return {
        ...(cash ? { cashAmount: cash } : {}),
        ...(card ? { cardAmount: card, cardReference } : {}),
        ...points,
      };
    return { ...(cash ? { cashAmount: cash } : {}), ...points };
  }

  async function complete() {
    if (awaiting || busy || !lines.length || tenderShort) return;
    // Prescription items need one linked first: take the person to the sheet rather than refuse.
    if (needsPrescription && (!prescription || prescription.expired)) {
      setSheetOpen(true);
      return;
    }
    if (hasControlled && approverId && pin.length < 4) {
      setError("Ask the pharmacist to enter their PIN.");
      setSheetOpen(true);
      return;
    }
    // A discount over the limit needs its approver first: take the person to the sheet.
    if (!discountApproved) {
      openDiscount(overLimit[0]!.product.productId);
      return;
    }
    setBusy(true);
    setError(null);
    setRefusal(null);
    setDiscountRefusal(null);
    try {
      const result = await invoke(() =>
        window.pos.submitCheckout({
          lines: saleLines(true),
          tender: tender(),
          dispensing,
          ...(hasControlled && approverId
            ? { coSign: { approverUserId: approverId, pin } }
            : {}),
          ...(overLimit.length > 0 && discountApprover?.kind === "manager"
            ? {
                discountCoSign: {
                  approverUserId: discountApprover.userId,
                  pin: discountPin,
                },
              }
            : {}),
        }),
      );
      // The PINs are good for one attempt; never leave them sitting in the form.
      setPin("");
      setDiscountPin("");
      if (result.ok) {
        const soldIds = lines.map((l) => l.product.productId);
        setRecentIds((current) => {
          const next = rememberSold(current, soldIds);
          writeRecentSold(safeStorage(), next);
          return next;
        });
        setSale(result.value);
        setLastSale(result.value);
        setReprintMessage(null);
        setPrintMessage(null);
        resetSale();
        loadPrinters();
      } else if (isSlmcRefusal(result.error.code)) {
        // Final refusals (desktop main doesn't keep the sale pending): say what to do in the sheet.
        setRefusal(
          slmcRefusal(result.error.code, result.error.message, approverName),
        );
        if (result.error.code === "APPROVER_NOT_QUALIFIED" && approverId)
          setRefusedApproverIds((ids) => [...new Set([...ids, approverId])]);
        setSheetOpen(true);
      } else if (isDiscountRefusal(result.error.code) && overLimit.length > 0) {
        // The manager's approval was needed or refused: say why in the discount sheet.
        setDiscountRefusal(result.error.message);
        setDiscountFor(overLimit[0]!.product.productId);
      } else {
        setError(result.error.message);
        if (result.error.code === "CHECKOUT_UNCERTAIN") setAwaiting(true);
        // A code that can't pay this sale any more comes off; the cashier sends a new one (F4).
        if (POINTS_CODE_GONE.has(result.error.code)) setPointsPayment(null);
      }
    } finally {
      setBusy(false);
      // Show any sale left unconfirmed straight away, with its confirm button.
      setPendingKey((k) => k + 1);
    }
  }

  async function print() {
    if (!sale) return;
    const result = await window.pos.printSaleReceipt({
      saleId: sale.saleId,
      printerName: printer,
    });
    setPrintMessage(
      result.ok
        ? "Receipt sent to the printer."
        : (result.error ?? "The receipt did not print."),
    );
  }

  /** The product behind each quick key, when this counter can sell it now. */
  const quickProducts = useMemo(() => {
    const byId = new Map((catalog ?? []).map((p) => [p.productId, p]));
    return quickKeys.map((k) => ({
      ...k,
      product: byId.get(k.productId) ?? null,
    }));
  }, [catalog, quickKeys]);

  /** Ctrl + n: adds the key's product exactly as Enter adds a search result. */
  function addQuick(n: number) {
    const entry = quickProducts.find((k) => k.key === n);
    if (!entry) return false;
    if (!entry.product || entry.product.available <= 0) {
      setError(
        `${entry.name} isn't in stock here, so Ctrl + ${n} can't add it.`,
      );
      return;
    }
    setError(null);
    add(entry.product);
  }

  async function reprintLast() {
    if (!lastSale) return;
    setReprintMessage(null);
    const result = await window.pos.printSaleReceipt({
      saleId: lastSale.saleId,
      printerName: printer,
    });
    setReprintMessage(
      result.ok
        ? "Receipt sent to the printer."
        : (result.error ?? "The receipt did not print."),
    );
  }

  // ---- keys (keymap.ts) ----
  // Ctrl + 1–6: the branch's quick keys. Not while a sale is being completed or confirmed.
  useKeyBinding(
    "Ctrl+Digit",
    (event) => {
      const n = Number(event.key);
      if (n < 1 || n > 6) return false;
      return addQuick(n);
    },
    { enabled: !busy && !awaiting && catalog !== null },
  );
  const canHold = !busy && !awaiting && lines.length > 0;
  const canComplete = canHold && !tenderShort;
  useKeyBinding("F3", () => setEnrolOpen(true), { enabled: canEnrol });
  useKeyBinding("F4", () => setPointsOpen(true), { enabled: canUsePoints });
  useKeyBinding("F6", () => focusSearch());
  useKeyBinding("F7", () => openCustomer());
  useKeyBinding("F8", () => void hold(), { enabled: canHold });
  useKeyBinding("F9", () => openDiscount(), { enabled: canDiscount });
  useKeyBinding("F10", () => openPharmacist(), { enabled: needsPrescription });
  useKeyBinding(["F12", "Ctrl+Enter"], () => void complete(), {
    enabled: canComplete,
  });
  useKeyBinding("Escape", () => {
    if (menu) return void setMenu(null);
    if (customerSearching) return void setCustomerSearching(false);
    if (query) return void setQuery("");
    return false;
  });
  // ↑/↓ move through the results from the search field (or with nothing focused), not from others.
  useKeyBinding(
    ["ArrowUp", "ArrowDown"],
    (event) => {
      if (inField(event.target) && event.target !== searchRef.current)
        return false;
      moveResult(event.key === "ArrowUp" ? -1 : 1);
    },
    { inFields: true, repeat: true },
  );
  // + / − / Del change the selected line. In a field they type, except in an empty search field,
  // which is where the cursor sits between scans.
  useKeyBinding(
    ["Plus", "Minus", "Delete"],
    (event) => {
      if (!selectedId) return false;
      if (
        inField(event.target) &&
        !(event.target === searchRef.current && query === "")
      )
        return false;
      if (event.key === "Delete") removeLine();
      else changeQty(event.key === "+" ? 1 : -1);
    },
    { inFields: true, repeat: true },
  );
  // A number key with no field focused. It goes into search first, because it may be the first
  // character of a barcode scan; if no scan follows it, it was a person keying the cash received,
  // and it moves there. A scan therefore never lands in cash.
  const digitToCash = useRef<number | null>(null);
  useEffect(
    () => () => window.clearTimeout(digitToCash.current ?? undefined),
    [],
  );
  useKeyBinding("Digit", (event) => {
    const digit = event.key;
    const before = searchRef.current?.value ?? query;
    searchRef.current?.focus();
    setQuery(before + digit);
    if (sale || !lines.length || method === "card") return;
    window.clearTimeout(digitToCash.current ?? undefined);
    digitToCash.current = window.setTimeout(() => {
      digitToCash.current = null;
      const field = searchRef.current;
      if (!field || field.value !== before + digit) return; // a scan followed: leave it in search
      setQuery(before);
      setCash((current) => moneyInput(current + digit));
      cashRef.current?.focus();
    }, SCAN_GAP_MS * 3);
  });

  const onPendingCount = useCallback(
    (count: number) => {
      if (count === 0) setAwaiting(false);
      onActivity?.();
    },
    [onActivity],
  );

  function onSearch(event: FormEvent) {
    event.preventDefault();
    // A scanner types the barcode and Enter: add the exact match straight away.
    const exact = scannedProduct(catalog ?? [], query);
    const chosen = exact ?? results[resultIndex];
    if (chosen && chosen.available > 0) add(chosen);
  }

  const rxLines: RxLine[] = rxProducts.map((l) => ({
    productId: l.product.productId,
    name: productName(l.product),
    qty: l.qty,
    unit: l.product.unit,
  }));

  // ---- the pay panel's prescription box ----
  let rxBox: { ready: boolean; title: string; detail: string } | null = null;
  if (needsPrescription) {
    if (!prescription)
      rxBox = {
        ready: false,
        title: `${rxProducts.length} item${rxProducts.length === 1 ? " needs" : "s need"} a prescription`,
        detail: "Open the prescription sheet to link or record it.",
      };
    else if (prescription.expired)
      rxBox = {
        ready: false,
        title: "The prescription has expired",
        detail: `${prescription.rxNumber} can't be dispensed. Link another one.`,
      };
    else if (hasControlled && approverId && pin.length < 4)
      rxBox = {
        ready: false,
        title: "Pharmacist's PIN needed",
        detail: `${approverName || "The pharmacist"} enters their PIN to co-sign.`,
      };
    else
      rxBox = {
        ready: true,
        title: hasControlled ? "Ready to co-sign" : "Prescription linked",
        detail: `${prescription.rxNumber} · Dr ${prescription.doctorName}${
          hasControlled
            ? approverId
              ? ` · ${approverName || "the pharmacist"} co-signs as you complete`
              : " · you dispense the controlled items"
            : ""
        }`,
      };
  }

  const quick = quickTenders(dueMinor);
  const recent = recentProducts(catalog ?? [], recentIds);
  const empty = lines.length === 0;
  const saleOpen = !empty || awaiting;
  useEffect(() => {
    onSaleOpenChange?.(saleOpen);
  }, [onSaleOpenChange, saleOpen]);
  // The same scroll pane also holds the empty-ticket actions. Start them at the top
  // after checkout or clearing the cart, even if the previous line list was scrolled.
  useLayoutEffect(() => {
    if (empty && ticketLinesRef.current) ticketLinesRef.current.scrollTop = 0;
  }, [empty]);
  const openTooLongHours =
    shift && shift.status === "open"
      ? longOpenShiftHours(shift.openedAt, new Date())
      : null;
  const cashTyped = tenderedMinor > 0 && !tenderShort && method !== "card";
  const cashBox = (
    <div>
      <label className={s.fldL} htmlFor="sell-cash">
        Cash received <KeyHint keys="Digit" small />
      </label>
      <div className={s.moneyIn}>
        <small>Rs</small>
        <input
          id="sell-cash"
          ref={cashRef}
          inputMode="decimal"
          autoComplete="off"
          value={cash}
          onChange={(e) => setCash(moneyInput(e.target.value))}
          placeholder="0.00"
        />
      </div>
      {method === "cash" && quick.length > 0 && (
        <div className={s.tender}>
          {[dueMinor, ...quick].map((amount, i) => (
            <button
              key={amount}
              type="button"
              aria-pressed={cash !== "" && minor(cash) === amount}
              onClick={() => setCash(plainMoney(amount))}
            >
              {i === 0 ? "Exact" : money(amount).replace(/\.00$/, "")}
            </button>
          ))}
        </div>
      )}
    </div>
  );
  const referenceBox = (
    <input
      className={cx(ui.in, s.ref)}
      value={cardReference}
      onChange={(e) => setCardReference(e.target.value)}
      placeholder="Card approval reference"
      aria-label="Card approval reference"
      maxLength={128}
    />
  );

  const pendingCheckouts = (
    <PendingCheckouts
      reloadKey={pendingKey}
      onCount={onPendingCount}
      onResolved={(resolved) => {
        setSale(resolved);
        setLastSale(resolved);
        // Confirming the sale that was on screen settles that cart.
        if (awaiting) resetSale();
      }}
    />
  );

  return (
    <div className={s.sell} aria-label="Sell">
      <div className={s.grid}>
        {/* ---------- find ---------- */}
        <section className={cx(ui.panel, s.find)} aria-label="Find a product">
          <div className={s.findTop}>
            <form className={s.search} onSubmit={onSearch} role="search">
              <Icon name="barcode-scan" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Scan, or type a name, SKU or barcode"
                aria-label="Scan or search"
                autoFocus
                autoComplete="off"
              />
              <KeyHint keys="F6" small />
            </form>
            <div className={s.chips} role="group" aria-label="Show">
              {FIND_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={s.chip}
                  aria-pressed={filter === f.id}
                  onClick={() => setFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          {catalog === null && !error ? (
            <p className={s.findEmpty}>Loading products…</p>
          ) : !query.trim() ? (
            <div className={s.startList}>
              <p className={cx(s.findEmpty, s.startHint)}>
                Scan a barcode, or type part of a name. Enter adds the
                highlighted product.
              </p>
              {quickProducts.length > 0 && (
                <section aria-labelledby="sell-quick">
                  <h3 id="sell-quick" className={s.startH}>
                    Quick keys
                  </h3>
                  <ul className={s.quickKeys}>
                    {quickProducts.map((k) => {
                      const p = k.product;
                      const sellable = Boolean(p && p.available > 0);
                      return (
                        <li key={k.key}>
                          <button
                            type="button"
                            className={s.quickKey}
                            onClick={() => p && add(p)}
                            disabled={!sellable}
                            aria-keyshortcuts={`Control+${k.key}`}
                          >
                            <span className={s.quickTop}>
                              <kbd className={s.key}>Ctrl {k.key}</kbd>
                              {p && <b>Rs {money(minor(p.unitPrice))}</b>}
                            </span>
                            <span className={s.quickName}>
                              {p ? productName(p) : k.name}
                            </span>
                            {sellable && p ? (
                              <small>
                                {[
                                  p.unit ? `per ${p.unit}` : null,
                                  p.needsPharmacist ? "Rx" : null,
                                  `${p.available} in stock`,
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </small>
                            ) : (
                              <small className={s.quickOut}>Out of stock</small>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
              {recent.length > 0 && (
                <section aria-labelledby="sell-recent">
                  <h3 id="sell-recent" className={s.startH}>
                    Sold recently at this counter
                  </h3>
                  <ul className={s.startItems}>
                    {recent.map((p) => (
                      <li key={p.productId}>
                        <button
                          type="button"
                          className={s.startItem}
                          onClick={() => add(p)}
                          disabled={p.available <= 0}
                        >
                          <span className={s.startName}>
                            {productName(p)}
                            {p.needsPharmacist && (
                              <span className={s.rx}>Rx</span>
                            )}
                          </span>
                          <span className={s.startSide}>
                            Rs {money(minor(p.unitPrice))}
                            {p.unit && <small>/{p.unit}</small>}
                            {p.available <= 0 && (
                              <span className={s.stockNone}>Out of stock</span>
                            )}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          ) : (
            <>
              <div className={s.resHead}>
                <span>
                  {results.length} match{results.length === 1 ? "" : "es"}
                </span>
                <span className={s.hint}>
                  <kbd className={s.key}>↑</kbd>
                  <kbd className={s.key}>↓</kbd> move ·{" "}
                  <kbd className={s.key}>Enter</kbd> add
                </span>
              </div>
              <ul className={s.results}>
                {results.map((p, i) => {
                  const name = highlight(productName(p), query);
                  const stock = stockText(p.available);
                  const sel = i === resultIndex;
                  return (
                    <li key={p.productId}>
                      <button
                        type="button"
                        className={cx(s.res, sel && s.sel)}
                        onClick={() => add(p)}
                        onMouseEnter={() => setResultIndex(i)}
                        disabled={p.available <= 0}
                      >
                        <div className={s.resMain}>
                          <div className={s.resName}>
                            <span>
                              {name.before}
                              {name.hit && <mark>{name.hit}</mark>}
                              {name.after}
                            </span>
                            {p.needsPharmacist && (
                              <span className={s.rx}>Rx</span>
                            )}
                          </div>
                          <div className={s.resMeta}>
                            {[
                              p.isControlled ? "Controlled" : null,
                              p.unit ? `per ${p.unit}` : null,
                              p.sku ? `SKU ${p.sku}` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ") || " "}
                          </div>
                        </div>
                        <div className={s.resSide}>
                          <div className={s.price}>
                            Rs {money(minor(p.unitPrice))}
                            {p.unit && <small>/{p.unit}</small>}
                          </div>
                          <div
                            className={cx(
                              s.stock,
                              stock.tone === "ok" && s.stockOk,
                              stock.tone === "warn" && s.stockWarn,
                              stock.tone === "none" && s.stockNone,
                            )}
                          >
                            {stock.text}
                          </div>
                        </div>
                        {sel && p.available > 0 && (
                          <span className={s.enter}>
                            <Icon name="corner-down-left" />
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {results.length === 0 && (
                <p className={s.findEmpty}>
                  Nothing matches. Check the spelling, or try All.
                </p>
              )}
            </>
          )}
        </section>

        {/* ---------- ticket ---------- */}
        <section className={cx(ui.panel, s.ticket)} aria-label="Current sale">
          <div className={cx(ui.ph, s.ticketH)}>
            <h2>Current sale</h2>
            <span className={ui.grow} />
            <button
              type="button"
              className={cx(ui.btn, ui.ghost)}
              onClick={() => setMenu(menu === "held" ? null : "held")}
              aria-expanded={menu === "held"}
            >
              <Icon name="archive" />
              Held <span className={s.count}>{holds.length}</span>
            </button>
            <button
              type="button"
              className={cx(ui.btn, ui.ghost, s.iconBtn)}
              onClick={() => setMenu(menu === "more" ? null : "more")}
              aria-expanded={menu === "more"}
              aria-label="More"
            >
              <Icon name="more-horizontal" />
            </button>
            {menu === "held" && (
              <div className={s.menu} role="menu" aria-label="Held sales">
                {holds.length === 0 && (
                  <p className={s.menuEmpty}>No sales are held.</p>
                )}
                {holds.map((h) => (
                  <div key={h.holdId} className={s.held}>
                    <div className={ui.grow}>
                      <b>
                        {h.holdRef}
                        {h.label ? ` · ${h.label}` : ""}
                      </b>
                      <small>
                        {h.itemCount} items · {h.total} · {h.heldBy}
                      </small>
                    </div>
                    <button
                      type="button"
                      className={cx(ui.btn, ui.outline, ui.sm)}
                      onClick={() => void recall(h.holdId)}
                      disabled={busy || lines.length > 0 || catalog === null}
                    >
                      Recall
                    </button>
                  </div>
                ))}
                {holds.length > 0 && lines.length > 0 && (
                  <p className={s.menuEmpty}>
                    Hold or clear the sale on screen to recall one.
                  </p>
                )}
              </div>
            )}
            {menu === "more" && (
              <div className={s.menu} role="menu">
                <button
                  type="button"
                  className={cx(ui.btn, ui.ghost)}
                  onClick={() => {
                    setMenu(null);
                    resetSale();
                  }}
                  disabled={busy || !lines.length}
                >
                  <Icon name="trash" />
                  Clear this sale
                </button>
                <button
                  type="button"
                  className={cx(ui.btn, ui.ghost)}
                  onClick={() => {
                    setMenu(null);
                    refresh();
                  }}
                  disabled={busy}
                >
                  <Icon name="refresh" />
                  Refresh products
                </button>
              </div>
            )}
          </div>
          {!syncPause && pendingCheckouts}
          <CustomerStrip
            customer={customer}
            onChange={setCustomer}
            searching={customerSearching}
            onSearching={setCustomerSearching}
            inputRef={customerRef}
            onOpen={openCustomer}
            loyalty={loyalty}
            loyaltyError={loyaltyError}
            canEnrol={canEnrol}
            onEnrol={() => setEnrolOpen(true)}
          />
          <div className={s.thead} aria-hidden="true" hidden={empty}>
            <span>#</span>
            <span>Item</span>
            <span className={s.c}>Qty</span>
            <span className={s.r}>Price</span>
            <span className={s.r}>Amount</span>
          </div>
          <div className={s.lines} ref={ticketLinesRef}>
            {empty && (
              <div className={s.ticketEmpty}>
                {openTooLongHours !== null && shift && (
                  <div
                    className={cx(ui.note, ui.noteWarn, s.longShift)}
                    role="alert"
                  >
                    <Icon name="clock" />
                    <div className={ui.grow}>
                      <b>
                        {shift.staffName}&apos;s shift has been open for{" "}
                        {durationText(openTooLongHours)}
                      </b>
                      <div className={s.longShiftWhy}>
                        Close it and count the drawer, so today&apos;s cash
                        isn&apos;t mixed with yesterday&apos;s.
                      </div>
                    </div>
                    {onCloseShift && (
                      <button
                        type="button"
                        className={cx(ui.btn, ui.outline, ui.sm)}
                        onClick={onCloseShift}
                      >
                        Close shift
                      </button>
                    )}
                  </div>
                )}
                <div className={s.ticketEmptyMsg}>
                  <Icon name="shopping-cart" />
                  <b>No items yet</b>
                  {quickKeys.length > 0
                    ? "Scan, search, or press Ctrl + 1–6 for a quick key."
                    : "Scan a barcode or search on the left to start a sale."}
                </div>
                <div className={s.startActions}>
                  <button
                    type="button"
                    className={cx(ui.btn, ui.outline)}
                    onClick={() => setMenu("held")}
                    disabled={holds.length === 0}
                  >
                    <Icon name="archive" />
                    {holds.length === 0
                      ? "No held sales"
                      : `Recall a held sale (${holds.length})`}
                  </button>
                  {onStartReturn && (
                    <button
                      type="button"
                      className={cx(ui.btn, ui.outline)}
                      onClick={onStartReturn}
                    >
                      <Icon name="rotate-ccw" />
                      Start a return
                    </button>
                  )}
                </div>
                {lastSale && !sale && (
                  <div className={s.lastSale} aria-label="Last sale">
                    <div className={ui.grow}>
                      <small>Last sale</small>
                      <b>
                        <span className={ui.mono}>{lastSale.invoiceNo}</span> ·
                        Rs {money(minor(lastSale.grandTotal))}
                      </b>
                      <small>
                        {time(new Date(lastSale.soldAt))} · Saved on the server
                      </small>
                      {reprintMessage && (
                        <small role="status">{reprintMessage}</small>
                      )}
                    </div>
                    <button
                      type="button"
                      className={cx(ui.btn, ui.outline, ui.sm)}
                      onClick={() => void reprintLast()}
                      disabled={!printer}
                      title={printer ? undefined : "No printer is installed."}
                    >
                      <Icon name="printer" />
                      Reprint receipt
                    </button>
                  </div>
                )}
              </div>
            )}
            {lines.map((l, i) => {
              const p = l.product;
              const sel = p.productId === selectedId;
              const linked = prescription && !prescription.expired;
              const grossMinor = minor(p.unitPrice) * l.qty;
              const lineDiscount = discountMinorOf(l);
              const lineMember = memberMinorOf(l);
              const needsManager = overDiscountLimit(
                lineDiscount,
                grossMinor,
                maxDiscountPercent,
              );
              return (
                <div
                  key={p.productId}
                  className={cx(s.ln, sel && s.sel)}
                  onClick={() => setSelectedId(p.productId)}
                >
                  <span className={s.n}>{i + 1}</span>
                  <div>
                    <div className={s.nm}>{productName(p)}</div>
                    <div className={s.mt}>
                      {p.needsPharmacist && (
                        <span
                          className={cx(s.rx, s.rxSmall)}
                          aria-label={
                            linked
                              ? `Rx, on prescription ${prescription.rxNumber}`
                              : "Rx, needs a prescription"
                          }
                          title={
                            linked
                              ? `On prescription ${prescription.rxNumber}`
                              : "Needs a prescription"
                          }
                        >
                          Rx
                        </span>
                      )}
                      {p.isControlled && (
                        <span className={cx(ui.pill, ui.warn, s.linePill)}>
                          Controlled · co-sign
                        </span>
                      )}
                      {lineDiscount > 0 && (
                        <button
                          type="button"
                          className={cx(
                            ui.pill,
                            needsManager ? ui.warn : ui.info,
                            s.linePill,
                            s.discountPill,
                          )}
                          onClick={(e) => {
                            e.stopPropagation();
                            openDiscount(p.productId);
                          }}
                          disabled={!canDiscount}
                          aria-label={`Change the discount on ${p.name}`}
                        >
                          <Icon name="tag" />
                          Discount −
                          {percentText(
                            discountPercent(lineDiscount, grossMinor),
                          )}
                          {needsManager ? " · manager" : ""}
                        </button>
                      )}
                      {lineMember > 0 && (
                        <span
                          className={cx(ui.pill, ui.ok, s.linePill)}
                          aria-label={`Member discount, ${money(lineMember)} off`}
                        >
                          Member discount −
                          {percentText(discountPercent(lineMember, grossMinor))}
                        </span>
                      )}
                      <span>
                        {[
                          p.unit ? `per ${p.unit}` : null,
                          `${p.available} available`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                  </div>
                  <div className={s.qty}>
                    {sel ? (
                      <span className={s.stepper}>
                        <button
                          type="button"
                          onClick={() => setQty(p.productId, l.qty - 1)}
                          aria-label={
                            l.qty === 1 ? `Remove ${p.name}` : "One less"
                          }
                        >
                          <Icon name="minus" />
                        </button>
                        <input
                          type="number"
                          min={0}
                          max={p.available}
                          value={l.qty}
                          onChange={(e) =>
                            setQty(p.productId, Number(e.target.value))
                          }
                          aria-label={`Quantity of ${p.name}`}
                        />
                        <button
                          type="button"
                          onClick={() => setQty(p.productId, l.qty + 1)}
                          disabled={l.qty >= p.available}
                          aria-label="One more"
                        >
                          <Icon name="plus" />
                        </button>
                      </span>
                    ) : (
                      <>
                        {l.qty} {p.unit && <small>{p.unit}</small>}
                      </>
                    )}
                  </div>
                  <span className={cx(s.pr, s.r)}>
                    {money(minor(p.unitPrice))}
                  </span>
                  <span className={cx(s.am, s.r)}>
                    {lineDiscount + lineMember > 0 && (
                      <span className={s.was}>{money(grossMinor)}</span>
                    )}
                    {money(grossMinor - lineDiscount - lineMember)}
                  </span>
                </div>
              );
            })}
          </div>
          <div className={s.ticketFoot} hidden={empty}>
            <span>
              <b>{lines.length}</b> line{lines.length === 1 ? "" : "s"} ·{" "}
              <b>{units}</b> unit{units === 1 ? "" : "s"}
            </span>
            <div className={s.keys}>
              <span>
                <kbd className={s.key}>+</kbd>
                <kbd className={s.key}>−</kbd> qty
              </span>
              <span>
                <kbd className={s.key}>Del</kbd> remove
              </span>
              <span>
                <kbd className={s.key}>F9</kbd> discount
              </span>
              <span>
                <kbd className={s.key}>F10</kbd> pharmacist
              </span>
            </div>
          </div>
        </section>

        {/* ---------- pay ---------- */}
        <section
          className={cx(ui.panel, s.pay, s.payPanel)}
          aria-label="Payment"
        >
          {sale ? (
            <>
              <div>
                <div className={cx(s.dueL, s.done)}>
                  <Icon name="check-circle" />
                  Sale complete ·{" "}
                  <span className={ui.mono}>{sale.invoiceNo}</span>
                </div>
                <div className={s.dueV}>
                  <small>Rs</small>
                  {money(minor(sale.grandTotal))}
                </div>
                <dl className={s.brk}>
                  {minor(sale.discountTotal) > 0 && (
                    <>
                      <dt>
                        Discount
                        {sale.discountApproverName
                          ? ` · approved by ${sale.discountApproverName}`
                          : ""}
                      </dt>
                      <dd className={s.neg}>
                        −{money(minor(sale.discountTotal))}
                      </dd>
                    </>
                  )}
                  <dt>Paid</dt>
                  <dd>{money(minor(sale.amountPaid))}</dd>
                  {sale.payments.map((p, i) => (
                    <SalePayment key={i} method={p.method} amount={p.amount} />
                  ))}
                </dl>
              </div>
              <div className={s.change}>
                <span>Change to give</span>
                <b>Rs {money(minor(sale.changeDue))}</b>
              </div>
              <div className={s.payActions}>
                {printers.length > 0 ? (
                  <div className={s.rcpt}>
                    <Icon name="printer" />
                    <div className={ui.select}>
                      <select
                        className={ui.in}
                        value={printer}
                        onChange={(e) => setPrinter(e.target.value)}
                        aria-label="Receipt printer"
                      >
                        {printers.map((p) => (
                          <option key={p.name} value={p.name}>
                            {p.displayName}
                          </option>
                        ))}
                      </select>
                      <Icon name="chevron-down" />
                    </div>
                    <button
                      type="button"
                      className={cx(ui.btn, ui.outline, ui.lg)}
                      ref={printReceiptRef}
                      onClick={() => void print()}
                      disabled={!printer}
                    >
                      Print receipt
                    </button>
                  </div>
                ) : (
                  <p className={ui.muted}>
                    No printer is installed, so the receipt can&apos;t print.
                  </p>
                )}
                {printMessage && <p role="status">{printMessage}</p>}
                <button
                  type="button"
                  className={cx(ui.btn, ui.primary, s.xl)}
                  ref={nextSaleRef}
                  onClick={() => {
                    dismissReceipt();
                    focusSearch();
                  }}
                >
                  <Icon name="shopping-cart" />
                  {lines.length ? "Back to the sale" : "New sale"}
                </button>
              </div>
            </>
          ) : empty ? (
            <>
              <div>
                <div className={s.dueL}>Total to pay</div>
                <div className={cx(s.dueV, s.dueIdle)}>
                  <small>Rs</small>
                  {money(0)}
                </div>
                <p className={s.payIdle}>
                  Payment opens once the first item is on the sale. Scan a
                  barcode, search, or pick a product on the left.
                </p>
              </div>
              <div className={s.payActions}>
                <div className={s.payMsg}>
                  {notice && (
                    <p role="status" className={ui.okText}>
                      {notice}
                    </p>
                  )}
                  {error && (
                    <p role="alert" className={ui.badText}>
                      {error}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  className={cx(ui.btn, ui.primary, s.xl)}
                  disabled
                  aria-describedby="sell-complete-why"
                >
                  <Icon name="check-circle" />
                  Complete sale
                  <KeyHint keys="F12" small onPrimary />
                </button>
                <p id="sell-complete-why" className={s.completeWhy}>
                  Add an item to complete a sale.
                </p>
              </div>
            </>
          ) : (
            <>
              <div>
                <div className={s.dueL}>Total to pay</div>
                <div className={cx(s.dueV, cashTyped && s.dueQuiet)}>
                  <small>Rs</small>
                  {money(totals.totalMinor)}
                </div>
                <dl className={s.brk}>
                  <dt>Subtotal</dt>
                  <dd>{money(totals.subtotalMinor)}</dd>
                  {totals.discountMinor - memberTotalMinor > 0 && (
                    <>
                      <dt>Discount</dt>
                      <dd className={s.neg}>
                        −{money(totals.discountMinor - memberTotalMinor)}
                      </dd>
                    </>
                  )}
                  {memberTotalMinor > 0 && (
                    <>
                      <dt>{memberDiscountLabel(loyalty)}</dt>
                      <dd className={s.neg}>−{money(memberTotalMinor)}</dd>
                    </>
                  )}
                  <dt>VAT{vatRatePercent ? ` (${vatRatePercent}%)` : ""}</dt>
                  <dd>{money(totals.taxMinor)}</dd>
                  {pointsPayment && (
                    <>
                      <dt>Paid with points</dt>
                      <dd className={s.neg}>−{money(pointsMinor)}</dd>
                      <dt>Left to pay</dt>
                      <dd>{money(dueMinor)}</dd>
                    </>
                  )}
                </dl>
              </div>
              {pointsPayment && customer && (
                <button
                  type="button"
                  className={l.payLine}
                  onClick={() => setPointsOpen(true)}
                  disabled={!canUsePoints}
                >
                  <Icon name="gift" />
                  <div>
                    <b>Points: {pointsPaymentText(pointsPayment)}</b>
                    <small>
                      Code checked with {customer.fullName}. Points are taken
                      when the sale completes.
                    </small>
                  </div>
                  <span className={ui.grow} />
                  <KeyHint keys="F4" small />
                </button>
              )}
              {rxBox && (
                <button
                  type="button"
                  className={cx(s.cosign, !rxBox.ready && s.cosignTodo)}
                  onClick={openPharmacist}
                >
                  <Icon name={rxBox.ready ? "shield-check" : "pill"} />
                  <div>
                    <b>{rxBox.title}</b>
                    <small>{rxBox.detail}</small>
                  </div>
                  <KeyHint keys="F10" small />
                </button>
              )}
              {overLimit.length > 0 && (
                <button
                  type="button"
                  className={cx(s.cosign, !discountApproved && s.cosignTodo)}
                  onClick={() => openDiscount(overLimit[0]!.product.productId)}
                  disabled={!online}
                >
                  <Icon name={discountApproved ? "shield-check" : "tag"} />
                  <div>
                    <b>
                      {discountApproved
                        ? "Discount ready to approve"
                        : `Discount over ${percentText(maxDiscountPercent)} needs a manager`}
                    </b>
                    <small>
                      {discountApprover?.kind === "manager" && discountApproved
                        ? `${discountApprover.name} approves as you complete`
                        : discountApprover?.kind === "self"
                          ? "You approve it as you complete"
                          : "A manager enters their PIN to approve it."}
                    </small>
                  </div>
                  <KeyHint keys="F9" small />
                </button>
              )}
              <div
                className={s.methods}
                role="group"
                aria-label="Payment method"
              >
                {(
                  [
                    ["cash", "banknote", "Cash"],
                    ["card", "credit-card", "Card"],
                    ["split", "split", "Split"],
                    ["credit", "user", "On account"],
                  ] as const
                ).map(([id, icon, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={s.m}
                    aria-pressed={method === id}
                    disabled={id === "credit" && creditOffReason !== null}
                    title={id === "credit" ? (creditOffReason ?? undefined) : undefined}
                    onClick={() => setMethod(id)}
                  >
                    <Icon name={icon} />
                    {label}
                  </button>
                ))}
              </div>
              {method === "cash" && cashBox}
              {method === "card" && (
                <div>
                  <span className={s.fldL}>Card amount</span>
                  <div className={cx(s.moneyIn, s.readOnly)}>
                    <small>Rs</small>
                    <b>{money(dueMinor)}</b>
                  </div>
                  {dueMinor > 0 && referenceBox}
                </div>
              )}
              {method === "credit" && (
                <div>
                  <span className={s.fldL}>On {customer?.fullName ?? "the customer"}&apos;s account</span>
                  <div className={cx(s.moneyIn, s.readOnly)}>
                    <small>Rs</small>
                    <b>{money(creditMinor)}</b>
                  </div>
                  {creditOffReason && <p className={ui.muted}>{creditOffReason}</p>}
                </div>
              )}
              {method === "split" && (
                <>
                  <div>
                    <label className={s.fldL} htmlFor="sell-card">
                      Card amount
                    </label>
                    <div className={s.moneyIn}>
                      <small>Rs</small>
                      <input
                        id="sell-card"
                        inputMode="decimal"
                        autoComplete="off"
                        value={card}
                        onChange={(e) => setCard(moneyInput(e.target.value))}
                        placeholder="0.00"
                      />
                    </div>
                    {card && referenceBox}
                  </div>
                  {cashBox}
                </>
              )}
              {method !== "card" &&
                method !== "credit" &&
                (tenderShort ? (
                  tenderedMinor > 0 && (
                    <div className={cx(s.change, s.short)}>
                      <span>Still to pay</span>
                      <b>Rs {money(totals.totalMinor - tenderedMinor)}</b>
                    </div>
                  )
                ) : (
                  <div
                    className={cx(s.change, s.changeGiven)}
                    role="status"
                    aria-label="Change to give"
                  >
                    <span>Change to give</span>
                    <b>
                      <small>Rs</small>
                      {money(tenderedMinor - totals.totalMinor)}
                    </b>
                  </div>
                ))}
              <div
                className={s.extras}
                role="group"
                aria-label="Before completing"
              >
                <button
                  type="button"
                  className={cx(ui.btn, ui.ghost)}
                  onClick={() => void hold()}
                  disabled={!canHold}
                >
                  <Icon name="pause" />
                  Hold <KeyHint keys="F8" small />
                </button>
                <button
                  type="button"
                  className={cx(ui.btn, ui.ghost)}
                  onClick={() => openDiscount()}
                  disabled={!canDiscount}
                  title={discountOffReason ?? undefined}
                >
                  <Icon name="tag" />
                  Discount <KeyHint keys="F9" small />
                </button>
                {loyalty?.member?.status === "active" && (
                  <button
                    type="button"
                    className={cx(ui.btn, ui.ghost)}
                    onClick={() => setPointsOpen(true)}
                    disabled={!canUsePoints}
                    title={offer.on ? undefined : offer.reason}
                  >
                    <Icon name="gift" />
                    Points <KeyHint keys="F4" small />
                  </button>
                )}
                {lastSale && (
                  <button
                    type="button"
                    className={cx(ui.btn, ui.ghost)}
                    onClick={() => {
                      setPrintMessage(null);
                      setSale(lastSale);
                    }}
                  >
                    <Icon name="receipt" />
                    Last receipt
                  </button>
                )}
              </div>
              {discountOffReason && (
                <p className={cx(ui.muted, s.offReason)} role="note">
                  <Icon name="wifi-off" />
                  {discountOffReason}
                </p>
              )}
              <div className={s.payActions}>
                <div className={s.payMsg}>
                  {awaiting && (
                    <div role="alert" className={cx(ui.note, ui.noteBad)}>
                      <Icon name="alert-triangle" />
                      <span>
                        This sale may already have gone through. Confirm it in
                        the current sale; don&apos;t take payment again. Clear
                        only to start a different sale.
                      </span>
                    </div>
                  )}
                  {notice && (
                    <p role="status" className={ui.okText}>
                      {notice}
                    </p>
                  )}
                  {error && (
                    <p role="alert" className={ui.badText}>
                      {error}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  className={cx(ui.btn, ui.primary, s.xl)}
                  onClick={() => void complete()}
                  disabled={busy || awaiting || !lines.length || tenderShort}
                >
                  <Icon name="check-circle" />
                  {busy ? "Completing…" : "Complete sale"}
                  <KeyHint keys="F12" small onPrimary />
                </button>
              </div>
            </>
          )}
        </section>
      </div>
      {menu && (
        // Clicking anywhere else closes the open menu.
        <div className={s.menuCatch} onClick={() => setMenu(null)} />
      )}
      {discountFor &&
        (() => {
          const line = lines.find((l) => l.product.productId === discountFor);
          if (!line) return null;
          return (
            <KeyScope layer>
              <DiscountSheet
                line={{
                  productId: line.product.productId,
                  name: productName(line.product),
                  qty: line.qty,
                  unit: line.product.unit,
                  unitPriceMinor: minor(line.product.unitPrice),
                  discount: line.discount,
                }}
                limitPercent={maxDiscountPercent}
                approver={discountApprover}
                pin={discountPin}
                refusal={discountRefusal}
                pinRef={discountPinRef}
                onApply={applyDiscount}
                onApprover={(approver) => {
                  setDiscountApprover(approver);
                  setDiscountPin("");
                }}
                onPin={setDiscountPin}
                onClose={() => setDiscountFor(null)}
              />
            </KeyScope>
          );
        })()}
      {enrolOpen && customer && loyalty && (
        <KeyScope layer>
          <EnrolSheet
            customerId={customer.customerId}
            customerName={customer.fullName}
            loyalty={loyalty}
            onDone={(next) => {
              setLoyalty(next);
              setEnrolOpen(false);
              setNotice(`${customer.fullName} is now a rewards member.`);
            }}
            onClose={() => setEnrolOpen(false)}
          />
        </KeyScope>
      )}
      {pointsOpen && customer && offer.on && loyalty?.member && (
        <KeyScope layer>
          <PointsSheet
            customerId={customer.customerId}
            customerName={customer.fullName}
            balance={loyalty.member.pointsBalance}
            offer={offer}
            current={pointsPayment}
            onApply={(payment) => {
              setPointsPayment(payment);
              setPointsOpen(false);
            }}
            onClose={() => setPointsOpen(false)}
          />
        </KeyScope>
      )}
      {sheetOpen && needsPrescription && (
        <KeyScope layer>
          <PrescriptionSheet
            rxLines={rxLines}
            hasControlled={hasControlled}
            customer={customer}
            prescription={prescription}
            approverId={approverId}
            pin={pin}
            refusal={refusal}
            refusedApproverIds={refusedApproverIds}
            pinRef={pinRef}
            totalText={money(totals.totalMinor)}
            onPrescription={setPrescription}
            onApprover={(id, name) => {
              setApproverId(id);
              setApproverName(name ?? "");
              setPin("");
            }}
            onPin={setPin}
            onCommandSent={onCommandSent}
            onHold={() => void hold()}
            onClose={closeSheet}
            onContinue={continueToPayment}
          />
        </KeyScope>
      )}
      {syncPause && (
        <SyncBlock sync={syncPause} notice={syncNotice}>
          {syncExtra}
          {pendingCheckouts}
        </SyncBlock>
      )}
    </div>
  );
}

const METHOD_NAMES: Record<string, string> = {
  cash: "Cash",
  card: "Card",
  loyalty_points: "Points",
};

/** Checkout refusals after which the points code can't pay this sale; it comes off the bill. */
const POINTS_CODE_GONE = new Set([
  "LOYALTY_CODE_EXPIRED",
  "LOYALTY_CODE_USED",
  "LOYALTY_CODE_OTHER_CUSTOMER",
  "LOYALTY_CODE_OTHER_COUNTER",
  "LOYALTY_CODE_NOT_VERIFIED",
]);

function SalePayment({ method, amount }: { method: string; amount: string }) {
  return (
    <>
      <dt>{METHOD_NAMES[method.toLowerCase()] ?? method}</dt>
      <dd>{money(minor(amount))}</dd>
    </>
  );
}
