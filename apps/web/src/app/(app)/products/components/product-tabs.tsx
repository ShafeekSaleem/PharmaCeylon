"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { DISPLAY_LOCALE, formatDisplayDate, formatDisplayDateTime } from "@pharmaceylon/shared";
import { IconBox, IconEdit, IconTag } from "@/components/icons";
import { FilterChips } from "@/components/ui";
import { formatMoney } from "@/lib/money";
import type { PriceChange, ProductDetail } from "../types";
import { activityLines, type ActivityLine } from "../utils/activity";
import { formatMovementReference, formatMovementType } from "../utils/format";
import { Card } from "./product-cards";
import css from "./product-record.module.css";

/** This branch's batches in the order they sell, with what each cost and sells for. */
export function BatchesCard({ detail, action }: { detail: ProductDetail; action?: ReactNode }) {
  const held = detail.batches.filter((b) => b.qtyOnHand > 0).sort((a, b) => a.fefoPriority - b.fefoPriority);
  const seesCost = held.some((b) => b.costPrice !== null);
  const first = held.find((b) => !b.expired);
  return (
    <Card title="Batches here" sub={detail.branchName ?? undefined} action={action}>
      {held.length === 0 ? (
        <p className={css.empty}>{detail.qtyOnHand === null ? "Pick a branch to see its batches." : "Nothing on the shelf at this branch."}</p>
      ) : (
        <div className={css.tableWrap}>
          <table className={css.table}>
            <thead>
              <tr>
                <th scope="col">Batch</th>
                <th scope="col">Expires</th>
                <th scope="col" className={css.end}>
                  Left
                </th>
                {seesCost ? (
                  <th scope="col" className={css.end}>
                    Cost
                  </th>
                ) : null}
                <th scope="col" className={css.end}>
                  Price
                </th>
              </tr>
            </thead>
            <tbody>
              {held.map((b) => (
                <tr key={b.id}>
                  <td>
                    <span className={css.strong}>{b.batchNo}</span>{" "}
                    {b.id === first?.id ? <span className={`${css.pill} ${css.pillAccent}`}>Sells first</span> : null}
                  </td>
                  <td className={b.expired ? css.dangerText : b.nearExpiry ? css.warnText : undefined}>
                    {formatDisplayDate(b.expiryDate)}
                    {b.expired ? " · expired" : ""}
                  </td>
                  <td className={css.end}>{b.qtyOnHand.toLocaleString(DISPLAY_LOCALE)}</td>
                  {seesCost ? <td className={css.end}>{amount(b.costPrice)}</td> : null}
                  <td className={css.end}>{amount(b.sellingPrice)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/** The last movements at this branch; the ledger has every one. */
export function MovementsCard({ detail, ledgerHref }: { detail: ProductDetail; ledgerHref: string | null }) {
  return (
    <Card
      title="Last movements here"
      sub={detail.branchName ?? undefined}
      action={
        ledgerHref ? (
          <Link href={ledgerHref} className={css.headLink}>
            See all
          </Link>
        ) : undefined
      }
    >
      {detail.movements.length === 0 ? (
        <p className={css.empty}>{detail.qtyOnHand === null ? "Pick a branch to see its movements." : "Nothing has come in or gone out yet."}</p>
      ) : (
        <div className={css.tableWrap}>
          <table className={css.table}>
            <thead>
              <tr>
                <th scope="col">What</th>
                <th scope="col">Batch</th>
                <th scope="col" className={css.end}>
                  Change
                </th>
                <th scope="col" className={css.end}>
                  Left
                </th>
                <th scope="col">When</th>
              </tr>
            </thead>
            <tbody>
              {detail.movements.map((m) => (
                <tr key={m.id}>
                  <td title={formatMovementReference(m.referenceType, m.referenceId, m.reason)}>
                    <span className={css.strong}>{formatMovementType(m.movementType)}</span>
                  </td>
                  <td>{m.batchNo ?? "—"}</td>
                  <td className={css.end}>
                    {m.qtyDelta > 0 ? "+" : ""}
                    {m.qtyDelta.toLocaleString(DISPLAY_LOCALE)}
                  </td>
                  <td className={css.end}>{m.balanceAfter.toLocaleString(DISPLAY_LOCALE)}</td>
                  <td>
                    {formatDisplayDateTime(m.occurredAt)}
                    {m.actorName ? <span className={css.rowSub}>{m.actorName}</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/** The heading says LKR once; the column is figures only. */
function amount(value: string | null): string {
  return formatMoney(value, { currency: "" }).trim();
}

const ICONS = { price: <IconTag size={15} />, stock: <IconBox size={15} />, product: <IconEdit size={15} /> };
type Kind = "all" | ActivityLine["kind"];
const SHOWN = 25;

export function ActivityCard({
  detail,
  changes,
  only,
}: {
  detail: ProductDetail;
  changes: PriceChange[];
  /** The Prices tab shows price changes alone. */
  only?: ActivityLine["kind"];
}) {
  const [kind, setKind] = useState<Kind>("all");
  const [shown, setShown] = useState(SHOWN);
  const every = activityLines(detail.history, changes);
  const lines = every.filter((line) => (only ? line.kind === only : kind === "all" || line.kind === kind));
  return (
    <>
      {only ? null : (
        <FilterChips<Kind>
          label="Kind of activity"
          active={kind}
          onChange={(next) => {
            setKind(next);
            setShown(SHOWN);
          }}
          chips={[
            { id: "all", label: "All" },
            { id: "price", label: "Prices" },
            { id: "stock", label: "Stock" },
            { id: "product", label: "Details" },
          ]}
        />
      )}
      <Card title={only === "price" ? "Price changes" : "What happened"}>
        {lines.length === 0 ? <p className={css.empty}>Nothing recorded yet.</p> : null}
        {lines.slice(0, shown).map((line) => (
          <div key={line.id} className={css.row}>
            <span className={css.rowIcon}>{ICONS[line.kind]}</span>
            <div className={css.rowMain}>
              <span className={css.rowTitle} title={line.what}>
                {line.what}
              </span>
              {line.detail ? (
                <span className={css.rowSub} title={line.detail}>
                  {line.detail}
                </span>
              ) : null}
            </div>
            <div className={css.rowEnd}>
              <span className={css.rowSub}>{line.who}</span>
              <span className={css.rowSub}>{formatDisplayDateTime(line.at)}</span>
            </div>
          </div>
        ))}
        {lines.length > shown ? (
          <div className={`${css.row} ${css.rowQuiet}`}>
            <button type="button" className={css.headButton} onClick={() => setShown((n) => n + SHOWN)}>
              Show older
            </button>
          </div>
        ) : null}
      </Card>
    </>
  );
}
