"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AllBranchesOverview } from "./components/all-branches-overview";
import { isDailyWorkBranchesOverviewEligible } from "./lib/daily-work-eligibility";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Alert } from "@/components/alert";
import { IconUserPlus } from "@/components/icons";
import { StatusStrip } from "@/components/ui";
import { useAuth } from "@/lib/use-auth";
import { useBranchRollout } from "@/lib/branch-rollout";
import { DailyWorkQueue } from "./components/daily-work-queue";
import { isV6DashboardRole } from "./components/dashboard-fixed-grid";
import { usePermissions } from "@/lib/permissions";
import { useRoleAccess } from "@/lib/use-role-access";
import { AddWidgetDrawer } from "./components/add-widget-drawer";
import { DashboardHeader } from "./components/dashboard-header";
import { useDashboardData } from "./hooks/use-dashboard-data";
import { useDashboardLayout } from "./hooks/use-dashboard-layout";
import { FillStepsContext, useFillSteps } from "./hooks/use-fill-steps";
import { resolvePrimaryDashboardRole } from "./lib/dashboard-role";
import { shortcutsForRole } from "./lib/dashboard-shortcuts";
import {
  shouldShowLegacyFailedSectionsAlert,
  shouldShowV6ServerAlert,
} from "./lib/dashboard-v6-alerts";
import { CashierDashboard } from "./roles/cashier-dashboard";
import { InventoryClerkDashboard } from "./roles/inventory-clerk-dashboard";
import { ManagerDashboard } from "./roles/manager-dashboard";
import { OwnerDashboard } from "./roles/owner-dashboard";
import { PharmacistDashboard } from "./roles/pharmacist-dashboard";
import { catalogForRole } from "./widgets/registry";
import css from "./dashboard.module.css";
import { FirstStepsCard } from "./components/first-steps-card";
import { WidgetInsightsProvider } from "./hooks/use-widget-insights";

/** The All branches page, which fills a tall screen the same way as the branch view (Dec 20). */
function FillPage({ children }: { children: ReactNode }) {
  const pageRef = useRef<HTMLDivElement>(null);
  const fillSteps = useFillSteps(pageRef, true);
  return (
    <FillStepsContext.Provider value={fillSteps}>
      <div className={css.page} ref={pageRef}>
        {children}
      </div>
    </FillStepsContext.Provider>
  );
}

export default function DashboardPage() {
  const { branchId, user } = useAuth();
  const params = useSearchParams();
  if (
    params.get("scope") === "branches" &&
    !params.get("work") &&
    branchId &&
    isDailyWorkBranchesOverviewEligible(user?.branchRoles)
  ) {
    return (
      <FillPage>
        <WidgetInsightsProvider scope="branches" branchId={branchId}>
          <AllBranchesOverview key={`${user?.tenantId}:${user?.id}`} />
        </WidgetInsightsProvider>
      </FillPage>
    );
  }
  // Widget insights (Dec 20): owners and managers only, for the branch in the top bar.
  const runsBranch = (user?.branchRoles ?? []).some(
    (entry) => entry.role === "owner" || (entry.role === "manager" && entry.branchId === branchId),
  );
  return (
    <WidgetInsightsProvider scope="branch" branchId={branchId} enabled={runsBranch}>
      <DashboardWorkspace
        key={`${user?.tenantId ?? "none"}:${user?.id ?? "anonymous"}:${branchId ?? "none"}`}
      />
    </WidgetInsightsProvider>
  );
}

function DashboardWorkspace() {
  const { userRoles } = useRoleAccess();
  const { permissionKeys } = usePermissions();
  const data = useDashboardData({ followBranch: true });
  const viewRole = useMemo(
    () => resolvePrimaryDashboardRole(userRoles),
    [userRoles],
  );

  const rollout = useBranchRollout().rollout;
  const counterLive = rollout?.state === "live";
  const catalog = useMemo(() => catalogForRole(viewRole), [viewRole]);
  const layout = useDashboardLayout(viewRole, catalog);
  const [addWidgetOpen, setAddWidgetOpen] = useState(false);
  const pageRef = useRef<HTMLDivElement>(null);
  const fillSteps = useFillSteps(pageRef, true);
  const [setupComplete, setSetupComplete] = useState(false);
  const [invitationAccepted, setInvitationAccepted] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    let consumed = false;
    if (params.get("setup") === "complete") {
      setSetupComplete(true);
      params.delete("setup");
      consumed = true;
    }
    if (params.get("invitation") === "accepted") {
      setInvitationAccepted(true);
      params.delete("invitation");
      consumed = true;
    }
    // Rewrite the address only when a one-time flag was taken off it. This content remounts on
    // every branch switch, while the switch itself is replacing the URL (dropping `work`); an
    // unconditional rewrite here put the old `?work=branches` back whenever it ran second.
    if (!consumed) return;
    const query = params.toString();
    window.history.replaceState(
      null,
      "",
      `/dashboard${query ? `?${query}` : ""}`,
    );
  }, []);
  const activeKeys = useMemo(
    () => new Set(layout.layout.map((w) => w.key)),
    [layout.layout],
  );
  const shortcuts = useMemo(() => shortcutsForRole(viewRole), [viewRole]);
  const showV6ServerAlert = shouldShowV6ServerAlert(viewRole, data);
  const showLegacyFailedSections = shouldShowLegacyFailedSectionsAlert(
    viewRole,
    data,
  );
  return (
    <FillStepsContext.Provider value={fillSteps}>
    <div className={css.page} ref={pageRef}>
      <DashboardHeader
        role={viewRole}
        branchLabel={data.branchName}
        timeZone={data.salesMetrics?.timezone}
        loading={data.loading || data.refreshing}
        lastUpdatedAt={data.lastUpdatedAt}
        recentRefresh={data.recentRefresh}
        onRefresh={() => void data.reload()}
        shortcuts={
          isV6DashboardRole(viewRole) ? undefined : (shortcuts ?? undefined)
        }
        customize={{
          isEditing: layout.isEditing,
          onToggleEdit: () => layout.setIsEditing(true),
          onOpenAddWidget: () => setAddWidgetOpen(true),
          onSave: () => void layout.save(),
          onDiscard: layout.discard,
          onResetToDefault: () => void layout.resetToDefault(),
          isDirty: layout.isDirty,
          saving: layout.saving,
        }}
      />

      <FirstStepsCard />

      {setupComplete ? (
        <StatusStrip
          className={css.readyStrip}
          label="Setup complete"
          emphasis={`${data.branchName || "Your branch"} is ready to serve customers`}
          actions={
            <>
              <Link href="/users">
                <IconUserPlus size={15} /> Invite team
              </Link>
            </>
          }
          onDismiss={() => setSetupComplete(false)}
          dismissLabel="Dismiss setup complete message"
        />
      ) : null}

      {invitationAccepted ? (
        <StatusStrip
          className={css.readyStrip}
          label="Workspace joined"
          emphasis="Your role and branch access are ready to use"
          actions={
            <>
              <Link href="/settings/my-profile">Review profile</Link>
            </>
          }
          onDismiss={() => setInvitationAccepted(false)}
          dismissLabel="Dismiss invitation message"
        />
      ) : null}

      {!data.branchId ? (
        <Alert variant="warning">
          Select a branch in the header to load dashboard metrics.
        </Alert>
      ) : null}

      {data.error && !isV6DashboardRole(viewRole) ? (
        <Alert variant="error">{data.error}</Alert>
      ) : null}

      {showV6ServerAlert ? (
        <Alert variant="error" className={css.serverUnreachableAlert}>
          <strong>Can&apos;t reach the server</strong>
          <p>
            The figures below may be incomplete or out of date. Daily work,
            sales and inventory all need a connection.
          </p>
          <button
            type="button"
            className={css.serverUnreachableRetry}
            onClick={() => void data.reload()}
          >
            Try again
          </button>
        </Alert>
      ) : null}

      {showLegacyFailedSections ? (
        <Alert variant="warning">
          Couldn&apos;t load: {Array.from(data.failedSections).join(", ")}.
          The figures below may be incomplete —{" "}
          <button
            type="button"
            className={css.inlineLinkBtn}
            onClick={() => void data.reload()}
          >
            try refreshing
          </button>
          .
        </Alert>
      ) : null}

      {data.loading && data.branchId ? (
        <p className={css.muted} role="status" aria-live="polite">
          Loading dashboard metrics…
        </p>
      ) : null}

      {isV6DashboardRole(viewRole) ? null : (
        <DailyWorkQueue
          role={viewRole}
          branchId={data.branchId}
          refreshKey={data.lastUpdatedAt}
        />
      )}

      {viewRole === "owner" ? (
        <OwnerDashboard
          data={data}
          catalog={catalog}
          layout={layout}
          refreshKey={data.lastUpdatedAt}
          counterLive={counterLive}
        />
      ) : null}
      {viewRole === "manager" ? (
        <ManagerDashboard
          data={data}
          catalog={catalog}
          layout={layout}
          refreshKey={data.lastUpdatedAt}
          counterLive={counterLive}
        />
      ) : null}
      {viewRole === "pharmacist" ? (
        <PharmacistDashboard data={data} catalog={catalog} layout={layout} />
      ) : null}
      {viewRole === "cashier" ? (
        <CashierDashboard data={data} catalog={catalog} layout={layout} />
      ) : null}
      {viewRole === "inventory_clerk" ? (
        <InventoryClerkDashboard
          data={data}
          catalog={catalog}
          layout={layout}
        />
      ) : null}

      <AddWidgetDrawer
        open={addWidgetOpen}
        onClose={() => setAddWidgetOpen(false)}
        catalog={catalog.filter(({ key, category }) => {
          // Dec 20: insights will sit inside each owner and manager widget, so the gallery
          // doesn't offer a separate AI Insights card to them.
          if (category === "Insights" && isV6DashboardRole(viewRole)) return false;
          if (key === "owner.loyalty") {
            return permissionKeys.includes("reports.view") || permissionKeys.includes("loyalty.configure");
          }
          if (key === "owner.supplier-payments-due") return permissionKeys.includes("reports.view");
          return !["owner.pending-approvals", "manager.pending-approvals", "owner.business-overview", "manager.business-overview"].includes(key);
        })}
        activeKeys={activeKeys}
        onAdd={(key) => {
          layout.addWidget(key);
          setAddWidgetOpen(false);
        }}
      />
    </div>
    </FillStepsContext.Provider>
  );
}
