"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { CustomerLoyaltyResponse, RecordCustomerPaymentResult } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconCalendar, IconGift, IconShoppingBag, IconWallet } from "@/components/icons";
import { Modal, ModalButton, ModalFooter, StatusBadge } from "@/components/ui";
import { useCustomerProfile } from "../hooks/use-customers";
import { loyaltyApi } from "../loyalty/loyalty-api";
import { formatPoints } from "../loyalty/loyalty-display";
import { MemberPerks } from "../loyalty/member-perks";
import { TierBadge } from "../loyalty/tier-badge";
import { TierProgress } from "../loyalty/tier-progress";
import { AccountSummary, CreditSalesTable, creditLine } from "../payments/account-tab";
import { unpaidSales } from "../payments/payments-display";
import { TakePaymentDialog } from "../payments/take-payment-dialog";
import type { CustomerListItem, CustomerProfile } from "../types";
import { formatDate, formatMoney } from "../utils";
import { PurchasesTab, PurchasesTable, isActivePrescription, prescriptionValidity } from "./customer-history";
import { CustomerNotes } from "./customer-notes";
import { MetricStrip, type Metric } from "./metric-strip";
import { RecordTabs, type RecordTab } from "./record-tabs";
import css from "../customers.module.css";

type Tab = "overview" | "purchases" | "account";

const LAST_PURCHASES = 3;
const ACTIVE_PRESCRIPTIONS = 3;
const LAST_CREDIT_SALES = 5;
const PANEL_ID = "customer-sheet";

/**
 * A customer over the list, in the same sheet a sale opens in on Sales history: what staff ask
 * first (what they owe, their points, what they take and bought last). The full page has the rest.
 */
export function CustomerSheet({
  row,
  canSeeRewards,
  seesSpend,
  canCollect,
  onClose,
  onPaid,
}: {
  /** The list's row, which names the customer while the rest loads. */
  row: Pick<CustomerListItem, "id" | "fullName" | "phone" | "email">;
  canSeeRewards: boolean;
  /** The 12-month spend behind a tier is for managers and the owner. */
  seesSpend: boolean;
  canCollect: boolean;
  onClose: () => void;
  onPaid: (result: RecordCustomerPaymentResult) => void;
}) {
  const { profile, error, reload } = useCustomerProfile(row.id);
  const [rewards, setRewards] = useState<CustomerLoyaltyResponse | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [paying, setPaying] = useState(false);
  /** Bumped after a payment here: a paid credit sale can earn points. */
  const [paid, setPaid] = useState(0);

  useEffect(() => {
    if (!canSeeRewards) return;
    let live = true;
    // Rewards only add to the sheet: without them the rest still opens.
    loyaltyApi
      .customer(row.id)
      .then((res) => live && setRewards(res))
      .catch(() => live && setRewards(null));
    return () => {
      live = false;
    };
  }, [row.id, canSeeRewards, paid]);

  const account = profile?.account;
  const unpaid = useMemo(() => (account ? unpaidSales(account) : []), [account]);
  const unpaidIds = useMemo(() => new Set(unpaid.map((sale) => sale.id)), [unpaid]);

  const person = profile?.customer ?? row;
  const member = rewards?.member?.status === "active" ? rewards.member : null;
  const owes = Number(account?.owes ?? 0) > 0;
  const tabs: RecordTab<Tab>[] = [
    { id: "overview", label: "Overview" },
    { id: "purchases", label: "Purchases", count: profile?.counts?.purchases },
    ...(account ? [{ id: "account" as const, label: "Account" }] : []),
  ];

  return (
    <>
      <Modal
        open
        onClose={onClose}
        // Only the payment dialog may be dismissed while it is open: closing this would take it
        // away mid-request, and a payment that failed would never say so.
        canDismiss={!paying}
        variant="sheet"
        size="lg"
        title={person.fullName}
        description={[person.phone, person.email].filter(Boolean).join(" · ") || "No contact details"}
        footer={
          <ModalFooter>
            <Link href={`/customers/${row.id}`} className={css.sheetLink}>
              Open full page
            </Link>
            {canCollect && owes ? (
              <ModalButton variant="primary" onClick={() => setPaying(true)}>
                <IconWallet size={15} aria-hidden />
                Take a payment
              </ModalButton>
            ) : null}
          </ModalFooter>
        }
      >
        {error ? <Alert variant="error">{error}</Alert> : null}
        {!profile && !error ? (
          <p className={css.muted} role="status">
            Loading customer…
          </p>
        ) : null}
        {profile ? (
          <>
            <div className={css.sheetHead}>
              <span className={css.sheetState}>
                {profile.customer.isActive ? (
                  <span className={css.paid}>
                    <span className={css.paidDot} aria-hidden />
                    Active
                  </span>
                ) : (
                  <StatusBadge status="inactive" label="Inactive" />
                )}
                <TierBadge tier={member?.tier} />
              </span>
              {account?.creditAllowed === undefined ? null : (
                <span className={css.sheetMeta}>Credit: {creditLine(account)}</span>
              )}
            </div>
            {profile.customer.notes ? <CustomerNotes notes={profile.customer.notes} /> : null}
            <RecordTabs label="Customer details" tabs={tabs} active={tab} panelId={PANEL_ID} onChange={setTab} />
            <div
              id={PANEL_ID}
              role="tabpanel"
              aria-labelledby={`${PANEL_ID}-${tab}`}
              className={css.sheetPanel}
            >
              {tab === "overview" ? (
                <Overview
                  profile={profile}
                  member={member}
                  seesSpend={seesSpend}
                  unpaidIds={unpaidIds}
                  onPurchases={() => setTab("purchases")}
                />
              ) : null}
              {tab === "purchases" ? (
                <section className={css.box}>
                  <PurchasesTab key={paid} customerId={row.id} unpaidSaleIds={unpaidIds} narrow />
                </section>
              ) : null}
              {tab === "account" && account ? (
                <>
                  <section className={css.box}>
                    <AccountSummary account={account} />
                  </section>
                  <section className={css.box}>
                    <div className={css.sectionHead}>
                      <h3 className={css.sectionTitle}>Sales on credit</h3>
                      {account.creditSaleCount > LAST_CREDIT_SALES ? (
                        <span className={css.sheetMeta}>
                          Latest {LAST_CREDIT_SALES} of {account.creditSaleCount}
                        </span>
                      ) : null}
                    </div>
                    <CreditSalesTable sales={account.creditSales.slice(0, LAST_CREDIT_SALES)} />
                  </section>
                </>
              ) : null}
            </div>
          </>
        ) : null}
      </Modal>

      {account ? (
        <TakePaymentDialog
          open={paying}
          elevated
          customerId={row.id}
          customerName={person.fullName}
          owes={account.owes}
          sales={unpaid}
          onClose={() => setPaying(false)}
          onDone={(result) => {
            setPaying(false);
            setPaid((n) => n + 1);
            void reload();
            onPaid(result);
          }}
        />
      ) : null}
    </>
  );
}

function Overview({
  profile,
  member,
  seesSpend,
  unpaidIds,
  onPurchases,
}: {
  profile: CustomerProfile;
  member: CustomerLoyaltyResponse["member"];
  seesSpend: boolean;
  unpaidIds: ReadonlySet<string>;
  onPurchases: () => void;
}) {
  const { account, stats } = profile;
  const old = account?.unpaidByAge?.d90_plus;
  const prescriptions = profile.prescriptions.filter((rx) => isActivePrescription(rx));
  const purchases = profile.sales.slice(0, LAST_PURCHASES);
  const purchaseCount = profile.counts?.purchases ?? profile.sales.length;

  const metrics: Metric[] = [
    ...(account
      ? [
          {
            label: "Owes",
            value: formatMoney(account.owes),
            sub:
              old && Number(old.amount) > 0
                ? `${formatMoney(old.amount)} over 90 days old`
                : account.creditLimit
                  ? `of ${formatMoney(account.creditLimit)} limit`
                  : undefined,
            icon: <IconWallet size={15} />,
          },
        ]
      : []),
    ...(member
      ? [
          {
            label: "Points",
            value: formatPoints(member.pointsBalance),
            sub: `worth ${formatMoney(member.pointsValue)}`,
            icon: <IconGift size={15} />,
          },
        ]
      : []),
    member && seesSpend
      ? {
          label: "Spend, 12 months",
          value: formatMoney(member.qualifyingSpend),
          sub: `${member.qualifyingVisits} ${member.qualifyingVisits === 1 ? "visit" : "visits"}`,
          icon: <IconShoppingBag size={15} />,
        }
      : {
          label: "Bought in all",
          value: formatMoney(stats.lifetimeValue),
          sub: `${stats.postedSaleCount} ${stats.postedSaleCount === 1 ? "purchase" : "purchases"}`,
          icon: <IconShoppingBag size={15} />,
        },
    {
      label: "Last visit",
      value: stats.lastPurchaseAt ? formatDate(stats.lastPurchaseAt) : "Never",
      sub: profile.sales.find((sale) => sale.status === "posted")?.branch.name,
      icon: <IconCalendar size={15} />,
    },
  ];

  return (
    <>
      <MetricStrip metrics={metrics} />
      {member && seesSpend ? <TierProgress member={member} /> : null}
      {member ? <MemberPerks member={member} /> : null}

      {prescriptions.length > 0 ? (
        <section className={css.box}>
          <div className={css.sectionHead}>
            <h3 className={css.sectionTitle}>Active prescriptions</h3>
            {prescriptions.length > ACTIVE_PRESCRIPTIONS ? (
              <span className={css.sheetMeta}>
                {ACTIVE_PRESCRIPTIONS} of {prescriptions.length}
              </span>
            ) : null}
          </div>
          {prescriptions.slice(0, ACTIVE_PRESCRIPTIONS).map((rx) => {
            const { label, tone } = prescriptionValidity(rx);
            return (
              <div key={rx.id} className={css.boxRow}>
                <span className={css.cellStack}>
                  <span className={css.cellMain}>{rx.rxNumber}</span>
                  <span className={css.cellSub}>
                    Dr {rx.doctorName} · {formatDate(rx.issuedOn)}
                  </span>
                </span>
                <span className={tone === "soon" ? css.runsOut : undefined}>{label}</span>
              </div>
            );
          })}
        </section>
      ) : null}

      <section className={css.box}>
        <div className={css.sectionHead}>
          <h3 className={css.sectionTitle}>Last purchases</h3>
          {purchaseCount > purchases.length ? (
            <button type="button" className={css.textButton} onClick={onPurchases}>
              See all {purchaseCount}
            </button>
          ) : null}
        </div>
        <PurchasesTable sales={purchases} unpaidSaleIds={unpaidIds} narrow />
      </section>
    </>
  );
}
