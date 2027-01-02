"use client";

import { IconArchive, IconPlus } from "@/components/icons";
import detailCss from "../product-detail.module.css";

/**
 * Shown on a register medicine the shop doesn't sell yet. Adding it opens the same short form as
 * everywhere else, so it arrives with a price and a barcode.
 */
export function ProductReferenceNotice({ name, onAdd }: { name: string; onAdd: (() => void) | null }) {
  return (
    <div className={detailCss.referenceNotice} role="status">
      <span className={detailCss.referenceNoticeIcon}>
        <IconArchive size={16} />
      </span>
      <div className={detailCss.referenceNoticeBody}>
        <strong>On the NMRA register only.</strong> {name} isn&apos;t one of your products yet, so it isn&apos;t in stock,
        purchasing or at the counter.
      </div>
      {onAdd ? (
        <button type="button" className={detailCss.referenceNoticeBtn} onClick={onAdd}>
          <IconPlus size={14} />
          Add to my products
        </button>
      ) : null}
    </div>
  );
}
