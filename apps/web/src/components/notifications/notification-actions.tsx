"use client";

import type {
  AssignAction,
  DecisionAction,
  NotificationAction,
  NotificationItem,
} from "@/lib/notifications-client";
import css from "./notification-actions.module.css";

/** Approve / Reject (D1 decisions) and the open link, in the order the API gives them. */
export function NotificationActionButtons({
  item,
  onDecide,
  onOpen,
  onAssign,
  size = "md",
}: {
  item: NotificationItem;
  onDecide: (action: DecisionAction, item: NotificationItem) => void;
  onOpen: (item: NotificationItem) => void;
  /** Shown only where the list offers "Assign to" (the Notifications page). */
  onAssign?: (action: AssignAction, item: NotificationItem) => void;
  size?: "sm" | "md";
}) {
  const actions: NotificationAction[] = (
    item.actions ??
    (item.actionHref
      ? [
          {
            type: "open",
            label: item.actionLabel ?? "Open",
            href: item.actionHref,
          },
        ]
      : [])
  ).filter((action) => action.type !== "assign" || onAssign);
  if (!actions.length) return null;
  return (
    <div className={`${css.row} ${size === "sm" ? css.small : ""}`}>
      {actions.map((action) =>
        action.type === "assign" ? (
          <button
            key="assign"
            type="button"
            className={css.open}
            onClick={(event) => {
              event.stopPropagation();
              onAssign?.(action, item);
            }}
          >
            Assign
          </button>
        ) : action.type === "open" ? (
          <button
            key="open"
            type="button"
            className={css.open}
            onClick={(event) => {
              event.stopPropagation();
              onOpen(item);
            }}
          >
            {action.label}
          </button>
        ) : (
          <button
            key={action.type}
            type="button"
            className={action.type === "approve" ? css.approve : css.reject}
            onClick={(event) => {
              event.stopPropagation();
              onDecide(action, item);
            }}
          >
            {action.type === "approve" ? "Approve" : "Reject"}
          </button>
        ),
      )}
    </div>
  );
}
