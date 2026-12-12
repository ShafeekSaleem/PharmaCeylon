"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import type {
  CustomerLoyaltyResponse,
  LoyaltyLedgerItem,
  LoyaltyLedgerPage,
  LoyaltyMemberSummary,
  LoyaltyTierChangeItem,
  LoyaltyTierView,
} from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconChevronLeft, IconEdit, IconUserPlus } from "@/components/icons";
import {
  ActionButton,
  DataTable,
  PageHeader,
  SegmentedTabs,
  StatusBadge,
  type Column,
} from "@/components/ui";
import { apiJson } from "@/lib/auth-client";
import { useAuth } from "@/lib/use-auth";
import { usePageChrome } from "@/lib/page-chrome-context";
import { usePermissions } from "@/lib/permissions";
import { useRoleAccess } from "@/lib/use-role-access";
import { ContactDetails, PrescriptionsList, PurchasesList } from "../components/customer-history";
import { CustomerFormModal } from "../components/customer-form-modal";
import { useCustomerProfile } from "../hooks/use-customers";
import { AdjustPointsDialog } from "../loyalty/adjust-points-dialog";
import { EnrolDialog } from "../loyalty/enrol-dialog";
import { loyaltyApi } from "../loyalty/loyalty-api";
import {
  LEDGER_KIND_LABELS,
  TIER_CHANGE_LABELS,
  formatPoints,
  perksLine,
  progressPercent,
  signedPoints,
} from "../loyalty/loyalty-display";
import { TierBadge } from "../loyalty/tier-badge";
import { TierOverrideDialog } from "../loyalty/tier-override-dialog";
import type { CustomerProfile } from "../types";
import { formatDate, formatMoney } from "../utils";
import customersCss from "../customers.module.css";
import css from "./profile.module.css";

type Tab = "overview" | "purchases" | "prescriptions" | "points" | "tiers" | "account" | "details";
type Dialog = "edit" | "enrol" | "adjust" | "tier" | null;

const LEDGER_PAGE_SIZE = 25;
/** How many recent purchases the Overview tab lists; the Purchases tab has the rest. */
const OVERVIEW_PURCHASES = 5;

/**
 * C1 #397: a customer's own page, which replaced the detail modal on the directory. It keeps the
 * dispensing record (purchases and prescriptions across every branch) and adds the loyalty
 * membership: tier, points, the ledger behind them and how the tier moved.
 *
 * Cashiers see the tier, the balance and the perks they act on at the counter. The spend
 * figures behind a tier are for managers and the owner.
 */
export default function CustomerProfilePage() {
  const params = useParams<{ id: string }>();
  const customerId = params?.id ?? null;
  const router = useRouter();
  const { branchId } = useAuth();
  const { permissionKeys } = usePermissions();
  const { userRoles, canAccess } = useRoleAccess();
  const { setLastSegmentLabel } = usePageChrome();

  const canManage = permissionKeys.includes("customers.manage");
  const canSeeLoyalty = permissionKeys.includes("loyalty.view");
  const canEnrol = permissionKeys.includes("loyalty.enrol");
  const canAdjust = permissionKeys.includes("loyalty.adjust");
  const canSetTier = permissionKeys.includes("loyalty.configure") && userRoles.includes("owner");
  const seesPerformance = canAccess(["owner", "manager"]);

  const { profile, loading, error, reload } = useCustomerProfile(customerId);
  const [loyalty, setLoyalty] = useState<CustomerLoyaltyResponse | null>(null);
  const [loyaltyError, setLoyaltyError] = useState<string | null>(null);
  const [tiers, setTiers] = useState<LoyaltyTierView[]>([]);
  const [tab, setTab] = useState<Tab>("overview");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadLoyalty = useCallback(async () => {
    if (!customerId || !canSeeLoyalty) return;
    setLoyaltyError(null);
    try {
      setLoyalty(await loyaltyApi.customer(customerId));
    } catch (err) {
      setLoyaltyError(err instanceof Error ? err.message : "Couldn't load the loyalty membership");
    }
  }, [customerId, canSeeLoyalty]);

  useEffect(() => {
    void loadLoyalty();
  }, [loadLoyalty]);

  // The tier list only feeds the owner's Change tier dialog.
  useEffect(() => {
    if (!canSetTier) return;
    loyaltyApi
      .settings()
      .then((s) => setTiers(s.tiers))
      .catch(() => setTiers([]));
  }, [canSetTier]);

  const customer = profile?.customer;
  useEffect(() => {
    if (customer?.fullName) setLastSegmentLabel(customer.fullName);
    return () => setLastSegmentLabel(null);
  }, [customer?.fullName, setLastSegmentLabel]);

  const member = loyalty?.member ?? null;
  const activeMember = member?.status === "active" ? member : null;

  function memberChanged(next: LoyaltyMemberSummary) {
    setLoyalty((current) => (current ? { ...current, member: next } : current));
    setDialog(null);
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

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: "overview", label: "Overview" },
    { id: "purchases", label: "Purchases", count: profile.sales.length },
    { id: "prescriptions", label: "Prescriptions", count: profile.prescriptions.length },
    ...(member ? [{ id: "points" as const, label: "Points" }, { id: "tiers" as const, label: "Tier history" }] : []),
    ...(profile.account ? [{ id: "account" as const, label: "Account" }] : []),
    { id: "details", label: "Details" },
  ];
  const shownTab = tabs.some((t) => t.id === tab) ? tab : "overview";

  return (
    <div className={css.page}>
      <PageHeader
        title={customer.fullName}
        description={[customer.phone, customer.email].filter(Boolean).join(" · ") || "No contact details on record"}
        actions={
          <>
            <ActionButton
              variant="secondary"
              icon={<IconChevronLeft size={16} />}
              onClick={() => router.push("/customers")}
            >
              Customers
            </ActionButton>
            {canManage ? (
              <ActionButton variant="secondary" icon={<IconEdit size={15} />} onClick={() => setDialog("edit")}>
                Edit
              </ActionButton>
            ) : null}
            {canAdjust && activeMember ? (
              <ActionButton variant="secondary" onClick={() => setDialog("adjust")}>
                Adjust points
              </ActionButton>
            ) : null}
            {canSetTier && activeMember && tiers.length > 0 ? (
              <ActionButton variant="secondary" onClick={() => setDialog("tier")}>
                Change tier
              </ActionButton>
            ) : null}
            {canEnrol && loyalty && !activeMember && customer.isActive ? (
              <ActionButton icon={<IconUserPlus size={15} />} onClick={() => setDialog("enrol")}>
                {member ? "Rejoin loyalty" : "Enrol in loyalty"}
              </ActionButton>
            ) : null}
            {canManage ? (
              <ActionButton variant="secondary" onClick={() => void toggleActive()}>
                {customer.isActive ? "Deactivate" : "Reactivate"}
              </ActionButton>
            ) : null}
          </>
        }
      />

      {actionError ? <Alert variant="error">{actionError}</Alert> : null}
      {loyaltyError ? <Alert variant="error">{loyaltyError}</Alert> : null}
      {!customer.isActive ? (
        <Alert variant="warning">
          This customer is deactivated. They stay off the counter picker, but their history below is unchanged.
        </Alert>
      ) : null}

      {canSeeLoyalty && loyalty ? <MembershipBand loyalty={loyalty} /> : null}

      {activeMember && seesPerformance ? (
        <Performance member={activeMember} />
      ) : (
        <div className={customersCss.statRow}>
          <Stat label="Lifetime value" value={formatMoney(profile.stats.lifetimeValue)} />
          <Stat label="Purchases" value={String(profile.stats.postedSaleCount)} />
          <Stat
            label="Last purchase"
            value={profile.stats.lastPurchaseAt ? formatDate(profile.stats.lastPurchaseAt) : "—"}
          />
          {activeMember ? (
            <Stat label="Points" value={formatPoints(activeMember.pointsBalance)} sub={`Worth ${formatMoney(activeMember.pointsValue)}`} />
          ) : null}
        </div>
      )}

      <section className={css.panel}>
        <SegmentedTabs ariaLabel="Customer record" items={tabs} active={shownTab} onChange={setTab} />
        <div className={css.tabBody}>
          {shownTab === "overview" ? <Overview sales={profile.sales} total={profile.stats.postedSaleCount} member={activeMember} /> : null}
          {shownTab === "purchases" ? <PurchasesList sales={profile.sales} /> : null}
          {shownTab === "prescriptions" ? <PrescriptionsList prescriptions={profile.prescriptions} /> : null}
          {shownTab === "points" && member ? <PointsLedger customerId={customer.id} /> : null}
          {shownTab === "tiers" && member ? <TierHistory customerId={customer.id} /> : null}
          {shownTab === "account" && profile.account ? (
            <Account account={profile.account} creditEarnsWhenPaid={loyalty?.creditEarnsWhenPaid ?? null} member={activeMember} />
          ) : null}
          {shownTab === "details" ? (
            <>
              <ContactDetails customer={customer} />
              {member?.consent ? <ConsentRecord member={member} /> : null}
            </>
          ) : null}
        </div>
      </section>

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
          open={dialog === "enrol"}
          customerId={customer.id}
          customerName={customer.fullName}
          phone={customer.phone}
          consentText={loyalty.consentText}
          programEnabled={loyalty.programEnabled}
          branchId={branchId}
          onClose={() => setDialog(null)}
          onEnrolled={memberChanged}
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
            onDone={memberChanged}
          />
          <TierOverrideDialog
            open={dialog === "tier"}
            customerId={customer.id}
            customerName={customer.fullName}
            member={activeMember}
            tiers={tiers}
            onClose={() => setDialog(null)}
            onDone={memberChanged}
          />
        </>
      ) : null}
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className={customersCss.stat}>
      <span className={customersCss.statLabel}>{label}</span>
      <span className={customersCss.statValue}>{value}</span>
      {sub ? <span className={css.statSub}>{sub}</span> : null}
    </div>
  );
}

/** The line under the header: tier, perks and membership dates, or why there is none. */
function MembershipBand({ loyalty }: { loyalty: CustomerLoyaltyResponse }) {
  const member = loyalty.member;
  if (!member || member.status === "left") {
    return (
      <div className={css.band}>
        <span className={css.bandText}>
          {member?.leftAt
            ? `Left the loyalty programme on ${formatDate(member.leftAt)}. Their points history is kept.`
            : loyalty.programEnabled
              ? "Not a loyalty member."
              : "Customer loyalty is switched off in Settings."}
        </span>
      </div>
    );
  }
  const perks = member.perks ? perksLine(member.perks) : [];
  return (
    <div className={css.band}>
      <TierBadge tier={member.tier} large />
      {member.perks?.priority ? <StatusBadge status="active" label="Priority" /> : null}
      <span className={css.bandText}>
        Member since {formatDate(member.enrolledAt)}
        {member.tierSince ? ` · ${member.tier?.name ?? "Tier"} since ${formatDate(member.tierSince)}` : ""}
      </span>
      {perks.length > 0 ? (
        <span className={css.perks}>
          {perks.map((p) => (
            <span key={p} className={css.perk}>
              {p}
            </span>
          ))}
        </span>
      ) : null}
      {member.override ? (
        <span className={css.bandNote}>
          Set by the owner{member.override.until ? ` until ${formatDate(member.override.until)}` : ""}:{" "}
          {member.override.reason}
        </span>
      ) : null}
    </div>
  );
}

/** Managers and the owner: what the tier rests on and how far the next one is. */
function Performance({ member }: { member: LoyaltyMemberSummary }) {
  const next = member.nextTier;
  const percent = next ? progressPercent(member.qualifyingSpend, next.spendLeft) : 100;
  return (
    <section className={css.performance} aria-label="Loyalty performance">
      <div className={css.perfGrid}>
        <PerfFigure label="Spend, last 12 months" value={formatMoney(member.qualifyingSpend)} />
        <PerfFigure label="Visits, last 12 months" value={String(member.qualifyingVisits)} />
        <PerfFigure label="Average basket" value={member.averageBasket ? formatMoney(member.averageBasket) : "—"} />
        <PerfFigure
          label="Points"
          value={formatPoints(member.pointsBalance)}
          sub={`Worth ${formatMoney(member.pointsValue)}`}
        />
        <PerfFigure
          label="Expiring in 30 days"
          value={member.expiringSoon ? formatPoints(member.expiringSoon.points) : "None"}
          sub={member.expiringSoon ? `From ${formatDate(member.expiringSoon.firstOn)}` : undefined}
        />
      </div>
      <div className={css.progress}>
        <div className={css.progressLabel}>
          {next ? (
            <>
              <span>
                To {next.tier.name}: {formatMoney(next.spendLeft)} more spend
                {next.visitsLeft > 0 ? ` and ${next.visitsLeft} more ${next.visitsLeft === 1 ? "visit" : "visits"}` : ""}
              </span>
              <span>{percent}%</span>
            </>
          ) : (
            <span>On the top tier</span>
          )}
        </div>
        <div
          className={css.progressTrack}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-label={next ? `Progress to ${next.tier.name}` : "On the top tier"}
        >
          <div className={css.progressFill} style={{ width: `${percent}%` }} />
        </div>
      </div>
    </section>
  );
}

function PerfFigure({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className={css.figure}>
      <span className={css.figureLabel}>{label}</span>
      <span className={css.figureValue}>{value}</span>
      {sub ? <span className={css.statSub}>{sub}</span> : null}
    </div>
  );
}

const LEDGER_COLUMNS: Column<LoyaltyLedgerItem>[] = [
  { key: "date", header: "Date", width: "7.5rem", render: (r) => formatDate(r.occurredAt) },
  {
    key: "what",
    header: "What",
    render: (r) => (
      <span className={css.cellStack}>
        <span>
          {LEDGER_KIND_LABELS[r.kind]}
          {r.sale ? (
            <>
              {" · "}
              <Link href={`/sales/${r.sale.id}`}>{r.sale.invoiceNo}</Link>
            </>
          ) : null}
        </span>
        {r.reason ? <span className={css.cellSub}>{r.reason}</span> : null}
      </span>
    ),
  },
  {
    key: "where",
    header: "Where and who",
    width: "12rem",
    render: (r) => (
      <span className={css.cellSub}>{[r.branch?.name, r.actor?.fullName].filter(Boolean).join(" · ") || "—"}</span>
    ),
  },
  {
    key: "points",
    header: "Points",
    width: "7rem",
    align: "right",
    render: (r) => <span className={r.points < 0 ? css.minus : css.plus}>{signedPoints(r.points)}</span>,
  },
  {
    key: "expires",
    header: "Expires",
    width: "7.5rem",
    render: (r) => (r.expiresAt && r.points > 0 ? formatDate(r.expiresAt) : "—"),
  },
];

function PointsLedger({ customerId }: { customerId: string }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<LoyaltyLedgerPage | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setError(null);
    loyaltyApi
      .ledger(customerId, page, LEDGER_PAGE_SIZE)
      .then((res) => live && setData(res))
      .catch((err: unknown) => live && setError(err instanceof Error ? err.message : "Couldn't load the points"));
    return () => {
      live = false;
    };
  }, [customerId, page]);

  return (
    <>
      {error ? <Alert variant="error">{error}</Alert> : null}
      <DataTable
        columns={LEDGER_COLUMNS}
        data={data?.items ?? []}
        rowKey={(r) => r.id}
        loading={data === null && !error}
        page={page}
        pageSize={LEDGER_PAGE_SIZE}
        total={data?.total ?? 0}
        onPageChange={setPage}
        emptyTitle="No points yet"
        emptyDescription="Points appear here as the member buys, spends them or has them adjusted."
      />
    </>
  );
}

function TierHistory({ customerId }: { customerId: string }) {
  const [items, setItems] = useState<LoyaltyTierChangeItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    loyaltyApi
      .tierHistory(customerId)
      .then((res) => live && setItems(res.items))
      .catch((err: unknown) => live && setError(err instanceof Error ? err.message : "Couldn't load the tier history"));
    return () => {
      live = false;
    };
  }, [customerId]);

  if (error) return <Alert variant="error">{error}</Alert>;
  if (!items) return <p className={css.notice}>Loading…</p>;
  if (items.length === 0) return <p className={css.notice}>No tier changes yet.</p>;
  return (
    <ol className={css.timeline}>
      {items.map((item) => (
        <li key={item.id} className={css.timelineRow}>
          <span className={css.timelineDate}>{formatDate(item.occurredAt)}</span>
          <span className={css.cellStack}>
            <span>
              {TIER_CHANGE_LABELS[item.reason]}
              {item.from || item.to ? (
                <>
                  {": "}
                  {item.from ? `${item.from.name} → ` : ""}
                  {item.to?.name ?? "no tier"}
                </>
              ) : null}
            </span>
            <span className={css.cellSub}>
              {[
                item.note,
                item.sale ? `Sale ${item.sale.invoiceNo}` : null,
                item.actor ? `By ${item.actor.fullName}` : null,
              ]
                .filter(Boolean)
                .join(" · ") || "Automatic"}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** What the customer agreed to when they joined, kept as it was. Read only. */
/** The first tab: the latest purchases, and points about to expire that staff can mention. */
function Overview({
  sales,
  total,
  member,
}: {
  sales: CustomerProfile["sales"];
  total: number;
  member: LoyaltyMemberSummary | null;
}) {
  const recent = sales.slice(0, OVERVIEW_PURCHASES);
  return (
    <div className={css.overview}>
      {member?.expiringSoon ? (
        <p className={css.overviewNote}>
          {formatPoints(member.expiringSoon.points)} expire from {formatDate(member.expiringSoon.firstOn)}. Staff can
          mention it at the next visit.
        </p>
      ) : null}
      <h3 className={css.subhead}>Recent purchases</h3>
      {recent.length > 0 ? (
        <p className={css.cellSub}>
          The last {recent.length} of {total} {total === 1 ? "purchase" : "purchases"}. The Purchases tab has the rest.
        </p>
      ) : null}
      <PurchasesList sales={recent} />
    </div>
  );
}

/**
 * C1 #397: what the customer owes on account, the sales behind it, and how credit sales earn
 * points. There is no way to record a customer's payment yet, so "owed" is the credit tendered
 * on their sales net of refunds placed back on credit, as on the directory.
 */
function Account({
  account,
  creditEarnsWhenPaid,
  member,
}: {
  account: NonNullable<CustomerProfile["account"]>;
  creditEarnsWhenPaid: boolean | null;
  member: LoyaltyMemberSummary | null;
}) {
  const owes = Number(account.owes) > 0;
  const columns: Column<NonNullable<CustomerProfile["account"]>["creditSales"][number]>[] = [
    { key: "soldAt", header: "Date", width: "8rem", render: (s) => formatDate(s.soldAt) },
    {
      key: "invoiceNo",
      header: "Invoice",
      render: (s) => (
        <span className={css.cellStack}>
          <span>{s.invoiceNo}</span>
          <span className={css.cellSub}>{s.branch.name}</span>
        </span>
      ),
    },
    { key: "grandTotal", header: "Sale total", width: "9rem", align: "right", render: (s) => formatMoney(s.grandTotal) },
    { key: "creditAmount", header: "On credit", width: "9rem", align: "right", render: (s) => formatMoney(s.creditAmount) },
  ];
  return (
    <div className={css.overview}>
      <div className={customersCss.statRow}>
        <Stat label="Owed on credit" value={formatMoney(account.owes)} sub={owes ? undefined : "Nothing owed now"} />
        <Stat
          label="Sales on credit"
          value={String(account.creditSaleCount)}
          sub={account.creditSales[0] ? `Last on ${formatDate(account.creditSales[0].soldAt)}` : undefined}
        />
      </div>
      {member && creditEarnsWhenPaid !== null ? (
        <p className={css.overviewNote}>
          {creditEarnsWhenPaid
            ? "Points on credit sales: the part of a sale put on credit earns points once it is paid. Payments against credit can't be recorded in PharmaCeylon yet, so those points haven't been added."
            : "Points on credit sales: credit sales earn points when they are made, like any other sale."}
        </p>
      ) : null}
      {account.creditSales.length > 0 ? (
        <DataTable columns={columns} data={account.creditSales} rowKey={(s) => s.id} fixedLayout />
      ) : (
        <p className={css.cellSub}>No sales on credit.</p>
      )}
    </div>
  );
}

function ConsentRecord({ member }: { member: LoyaltyMemberSummary }) {
  if (!member.consent) return null;
  return (
    <div className={css.consentRecord}>
      <h3 className={css.subhead}>Loyalty consent</h3>
      <blockquote className={css.consentQuote}>{member.consent.text}</blockquote>
      <p className={css.cellSub}>
        Agreed on {formatDate(member.consentAt)}
        {member.consent.branch ? ` at ${member.consent.branch.name}` : ""}
        {member.consent.takenBy ? `, taken by ${member.consent.takenBy.fullName}` : ""}.
      </p>
    </div>
  );
}
