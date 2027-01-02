import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type RefObject } from "react";
import type { CounterLoyalty, CustomerView } from "../../shared/ipc-contract";
import c from "./CustomerStrip.module.css";
import { Icon } from "./Icon";
import { invoke } from "./invoke";
import { KeyHint } from "./KeyHint";
import { MemberStrip, RewardsTag, TierBadge } from "./Loyalty";
import { Avatar } from "./Shell";
import ui from "./ui.module.css";
import { cx } from "./useAction";

/** A pause in typing this long looks the customer up without Enter. */
const SEARCH_DELAY_MS = 350;
const MIN_SEARCH = 2;

/** One customer in a list of search results: face, name, phone and rewards tier. */
export function CustomerRow({ customer }: { customer: CustomerView }) {
  return (
    <>
      <Avatar id={customer.customerId} name={customer.fullName} />
      <span className={c.who}>
        <b>{customer.fullName}</b>
        <small>{customer.phone ?? "No phone on file"}</small>
      </span>
      <RewardsTag rewards={customer.rewards} />
    </>
  );
}

/**
 * The search itself. It lives only while it is open, so each one starts empty. Emptying one box after
 * it closed could wipe what was typed in the next, on a slow counter.
 */
function CustomerFind({
  customer,
  onChange,
  onSearching,
  inputRef,
}: {
  customer: CustomerView | null;
  onChange: (customer: CustomerView | null) => void;
  onSearching: (searching: boolean) => void;
  inputRef: RefObject<HTMLInputElement>;
}) {
  const [query, setQuery] = useState("");
  /** The list on screen, with what it was looked up for. */
  const [found, setFound] = useState<{ q: string; rows: CustomerView[] } | null>(null);
  const [marked, setMarked] = useState(0);
  const [error, setError] = useState<string | null>(null);
  /** What was last looked up, so the same search isn't sent twice. */
  const asked = useRef("");
  const rows = found?.rows ?? [];
  // While a newer search is out, the list still shows the last one: Enter mustn't pick from it.
  const current = found?.q === query.trim();

  const search = useCallback(async (text: string) => {
    const q = text.trim();
    if (!q || q === asked.current) return;
    asked.current = q;
    setError(null);
    const result = await invoke(() => window.pos.searchCustomers({ q }));
    // A later search, or closing it, has moved on.
    if (asked.current !== q) return;
    setMarked(0);
    if (result.ok) setFound({ q, rows: result.value });
    else {
      asked.current = "";
      setFound(null);
      setError(result.error.message);
    }
  }, []);

  useEffect(() => {
    if (query.trim().length < MIN_SEARCH) return;
    const timer = window.setTimeout(() => void search(query), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [query, search]);

  function pick(next: CustomerView | null) {
    onChange(next);
    onSearching(false);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const choice = current ? rows[marked] : undefined;
    if (choice) pick(choice);
    else void search(query);
  }

  function move(event: KeyboardEvent) {
    if (!rows.length || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
    event.preventDefault();
    event.stopPropagation();
    setMarked((i) => Math.min(rows.length - 1, Math.max(0, i + (event.key === "ArrowDown" ? 1 : -1))));
  }

  return (
    <form className={cx(c.card, c.open)} onSubmit={submit} role="search">
      <div className={c.find}>
        <span className={c.field}>
          <Icon name="search" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={move}
            placeholder="Customer name or phone"
            aria-label="Find a customer"
            autoComplete="off"
          />
        </span>
        <button type="button" className={cx(ui.btn, ui.outline, c.close)} onClick={() => onSearching(false)}>
          Close <KeyHint keys="Escape" small />
        </button>
      </div>
      {error && <p className={cx(ui.badText, c.message)}>{error}</p>}
      {found && rows.length === 0 && <p className={c.message}>No customer matches that.</p>}
      {rows.length > 0 && (
        <ul className={c.found}>
          {rows.map((row, i) => (
            <li key={row.customerId}>
              <button
                type="button"
                className={cx(current && i === marked && c.marked)}
                onClick={() => pick(row)}
              >
                <CustomerRow customer={row} />
                {current && i === marked && <KeyHint keys="Enter" small />}
              </button>
            </li>
          ))}
        </ul>
      )}
      {customer && (
        <button type="button" className={c.noName} onClick={() => pick(null)}>
          <Icon name="user" />
          Walk-in customer, no name
        </button>
      )}
    </form>
  );
}

/**
 * The customer on the sale: shown, changed or searched for in place. Typing looks them up after a
 * pause, or at once with Enter; ↑/↓ and Enter pick from the list.
 */
export function CustomerStrip({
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
  onEnrol: () => void;
}) {
  if (searching)
    return <CustomerFind customer={customer} onChange={onChange} onSearching={onSearching} inputRef={inputRef} />;

  const member = loyalty?.programEnabled && loyalty.member?.status === "active" ? loyalty.member : null;
  return (
    <div className={c.card}>
      <div className={c.top}>
        {customer ? (
          <Avatar id={customer.customerId} name={customer.fullName} />
        ) : (
          <span className={c.walkIn}>
            <Icon name="user" />
          </span>
        )}
        <span className={c.who}>
          <b>
            {customer ? customer.fullName : "Walk-in customer"}
            {customer && member?.tier && <TierBadge name={member.tier.name} rank={member.tier.rank} />}
          </b>
          <small>
            {customer
              ? (customer.phone ?? "No phone on file")
              : "Add a customer to find their prescriptions"}
          </small>
        </span>
        <button
          type="button"
          className={cx(ui.btn, ui.outline, ui.sm)}
          onClick={onOpen}
          aria-label={customer ? "Change customer" : undefined}
        >
          {customer ? "Change" : "Add customer"}
          <KeyHint keys="F7" small />
        </button>
        {customer && (
          <button
            type="button"
            className={cx(ui.btn, ui.ghost, ui.sm, c.remove)}
            onClick={() => onChange(null)}
            aria-label="Remove customer"
          >
            <Icon name="x" />
          </button>
        )}
      </div>
      {customer && (
        <MemberStrip loyalty={loyalty} error={loyaltyError} canEnrol={canEnrol} onEnrol={onEnrol} />
      )}
    </div>
  );
}
