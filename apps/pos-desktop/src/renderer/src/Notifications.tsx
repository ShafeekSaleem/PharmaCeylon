import { useCallback, useEffect, useRef, useState } from "react";
import { KeyBinding, KeyScope } from "./keymap";
import type {
  CounterNotification,
  CounterNotificationAction,
  CounterNotificationsView,
} from "../../shared/ipc-contract";
import { time, useNow } from "./format";
import { Icon } from "./Icon";
import { invoke } from "./invoke";
import {
  ageText,
  drawerSubtitle,
  NOTIFICATION_POLL_MS,
  OPEN_LABEL,
  SNOOZE_CHOICES,
  TARGET_LABEL,
} from "./notifications-model";
import styles from "./Notifications.module.css";
import ui from "./ui.module.css";
import { cx } from "./useAction";

type Act = (
  ids: string[],
  action: CounterNotificationAction,
  preset?: "1h" | "tomorrow" | "3d",
) => Promise<void>;

/**
 * N1 #391 PR 5: the counter's notifications for whoever is signed in. Re-read every minute and
 * when the window comes back to the front; read, dismiss and snooze answer with the new list
 * (kept and sent later when the counter is offline).
 */
export function useCounterNotifications(active: boolean) {
  const [view, setView] = useState<CounterNotificationsView | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await invoke(() => window.pos.counterNotifications());
    if (result.ok) {
      setView(result.value);
      setError(null);
    } else setError(result.error.message);
  }, []);

  useEffect(() => {
    if (!active) {
      setView(null);
      return;
    }
    void load();
    const timer = window.setInterval(() => void load(), NOTIFICATION_POLL_MS);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [active, load]);

  const act: Act = useCallback(async (ids, action, preset) => {
    const result = await invoke(() =>
      window.pos.counterNotificationAct({ ids, action, ...(preset ? { preset } : {}) }),
    );
    if (result.ok) {
      setView(result.value);
      setError(null);
    } else setError(result.error.message);
  }, []);

  return { view, error, act, reload: load };
}

export function NotificationBell({
  unread,
  open,
  onClick,
}: {
  unread: number;
  open: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cx(styles.bell, open && styles.bellOpen)}
      onClick={onClick}
      aria-expanded={open}
      aria-haspopup="dialog"
      aria-keyshortcuts="F2"
      title="Notifications (F2)"
      aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
    >
      <Icon name="bell" />
      {unread ? <span className={styles.count}>{unread > 99 ? "99+" : unread}</span> : null}
    </button>
  );
}

function SnoozeButton({ onSnooze }: { onSnooze: (preset: "1h" | "tomorrow" | "3d") => void }) {
  const [open, setOpen] = useState(false);
  return (
    <span className={styles.snoozeWrap}>
      <button
        type="button"
        className={cx(ui.btn, ui.ghost, ui.sm)}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="clock" />
        Snooze
      </button>
      {open ? (
        <span className={styles.snoozeMenu} role="menu">
          {SNOOZE_CHOICES.map((choice) => (
            <button
              key={choice.preset}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onSnooze(choice.preset);
              }}
            >
              {choice.label}
            </button>
          ))}
        </span>
      ) : null}
    </span>
  );
}

function NotificationRow({
  item,
  now,
  onOpen,
  onAct,
}: {
  item: CounterNotification;
  now: Date;
  onOpen: (item: CounterNotification) => void;
  onAct: Act;
}) {
  return (
    <article
      className={cx(
        styles.item,
        !item.readAt && styles.unread,
        item.severity === "critical" && styles.critical,
      )}
    >
      <div className={styles.itemHead}>
        <b>{item.title}</b>
        {item.severity === "critical" ? <span className={styles.criticalPill}>Critical</span> : null}
      </div>
      {item.message ? <p>{item.message}</p> : null}
      <small>
        {TARGET_LABEL[item.target]} · {ageText(item.createdAt, now)}
      </small>
      <div className={styles.itemActions}>
        <button type="button" className={cx(ui.btn, ui.outline, ui.sm)} onClick={() => onOpen(item)}>
          {OPEN_LABEL[item.target]}
        </button>
        <SnoozeButton onSnooze={(preset) => void onAct([item.id], "snooze", preset)} />
        <button
          type="button"
          className={cx(ui.btn, ui.ghost, ui.sm)}
          onClick={() => void onAct([item.id], "archive")}
        >
          <Icon name="x" />
          Dismiss
        </button>
      </div>
    </article>
  );
}

/** The drawer opens over the right side; the basket stays on the left. */
export function NotificationDrawer({
  view,
  error,
  webTasks,
  onClose,
  onOpen,
  onAct,
}: {
  view: CounterNotificationsView | null;
  error: string | null;
  /** "N tasks need you on the web": a count only, never their titles (W11). */
  webTasks: number | null;
  onClose: () => void;
  onOpen: (item: CounterNotification) => void;
  onAct: Act;
}) {
  const now = useNow();
  const unreadIds = view?.items.filter((item) => !item.readAt).map((item) => item.id) ?? [];
  const drawerRef = useRef<HTMLElement>(null);
  // N1 review S9: focus moves into the drawer when it opens and back where it was when it closes.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const first = drawerRef.current?.querySelector<HTMLElement>(
      `.${styles.list} button, header button:not([disabled])`,
    );
    (first ?? drawerRef.current)?.focus();
    return () => before?.focus?.();
  }, []);
  return (
    <KeyScope layer>
      <KeyBinding
        keys="Escape"
        onKey={() => {
          onClose();
          return true;
        }}
      />
      <div className={styles.scrim} onClick={onClose} aria-hidden="true" />
      <aside
        ref={drawerRef}
        tabIndex={-1}
        className={cx(ui.panel, styles.drawer)}
        role="dialog"
        aria-modal="true"
        aria-label="Notifications"
      >
        <header className={styles.head}>
          <div>
            <h2>Notifications</h2>
            <small>{view ? drawerSubtitle(view) : "For this counter and for you"}</small>
          </div>
          <button
            type="button"
            className={cx(ui.btn, ui.ghost, ui.sm)}
            disabled={!unreadIds.length}
            onClick={() => void onAct(unreadIds, "read")}
          >
            <Icon name="check-circle" />
            Mark all read
          </button>
          <button type="button" className={cx(ui.btn, ui.ghost, ui.sm)} onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </header>
        {view?.offline ? (
          <p className={cx(ui.note, ui.noteWarn, styles.offline)}>
            <Icon name="wifi-off" />
            Offline: this list is from {time(new Date(view.asOf))}. Read, dismiss and snooze are
            kept and sent when the counter reconnects.
          </p>
        ) : null}
        {error ? <p className={cx(ui.note, ui.noteBad, styles.offline)}>{error}</p> : null}
        <div className={styles.list}>
          {view && view.items.length === 0 ? (
            <div className={styles.empty}>
              <Icon name="check-circle" />
              <b>Nothing for this counter</b>
              <small>Work waiting here, counter alerts and stock warnings show up here.</small>
            </div>
          ) : null}
          {view?.items.map((item) => (
            <NotificationRow key={item.id} item={item} now={now} onOpen={onOpen} onAct={onAct} />
          ))}
        </div>
        {webTasks ? (
          <footer className={styles.web}>
            <Icon name="monitor" />
            <div>
              <b>
                {webTasks} task{webTasks === 1 ? "" : "s"} need{webTasks === 1 ? "s" : ""} you on the
                web
              </b>
              <small>Purchase orders, approvals and other back-office work. Titles stay on the web.</small>
            </div>
          </footer>
        ) : null}
      </aside>
    </KeyScope>
  );
}

/** Owner decision D2: one critical notice, between sales only; no Windows pop-ups. */
export function CriticalBanner({
  notice,
  onView,
  onDismiss,
}: {
  notice: CounterNotification;
  onView: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className={styles.banner} role="alert">
      <Icon name="alert-triangle" />
      <p>
        <b>Critical:</b> {notice.title}
        {notice.message ? <span> {notice.message}</span> : null}
      </p>
      <button type="button" className={cx(ui.btn, ui.outline, ui.sm)} onClick={onView}>
        View
      </button>
      <button type="button" className={cx(ui.btn, ui.ghost, ui.sm)} onClick={onDismiss}>
        Dismiss
      </button>
    </div>
  );
}
