"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  formatDayMonth,
  type CustomerLoyaltyResponse,
  type RecordCustomerPaymentResult,
} from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconFileText, IconX } from "@/components/icons";
import { ActionButton, StatusBadge } from "@/components/ui";
import { saleHref } from "@/lib/sale-href";
import { useCustomerProfile } from "../hooks/use-customers";
import { loyaltyApi } from "../loyalty/loyalty-api";
import { formatPoints } from "../loyalty/loyalty-display";
import { TierBadge } from "../loyalty/tier-badge";
import { TierProgress } from "../loyalty/tier-progress";
import { unpaidSales } from "../payments/payments-display";
import { TakePaymentDialog } from "../payments/take-payment-dialog";
import { formatDate, formatMoney } from "../utils";
import { isActivePrescription, prescriptionValidity } from "./customer-history";
import css from "../customers.module.css";

const LAST_PURCHASES = 3;
const ACTIVE_PRESCRIPTIONS = 3;

/**
 * A customer beside the list, as a sale opens on Sales history: what staff ask first (what they
 * owe, their points, what they take and bought last) without losing the place in the list. The
 * full page has the rest.
 */
export function CustomerPanel({
  customerId,
  canSeeRewards,
  seesSpend,
  canCollect,
  onClose,
  onPaid,
}: {
  customerId: string;
  canSeeRewards: boolean;
  /** The 12-month spend behind a tier is for managers and the owner. */
  seesSpend: boolean;
  canCollect: boolean;
  onClose: () => void;
  onPaid: (result: RecordCustomerPaymentResult) => void;
}) {
  const { profile, loading, error, reload } = useCustomerProfile(customerId);
  const [rewards, setRewards] = useState<CustomerLoyaltyResponse | null>(null);
  const [paying, setPaying] = useState(false);
  /** Bumped after a payment here: a paid credit sale can earn points. */
  const [paid, setPaid] = useState(0);

  useEffect(() => {
    if (!canSeeRewards) return;
    let live = true;
    // Rewards only add to the panel: without them the rest still opens.
    loyaltyApi
      .customer(customerId)
      .then((res) => live && setRewards(res))
      .catch(() => live && setRewards(null));
    return () => {
      live = false;
    };
  }, [customerId, canSeeRewards, paid]);

  if (!profile) {
    return (
      <div className={css.panelCard}>
        <div className={css.panelHead}>
          <span className={css.panelTitle}>{loading ? "Loading customer…" : "Customer"}</span>
          <CloseButton onClose={onClose} />
        </div>
        {error ? (
          <div className={css.panelBody}>
            <Alert variant="error">{error}</Alert>
          </div>
        ) : null}
      </div>
    );
  }

  const { customer, account, stats } = profile;
  const member = rewards?.member?.status === "active" ? rewards.member : null;
  const owes = Number(account?.owes ?? 0) > 0;
  const prescriptions = profile.prescriptions.filter((rx) => isActivePrescription(rx));
  const purchases = profile.sales.slice(0, LAST_PURCHASES);
  const lastPosted = profile.sales.find((sale) => sale.status === "posted");

  return (
    <section className={css.panelCard} aria-label={customer.fullName}>
      <header className={css.panelHead}>
        <div className={css.panelWho}>
          <span className={css.panelTitleRow}>
            <h2 className={css.panelTitle}>{customer.fullName}</h2>
            <TierBadge tier={member?.tier} />
            {customer.isActive ? null : <StatusBadge status="inactive" label="Inactive" />}
          </span>
          <span className={css.panelSub}>
            {[customer.phone, customer.email].filter(Boolean).join(" · ") || "No contact details"}
          </span>
        </div>
        <CloseButton onClose={onClose} />
      </header>

      <div className={css.panelBody}>
        {customer.notes ? <CustomerNotes notes={customer.notes} /> : null}
        <dl className={css.tiles}>
          {account ? (
            <Tile
              label="Owes"
              value={formatMoney(account.owes)}
              sub={account.creditLimit ? `of ${formatMoney(account.creditLimit)} limit` : undefined}
            />
          ) : null}
          {member ? (
            <Tile
              label="Points"
              value={formatPoints(member.pointsBalance)}
              sub={`worth ${formatMoney(member.pointsValue)}`}
            />
          ) : null}
          {member && seesSpend ? (
            <Tile
              label="Spend, 12 months"
              value={formatMoney(member.qualifyingSpend)}
              sub={`${member.qualifyingVisits} ${member.qualifyingVisits === 1 ? "visit" : "visits"}`}
            />
          ) : (
            <Tile
              label="Bought in all"
              value={formatMoney(stats.lifetimeValue)}
              sub={`${stats.postedSaleCount} ${stats.postedSaleCount === 1 ? "purchase" : "purchases"}`}
            />
          )}
          <Tile
            label="Last visit"
            value={stats.lastPurchaseAt ? formatDate(stats.lastPurchaseAt) : "Never"}
            sub={lastPosted?.branch.name}
          />
        </dl>
        {member && seesSpend ? <TierProgress member={member} /> : null}

        {prescriptions.length > 0 ? (
          <div className={css.panelSection}>
            <h3 className={css.sectionTitle}>Active prescriptions</h3>
            {prescriptions.slice(0, ACTIVE_PRESCRIPTIONS).map((rx) => {
              const { label, tone } = prescriptionValidity(rx);
              return (
                <div key={rx.id} className={css.panelRow}>
                  <span className={css.panelRowMain}>
                    {rx.rxNumber} · Dr {rx.doctorName}
                  </span>
                  <span className={tone === "soon" ? css.runsOut : undefined}>{label}</span>
                </div>
              );
            })}
          </div>
        ) : null}

        <div className={css.panelSection}>
          <h3 className={css.sectionTitle}>Last purchases</h3>
          {purchases.length === 0 ? <p className={css.muted}>Nothing bought yet.</p> : null}
          {purchases.map((sale) => (
            <div key={sale.id} className={css.panelRow}>
              <span className={css.panelRowMain}>
                {formatDayMonth(sale.soldAt)} ·{" "}
                <Link href={saleHref(sale.id)} className={css.quietLink}>
                  {sale.invoiceNo}
                </Link>
              </span>
              <span className={css.amount}>{formatMoney(sale.grandTotal)}</span>
            </div>
          ))}
        </div>
      </div>

      <footer className={css.panelFoot}>
        <Link href={`/customers/${customer.id}`} className={css.primaryLink}>
          Open full page
        </Link>
        {canCollect && owes ? (
          <ActionButton variant="secondary" onClick={() => setPaying(true)}>
            Take a payment
          </ActionButton>
        ) : null}
      </footer>

      {account ? (
        <TakePaymentDialog
          open={paying}
          customerId={customer.id}
          customerName={customer.fullName}
          owes={account.owes}
          sales={unpaidSales(account)}
          onClose={() => setPaying(false)}
          onDone={(result) => {
            setPaying(false);
            setPaid((n) => n + 1);
            void reload();
            onPaid(result);
          }}
        />
      ) : null}
    </section>
  );
}

function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" className={css.iconButton} aria-label="Close details" onClick={onClose}>
      <IconX size={18} />
    </button>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className={css.tile}>
      <dt>{label}</dt>
      <dd>
        {value}
        {sub ? <span className={css.tileSub}>{sub}</span> : null}
      </dd>
    </div>
  );
}

/** Allergies and preferences, where staff see them before anything else. */
export function CustomerNotes({ notes }: { notes: string }) {
  return (
    <p className={css.notes}>
      <IconFileText size={16} aria-hidden />
      <span>
        <b>Notes</b> · {notes}
      </span>
    </p>
  );
}
