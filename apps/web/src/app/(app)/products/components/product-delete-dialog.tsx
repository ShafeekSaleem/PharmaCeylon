"use client";

import { Alert } from "@/components/alert";
import type { useProductDelete } from "../hooks/use-product-delete";
import css from "../products.module.css";
import { ConfirmDialog } from "./confirm-dialog";

export function ProductDeleteDialog({ remove }: { remove: ReturnType<typeof useProductDelete> }) {
  return (
    <ConfirmDialog
      open={remove.target !== null}
      title="Delete product?"
      confirmLabel="Delete"
      loading={remove.deleting}
      onCancel={() => {
        if (!remove.deleting) remove.cancel();
      }}
      onConfirm={() => void remove.confirm()}
    >
      {remove.error ? (
        <Alert variant="error" className={css.modalAlert}>
          {remove.error}
        </Alert>
      ) : null}
      <p>
        Permanently delete <strong>{remove.target?.name}</strong> ({remove.target?.sku})?
      </p>
      <p className={css.confirmDialogHint}>
        This can&apos;t be undone. A product with stock, sales or orders can&apos;t be deleted. Turn off Selling in Edit
        instead.
      </p>
    </ConfirmDialog>
  );
}
