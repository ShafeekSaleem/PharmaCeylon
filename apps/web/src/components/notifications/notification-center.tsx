"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  IconAlertTriangle,
  IconBell,
  IconBox,
  IconCheck,
  IconClipboardList,
  IconPackage,
  IconTruck,
} from "@/components/icons";
import { useAuth } from "@/lib/use-auth";
import {
  fetchNotifications,
  fetchUnreadCount,
  markAllNotificationsRead,
  markNotificationRead,
  relativeNotificationTime,
  type DecisionAction,
  type NotificationItem,
} from "@/lib/notifications-client";
import { formatDisplayTime } from "@pharmaceylon/shared";
import { DecisionDialog } from "./decision-dialog";
import { NotificationActionButtons } from "./notification-actions";
import css from "./notifications.module.css";

/** How often the bell looks for news. */
const BELL_POLL_MS = 30_000;

type BellTab = "all" | "action_required" | "snoozed";
const BELL_TABS: Array<{ value: BellTab; label: string }> = [
  { value: "all", label: "All" },
  { value: "action_required", label: "Needs action" },
  { value: "snoozed", label: "Snoozed" },
];

function categoryIcon(item: NotificationItem) {
  const props = { size: 16 };
  if (item.severity === "critical") return <IconAlertTriangle {...props} />;
  switch (item.category) {
    case "inventory":
      return <IconPackage {...props} />;
    case "expiry":
      return <IconAlertTriangle {...props} />;
    case "purchasing":
      return <IconClipboardList {...props} />;
    case "transfers":
      return <IconTruck {...props} />;
    case "stocktakes":
      return <IconBox {...props} />;
    default:
      return <IconBell {...props} />;
  }
}

export function NotificationCenter() {
  const router = useRouter();
  const { branchId, user, setBranchId } = useAuth();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [counts, setCounts] = useState<Record<BellTab, number>>({
    all: 0,
    action_required: 0,
    snoozed: 0,
  });
  const [tab, setTab] = useState<BellTab>("all");
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [deciding, setDeciding] = useState<{
    action: DecisionAction;
    title: string;
    id: string;
  } | null>(null);
  // Hidden until the background scan resolves it, so a decision can't be pressed twice.
  const [decided, setDecided] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(
    async (showSpinner = false) => {
      if (showSpinner) setLoading(true);
      try {
        const response = await fetchNotifications(`take=6&status=${tab}`);
        setItems(response.items);
        setUnread(response.unread);
        setCounts({
          all: response.total,
          action_required: response.actionRequired,
          snoozed: response.snoozed ?? 0,
        });
        setFailed(false);
      } catch {
        setFailed(true);
      } finally {
        setLoading(false);
      }
    },
    [tab],
  );

  // N1 review S8: while the bell is closed only the unread count is polled (one cheap query),
  // and not at all while the tab is hidden; the list itself loads when the bell opens.
  const refreshCount = useCallback(async () => {
    if (typeof document !== "undefined" && document.hidden) return;
    try {
      const response = await fetchUnreadCount();
      setUnread(response.unread);
    } catch {
      // The next poll tries again; the badge keeps its last value.
    }
  }, []);

  useEffect(() => {
    if (open) return;
    void refreshCount();
    const interval = window.setInterval(() => void refreshCount(), BELL_POLL_MS);
    const onFocus = () => void refreshCount();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [open, refreshCount, branchId]);

  useEffect(() => {
    if (!open) return;
    void load(true);
    const interval = window.setInterval(() => {
      if (!document.hidden) void load();
    }, BELL_POLL_MS);
    return () => window.clearInterval(interval);
  }, [open, load, branchId]);

  useEffect(() => {
    function onOutside(event: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node))
        setOpen(false);
    }
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  async function openItem(item: NotificationItem) {
    if (!item.readAt) {
      setItems((rows) =>
        rows.map((row) =>
          row.id === item.id
            ? { ...row, readAt: new Date().toISOString() }
            : row,
        ),
      );
      setUnread((value) => Math.max(0, value - 1));
      void markNotificationRead(item.id).catch(() => void load());
    }
    setOpen(false);
    // A notice is about one branch's document; open it on that branch, or the link lands on
    // "not found" while the header is set to another branch you also work at.
    if (
      item.branchId &&
      item.branchId !== branchId &&
      user?.branchRoles.some((role) => role.branchId === item.branchId)
    ) {
      setBranchId(item.branchId);
    }
    if (item.actionHref) router.push(item.actionHref);
  }

  function onDecided(message: string) {
    const id = deciding?.id;
    if (id) setDecided((current) => new Set(current).add(id));
    setDeciding(null);
    setNotice(message);
    void load();
  }

  async function markAllRead() {
    if (unread === 0) return;
    const now = new Date().toISOString();
    setItems((rows) =>
      rows.map((row) => ({ ...row, readAt: row.readAt ?? now })),
    );
    setUnread(0);
    try {
      await markAllNotificationsRead();
    } catch {
      void load();
    }
  }

  return (
    <div className={css.centerWrap} ref={wrapRef}>
      <button
        type="button"
        className={`${css.bellButton}${open ? ` ${css.bellButtonActive}` : ""}`}
        aria-label={
          unread ? `Notifications, ${unread} unread` : "Notifications"
        }
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <IconBell size={20} />
        {unread ? (
          <span className={css.unreadBadge}>
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className={css.menu}>
          <header className={css.menuHeader}>
            <div>
              <strong>Notifications</strong>
              <span>
                {unread ? `${unread} unread` : "You’re all caught up"}
                {counts.action_required
                  ? ` · ${counts.action_required} need${counts.action_required === 1 ? "s" : ""} your decision`
                  : ""}
              </span>
            </div>
            <button type="button" onClick={markAllRead} disabled={!unread}>
              <IconCheck size={14} /> Mark all read
            </button>
          </header>

          <div className={css.tabs} role="tablist" aria-label="Show">
            {BELL_TABS.map((option) => (
              <button
                key={option.value}
                type="button"
                role="tab"
                aria-selected={tab === option.value}
                className={tab === option.value ? css.tabActive : undefined}
                onClick={() => setTab(option.value)}
              >
                {option.label}
                <span>{counts[option.value]}</span>
              </button>
            ))}
          </div>
          {notice ? (
            <div className={css.notice} role="status">
              {notice}
              <button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}>
                ×
              </button>
            </div>
          ) : null}

          <div className={css.menuBody}>
            {loading ? (
              <div className={css.menuState}>Loading notifications…</div>
            ) : null}
            {!loading && failed ? (
              <div className={css.menuState}>
                Couldn’t load notifications.
                <button type="button" onClick={() => void load(true)}>
                  Try again
                </button>
              </div>
            ) : null}
            {!loading && !failed && !items.length ? (
              <div className={css.emptyState}>
                <span>
                  <IconCheck size={20} />
                </span>
                <strong>
                  {tab === "snoozed"
                    ? "Nothing snoozed"
                    : tab === "action_required"
                      ? "Nothing waiting for you"
                      : "No active notifications"}
                </strong>
                <small>
                  {tab === "snoozed"
                    ? "Snoozed notifications come back unread at the time you chose."
                    : "Operational alerts will appear here when something needs attention."}
                </small>
              </div>
            ) : null}
            {!loading && !failed
              ? items.filter((item) => !decided.has(item.id)).map((item) => (
                  <div
                    key={item.id}
                    className={`${css.menuItem}${!item.readAt ? ` ${css.menuItemUnread}` : ""}`}
                  >
                    <span
                      className={`${css.itemIcon} ${css[`severity_${item.severity}`]}`}
                    >
                      {categoryIcon(item)}
                    </span>
                    <div className={css.itemCopy}>
                      <button
                        type="button"
                        className={css.itemOpen}
                        onClick={() => void openItem(item)}
                      >
                        <span className={css.itemTitle}>{item.title}</span>
                        {item.message ? (
                          <span className={css.itemMessage}>{item.message}</span>
                        ) : null}
                      </button>
                      <span className={css.itemMeta}>
                        {item.branch?.name ? `${item.branch.name} · ` : ""}
                        {item.snoozedUntil && tab === "snoozed"
                          ? `Back at ${formatDisplayTime(item.snoozedUntil)}`
                          : relativeNotificationTime(item.updatedAt)}
                      </span>
                      <NotificationActionButtons
                        item={item}
                        size="sm"
                        onOpen={(row) => void openItem(row)}
                        onDecide={(action, row) =>
                          setDeciding({ action, title: row.title, id: row.id })
                        }
                      />
                    </div>
                    {!item.readAt ? (
                      <span className={css.unreadDot}>
                        <span className="pc-sr-only">Unread</span>
                      </span>
                    ) : null}
                  </div>
                ))
              : null}
          </div>

          <Link
            href="/notifications"
            className={css.viewAll}
            onClick={() => setOpen(false)}
          >
            View all notifications
          </Link>
        </div>
      ) : null}
      <DecisionDialog
        action={deciding?.action ?? null}
        title={deciding?.title}
        onClose={() => setDeciding(null)}
        onDecided={onDecided}
      />
    </div>
  );
}
