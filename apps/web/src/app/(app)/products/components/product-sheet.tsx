"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Alert } from "@/components/alert";
import { IconCheck, IconEdit } from "@/components/icons";
import { Modal, ModalButton, ModalFooter, StatusBadge } from "@/components/ui";
import { MetricStrip } from "../../customers/components/metric-strip";
import { RecordTabs, type RecordTab } from "../../customers/components/record-tabs";
import customersCss from "../../customers/customers.module.css";
import { useProductRecord } from "../hooks/use-product-record";
import { useProductEdit } from "../hooks/use-product-edit";
import type { Product } from "../types";
import { changeLine } from "../utils/edit-model";
import { genericAndMaker, isMedicineRow, soldAs } from "../utils/product-words";
import { ConfirmDialog } from "./confirm-dialog";
import { BarcodesCard, BranchStockCard, PriceCard, SaleClassPill, productMetrics } from "./product-cards";
import { ProductEditForm } from "./product-edit-form";
import { ActivityCard, BatchesCard } from "./product-tabs";
import css from "./product-record.module.css";

type Tab = "overview" | "batches" | "activity";
const PANEL_ID = "product-sheet";

/**
 * A product over the list: price, stock and barcodes first, then its batches and what happened.
 * Edit opens in the same panel, and closing it with changes unsaved asks first.
 */
export function ProductSheet({
  row,
  startEditing = false,
  editOnly = false,
  canManage,
  canPrice,
  orderHref,
  pageHref,
  onClose,
  onChanged,
}: {
  /** The list's row, which names the product while the rest loads. */
  row: Pick<Product, "id" | "name"> & Partial<Product>;
  startEditing?: boolean;
  /** Opened from the product's own page: saving or leaving the edit closes the panel. */
  editOnly?: boolean;
  canManage: boolean;
  canPrice: boolean;
  orderHref: string | null;
  pageHref: string;
  onClose: () => void;
  onChanged: (message?: string) => void;
}) {
  const { detail, prices, changes, error, reload, branchId } = useProductRecord(row.id);
  const [tab, setTab] = useState<Tab>("overview");
  const [notice, setNotice] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<"close" | "view" | null>(null);
  /** Opened by "Edit" on the list: the form starts once the product has loaded, one time. */
  const [pendingEdit, setPendingEdit] = useState(startEditing);

  const edit = useProductEdit({
    canManage,
    onSaved: (message) => {
      onChanged(message);
      if (editOnly) {
        onClose();
        return;
      }
      setNotice(message);
      void reload();
    },
  });
  const mayEdit = canManage || canPrice;
  const product = detail?.product ?? null;

  useEffect(() => {
    if (!pendingEdit || !product || !mayEdit) return;
    setPendingEdit(false);
    edit.start(product, prices);
  }, [edit, mayEdit, pendingEdit, prices, product]);

  function startEdit() {
    if (!product) return;
    setNotice(null);
    edit.start(product, prices);
  }

  function leave(wanted: "close" | "view") {
    if (edit.saving) return;
    const to = editOnly ? "close" : wanted;
    if (edit.editing && edit.words.length > 0) setLeaving(to);
    else if (to === "close") onClose();
    else edit.stop();
  }

  function changedHere() {
    void reload();
    onChanged();
  }

  const shown = product ?? { genericName: null, manufacturer: null, brandName: null, unit: null, ...row };
  const batches = detail?.batches.filter((b) => b.qtyOnHand > 0).length;
  const tabs: RecordTab<Tab>[] = [
    { id: "overview", label: "Overview" },
    { id: "batches", label: "Batches", count: batches },
    { id: "activity", label: "Activity" },
  ];

  const { editing, form, target } = edit;
  const who = genericAndMaker(shown);
  const sold = editing ? null : soldAs(shown);
  const subtitle = who.length ? [...who, sold].filter(Boolean).join(" · ") : sold ? `Sold by the ${sold}` : "";
  return (
    <>
      <Modal
        open
        variant="sheet"
        size="lg"
        onClose={() => leave("close")}
        canDismiss={!edit.saving}
        // A click beside the panel is too easy to make while typing.
        closeOnBackdrop={!editing}
        title={editing ? `Edit ${shown.name}` : shown.name}
        description={subtitle || undefined}
        footer={
          editing && form && target ? (
            <ModalFooter className={css.footLine}>
              <span className={edit.words.length ? css.footStrong : css.footNote} aria-live="polite">
                {changeLine(edit.words)}
              </span>
              <ModalButton onClick={edit.words.length ? edit.undo : () => leave("view")} disabled={edit.saving}>
                {edit.words.length ? "Undo" : "Cancel"}
              </ModalButton>
              <ModalButton
                variant="primary"
                loading={edit.saving}
                disabled={edit.words.length === 0}
                onClick={() => void edit.save()}
              >
                <IconCheck size={15} aria-hidden />
                {edit.words.length > 1 ? `Save ${edit.words.length} changes` : "Save"}
              </ModalButton>
            </ModalFooter>
          ) : (
            <ModalFooter>
              <Link href={pageHref} className={customersCss.sheetLink}>
                Open full page
              </Link>
              {mayEdit ? (
                <ModalButton variant="primary" disabled={!product} onClick={startEdit}>
                  <IconEdit size={15} aria-hidden />
                  Edit
                </ModalButton>
              ) : null}
            </ModalFooter>
          )
        }
      >
        {error ? <Alert variant="error">{error}</Alert> : null}
        {edit.error ? (
          <div className={css.sheetAlert}>
            <Alert variant="error">{edit.error}</Alert>
          </div>
        ) : null}
        {!detail && !error ? (
          <p className={css.quiet} role="status">
            Loading product…
          </p>
        ) : null}

        {editing && form && target ? (
          <ProductEditForm
            product={target.product}
            prices={target.prices}
            form={form}
            saved={target.saved}
            errors={edit.errors}
            branchId={branchId}
            canManage={canManage}
            canPrice={canPrice}
            onChange={edit.change}
            onAliasesChanged={() => void edit.refreshProduct()}
          />
        ) : detail && product && !pendingEdit ? (
          <>
            {notice ? (
              <div className={css.sheetAlert}>
                <Alert variant="success" onClose={() => setNotice(null)}>
                  {notice}
                </Alert>
              </div>
            ) : null}
            <div className={customersCss.sheetHead}>
              <span className={customersCss.sheetState}>
                {product.isActive ? (
                  <span className={customersCss.paid}>
                    <span className={customersCss.paidDot} aria-hidden />
                    Selling
                  </span>
                ) : (
                  <StatusBadge status="inactive" label="Not selling" />
                )}
                {isMedicineRow(product) ? <SaleClassPill product={product} /> : null}
              </span>
            </div>
            <RecordTabs label="Product details" tabs={tabs} active={tab} panelId={PANEL_ID} onChange={setTab} />
            <div
              id={PANEL_ID}
              role="tabpanel"
              aria-labelledby={`${PANEL_ID}-${tab}`}
              className={customersCss.sheetPanel}
            >
              {tab === "overview" ? (
                <>
                  <MetricStrip metrics={productMetrics(detail, prices, branchId)} />
                  {prices ? <PriceCard prices={prices} onChange={canPrice ? startEdit : null} /> : null}
                  <BarcodesCard product={product} canEdit={canManage} onChanged={changedHere} />
                  <BranchStockCard detail={detail} branchId={branchId} orderHref={orderHref} />
                </>
              ) : null}
              {tab === "batches" ? <BatchesCard detail={detail} /> : null}
              {tab === "activity" ? <ActivityCard detail={detail} changes={changes} /> : null}
            </div>
          </>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={leaving !== null}
        title="Leave without saving?"
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        onCancel={() => setLeaving(null)}
        onConfirm={() => {
          const to = leaving;
          setLeaving(null);
          edit.stop();
          if (to === "close") onClose();
        }}
      >
        <p>{changeLine(edit.words)} and not saved yet.</p>
      </ConfirmDialog>
    </>
  );
}
