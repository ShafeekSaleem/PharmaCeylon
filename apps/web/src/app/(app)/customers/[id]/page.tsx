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
import { IconChevronLeft, IconEdit, IconWallet } from "@/components/icons";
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
import { CustomerNotes } from "../components/customer-panel";
import { RecordTabs, type RecordTab } from "../components/record-tabs";
import { useCustomerProfile } from "../hooks/use-customers";
import { AdjustPointsDialog } from "../loyalty/adjust-points-dialog";
import { EnrolDialog } from "../loyalty/enrol-dialog";
import { LeaveDialog } from "../loyalty/leave-dialog";
import { loyaltyApi } from "../loyalty/loyalty-api";
import { formatPoints } from "../loyalty/loyalty-display";
import { RewardsCard } from "../loyalty/rewards-card";
import { RewardsTab } from "../loyalty/rewards-tab";
import { TierBadge } from "../loyalty/tier-badge";
import { TierOverrideDialog } from "../loyalty/tier-override-dialog";
import { AccountTab } from "../payments/account-tab";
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
 * branch), what they owe and their rewards, in five tabs, with their rewards and contact details
 * beside every one of them.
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
        <Link href="/customers">Back to customers</Link>
      </div>
    );
  }

  const purchaseCount = profile.counts?.purchases ?? profile.sales.length;
  const prescriptionCount = profile.counts?.prescriptions ?? profile.prescriptions.length;
  const tabs: RecordTab<Tab>[] = [
    { id: "overview", label: "Overview" },
    { id: "purchases", label: "Purchases", count: purchaseCount },
    { id: "prescriptions", label: "Prescriptions", count: prescriptionCount },
    ...(member ? [{ id: "rewards" as const, label: "Rewards" }] : []),
    ...(account ? [{ id: "account" as const, label: "Account" }] : []),
  ];
  const shownTab = tabs.some((t) => t.id === tab) ? tab : "overview";

  const owes = Number(account?.owes ?? 0) > 0;
  const mayAdjust = canAdjust && activeMember !== null;
  const mayChangeTier = canSetTier && activeMember !== null && tiers.length > 0;
  const mayJoin = canEnrol && loyalty !== null && activeMember === null && customer.isActive && loyalty.programEnabled;
  const mayPay = canCollect && owes;

  const menu: RowMenuAction[] = [
    ...(mayAdjust ? [{ label: "Adjust points", onClick: () => setDialog("adjust") }] : []),
    ...(mayChangeTier ? [{ label: "Change tier", onClick: () => setDialog("tier") }] : []),
    ...(canManageCredit && account?.creditAllowed !== undefined
      ? [{ label: "Credit settings", onClick: () => setDialog("credit") }]
      : []),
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
      <header className={css.head}>
        <div className={css.who}>
          <Link href="/customers" className={css.back}>
            <IconChevronLeft size={14} />
            Customers
          </Link>
          <div className={css.nameLine}>
            <h1 className={css.name}>{customer.fullName}</h1>
            <TierBadge tier={activeMember?.tier} large />
            {customer.isActive ? null : <StatusBadge status="inactive" label="Inactive" />}
          </div>
          <p className={css.contactLine}>
            {[customer.phone, customer.email].filter(Boolean).join(" · ") || "No contact details on record"}
          </p>
        </div>
        <div className={css.headActions}>
          {canManage ? (
            <ActionButton variant="secondary" icon={<IconEdit size={15} />} onClick={() => setDialog("edit")}>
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
      </header>

      {actionError ? <Alert variant="error">{actionError}</Alert> : null}
      {loyaltyError ? <Alert variant="error">{loyaltyError}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}
      {!customer.isActive ? (
        <Alert variant="warning">
          This customer is deactivated. They stay off the counter picker, but their history below is unchanged.
        </Alert>
      ) : null}
      {customer.notes ? <CustomerNotes notes={customer.notes} /> : null}

      <Figures profile={profile} member={activeMember} seesSpend={seesSpend} />

      <div className={css.columns}>
        <section className={`${recordCss.card} ${css.record}`} aria-label="Customer record">
          <RecordTabs label="Customer record" tabs={tabs} active={shownTab} panelId={PANEL_ID} onChange={setTab} />
          <div id={PANEL_ID} role="tabpanel" aria-labelledby={`${PANEL_ID}-${shownTab}`} className={css.tabBody}>
            {shownTab === "overview" ? (
              <Overview
                profile={profile}
                unpaidIds={unpaidIds}
                purchaseCount={purchaseCount}
                prescriptionCount={prescriptionCount}
                onOpen={setTab}
              />
            ) : null}
            {shownTab === "purchases" ? (
              <PurchasesTab customerId={customer.id} unpaidSaleIds={unpaidIds} />
            ) : null}
            {shownTab === "prescriptions" ? (
              <PrescriptionsTable prescriptions={profile.prescriptions} total={prescriptionCount} />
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
                onTakePayment={mayPay ? () => setDialog("payment") : null}
                onCreditSettings={
                  canManageCredit && account.creditAllowed !== undefined ? () => setDialog("credit") : null
                }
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
        </section>

        <div className={css.aside}>
          {canSeeRewards && loyalty ? (
            <RewardsCard
              loyalty={loyalty}
              seesSpend={seesSpend}
              onJoin={mayJoin ? () => setDialog("join") : null}
              onAdjust={mayAdjust ? () => setDialog("adjust") : null}
              onChangeTier={mayChangeTier ? () => setDialog("tier") : null}
            />
          ) : null}
          <ContactCard
            customer={customer}
            member={member}
            onEdit={canManage ? () => setDialog("edit") : null}
          />
        </div>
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
  return room.over ? `${formatMoney(room.amount)} over the limit` : `${formatMoney(room.amount)} left of the limit`;
}

/** The figures staff look for first, in one row: one strip in place of a band, a panel and tiles. */
function Figures({
  profile,
  member,
  seesSpend,
}: {
  profile: CustomerProfile;
  member: LoyaltyMemberSummary | null;
  seesSpend: boolean;
}) {
  const { account, stats, customer } = profile;
  const showSpend = member !== null && seesSpend;
  const average = stats.postedSaleCount > 0 ? Number(stats.lifetimeValue) / stats.postedSaleCount : null;
  return (
    <dl className={css.figures} aria-label="At a glance">
      {account ? <Figure label="Owes on credit" value={formatMoney(account.owes)} sub={creditSub(account)} /> : null}
      {member ? (
        <Figure
          label="Points"
          value={formatPoints(member.pointsBalance)}
          sub={`Worth ${formatMoney(member.pointsValue)}, ${
            member.expiringSoon
              ? `${member.expiringSoon.points} expire from ${formatDayMonth(member.expiringSoon.firstOn)}`
              : "none expiring"
          }`}
        />
      ) : null}
      {showSpend ? (
        <Figure
          label="Spend, last 12 months"
          value={formatMoney(member.qualifyingSpend)}
          sub={plural(member.qualifyingVisits, "visit")}
        />
      ) : (
        <Figure
          label="Bought in all"
          value={formatMoney(stats.lifetimeValue)}
          sub={plural(stats.postedSaleCount, "purchase")}
        />
      )}
      {showSpend ? (
        <Figure
          label="Average basket"
          value={member.averageBasket ? formatMoney(member.averageBasket) : "—"}
          sub="Last 12 months"
        />
      ) : average !== null && !member ? (
        <Figure label="Average basket" value={formatMoney(average)} sub="All purchases" />
      ) : null}
      <Figure
        label="Last visit"
        value={stats.lastPurchaseAt ? formatDate(stats.lastPurchaseAt) : "Never"}
        sub={
          showSpend
            ? `${plural(stats.postedSaleCount, "purchase")}, ${formatMoney(stats.lifetimeValue)} in all`
            : `Registered ${formatDate(customer.createdAt)}`
        }
      />
    </dl>
  );
}

function Figure({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className={css.figure}>
      <dt>{label}</dt>
      <dd>
        {value}
        {sub ? <span className={css.figureSub}>{sub}</span> : null}
      </dd>
    </div>
  );
}

/** The first tab: the latest purchases, and the prescriptions still good to dispense. */
function Overview({
  profile,
  unpaidIds,
  purchaseCount,
  prescriptionCount,
  onOpen,
}: {
  profile: CustomerProfile;
  unpaidIds: ReadonlySet<string>;
  purchaseCount: number;
  prescriptionCount: number;
  onOpen: (tab: Tab) => void;
}) {
  const recent = profile.sales.slice(0, OVERVIEW_PURCHASES);
  const active = profile.prescriptions.filter((rx) => isActivePrescription(rx));
  return (
    <>
      <SectionHead title="Recent purchases">
        {purchaseCount > recent.length ? (
          <ActionButton variant="secondary" onClick={() => onOpen("purchases")}>
            See all {purchaseCount}
          </ActionButton>
        ) : null}
      </SectionHead>
      <PurchasesTable sales={recent} unpaidSaleIds={unpaidIds} />
      {active.length > 0 ? (
        <>
          <SectionHead title="Active prescriptions">
            {prescriptionCount > active.length ? (
              <ActionButton variant="secondary" onClick={() => onOpen("prescriptions")}>
                See all {prescriptionCount}
              </ActionButton>
            ) : null}
          </SectionHead>
          <PrescriptionsTable prescriptions={active} />
        </>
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
    <section className={css.contact} aria-label="Contact">
      <div className={css.contactHead}>
        <h2 className={recordCss.sectionTitle}>Contact</h2>
        {onEdit ? (
          <ActionButton variant="secondary" onClick={onEdit} aria-label="Edit contact details">
            Edit
          </ActionButton>
        ) : null}
      </div>
      <dl className={css.contactList}>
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
