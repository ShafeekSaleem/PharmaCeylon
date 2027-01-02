"use client";

import { useEffect, useRef, useState } from "react";
import { Alert } from "@/components/alert";
import { Modal } from "@/components/ui";
import { formatMoney } from "@/lib/money";
import { productsApi } from "../api/products-api";
import type { Product } from "../types";
import { genericAndMaker } from "../utils/product-words";
import { ScanField } from "./product-fields";
import css from "./product-record.module.css";

const WAIT_MS = 250;

/** Find one product the shop sells, by name or by scanning it. */
export function ProductPickDialog({
  title,
  description,
  taken = [],
  onPick,
  onClose,
}: {
  title: string;
  description?: string;
  /** Already chosen, so not offered again. */
  taken?: string[];
  onPick: (product: Product) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ q: string; items: Product[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const turn = useRef(0);

  function search(q: string, pickOnly: boolean) {
    const mine = ++turn.current;
    setError(null);
    productsApi
      .find(q, "RANGED", 8)
      .then(({ items }) => {
        if (mine !== turn.current) return;
        const offered = items.filter((item) => !taken.includes(item.id));
        setFound({ q, items: offered });
        // A scan, or a name only one product has: Enter takes it.
        if (pickOnly && offered.length === 1) onPick(offered[0]!);
      })
      .catch((err) => {
        if (mine === turn.current) setError(err instanceof Error ? err.message : "Couldn't search");
      });
  }

  useEffect(() => {
    const q = text.trim();
    if (q.length < 2) {
      turn.current += 1;
      setFound(null);
      return;
    }
    const timer = window.setTimeout(() => search(q, false), WAIT_MS);
    return () => window.clearTimeout(timer);
    // `search` reads only refs, setters and what this render was given.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  return (
    <Modal open elevated onClose={onClose} title={title} description={description}>
      <div className={css.stack}>
        <ScanField
          label="Find a product"
          hideLabel
          autoFocus
          placeholder="Scan a barcode or type a name"
          value={text}
          onValue={setText}
          onEnter={(value) => {
            if (value.trim().length >= 2) search(value.trim(), true);
          }}
        />
        {error ? <Alert variant="error">{error}</Alert> : null}
        {found ? (
          <div className={css.card}>
            {found.items.length === 0 ? <p className={css.empty}>Nothing you sell matches “{found.q}”.</p> : null}
            {found.items.map((item) => (
              <button key={item.id} type="button" className={`${css.row} ${css.rowButton}`} onClick={() => onPick(item)}>
                <span className={css.rowMain}>
                  <span className={css.rowTitle}>{item.name}</span>
                  <span className={css.rowSub}>{[...genericAndMaker(item), item.barcode].filter(Boolean).join(" · ")}</span>
                </span>
                <span className={css.rowEnd}>{item.price ? formatMoney(item.price) : <span className={css.warnText}>No price</span>}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
