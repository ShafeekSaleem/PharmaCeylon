"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  formatDayMonth,
  type CustomerLoyaltyResponse,
  type LoyaltyMemberSummary,
  type LoyaltyTierView,
} from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import {
  IconCalendar,
  IconClock,
  IconEdit,
  IconFileText,
  IconGift,
  IconReceipt,
  IconShoppingBag,
  IconUser,
  IconWallet,
} from "@/components/icons";
import { ActionButton, RowMenu, StatusBadge, type RowMenuAction } from "@/components/ui";
import { apiJson } from "@/lib/auth-client";
import { useAuth } from "@/lib/use-auth";
import { usePageChrome } from "@/lib/page-chrome-context";
import { usePermissions } from "@/lib/permissions";
import { useRoleAccess } from "@/lib/use-role-access";
import {
  PrescriptionsTable,
  PurchasesTab,
  PurchasesTable,
  isActivePrescription,
} from "../components/customer-history";
import { CustomerFormModal } from "../components/customer-form-modal";
import { CustomerNotes } from "../components/customer-notes";
import { MetricStrip, type Metric } from "../components/metric-strip";
import { RecordTabs, type RecordTab } from "../components/record-tabs";
import { useCustomerProfile } from "../hooks/use-customers";
import { AdjustPointsDialog } from "../loyalty/adjust-points-dialog";
import { EnrolDialog } from "../loyalty/enrol-dialog";
import { LeaveDialog } from "../loyalty/leave-dialog";
import { loyaltyApi } from "../loyalty/loyalty-api";
import { formatPoints } from "../loyalty/loyalty-display";
import { MemberPerks } from "../loyalty/member-perks";
import { RewardsCard } from "../loyalty/rewards-card";
import { RewardsTab } from "../loyalty/rewards-tab";
import { TierBadge } from "../loyalty/tier-badge";
import { TierOverrideDialog } from "../loyalty/tier-override-dialog";
import { AccountTab, creditLine } from "../payments/account-tab";
import { CreditSettingsDialog } from "../payments/credit-settings-dialog";
import { creditRoom, unpaidSales } from "../payments/payments-display";
import { paymentNotice } from "../payments/payment-notice";
import { TakePaymentDialog } from "../payments/take-payment-dialog";
import type { CustomerProfile } from "../types";
import { formatDate, formatMoney } from "../utils";
import recordCss from "../customers.module.css";
import css from "./profile.module.css";

type Tab = "overview" | "purchases" | "prescriptions" | "rewards" | "account";
type Dialog = "edit" | "join" | "adjust" | "tier" | "leave" | "payment" | "credit" | null;

/** How many recent purchases the Overview tab lists; the Purchases tab has them all. */
const OVERVIEW_PURCHASES = 5;
const PANEL_ID = "customer-record";

/**
 * C1 #397: a customer's own page. The dispensing record (purchases and prescriptions across every
 * branch), what they owe and their rewards, in tabs under one panel laid out as the product page's, with
 * their contact details, credit and rewards beside every one of them.
 *
 * Cashiers see the tier, the balance and the perks they act on at the counter. The 12-month spend
 * behind a tier is for managers and the owner.
 */
export default function CustomerProfilePage() {
  const params = useParams<{ id: string }>();
  const customerId = params?.id ?? null;
  const { branchId } = useAuth();
  const { permissionKeys } = usePermissions();
  const { userRoles, canAccess } = useRoleAccess();
  const { setLastSegmentLabel } = usePageChrome();

  const canManage = permissionKeys.includes("customers.manage");
  const canSeeRewards = permissionKeys.includes("loyalty.view");
  const canEnrol = permissionKeys.includes("loyalty.enrol");
  const canAdjust = permissionKeys.includes("loyalty.adjust");
  const canSetTier = permissionKeys.includes("loyalty.configure") && userRoles.includes("owner");
  const seesSpend = canAccess(["owner", "manager"]);
  const canCollect = permissionKeys.includes("customers.collect_payment");
  const canReverse = permissionKeys.includes("customers.void_payment");
  const canManageCredit = permissionKeys.includes("customers.manage_credit");

  const { profile, loading, error, reload } = useCustomerProfile(customerId);
  const [loyalty, setLoyalty] = useState<CustomerLoyaltyResponse | null>(null);
  const [loyaltyError, setLoyaltyError] = useState<string | null>(null);
  const [tiers, setTiers] = useState<LoyaltyTierView[]>([]);
  const [tab, setTab] = useState<Tab>("overview");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  /** Bumped after a change made here, so the open tab reads its own lists again. */
  const [version, setVersion] = useState(0);

  const loadLoyalty = useCallback(async () => {
    if (!customerId || !canSeeRewards) return;
    setLoyaltyError(null);
    try {
      setLoyalty(await loyaltyApi.customer(customerId));
    } catch (err) {
      setLoyaltyError(err instanceof Error ? err.message : "Couldn't load their rewards");
    }
  }, [customerId, canSeeRewards]);

  useEffect(() => {
    void loadLoyalty();
  }, [loadLoyalty]);

  // The tiers draw the steps on the Rewards tab and feed the owner's Change tier dialog.
  useEffect(() => {
    if (!canSeeRewards) return;
    let live = true;
    loyaltyApi
      .settings()
      .then((s) => live && setTiers(s.tiers))
      .catch(() => live && setTiers([]));
    return () => {
      live = false;
    };
  }, [canSeeRewards]);

  const customer = profile?.customer;
  useEffect(() => {
    if (customer?.fullName) setLastSegmentLabel(customer.fullName);
    return () => setLastSegmentLabel(null);
  }, [customer?.fullName, setLastSegmentLabel]);

  const account = profile?.account;
  const unpaid = useMemo(() => (account ? unpaidSales(account) : []), [account]);
  const unpaidIds = useMemo(() => new Set(unpaid.map((sale) => sale.id)), [unpaid]);

  const member = loyalty?.member ?? null;
  const activeMember = member?.status === "active" ? member : null;

  function memberChanged(next: LoyaltyMemberSummary, message: string) {
    setLoyalty((current) => (current ? { ...current, member: next } : current));
    setDialog(null);
    setNotice(message);
    setVersion((v) => v + 1);
  }

  async function toggleActive() {
    if (!customer) return;
    setActionError(null);
    try {
      await apiJson(`/customers/${customer.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !customer.isActive }),
      });
      await reload();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Couldn't change the customer");
    }
  }

  if (loading && !profile) return <p className={css.notice}>Loading customer…</p>;
  if (!profile || !customer) {
    return (
      <div className={css.page}>
        <Alert variant="error">{error ?? "Customer not found"}</Alert>
        <Link href="/customers" className={css.back}>
          ← Back to customers
        </Link>
      </div>
    );
  }

  const purchaseCount = profile.counts?.purchases ?? profile.sales.length;
  const prescriptionCount = profile.counts?.prescriptions ?? profile.prescriptions.length;
  const tabs: RecordTab<Tab>[] = [
    { id: "overview", label: "Overview", icon: <IconUser size={15} /> },
    { id: "purchases", label: "Purchases", count: purchaseCount, icon: <IconShoppingBag size={15} /> },
    {
      id: "prescriptions",
      label: "Prescriptions",
      count: prescriptionCount,
      icon: <IconFileText size={15} />,
    },
    ...(member ? [{ id: "rewards" as const, label: "Rewards", icon: <IconGift size={15} /> }] : []),
    ...(account ? [{ id: "account" as const, label: "Account", icon: <IconWallet size={15} /> }] : []),
  ];
  const shownTab = tabs.some((t) => t.id === tab) ? tab : "overview";

  const owes = Number(account?.owes ?? 0) > 0;
  const mayAdjust = canAdjust && activeMember !== null;
  const mayChangeTier = canSetTier && activeMember !== null && tiers.length > 0;
  const mayJoin =
    canEnrol && loyalty !== null && activeMember === null && customer.isActive && loyalty.programEnabled;
  const mayPay = canCollect && owes;
  const mayChangeCredit = canManageCredit && account?.creditAllowed !== undefined;
  // With the programme off and nothing earned, there is nothing to say about rewards.
  const showRewards = canSeeRewards && loyalty !== null && (loyalty.programEnabled || member !== null);

  const menu: RowMenuAction[] = [
    ...(mayAdjust ? [{ label: "Adjust points", onClick: () => setDialog("adjust") }] : []),
    ...(mayChangeTier ? [{ label: "Change tier", onClick: () => setDialog("tier") }] : []),
    ...(mayChangeCredit ? [{ label: "Credit settings", onClick: () => setDialog("credit") }] : []),
    ...(canManage
      ? [
          {
            label: customer.isActive ? "Deactivate customer" : "Reactivate customer",
            onClick: () => void toggleActive(),
            separated: true,
            hint: customer.isActive ? "Keeps their history; hides them from the counter picker." : undefined,
          },
        ]
      : []),
    ...(canEnrol && activeMember
      ? [{ label: "Leave rewards", onClick: () => setDialog("leave"), danger: true }]
      : []),
  ];

  return (
    <div className={css.page}>
      <Link href="/customers" className={css.back}>
        ← Back to customers
      </Link>

      {actionError ? <Alert variant="error">{actionError}</Alert> : null}
      {loyaltyError ? <Alert variant="error">{loyaltyError}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}
      {!customer.isActive ? (
        <Alert variant="warning">
          This customer is deactivated. They stay off the counter picker, but their history below is
          unchanged.
        </Alert>
      ) : null}
      <div className={css.shell}>
        <div className={css.main}>
          <header className={css.hero}>
            <div className={css.heroTop}>
              <span className={css.avatar} aria-hidden>
                {initials(customer.fullName)}
              </span>
              <div className={css.who}>
                <h1 className={css.name}>{customer.fullName}</h1>
                <p className={css.contactLine}>
                  {[customer.phone, customer.email].filter(Boolean).join(" · ") ||
                    "No contact details on record"}
                </p>
                <div className={css.badges}>
                  <StatusBadge status={customer.isActive ? "active" : "inactive"} dot />
                  {account?.creditAllowed ? (
                    <StatusBadge status="credit_allowed" label="Buys on credit" variant="muted" />
                  ) : null}
                  <TierBadge tier={activeMember?.tier} large />
                </div>
              </div>
              <div className={css.headActions}>
                {canManage ? (
                  <ActionButton
                    variant="secondary"
                    icon={<IconEdit size={15} />}
                    onClick={() => setDialog("edit")}
                  >
                    Edit
                  </ActionButton>
                ) : null}
                {mayPay ? (
                  <ActionButton icon={<IconWallet size={15} />} onClick={() => setDialog("payment")}>
                    Take a payment
                  </ActionButton>
                ) : null}
                {menu.length > 0 ? (
                  <span className={css.more}>
                    <RowMenu label={customer.fullName} actions={menu} />
                  </span>
                ) : null}
              </div>
            </div>
            {customer.notes ? <CustomerNotes notes={customer.notes} /> : null}
            <MetricStrip metrics={figures(profile, activeMember, seesSpend, unpaid.length)} />
          </header>

          <RecordTabs
            label="Customer record"
            tabs={tabs}
            active={shownTab}
            panelId={PANEL_ID}
            onChange={setTab}
          />
          <div
            id={PANEL_ID}
            role="tabpanel"
            aria-labelledby={`${PANEL_ID}-${shownTab}`}
            className={css.tabBody}
          >
            {shownTab === "overview" ? (
              <Overview
                profile={profile}
                perks={activeMember ? <MemberPerks member={activeMember} tiers={tiers} /> : null}
                unpaidIds={unpaidIds}
                purchaseCount={purchaseCount}
                prescriptionCount={prescriptionCount}
                onOpen={setTab}
              />
            ) : null}
            {shownTab === "purchases" ? (
              <section className={recordCss.box}>
                <PurchasesTab customerId={customer.id} unpaidSaleIds={unpaidIds} />
              </section>
            ) : null}
            {shownTab === "prescriptions" ? (
              <section className={recordCss.box}>
                <PrescriptionsTable prescriptions={profile.prescriptions} total={prescriptionCount} />
              </section>
            ) : null}
            {shownTab === "rewards" && member ? (
              <RewardsTab
                customerId={customer.id}
                member={member}
                tiers={tiers}
                seesSpend={seesSpend}
                version={version}
              />
            ) : null}
            {shownTab === "account" && account ? (
              <AccountTab
                customerId={customer.id}
                account={account}
                member={activeMember}
                creditEarnsWhenPaid={loyalty?.creditEarnsWhenPaid ?? null}
                canReverse={canReverse}
                version={version}
                onReversed={(paymentNo) => {
                  setNotice(`Reversed ${paymentNo}.`);
                  setVersion((v) => v + 1);
                  void reload();
                  // Points a credit sale earned when it was paid are taken back with the payment.
                  void loadLoyalty();
                }}
              />
            ) : null}
          </div>
        </div>

        <aside className={css.aside} aria-label="Contact, credit and rewards">
          <ContactCard
            customer={customer}
            member={member}
            onEdit={canManage ? () => setDialog("edit") : null}
          />
          {account?.creditAllowed === undefined ? null : (
            <CreditCard account={account} onChange={mayChangeCredit ? () => setDialog("credit") : null} />
          )}
          {showRewards ? (
            <RewardsCard
              loyalty={loyalty}
              seesSpend={seesSpend}
              onJoin={mayJoin ? () => setDialog("join") : null}
              onAdjust={mayAdjust ? () => setDialog("adjust") : null}
              onChangeTier={mayChangeTier ? () => setDialog("tier") : null}
            />
          ) : null}
        </aside>
      </div>

      <CustomerFormModal
        open={dialog === "edit"}
        customer={customer}
        onClose={() => setDialog(null)}
        onSaved={() => {
          setDialog(null);
          void reload();
        }}
      />
      {loyalty ? (
        <EnrolDialog
          open={dialog === "join"}
          customerId={customer.id}
          customerName={customer.fullName}
          phone={customer.phone}
          consentText={loyalty.consentText}
          programEnabled={loyalty.programEnabled}
          branchId={branchId}
          onClose={() => setDialog(null)}
          onEnrolled={(next) => memberChanged(next, `${customer.fullName} joined rewards.`)}
        />
      ) : null}
      {activeMember ? (
        <>
          <AdjustPointsDialog
            open={dialog === "adjust"}
            customerId={customer.id}
            customerName={customer.fullName}
            balance={activeMember.pointsBalance}
            onClose={() => setDialog(null)}
            onDone={(next) => memberChanged(next, `They have ${formatPoints(next.pointsBalance)} now.`)}
          />
          <TierOverrideDialog
            open={dialog === "tier"}
            customerId={customer.id}
            customerName={customer.fullName}
            member={activeMember}
            tiers={tiers}
            onClose={() => setDialog(null)}
            onDone={(next) => memberChanged(next, `Their tier is ${next.tier?.name ?? "not set"} now.`)}
          />
          <LeaveDialog
            open={dialog === "leave"}
            customerId={customer.id}
            customerName={customer.fullName}
            member={activeMember}
            onClose={() => setDialog(null)}
            onLeft={(next) => memberChanged(next, `${customer.fullName} left rewards.`)}
          />
        </>
      ) : null}
      {account ? (
        <>
          <TakePaymentDialog
            open={dialog === "payment"}
            customerId={customer.id}
            customerName={customer.fullName}
            owes={account.owes}
            sales={unpaid}
            onClose={() => setDialog(null)}
            onDone={(result) => {
              setDialog(null);
              setNotice(paymentNotice(result));
              setVersion((v) => v + 1);
              void reload();
              // Paying off credit can earn points.
              void loadLoyalty();
            }}
          />
          <CreditSettingsDialog
            open={dialog === "credit"}
            customerId={customer.id}
            customerName={customer.fullName}
            creditAllowed={account.creditAllowed ?? false}
            creditLimit={account.creditLimit ?? null}
            owes={account.owes}
            onClose={() => setDialog(null)}
            onDone={() => {
              setDialog(null);
              setNotice("Saved the credit settings.");
              void reload();
            }}
          />
        </>
      ) : null}
    </div>
  );
}

function plural(n: number, one: string): string {
  return `${n} ${one}${n === 1 ? "" : "s"}`;
}

/** What is left of their credit, under what they owe. */
function creditSub(account: NonNullable<CustomerProfile["account"]>): string | undefined {
  if (account.creditAllowed === undefined) return undefined;
  if (!account.creditAllowed) return "Credit not allowed";
  const room = creditRoom(account.owes, account.creditLimit);
  if (!room) return "No limit set";
  return room.over
    ? `${formatMoney(room.amount)} over the limit`
    : `${formatMoney(room.amount)} left of the limit`;
}

/** The figures staff look for first, in the order they ask. */
function figures(
  profile: CustomerProfile,
  member: LoyaltyMemberSummary | null,
  seesSpend: boolean,
  unpaidSaleCount: number,
): Metric[] {
  const { account, stats } = profile;
  const showSpend = member !== null && seesSpend;
  const average = stats.postedSaleCount > 0 ? Number(stats.lifetimeValue) / stats.postedSaleCount : null;
  const old = account?.unpaidByAge?.d90_plus;
  const ages = account?.unpaidByAge;
  const owing = ages ? Object.values(ages).reduce((n, band) => n + band.sales, 0) : unpaidSaleCount;
  return [
    ...(account
      ? [
          {
            label: "Owes",
            value: formatMoney(account.owes),
            sub: account.creditLimit || owing === 0 ? creditSub(account) : plural(owing, "unpaid sale"),
            icon: <IconWallet size={15} />,
          },
        ]
      : []),
    ...(old && Number(old.amount) > 0
      ? [
          {
            label: "Over 90 days",
            value: formatMoney(old.amount),
            sub: `From ${plural(old.sales, "sale")}`,
            icon: <IconClock size={15} />,
            alert: true,
          },
        ]
      : []),
    ...(member
      ? [
          {
            label: "Points",
            value: formatPoints(member.pointsBalance),
            sub: `Worth ${formatMoney(member.pointsValue)}, ${
              member.expiringSoon
                ? `${member.expiringSoon.points} expire from ${formatDayMonth(member.expiringSoon.firstOn)}`
                : "none expiring"
            }`,
            icon: <IconGift size={15} />,
          },
        ]
      : []),
    showSpend
      ? {
          label: "Spend, last 12 months",
          value: formatMoney(member.qualifyingSpend),
          sub: plural(member.qualifyingVisits, "visit"),
          icon: <IconShoppingBag size={15} />,
        }
      : {
          label: "Bought in all",
          value: formatMoney(stats.lifetimeValue),
          sub: plural(stats.postedSaleCount, "purchase"),
          icon: <IconShoppingBag size={15} />,
        },
    ...(showSpend || (average !== null && !member)
      ? [
          {
            label: "Average basket",
            value: showSpend
              ? member.averageBasket
                ? formatMoney(member.averageBasket)
                : "—"
              : formatMoney(average ?? 0),
            sub: showSpend ? "Last 12 months" : "All purchases",
            icon: <IconReceipt size={15} />,
          },
        ]
      : []),
    {
      label: "Last visit",
      value: stats.lastPurchaseAt ? formatDate(stats.lastPurchaseAt) : "Never",
      sub: showSpend
        ? `${plural(stats.postedSaleCount, "purchase")}, ${formatMoney(stats.lifetimeValue)} in all`
        : profile.sales.find((sale) => sale.status === "posted")?.branch.name,
      icon: <IconCalendar size={15} />,
    },
  ];
}

/** "FR" for Fathima Rizwan: the first letters of the first and last names. */
function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const picked = words.length > 1 ? [words[0]!, words[words.length - 1]!] : words;
  return picked.map((word) => [...word][0]?.toUpperCase() ?? "").join("");
}

/** The first tab: the latest purchases, and the prescriptions still good to dispense. */
function Overview({
  profile,
  perks,
  unpaidIds,
  purchaseCount,
  prescriptionCount,
  onOpen,
}: {
  profile: CustomerProfile;
  /** What a rewards member is entitled to; null for anyone else. */
  perks: ReactNode;
  unpaidIds: ReadonlySet<string>;
  purchaseCount: number;
  prescriptionCount: number;
  onOpen: (tab: Tab) => void;
}) {
  const recent = profile.sales.slice(0, OVERVIEW_PURCHASES);
  const active = profile.prescriptions.filter((rx) => isActivePrescription(rx));
  return (
    <>
      {perks}
      <section className={recordCss.box}>
        <SectionHead title="Recent purchases">
          {purchaseCount > recent.length ? (
            <button type="button" className={recordCss.textButton} onClick={() => onOpen("purchases")}>
              See all {purchaseCount}
            </button>
          ) : null}
        </SectionHead>
        <PurchasesTable sales={recent} unpaidSaleIds={unpaidIds} />
      </section>
      {active.length > 0 ? (
        <section className={recordCss.box}>
          <SectionHead title="Active prescriptions">
            {prescriptionCount > active.length ? (
              <button type="button" className={recordCss.textButton} onClick={() => onOpen("prescriptions")}>
                See all {prescriptionCount}
              </button>
            ) : null}
          </SectionHead>
          <PrescriptionsTable prescriptions={active} />
        </section>
      ) : null}
    </>
  );
}

function SectionHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className={recordCss.sectionHead}>
      <h3 className={recordCss.sectionTitle}>{title}</h3>
      {children}
    </div>
  );
}

/** How to reach them, and what they agreed to when they joined rewards (kept as it was). */
function ContactCard({
  customer,
  member,
  onEdit,
}: {
  customer: CustomerProfile["customer"];
  member: LoyaltyMemberSummary | null;
  onEdit: (() => void) | null;
}) {
  const [wording, setWording] = useState(false);
  const consent = member?.consent;
  return (
    <section className={css.card} aria-label="Contact">
      <div className={css.cardHead}>
        <h2 className={recordCss.sectionTitle}>Contact</h2>
        {onEdit ? (
          <button
            type="button"
            className={recordCss.textButton}
            onClick={onEdit}
            aria-label="Edit contact details"
          >
            Edit
          </button>
        ) : null}
      </div>
      <dl className={css.facts}>
        <dt>Mobile</dt>
        <dd>{customer.phone ?? "—"}</dd>
        <dt>Email</dt>
        <dd>{customer.email ?? "—"}</dd>
        <dt>Address</dt>
        <dd>{customer.address ?? "—"}</dd>
        <dt>Registered</dt>
        <dd>{formatDate(customer.createdAt)}</dd>
        {customer.notes ? null : (
          <>
            <dt>Notes</dt>
            <dd>None</dd>
          </>
        )}
        {member && consent ? (
          <>
            <dt>Consent</dt>
            <dd>
              Agreed to rewards on {formatDate(member.consentAt)}
              {consent.branch ? ` at ${consent.branch.name}` : ""}
              {consent.takenBy ? `, taken by ${consent.takenBy.fullName}` : ""}.{" "}
              <button
                type="button"
                className={css.linkButton}
                aria-expanded={wording}
                onClick={() => setWording((shown) => !shown)}
              >
                {wording ? "Hide the wording" : "See the wording"}
              </button>
              {wording ? <blockquote className={css.consentQuote}>{consent.text}</blockquote> : null}
            </dd>
          </>
        ) : null}
      </dl>
    </section>
  );
}

/** Whether they may buy on credit, how much, and when they last paid any back. */
function CreditCard({
  account,
  onChange,
}: {
  account: NonNullable<CustomerProfile["account"]>;
  onChange: (() => void) | null;
}) {
  const { lastPayment } = account;
  return (
    <section className={css.card} aria-label="Credit">
      <div className={css.cardHead}>
        <h2 className={recordCss.sectionTitle}>Credit</h2>
        {onChange ? (
          <button
            type="button"
            className={recordCss.textButton}
            onClick={onChange}
            aria-label="Change credit settings"
          >
            Change
          </button>
        ) : null}
      </div>
      <dl className={css.facts}>
        <dt>Credit</dt>
        <dd>{creditLine(account)}</dd>
        {lastPayment === undefined ? null : (
          <>
            <dt>Last payment</dt>
            <dd>
              {lastPayment
                ? `${formatMoney(lastPayment.amount)} on ${formatDate(lastPayment.paidAt)}`
                : "None yet"}
            </dd>
          </>
        )}
      </dl>
    </section>
  );
}
