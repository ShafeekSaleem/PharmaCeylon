"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/alert";
import {
  IconAlertTriangle,
  IconArchive,
  IconRotateCcw,
  IconMail,
  IconBell,
  IconBox,
  IconCheck,
  IconChevronDown,
  IconClipboardList,
  IconPackage,
  IconSearch,
  IconSettings,
  IconTruck,
} from "@/components/icons";
import { ActionButton, PageHeader } from "@/components/ui";
import { AssignDialog } from "@/components/notifications/assign-dialog";
import { DecisionDialog } from "@/components/notifications/decision-dialog";
import { NotificationActionButtons } from "@/components/notifications/notification-actions";
import { SnoozeMenu } from "@/components/notifications/snooze-menu";
import { formatDayMonth, formatDisplayTime } from "@pharmaceylon/shared";
import actionCss from "@/components/ui/page-header.module.css";
import { usePermissions } from "@/lib/permissions";
import { useAuth } from "@/lib/use-auth";
import {
  archiveNotification,
  bulkNotifications,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  markNotificationUnread,
  relativeNotificationTime,
  restoreNotification,
  snoozeNotification,
  unsnoozeNotification,
  type BulkNotificationAction,
  type AssignAction,
  type DecisionAction,
  type NotificationCategory,
  type NotificationItem,
  type NotificationsResponse,
  type SnoozeChoice,
} from "@/lib/notifications-client";
import { bulkSummary, dayGroup } from "@/lib/notification-list";
import css from "./notifications-page.module.css";

type StatusFilter = "all" | "unread" | "action_required" | "snoozed" | "archived";

const STATUS_TABS: Array<{ value: StatusFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
  { value: "action_required", label: "Needs action" },
  { value: "snoozed", label: "Snoozed" },
  { value: "archived", label: "Archived" },
];

const PAGE_SIZE = 50;



/** Same set as settings/notifications' PREFERENCE_ROWS — only categories the backend can
 *  actually generate, each gated behind the permission the API checks before generating it, so
 *  the filter never offers a category this role could never have a notification in. */
const CATEGORIES: Array<{
  value: NotificationCategory | "all";
  label: string;
  permission?: string;
}> = [
  { value: "all", label: "All categories" },
  { value: "inventory", label: "Inventory", permission: "inventory.view" },
  { value: "expiry", label: "Expiry", permission: "inventory.view" },
  { value: "purchasing", label: "Purchasing", permission: "purchasing.view" },
  { value: "transfers", label: "Transfers", permission: "transfers.view" },
  { value: "stocktakes", label: "Stocktakes", permission: "stocktakes.use" },
  { value: "compliance", label: "Access & Approvals", permission: "users.view" },
  { value: "system", label: "Branch & Tenant", permission: "tenant.management" },
];

function iconFor(item: NotificationItem) {
  const props = { size: 18 };
  if (item.severity === "critical") return <IconAlertTriangle {...props} />;
  if (item.category === "inventory") return <IconPackage {...props} />;
  if (item.category === "expiry") return <IconAlertTriangle {...props} />;
  if (item.category === "purchasing") return <IconClipboardList {...props} />;
  if (item.category === "transfers") return <IconTruck {...props} />;
  if (item.category === "stocktakes") return <IconBox {...props} />;
  return <IconBell {...props} />;
}

type CategoryOption = { value: NotificationCategory | "all"; label: string };

/** Compact themed replacement for a native `<select>` — a native popup falls back to OS
 *  chrome that can't be styled to match the app's light/dense/appearance system. */
function CategoryFilter({
  value,
  options,
  onChange,
}: {
  value: NotificationCategory | "all";
  options: CategoryOption[];
  onChange: (value: NotificationCategory | "all") => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const selected = options.find((option) => option.value === value);

  useEffect(() => {
    if (!open) return;
    function onOutside(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node))
        setOpen(false);
    }
    function onEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onEscape);
    };
  }, [open]);

  return (
    <div className={css.categoryFilter} ref={ref}>
      <button
        type="button"
        className={`${css.categoryTrigger}${open ? ` ${css.categoryTriggerOpen}` : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span>{selected?.label ?? "All categories"}</span>
        <IconChevronDown size={14} className={css.categoryChevron} />
      </button>
      {open ? (
        <ul className={css.categoryMenu} role="listbox">
          {options.map((option) => (
            <li
              key={option.value}
              role="option"
              aria-selected={option.value === value}
              className={`${css.categoryOption}${option.value === value ? ` ${css.categoryOptionActive}` : ""}`}
              onClick={() => {
                onChange(option.value);
                setOpen(false);
              }}
            >
              <span>{option.label}</span>
              {option.value === value ? <IconCheck size={13} /> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export default function NotificationsPage() {
  const router = useRouter();
  const { branchId, user, setBranchId } = useAuth();
  const { permissionKeys } = usePermissions();
  const availableCategories = useMemo(
    () =>
      CATEGORIES.filter(
        (option) => !option.permission || permissionKeys.includes(option.permission),
      ),
    [permissionKeys],
  );
  const [status, setStatus] = useState<StatusFilter>("all");
  const [category, setCategory] = useState<NotificationCategory | "all">("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [data, setData] = useState<NotificationsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; undo?: () => void } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [deciding, setDeciding] = useState<{
    action: DecisionAction;
    title: string;
    id: string;
  } | null>(null);
  const [assigning, setAssigning] = useState<{
    action: AssignAction;
    title: string;
    id: string;
  } | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedSearch(search.trim()),
      220,
    );
    return () => window.clearTimeout(timer);
  }, [search]);

  // A branch switch can change granted permissions — if the selected category filter is no
  // longer offered, fall back to "all" rather than silently keep filtering by it.
  useEffect(() => {
    if (!availableCategories.some((option) => option.value === category)) {
      setCategory("all");
    }
  }, [availableCategories, category]);

  const query = useCallback(
    (skip: number) => {
      const params = new URLSearchParams({
        take: String(PAGE_SIZE),
        skip: String(skip),
        status,
      });
      if (category !== "all") params.set("category", category);
      if (debouncedSearch) params.set("q", debouncedSearch);
      return params.toString();
    },
    [category, debouncedSearch, status],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await fetchNotifications(query(0)));
      setSelected(new Set());
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Failed to load notifications",
      );
    } finally {
      setLoading(false);
    }
  }, [query]);

  /** Re-reads what is on screen (counts and rows) without clearing the selection or list. */
  const refresh = useCallback(async () => {
    try {
      const shown = Math.max(PAGE_SIZE, data?.items.length ?? 0);
      const params = new URLSearchParams(query(0));
      params.set("take", String(Math.min(100, shown)));
      const next = await fetchNotifications(params.toString());
      setData(next);
      setSelected((current) => {
        const ids = new Set(next.items.map((row) => row.id));
        return new Set([...current].filter((id) => ids.has(id)));
      });
    } catch {
      // The next action or visit reloads.
    }
  }, [data?.items.length, query]);

  useEffect(() => {
    void load();
  }, [load, branchId]);

  async function loadMore() {
    if (!data) return;
    setLoadingMore(true);
    try {
      const next = await fetchNotifications(query(data.items.length));
      setData({ ...next, items: [...data.items, ...next.items] });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn’t load more");
    } finally {
      setLoadingMore(false);
    }
  }

  // A decided notification goes once the background scan sees the document moved on (about two
  // minutes); hide it here straight away so its buttons can't be pressed twice.
  const [decided, setDecided] = useState<Set<string>>(new Set());
  const rows = useMemo(
    () => (data?.items ?? []).filter((row) => !decided.has(row.id)),
    [data, decided],
  );
  const statusCounts: Record<StatusFilter, number> = {
    all: data?.total ?? 0,
    unread: data?.unread ?? 0,
    action_required: data?.actionRequired ?? 0,
    snoozed: data?.snoozed ?? 0,
    archived: data?.archived ?? 0,
  };
  const groups = useMemo(() => {
    const out: Array<{ label: string; items: NotificationItem[] }> = [];
    for (const item of rows) {
      const label = dayGroup(item.createdAt);
      const last = out[out.length - 1];
      if (last && last.label === label) last.items.push(item);
      else out.push({ label, items: [item] });
    }
    return out;
  }, [rows]);
  const allSelected = rows.length > 0 && rows.every((row) => selected.has(row.id));

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function fail(reason: unknown, fallback: string) {
    setError(reason instanceof Error ? reason.message : fallback);
  }

  async function openItem(item: NotificationItem) {
    if (!item.readAt) {
      await markNotificationRead(item.id).catch(() => undefined);
    }
    // Open it on the branch it is about — see the notification centre.
    if (
      item.branchId &&
      item.branchId !== branchId &&
      user?.branchRoles.some((role) => role.branchId === item.branchId)
    ) {
      setBranchId(item.branchId);
    }
    if (item.actionHref) router.push(item.actionHref);
    else void refresh();
  }

  async function markAllRead() {
    try {
      await markAllNotificationsRead();
      await refresh();
    } catch (reason) {
      fail(reason, "Could not mark notifications as read");
    }
  }

  async function single(
    run: () => Promise<unknown>,
    message: string,
    undo?: () => Promise<unknown>,
  ) {
    setError(null);
    try {
      await run();
      setNotice({
        text: message,
        undo: undo
          ? () => {
              setNotice(null);
              void undo().then(refresh, (reason) => fail(reason, "Couldn’t undo that"));
            }
          : undefined,
      });
      await refresh();
    } catch (reason) {
      fail(reason, "That didn’t go through");
    }
  }

  async function bulk(action: BulkNotificationAction, verb: string, choice?: SnoozeChoice) {
    const ids = [...selected];
    if (!ids.length) return;
    setBusy(true);
    setError(null);
    try {
      const result = await bulkNotifications(ids.slice(0, 100), action, choice);
      setNotice({ text: bulkSummary(verb, result) });
      setSelected(new Set());
      await refresh();
    } catch (reason) {
      fail(reason, "That didn’t go through");
    } finally {
      setBusy(false);
    }
  }

  function snoozedLabel(until: string) {
    return `Back ${formatDayMonth(until)}, ${formatDisplayTime(until)}`;
  }

  return (
    <div className={css.page}>
      <PageHeader
        title="Notifications"
        description="For you at this branch and pharmacy-wide. Decisions open the same approval as the module page."
        actions={
          <div className={css.headerActions}>
            <ActionButton
              variant="secondary"
              onClick={() => void markAllRead()}
              disabled={!data?.unread}
            >
              <IconCheck size={15} /> Mark all read
            </ActionButton>
            <Link
              href="/settings/notifications"
              className={`${actionCss.actionBtn} ${actionCss.actionSecondary}`}
            >
              <IconSettings size={15} /> Settings
            </Link>
          </div>
        }
      />

      {error ? <Alert variant="error">{error}</Alert> : null}

      <div className={css.filterCard}>
        <div
          className={css.statusTabs}
          role="tablist"
          aria-label="Notification status"
        >
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={status === tab.value}
              className={status === tab.value ? css.statusTabActive : undefined}
              onClick={() => setStatus(tab.value)}
            >
              {tab.label}
              <span>{statusCounts[tab.value]}</span>
            </button>
          ))}
        </div>
        <div className={css.filtersRight}>
          <label className={css.searchField}>
            <IconSearch size={15} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search notifications"
            />
          </label>
          <CategoryFilter value={category} options={availableCategories} onChange={setCategory} />
        </div>
      </div>

      {selected.size ? (
        <div className={css.bulkBar} role="toolbar" aria-label="Selected notifications">
          <strong>{selected.size} selected</strong>
          {status === "archived" ? (
            <button type="button" disabled={busy} onClick={() => void bulk("restore", "Restored")}>
              <IconRotateCcw size={14} /> Restore
            </button>
          ) : (
            <>
              <button type="button" disabled={busy} onClick={() => void bulk("read", "Marked read")}>
                <IconCheck size={14} /> Mark read
              </button>
              <button type="button" disabled={busy} onClick={() => void bulk("unread", "Marked unread")}>
                <IconMail size={14} /> Mark unread
              </button>
              {status !== "snoozed" ? (
                <SnoozeMenu
                  align="left"
                  disabled={busy}
                  onSnooze={(choice) => void bulk("snooze", "Snoozed", choice)}
                />
              ) : null}
              <button type="button" disabled={busy} onClick={() => void bulk("archive", "Dismissed")}>
                <IconArchive size={14} /> Dismiss
              </button>
            </>
          )}
          <button type="button" className={css.bulkClear} onClick={() => setSelected(new Set())}>
            Clear
          </button>
          <span className={css.bulkHint}>
            Bulk actions skip anything that can’t be done and say which.
          </span>
        </div>
      ) : null}

      <section className={css.list} aria-busy={loading}>
        {loading ? (
          <div className={css.state}>Loading notifications…</div>
        ) : null}
        {!loading && !rows.length ? (
          <div className={css.empty}>
            <span>
              <IconCheck size={24} />
            </span>
            <h2>
              {status === "snoozed"
                ? "Nothing snoozed"
                : status === "archived"
                  ? "Nothing dismissed"
                  : "No matching notifications"}
            </h2>
            <p>
              {status === "snoozed"
                ? "Snoozed notifications come back unread at the time you chose."
                : status === "archived"
                  ? "Dismissed notifications stay here for 90 days, so you can restore one."
                  : "When an operational issue needs your attention, it will appear here."}
            </p>
          </div>
        ) : null}
        {!loading && rows.length ? (
          <label className={css.selectAll}>
            <input
              type="checkbox"
              checked={allSelected}
              onChange={() =>
                setSelected(allSelected ? new Set() : new Set(rows.map((row) => row.id)))
              }
            />
            Select all shown
          </label>
        ) : null}
        {!loading
          ? groups.map((group) => (
              <div key={group.label} className={css.group}>
                <h2 className={css.groupLabel}>{group.label}</h2>
                {group.items.map((item) => (
                  <article
                    key={item.id}
                    className={`${css.item}${!item.readAt ? ` ${css.itemUnread}` : ""}${selected.has(item.id) ? ` ${css.itemSelected}` : ""}`}
                  >
                    <input
                      type="checkbox"
                      className={css.check}
                      aria-label={`Select ${item.title}`}
                      checked={selected.has(item.id)}
                      onChange={() => toggle(item.id)}
                    />
                    <span
                      className={`${css.itemIcon} ${css[`severity_${item.severity}`]}`}
                    >
                      {iconFor(item)}
                    </span>
                    <div className={css.itemBody}>
                      <button
                        type="button"
                        className={css.itemMain}
                        onClick={() => void openItem(item)}
                      >
                        <span className={css.itemTopline}>
                          <strong>{item.title}</strong>
                          {item.severity === "critical" ? (
                            <span className={css.criticalPill}>Critical</span>
                          ) : null}
                          {!item.readAt ? (
                            <span className={css.unreadPill}>Unread</span>
                          ) : null}
                          {item.requiresAction ? (
                            <span className={css.actionPill}>Needs action</span>
                          ) : null}
                        </span>
                        {item.message ? (
                          <span className={css.message}>{item.message}</span>
                        ) : null}
                        <span className={css.meta}>
                          <span className={css.category}>{item.category}</span>
                          {item.branch?.name ? <span>{item.branch.name}</span> : null}
                          <span>
                            {status === "snoozed" && item.snoozedUntil
                              ? snoozedLabel(item.snoozedUntil)
                              : relativeNotificationTime(item.updatedAt)}
                          </span>
                        </span>
                      </button>
                      {status !== "archived" ? (
                        <NotificationActionButtons
                          item={item}
                          onOpen={(row) => void openItem(row)}
                          onDecide={(action, row) =>
                            setDeciding({ action, title: row.title, id: row.id })
                          }
                          onAssign={(action, row) =>
                            setAssigning({ action, title: row.title, id: row.id })
                          }
                        />
                      ) : null}
                    </div>
                    <div className={css.itemActions}>
                      {status === "archived" ? (
                        <button
                          type="button"
                          aria-label="Restore"
                          data-tooltip="Restore"
                          onClick={() =>
                            void single(() => restoreNotification(item.id), `Restored “${item.title}”.`)
                          }
                        >
                          <IconRotateCcw size={16} />
                        </button>
                      ) : status === "snoozed" ? (
                        <button
                          type="button"
                          className={css.textAction}
                          onClick={() =>
                            void single(
                              () => unsnoozeNotification(item.id),
                              `“${item.title}” is back.`,
                            )
                          }
                        >
                          Bring back now
                        </button>
                      ) : (
                        <>
                          <SnoozeMenu
                            compact
                            onSnooze={(choice) =>
                              void single(
                                () => snoozeNotification(item.id, choice),
                                `Snoozed “${item.title}”. Find it under Snoozed.`,
                                () => unsnoozeNotification(item.id),
                              )
                            }
                          />
                          {item.readAt ? (
                            <button
                              type="button"
                              aria-label="Mark as unread"
                              data-tooltip="Mark as unread"
                              onClick={() =>
                                void single(() => markNotificationUnread(item.id), "Marked unread.")
                              }
                            >
                              <IconMail size={16} />
                            </button>
                          ) : (
                            <button
                              type="button"
                              aria-label="Mark as read"
                              data-tooltip="Mark as read"
                              onClick={() =>
                                void single(() => markNotificationRead(item.id), "Marked read.")
                              }
                            >
                              <IconCheck size={16} />
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label="Dismiss"
                            data-tooltip="Dismiss"
                            onClick={() =>
                              void single(
                                () => archiveNotification(item.id),
                                `Dismissed “${item.title}”. Find it under Archived.`,
                                () => restoreNotification(item.id),
                              )
                            }
                          >
                            <IconArchive size={16} />
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            ))
          : null}
        {!loading && data && rows.length ? (
          <footer className={css.listFooter}>
            <span>
              Showing {rows.length} of {data.filteredTotal}
            </span>
            {rows.length < data.filteredTotal ? (
              <ActionButton
                variant="secondary"
                disabled={loadingMore}
                onClick={() => void loadMore()}
              >
                {loadingMore ? "Loading…" : "Load more"}
              </ActionButton>
            ) : null}
          </footer>
        ) : null}
      </section>

      {notice ? (
        <div className={css.toast} role="status">
          <span>{notice.text}</span>
          {notice.undo ? (
            <button type="button" onClick={notice.undo}>
              Undo
            </button>
          ) : null}
          <button type="button" aria-label="Close" onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      ) : null}

      <DecisionDialog
        action={deciding?.action ?? null}
        title={deciding?.title}
        onClose={() => setDeciding(null)}
        onDecided={(message) => {
          const id = deciding?.id;
          if (id) setDecided((current) => new Set(current).add(id));
          setDeciding(null);
          setNotice({ text: message });
          void refresh();
        }}
      />
      <AssignDialog
        notificationId={assigning?.id ?? null}
        action={assigning?.action ?? null}
        title={assigning?.title}
        onClose={() => setAssigning(null)}
        onAssigned={(message) => {
          setAssigning(null);
          setNotice({ text: message });
          void refresh();
        }}
      />
    </div>
  );
}
