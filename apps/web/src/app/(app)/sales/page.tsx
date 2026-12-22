"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { usePermissions } from "@/lib/permissions";
import { useAuth } from "@/lib/use-auth";
import {
  NeedsLookDetails,
  NeedsLookTable,
  needsLookItemFromLegacy,
  useNeedsLook,
} from "./components/needs-look";
import SalesHistory from "./sales-history";
import type { SalesHistoryView } from "./types";
import css from "./sales.module.css";

const HISTORY_VIEWS: readonly SalesHistoryView[] = ["all", "needs-look", "refunds", "voided", "offline"];

function isSalesHistoryView(raw: string | null): raw is SalesHistoryView {
  return HISTORY_VIEWS.includes(raw as SalesHistoryView);
}

/** The queue pages SH1 folded into the Needs a look tab. Their links still arrive. */
const LEGACY_QUEUE_VIEWS = ["pending-approvals", "incident-notes", "payment-recovery", "unresolved-money"];

export default function SalesPage() {
  return (
    <Suspense fallback={null}>
      <SalesWorkspace />
    </Suspense>
  );
}

function SalesWorkspace() {
  const params = useSearchParams();
  const router = useRouter();
  const { permissionKeys, loading, hasLoadedOnce } = usePermissions();
  const mayViewSales = permissionKeys.includes("sales.view");
  const mayLook = permissionKeys.includes("returns.approve") || permissionKeys.includes("tenant.management");
  // `/sales?request=<id>` (web notifications, mobile approvals) names a refund request too.
  const legacy =
    LEGACY_QUEUE_VIEWS.includes(params.get("view") ?? "") || (params.has("request") && !params.get("tab"));

  // `/sales?view=pending-approvals&request=…` (Daily work, notifications, bookmarks) becomes
  // `/sales?tab=needs-look&item=refund:…`, so the old links keep opening the same record.
  useEffect(() => {
    if (!legacy) return;
    const next = new URLSearchParams({ tab: "needs-look" });
    const item = needsLookItemFromLegacy(params);
    if (item) next.set("item", item);
    router.replace(`/sales?${next.toString()}`, { scroll: false });
  }, [legacy, params, router]);

  if ((loading && !hasLoadedOnce) || legacy) return null;

  const dateParam = params.get("date");
  const parsedDate = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? new Date(dateParam) : null;
  const date =
    parsedDate && Number.isFinite(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === dateParam
      ? dateParam
      : undefined;
  const tab = params.get("tab");

  if (mayViewSales) {
    return (
      <SalesHistory
        key={date}
        initialDate={date}
        initialView={isSalesHistoryView(tab) ? tab : "all"}
        showNeedsLook={mayLook}
        initialItem={params.get("item")}
      />
    );
  }
  if (mayLook) return <NeedsLookOnly initialItem={params.get("item")} />;
  return (
    <div className={css.page}>
      <PageHeader subtitleOnly description="Sales history" />
      <p>You don&apos;t have access to sales at this branch.</p>
    </div>
  );
}

/** Someone who approves refunds or manages the branch but can't read sales: only the work. */
function NeedsLookOnly({ initialItem }: { initialItem: string | null }) {
  const router = useRouter();
  const { branchId } = useAuth();
  const needsLook = useNeedsLook(true, branchId);
  const [itemId, setItemId] = useState<string | null>(initialItem);
  const prevBranchId = useRef(branchId);

  // Another branch's list: the open record belonged to the old one.
  useEffect(() => {
    if (prevBranchId.current !== branchId && prevBranchId.current !== null) select(null);
    prevBranchId.current = branchId;
    // select only writes state and the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchId]);

  function select(id: string | null) {
    setItemId(id);
    const next = new URLSearchParams({ tab: "needs-look" });
    if (id) next.set("item", id);
    router.replace(`/sales?${next.toString()}`, { scroll: false });
  }

  return (
    <div className={css.page}>
      <PageHeader
        subtitleOnly
        description="Refunds over the counter limit and what the counter sent that needs a look."
      />
      <div className={css.historyWork}>
        <section className={css.historyCard} aria-label="Needs a look">
          <NeedsLookTable
            items={needsLook.items}
            total={needsLook.total}
            loading={needsLook.loading}
            error={needsLook.error}
            selectedId={itemId}
            narrow={itemId !== null}
            onSelect={select}
          />
        </section>
        {itemId ? (
          <aside className={css.detailsAside} aria-label="Needs a look details">
            <NeedsLookDetails
              itemId={itemId}
              item={needsLook.items.find((item) => item.id === itemId)}
              branchId={branchId}
              onClose={() => select(null)}
              onDecided={needsLook.reload}
            />
          </aside>
        ) : null}
      </div>
    </div>
  );
}
