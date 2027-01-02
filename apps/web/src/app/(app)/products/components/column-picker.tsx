"use client";

import { Modal, ModalButton, ModalFooter } from "@/components/ui";
import { columnMeta, defaultColumns } from "../constants";
import type { ColumnKey, ProductScope } from "../types";
import { Toggle } from "./product-edit-form";

export function ColumnPicker({
  open,
  scope,
  visible,
  onChange,
  onClose,
}: {
  open: boolean;
  scope: ProductScope;
  visible: Set<ColumnKey>;
  onChange: (next: Set<ColumnKey>) => void;
  onClose: () => void;
}) {
  return (
    <Modal
      open={open}
      size="sm"
      title="Columns"
      description="Kept for this device"
      onClose={onClose}
      footer={
        <ModalFooter>
          <ModalButton onClick={() => onChange(defaultColumns(scope))}>Use the usual ones</ModalButton>
          <ModalButton variant="primary" onClick={onClose}>
            Done
          </ModalButton>
        </ModalFooter>
      }
    >
      <div>
        {columnMeta(scope)
          .filter((c) => c.hideable)
          .map((col) => (
            <Toggle
              key={col.key}
              title={col.label}
              checked={visible.has(col.key)}
              onChange={(on) => {
                const next = new Set(visible);
                if (on) next.add(col.key);
                else next.delete(col.key);
                onChange(next);
              }}
            />
          ))}
      </div>
    </Modal>
  );
}
