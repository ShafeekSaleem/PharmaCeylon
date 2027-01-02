"use client";

import { useRef, useState } from "react";
import { IconAlertTriangle } from "@/components/icons";
import { Modal, ModalButton, ModalFooter } from "@/components/ui";
import { ApiError } from "@/lib/api-error";
import { productsApi, type NewBarcode } from "../api/products-api";
import type { Product } from "../types";
import { boughtIn, readWhole, unitPlural, unitWord } from "../utils/product-words";
import { BoxField, ScanField } from "./product-fields";
import css from "./product-record.module.css";

type Owner = { id: string; name: string };

/**
 * Scan one more code for a product, and say what it is on: one unit, or a pack of them. A code
 * that belongs to another product changes nothing until the person says to move it.
 */
export function ScanBarcodeDialog({
  product,
  staged = [],
  onAdd,
  onClose,
}: {
  product: Pick<Product, "id" | "unit" | "barcodes"> & { unitsPerPack?: number | null; packLabel?: string | null };
  /** Codes added in a form that isn't saved yet. */
  staged?: string[];
  onAdd: (row: Required<Omit<NewBarcode, "label">> & { label: null }) => Promise<void> | void;
  onClose: () => void;
}) {
  const pack = product.unitsPerPack ?? 1;
  const [code, setCode] = useState("");
  const [on, setOn] = useState<"one" | "pack" | "other">("one");
  const [other, setOther] = useState("");
  const [owner, setOwner] = useState<Owner | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const scanRef = useRef<HTMLInputElement>(null);

  const quantity = on === "one" ? 1 : on === "pack" ? pack : readWhole(other);

  async function add(raw: string, moveHere = false) {
    const scanned = raw.trim();
    setError(null);
    if (!scanned) {
      setError("Scan or type a barcode");
      scanRef.current?.focus();
      return;
    }
    if (quantity === null || !(quantity >= 1)) {
      setError("Say how many the pack holds first");
      return;
    }
    if (staged.includes(scanned)) {
      setError("You have already added that one");
      return;
    }
    setBusy(true);
    try {
      if (!moveHere) {
        const { match } = await productsApi.lookup(scanned);
        if (match?.product.id === product.id && !staged.length && (product.barcodes ?? []).some((b) => b.code === match.code)) {
          setError("This product already has that barcode");
          return;
        }
        // A register row nobody sells doesn't hold a code back.
        if (match && match.product.id !== product.id && match.product.rangeStatus === "RANGED") {
          setOwner(match.product);
          return;
        }
      }
      await onAdd({ code: scanned, quantity, label: null, moveHere });
      onClose();
    } catch (err) {
      const taken = err instanceof ApiError && err.code === "BARCODE_TAKEN" ? ((err.body as { owner?: Owner } | undefined)?.owner ?? null) : null;
      if (taken) setOwner(taken);
      else setError(err instanceof Error ? err.message : "Couldn't add that barcode");
    } finally {
      setBusy(false);
    }
  }

  const chips = [
    { id: "one" as const, label: `One ${unitWord(product.unit) ?? "unit"}` },
    ...(pack > 1 ? [{ id: "pack" as const, label: boughtIn(product) }] : []),
    { id: "other" as const, label: pack > 1 ? "Other pack" : "A pack" },
  ];

  return (
    <Modal
      open
      elevated
      onClose={onClose}
      canDismiss={!busy}
      title="Scan another barcode"
      description="The one on the box, or a second code on the same product."
      footer={
        <ModalFooter>
          <ModalButton onClick={onClose} disabled={busy}>
            Cancel
          </ModalButton>
          {owner ? (
            <ModalButton variant="primary" loading={busy} onClick={() => void add(code, true)}>
              Move it here
            </ModalButton>
          ) : (
            <ModalButton variant="primary" loading={busy} onClick={() => void add(code)}>
              Add barcode
            </ModalButton>
          )}
        </ModalFooter>
      }
    >
      <div className={css.stack}>
        <ScanField
          ref={scanRef}
          label="Barcode"
          placeholder="Waiting for a scan"
          value={code}
          error={error}
          onValue={(value) => {
            setCode(value);
            setOwner(null);
            setError(null);
          }}
          onEnter={(value) => void add(value)}
        />
        <div className={css.field}>
          <span className={css.label}>This code is on</span>
          <div className={css.chips} role="group" aria-label="This code is on">
            {chips.map((chip) => (
              <button
                key={chip.id}
                type="button"
                className={css.chip}
                aria-pressed={on === chip.id}
                onClick={() => {
                  setOn(chip.id);
                  setError(null);
                  if (chip.id !== "other") scanRef.current?.focus();
                }}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
        {on === "other" ? (
          <BoxField
            label="How many are in it"
            inputMode="numeric"
            value={other}
            autoFocus
            suffix={unitPlural(product.unit)}
            hint="One scan at the counter adds this many."
            onValue={setOther}
          />
        ) : null}
        {owner ? (
          <div className={`${css.note} ${css.noteDanger}`} role="alert">
            <IconAlertTriangle size={17} aria-hidden />
            <div>
              <strong>That code belongs to {owner.name}.</strong> Check the pack in your hand. Nothing was changed.
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
