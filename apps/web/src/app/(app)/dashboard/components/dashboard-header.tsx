"use client";

import { useBranchRollout } from "@/lib/branch-rollout";
import { useEffect, useState } from "react";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import {
  IconCheck,
  IconPlus,
  IconRefresh,
  IconRotateCcw,
  IconX,
} from "@/components/icons";
import { PageHeader } from "@/components/ui";
import type { DashboardRole } from "../lib/dashboard-role";
import { formatRoleLabel } from "../lib/dashboard-role";
import type { QuickAction } from "./quick-actions-bar";
import { DashboardShortcutsMenu } from "./dashboard-shortcuts-menu";
import css from "../dashboard.module.css";

type CustomizeProps = {
  isEditing: boolean;
  onToggleEdit: () => void;
  onOpenAddWidget: () => void;
  onSave: () => void;
  onDiscard: () => void;
  onResetToDefault: () => void;
  isDirty: boolean;
  saving: boolean;
};

type Props = {
  role: DashboardRole;
  /** The top-bar branch every card on the page follows. */
  branchLabel?: string | null;
  /** The branch's timezone, so "today" in the title is the pharmacy's day. */
  timeZone?: string;
  loading?: boolean;
  lastUpdatedAt?: string | null;
  recentRefresh?: boolean;
  onRefresh?: () => void;
  shortcuts?: QuickAction[];
  customize?: CustomizeProps;
};

/** "Thursday, 19 November": the page is about today, so the date is its title (UI1 #205). */
export function dashboardDateTitle(now: Date, timeZone?: string): string {
  return now.toLocaleDateString(DISPLAY_LOCALE, {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(timeZone ? { timeZone } : {}),
  });
}

export function dashboardRefreshLabel(
  timestamp: string,
  timeZone?: string,
  now = Date.now(),
  showRelative = true,
): string | null {
  const refreshed = new Date(timestamp);
  if (!Number.isFinite(refreshed.getTime())) return null;
  const minutes = Math.max(0, Math.floor((now - refreshed.getTime()) / 60_000));
  if (showRelative && minutes < 1) return "Updated just now";
  if (showRelative && minutes < 15) return `Last refreshed ${minutes} min ago`;
  const zone = { timeZone };
  const today = new Date(now).toLocaleDateString(DISPLAY_LOCALE, zone);
  const sameDay = refreshed.toLocaleDateString(DISPLAY_LOCALE, zone) === today;
  const time = refreshed.toLocaleTimeString(DISPLAY_LOCALE, {
    ...zone,
    hour: "numeric",
    minute: "2-digit",
  });
  const date = sameDay
    ? ""
    : refreshed.toLocaleDateString(DISPLAY_LOCALE, {
        ...zone,
        day: "numeric",
        month: "short",
      }) + ", ";
  return `Last refreshed ${date}${time}`;
}

/**
 * The dashboard's header: the date as the title, the branch and role under it, and two controls,
 * Refresh and Customise. The branch is chosen once, in the top bar, so nothing here can disagree
 * with it.
 */
export function DashboardHeader({
  role,
  branchLabel,
  timeZone,
  loading,
  lastUpdatedAt,
  recentRefresh = true,
  onRefresh,
  shortcuts,
  customize,
}: Props) {
  const { rollout } = useBranchRollout();
  const [, forceTick] = useState(0);
  useEffect(() => {
    if (!lastUpdatedAt) return;
    const id = setInterval(() => forceTick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, [lastUpdatedAt]);

  const updated = loading
    ? "Updating…"
    : lastUpdatedAt
      ? dashboardRefreshLabel(
          lastUpdatedAt,
          timeZone,
          Date.now(),
          recentRefresh,
        )
      : null;
  // W9 #71: at a branch selling from PharmaCeylon POS the server only has what each counter has
  // synced; an offline counter's sales arrive later and count on the time they were made.
  const counterFreshness =
    rollout && rollout.state !== "not_live"
      ? "Counter sales as of last sync"
      : null;
  // Owners and managers see the branch as the page title, as on All branches and My branches,
  // so the line under it only needs the date, the view and how fresh the figures are.
  const branchTitled = (role === "owner" || role === "manager") && Boolean(branchLabel);
  const description = [
    branchTitled ? null : branchLabel,
    `${formatRoleLabel(role)} view`,
    updated,
    counterFreshness,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <PageHeader
      title={
        role === "owner" || role === "manager"
          ? branchLabel || "Branch overview"
          : dashboardDateTitle(new Date(), timeZone)
      }
      description={
        role === "owner" || role === "manager"
          ? `${dashboardDateTitle(new Date(), timeZone)} · ${description}`
          : description
      }
      className={css.pageHeader}
      actions={
        <div className={css.headerControls}>
          {onRefresh ? (
            <button
              type="button"
              className={css.headerQuietBtn}
              onClick={onRefresh}
              disabled={loading}
            >
              <IconRefresh size={14} strokeWidth={2} aria-hidden />
              Refresh
            </button>
          ) : null}
          {shortcuts?.length ? (
            <DashboardShortcutsMenu actions={shortcuts} />
          ) : null}
          {customize ? (
            customize.isEditing ? (
              <div className={css.customizeBar}>
                <button
                  type="button"
                  className={css.customizeBtn}
                  onClick={customize.onOpenAddWidget}
                >
                  <IconPlus size={13} strokeWidth={1.75} aria-hidden />
                  Add a widget
                </button>
                <button
                  type="button"
                  className={css.customizeBtn}
                  onClick={customize.onResetToDefault}
                >
                  <IconRotateCcw size={13} strokeWidth={1.75} aria-hidden />
                  Reset to default
                </button>
                <button
                  type="button"
                  className={css.customizeBtn}
                  onClick={customize.onDiscard}
                >
                  <IconX size={13} strokeWidth={2} aria-hidden />
                  Cancel
                </button>
                <button
                  type="button"
                  className={`${css.customizeBtn} ${css.customizeBtnPrimary}`}
                  onClick={customize.onSave}
                  disabled={!customize.isDirty || customize.saving}
                >
                  <IconCheck size={13} strokeWidth={2} aria-hidden />
                  {customize.saving ? "Saving…" : "Save layout"}
                </button>
              </div>
            ) : (
              <button
                type="button"
                className={css.customizeBtn}
                onClick={customize.onToggleEdit}
              >
                Customise
              </button>
            )
          ) : null}
        </div>
      }
    />
  );
}
