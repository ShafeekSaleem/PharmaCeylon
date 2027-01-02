"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { DISPLAY_LOCALE, formatDayMonth, formatDisplayDate } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconBarcodeScan, IconBox, IconClock, IconShoppingBag, IconTag } from "@/components/icons";
import { RowMenu } from "@/components/ui";
import { formatMoney } from "@/lib/money";
import type { Metric } from "../../customers/components/metric-strip";
import { productsApi } from "../api/products-api";
import type { Product, ProductDetail, ProductPrices } from "../types";
import { scheduleBadge } from "../utils/list-cells";
import { barcodeSays, countUnits, perUnit } from "../utils/product-words";
import { ScanBarcodeDialog } from "./scan-barcode-dialog";
import css from "./product-record.module.css";

export function Card({
  title,
  sub,
  action,
  children,
}: {
  title: string;
  sub?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={css.card}>
      <div className={css.cardHead}>
        <div className={css.cardHeadText}>
          <h3 className={css.cardTitle}>{title}</h3>
          {sub ? <p className={css.cardSub}>{sub}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function CardRow({
  title,
  sub,
  subTone,
  end,
  endSub,
  icon,
}: {
  title: ReactNode;
  sub?: ReactNode;
  subTone?: "warn";
  end?: ReactNode;
  endSub?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className={css.row}>
      {icon ? <span className={css.rowIcon}>{icon}</span> : null}
      <div className={css.rowMain}>
        <span className={css.rowTitle}>{title}</span>
        {sub ? <span className={`${css.rowSub}${subTone ? ` ${css.warnText}` : ""}`}>{sub}</span> : null}
      </div>
      {end || endSub ? (
        <div className={css.rowEnd}>
          {end}
          {endSub ? <span className={css.rowSub}>{endSub}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

/** Rx · II B, Controlled · III or OTC for a medicine; nothing for anything else. */
export function SaleClassPill({
  product,
}: {
  product: Pick<Product, "isControlled" | "requiresPrescription" | "schedule">;
}) {
  const info = scheduleBadge(product);
  if (info.kind === "otc") return <span className={`${css.pill} ${css.pillGrey}`}>OTC</span>;
  return (
    <span className={`${css.pill}${info.kind === "controlled" ? ` ${css.pillGrey}` : ""}`} title={info.description}>
      {info.label}
    </span>
  );
}

/** What this branch charges, its margin, what is on the shelf and how fast it sells. */
export function productMetrics(detail: ProductDetail, prices: ProductPrices | null, branchId: string | null): Metric[] {
  const { product, insights } = detail;
  const here = prices?.branches.find((b) => b.branchId === branchId);
  const price = here?.price ?? prices?.sellingPrice ?? null;
  const margin = here ? here.marginPercent : prices?.marginPercent;
  const sold = insights?.sold30Days;
  return [
    {
      label: "Price",
      value: price ? formatMoney(price) : "No price yet",
      sub: [perUnit(product.unit), margin === null || margin === undefined ? null : `${margin}% margin`]
        .filter(Boolean)
        .join(" · "),
      icon: <IconTag size={15} />,
    },
    {
      label: "In stock here",
      value: detail.qtyOnHand === null ? "—" : detail.qtyOnHand.toLocaleString(DISPLAY_LOCALE),
      sub:
        detail.qtyOnHand === null
          ? "Pick a branch"
          : detail.stockStatus === "out"
            ? "Out of stock"
            : `${detail.stockStatus === "low" ? "Low · reorder" : "Reorder"} at ${product.reorderLevel.toLocaleString(DISPLAY_LOCALE)}`,
      alert: detail.stockStatus === "out",
      warn: detail.stockStatus === "low",
      icon: <IconBox size={15} />,
    },
    {
      label: "Sold in 30 days",
      value: sold ? sold.units.toLocaleString(DISPLAY_LOCALE) : "—",
      sub: sold ? (sold.amount === null ? undefined : formatMoney(sold.amount)) : "Pick a branch",
      icon: <IconShoppingBag size={15} />,
    },
  ];
}

/** "21 days", and the day it runs out at the pace it has been selling. */
export function daysLeftMetric(detail: ProductDetail, branchId: string | null): Metric {
  const days = detail.insights?.branches.find((b) => b.branchId === branchId)?.daysLeft ?? null;
  const icon = <IconClock size={15} />;
  const label = "Days of stock left";
  if (!detail.qtyOnHand) return { label, value: "—", sub: detail.qtyOnHand === 0 ? "Nothing to sell" : "Pick a branch", icon };
  if (days === null) return { label, value: "—", sub: "No sales in 30 days", icon };
  if (days > 365) return { label, value: "Over a year", sub: "At the pace it sells", icon };
  const out = new Date(Date.now() + days * 86_400_000).toISOString();
  return {
    label,
    value: `${days} ${days === 1 ? "day" : "days"}`,
    sub: `Runs out about ${formatDayMonth(out)}`,
    warn: days <= 30,
    icon,
  };
}

const marginText = (margin: number | null) => (margin === null ? null : `${margin}% margin`);

function setLine(set: ProductPrices["set"]): string {
  if (!set) return "Charged wherever a branch has no price of its own";
  return `Since ${formatDisplayDate(set.at)}${set.by ? `, set by ${set.by}` : ""}`;
}

export function PriceCard({ prices, onChange }: { prices: ProductPrices; onChange: (() => void) | null }) {
  const own = prices.branches.filter((b) => b.ownPrice !== null);
  const shelf = prices.branches.filter((b) => b.stockPrices.some((p) => p !== b.price));
  return (
    <Card
      title="Price"
      sub={`${capital(perUnit(prices.unit))}${prices.maxRetailPrice ? ` · NMRA maximum ${formatMoney(prices.maxRetailPrice)}` : ""}`}
      action={
        onChange ? (
          <button type="button" className={css.headButton} onClick={onChange}>
            {prices.sellingPrice ? "Change price" : "Set a price"}
          </button>
        ) : undefined
      }
    >
      <CardRow
        title="Every branch"
        sub={setLine(prices.set)}
        end={
          prices.sellingPrice ? (
            <span className={css.rowTitle}>{formatMoney(prices.sellingPrice)}</span>
          ) : (
            <span className={`${css.rowTitle} ${css.warnText}`}>No price yet</span>
          )
        }
        endSub={marginText(prices.marginPercent)}
      />
      {own.map((b) => (
        <CardRow
          key={b.branchId}
          title={b.branchName}
          sub="Its own price"
          end={<span className={css.rowTitle}>{formatMoney(b.ownPrice)}</span>}
          endSub={marginText(b.marginPercent)}
        />
      ))}
      {shelf.map((b) => (
        <CardRow
          key={`shelf-${b.branchId}`}
          title={`On the shelf at ${b.branchName}`}
          subTone="warn"
          sub={
            b.stockPrices.length > 1
              ? "Batches sell at more than one price"
              : "Kept its older price"
          }
          end={<span className={css.rowTitle}>{b.stockPrices.map((p) => formatMoney(p)).join(" and ")}</span>}
        />
      ))}
    </Card>
  );
}

export function BarcodesCard({
  product,
  canEdit,
  onChanged,
}: {
  product: Product;
  canEdit: boolean;
  onChanged: () => void;
}) {
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rows = product.barcodes ?? [];

  async function run(work: Promise<unknown>) {
    setError(null);
    try {
      await work;
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't change that barcode");
    }
  }

  return (
    <Card
      title="Barcodes"
      action={
        canEdit ? (
          <button type="button" className={css.smallButton} onClick={() => setScanning(true)}>
            <IconBarcodeScan size={15} aria-hidden />
            {rows.length ? "Scan another" : "Scan a barcode"}
          </button>
        ) : undefined
      }
    >
      {error ? (
        <div className={css.cardBody}>
          <Alert variant="error">{error}</Alert>
        </div>
      ) : null}
      {rows.length === 0 ? <p className={css.empty}>No barcode yet, so the counter has to search for it by name.</p> : null}
      {rows.map((row) => {
        const says = barcodeSays(row, product);
        return (
          <CardRow
            key={row.id}
            title={row.code}
            sub={`${says.what} · ${says.does}`}
            end={
              <span className={css.rowActions}>
                {row.isPrimary ? <span className={`${css.pill} ${css.pillOk}`}>Main</span> : null}
                {canEdit && !(row.isPrimary && rows.length === 1) ? (
                  <RowMenu
                    label={`barcode ${row.code}`}
                    actions={[
                      ...(row.isPrimary || row.quantity > 1
                        ? []
                        : [{ label: "Make it the main barcode", onClick: () => void run(productsApi.makeMainBarcode(product.id, row.id)) }]),
                      {
                        label: "Remove",
                        danger: true,
                        onClick: () => void run(productsApi.removeBarcode(product.id, row.id)),
                      },
                    ]}
                  />
                ) : null}
              </span>
            }
          />
        );
      })}
      {scanning ? (
        <ScanBarcodeDialog
          product={product}
          onClose={() => setScanning(false)}
          onAdd={async (row) => {
            await productsApi.addBarcode(product.id, row);
            onChanged();
          }}
        />
      ) : null}
    </Card>
  );
}

/** Every branch's stock in one line each: this branch first, then the rest. */
export function BranchStockCard({
  detail,
  branchId,
  orderHref,
}: {
  detail: ProductDetail;
  branchId: string | null;
  orderHref: string | null;
}) {
  const rows = [...(detail.insights?.branches ?? [])].sort(
    (a, b) => Number(b.branchId === branchId) - Number(a.branchId === branchId),
  );
  return (
    <Card
      title="Stock at your branches"
      action={
        orderHref ? (
          <Link href={orderHref} className={css.headLink}>
            Order more
          </Link>
        ) : undefined
      }
    >
      {rows.map((row) => {
        const ordered = row.onOrder > 0 ? `${countUnits(row.onOrder, detail.product.unit)} on order` : null;
        const sub =
          row.qty > 0
            ? row.branchId === branchId && row.nextExpiry
              ? `Next to expire: ${row.nextExpiry.batchNo} on ${formatDisplayDate(row.nextExpiry.expiryDate)}`
              : [`${row.batchCount} ${row.batchCount === 1 ? "batch" : "batches"}`, ordered].filter(Boolean).join(" · ")
            : (ordered ?? "Nothing on order");
        return (
          <CardRow
            key={row.branchId}
            title={row.branchName}
            sub={sub}
            end={
              <span className={`${css.rowTitle}${row.qty > 0 ? "" : ` ${css.dangerText}`}`}>
                {row.qty.toLocaleString(DISPLAY_LOCALE)}
              </span>
            }
            endSub={row.qty > 0 ? daysLeftText(row.daysLeft) : "Out of stock"}
          />
        );
      })}
    </Card>
  );
}

export function daysLeftText(days: number | null): string | null {
  if (days === null) return null;
  if (days > 365) return "over a year";
  return `about ${days} ${days === 1 ? "day" : "days"}`;
}

function capital(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}
