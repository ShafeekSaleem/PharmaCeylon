"use client";

import { useEffect, useMemo, useState } from "react";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconPlus, IconPrinter, IconX } from "@/components/icons";
import { Modal, ModalButton, ModalFooter, SelectField } from "@/components/ui";
import { productsApi } from "../api/products-api";
import type { LabelProduct } from "../types";
import {
  LABEL_PARTS,
  MAX_LABELS,
  MAX_PER_PRODUCT,
  loadSetup,
  moduleWidth,
  saveSetup,
  sizesFor,
  startingCount,
  type LabelSetup,
  type PrintOn,
} from "../utils/labels";
import { printLabels } from "../utils/print-labels";
import { readWhole } from "../utils/product-words";
import { BoxField } from "./product-fields";
import { LabelFace } from "./label-face";
import { ProductPickDialog } from "./product-pick-dialog";
import css from "./print-labels.module.css";
import record from "./product-record.module.css";

/** The widest a preview may be; taller labels are drawn smaller. */
const PREVIEW_PX = { width: 236, height: 175 };
const MAX_PRODUCTS = 100;

type Row = { product: LabelProduct; count: string };

const plural = (n: number, word: string) => `${n.toLocaleString(DISPLAY_LOCALE)} ${word}${n === 1 ? "" : "s"}`;
const countOf = (row: Row) => readWhole(row.count) ?? 0;
const badCount = (row: Row) => !(countOf(row) >= 0 && countOf(row) <= MAX_PER_PRODUCT);

/**
 * Barcode and price labels for some products. A product with no barcode gets a code of the
 * pharmacy's own when its labels are printed, so a pack without one can be scanned like any other.
 */
export function PrintLabelsDialog({
  productIds,
  canMake,
  onClose,
  onMade,
}: {
  productIds: string[];
  /** May give products a code. Without it, their labels carry a name and a price. */
  canMake: boolean;
  onClose: () => void;
  /** Products were given codes, so a list behind this one is out of date. */
  onMade?: () => void;
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [pharmacyName, setPharmacyName] = useState("");
  const [setup, setSetup] = useState<LabelSetup>(loadSetup);
  const [skip, setSkip] = useState("");
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState<"one" | "all" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const first = productIds.slice(0, MAX_PRODUCTS).join(",");
  useEffect(() => {
    let current = true;
    if (!first) {
      setRows([]);
      return;
    }
    productsApi
      .labels(first.split(","))
      .then((data) => {
        if (!current) return;
        setPharmacyName(data.pharmacyName);
        setRows(data.items.map((product) => ({ product, count: String(startingCount(product)) })));
      })
      .catch((err) => {
        if (!current) return;
        setRows([]);
        setError(err instanceof Error ? err.message : "Couldn't load the labels");
      });
    return () => {
      current = false;
    };
  }, [first]);

  const sizes = sizesFor(setup.on);
  const size = sizes.find((s) => s.id === setup.size) ?? sizes[0]!;
  const withCode = setup.parts.includes("barcode");
  const list = useMemo(() => rows ?? [], [rows]);
  const total = list.reduce((sum, row) => sum + (badCount(row) ? 0 : countOf(row)), 0);
  const unmarked = list.filter((row) => row.product.ownCode || !row.product.barcode).length;
  const perSheet = size.sheet ? size.sheet.columns * size.sheet.rows : 0;
  const used = readWhole(skip) ?? 0;
  const badSkip = Boolean(size.sheet) && !(used >= 0 && used < perSheet);

  function change(next: Partial<LabelSetup>) {
    const merged = { ...setup, ...next };
    setSetup(merged);
    saveSetup(merged);
  }

  async function addProduct(id: string) {
    setPicking(false);
    try {
      const data = await productsApi.labels([id]);
      setPharmacyName(data.pharmacyName);
      setRows((now) => [
        ...(now ?? []),
        ...data.items.map((product) => ({ product, count: String(startingCount(product)) })),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't add that product");
    }
  }

  async function print(what: "one" | "all") {
    setBusy(what);
    setError(null);
    try {
      let wanted = list.filter((row) => countOf(row) > 0);
      if (what === "one") wanted = (wanted.length ? wanted : list).slice(0, 1);
      const bare = withCode && canMake ? wanted.filter((row) => !row.product.barcode).map((row) => row.product.id) : [];
      if (bare.length) {
        const { codes, skipped } = await productsApi.makeBarcodes(bare);
        const made = new Map(codes.map((row) => [row.productId, row]));
        const withMade = (row: Row): Row => {
          const code = made.get(row.product.id);
          return code ? { ...row, product: { ...row.product, barcode: code.code, ownCode: code.made } } : row;
        };
        wanted = wanted.map(withMade);
        setRows((now) => (now ?? []).map(withMade));
        if (codes.length) onMade?.();
        if (skipped.length) {
          // The others still print; these would come out without the barcode they were meant to carry.
          const left = new Set(skipped.map((row) => row.productId));
          wanted = wanted.filter((row) => !left.has(row.product.id));
          setError(`${skipped.map((row) => row.message).join(". ")}. ${wanted.length ? "The other labels were sent to print." : "Nothing was printed."}`);
          if (wanted.length === 0) return;
        }
      }
      await printLabels({
        rows: wanted.map((row) => ({ product: row.product, count: what === "one" ? 1 : countOf(row) })),
        size,
        parts: setup.parts,
        pharmacyName,
        skip: size.sheet ? used : 0,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't print the labels");
    } finally {
      setBusy(null);
    }
  }

  const previewScale = Math.min(PREVIEW_PX.width / size.width, PREVIEW_PX.height / size.height);
  const shown = (list.some((row) => countOf(row) > 0) ? list.filter((row) => countOf(row) > 0) : list).slice(0, 2);
  const tooLong = withCode
    ? list.filter((row) => row.product.barcode && moduleWidth(row.product.barcode, size.width) === null)
    : [];

  return (
    <>
      <Modal
        open
        size="xl"
        onClose={onClose}
        canDismiss={busy === null}
        title="Print labels"
        description={
          rows === null
            ? "Loading…"
            : unmarked > 0 && unmarked === list.length
              ? `${plural(list.length, "product")} without a barcode on the pack`
              : plural(list.length, "product")
        }
        footer={
          <ModalFooter className={css.foot}>
            <span className={css.total} aria-live="polite">
              {plural(total, "label")}
              {total > MAX_LABELS ? `. Print ${MAX_LABELS.toLocaleString(DISPLAY_LOCALE)} or fewer at a time` : ""}
            </span>
            <ModalButton onClick={() => void print("one")} loading={busy === "one"} disabled={busy !== null || list.length === 0 || badSkip}>
              Print one to test
            </ModalButton>
            <ModalButton
              variant="primary"
              onClick={() => void print("all")}
              loading={busy === "all"}
              disabled={busy !== null || total === 0 || total > MAX_LABELS || badSkip || list.some(badCount)}
            >
              <IconPrinter size={15} aria-hidden />
              Print {plural(total, "label")}
            </ModalButton>
          </ModalFooter>
        }
      >
        {error ? (
          <div className={record.sheetAlert}>
            <Alert variant="error">{error}</Alert>
          </div>
        ) : null}
        <div className={css.columns}>
          <div className={css.main}>
            <div className={record.card}>
              <div className={css.tableScroll}>
                <table className={css.table}>
                  <thead>
                    <tr>
                      <th scope="col">Product</th>
                      <th scope="col">Barcode</th>
                      <th scope="col" className={css.end}>
                        Labels
                      </th>
                      <th scope="col">
                        <span className={record.srOnly}>Remove</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((row) => (
                      <tr key={row.product.id}>
                        <td>
                          <span className={css.name}>{row.product.name}</span>
                          <span className={css.sub}>
                            {[
                              row.product.about,
                              row.product.qtyOnHand === null ? null : `${row.product.qtyOnHand.toLocaleString(DISPLAY_LOCALE)} in stock`,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                            {row.product.price ? null : <span className={record.warnText}> · No price</span>}
                          </span>
                        </td>
                        <td>
                          {row.product.barcode ?? <span className={record.quiet}>None yet</span>}
                          {row.product.ownCode ? <span className={`${css.sub} ${css.own}`}>Your own code</span> : null}
                          {row.product.barcode ? null : (
                            <span className={css.sub}>{canMake ? "Gets its own when you print" : "Prints without one"}</span>
                          )}
                        </td>
                        <td className={css.end}>
                          <input
                            className={css.count}
                            inputMode="numeric"
                            aria-label={`Labels for ${row.product.name}`}
                            aria-invalid={badCount(row) || undefined}
                            value={row.count}
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) =>
                              setRows((now) =>
                                (now ?? []).map((r) => (r.product.id === row.product.id ? { ...r, count: e.target.value } : r)),
                              )
                            }
                          />
                        </td>
                        <td className={css.remove}>
                          <button
                            type="button"
                            className={record.iconButton}
                            aria-label={`Remove ${row.product.name}`}
                            onClick={() => setRows((now) => (now ?? []).filter((r) => r.product.id !== row.product.id))}
                          >
                            <IconX size={14} aria-hidden />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {rows !== null && list.length === 0 ? <p className={record.empty}>Add a product to print its label.</p> : null}
              {rows === null ? <p className={record.empty}>Loading the products…</p> : null}
            </div>
            {list.some(badCount) ? (
              <p className={`${record.hint} ${record.hintError}`} role="alert">
                Up to {MAX_PER_PRODUCT} labels for one product.
              </p>
            ) : null}
            {productIds.length > MAX_PRODUCTS ? (
              <p className={record.hint}>Only the first {MAX_PRODUCTS} products are here. Print the rest after these.</p>
            ) : null}
            <button
              type="button"
              className={`${record.smallButton} ${css.add}`}
              disabled={list.length >= MAX_PRODUCTS}
              onClick={() => setPicking(true)}
            >
              <IconPlus size={15} aria-hidden />
              Add a product
            </button>

            <div className={record.two}>
              <SelectField
                label="Label size"
                className={record.select}
                fullWidth
                value={size.id}
                onChange={(id) => change({ size: id })}
                options={sizes.map((s) => ({ value: s.id, label: s.label }))}
              />
              <SelectField
                label="Print on"
                className={record.select}
                fullWidth
                value={setup.on}
                onChange={(on) => change({ on: on as PrintOn, size: sizesFor(on as PrintOn)[0]!.id })}
                options={[
                  { value: "roll", label: "Label printer" },
                  { value: "sheet", label: "A4 sticker sheets" },
                ]}
              />
              {size.sheet ? (
                <BoxField
                  label="Stickers already used"
                  inputMode="numeric"
                  placeholder="0"
                  value={skip}
                  error={badSkip ? `A sheet holds ${perSheet}` : null}
                  onValue={setSkip}
                />
              ) : null}
            </div>

            <div>
              <span className={record.label} id="label-parts">
                Show on the label
              </span>
              <div className={record.chips} role="group" aria-labelledby="label-parts">
                {LABEL_PARTS.map((part) => {
                  const on = setup.parts.includes(part.id);
                  return (
                    <button
                      key={part.id}
                      type="button"
                      className={record.chip}
                      aria-pressed={on}
                      // An empty label isn't worth printing, so the last one stays on.
                      disabled={on && setup.parts.length === 1}
                      onClick={() =>
                        change({
                          parts: on
                            ? setup.parts.filter((id) => id !== part.id)
                            : LABEL_PARTS.map((p) => p.id).filter((id) => id === part.id || setup.parts.includes(id)),
                        })
                      }
                    >
                      {part.label}
                    </button>
                  );
                })}
              </div>
              {setup.parts.includes("expiry") && list.some((row) => !row.product.expiryDate) ? (
                <p className={record.hint}>A product held in batches with different dates prints without an expiry.</p>
              ) : null}
              {tooLong.length ? (
                <p className={`${record.hint} ${record.hintWarn}`} role="status">
                  The barcode of {tooLong[0]!.product.name} is too long for this label. Pick a wider one.
                </p>
              ) : null}
            </div>
          </div>

          <div className={css.preview}>
            <span className={css.previewTitle}>Preview</span>
            {shown.map((row) => (
              <div key={row.product.id} className={css.sticker} role="img" aria-label={`Label for ${row.product.name}`}>
                <LabelFace
                  product={row.product}
                  size={size}
                  parts={setup.parts}
                  pharmacyName={pharmacyName}
                  mm={(n) => `${(n * previewScale).toFixed(2)}px`}
                />
              </div>
            ))}
            <p className={css.previewNote}>
              {size.sheet
                ? "Print at 100% size, with margins off, or the stickers won't line up."
                : "Codes made here start with 20, kept for use inside a shop, so they never clash with a maker’s barcode."}
            </p>
          </div>
        </div>
      </Modal>
      {picking ? (
        <ProductPickDialog
          title="Add a product"
          taken={list.map((row) => row.product.id)}
          onPick={(product) => void addProduct(product.id)}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </>
  );
}
