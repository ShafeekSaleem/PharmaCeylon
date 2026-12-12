"use client";

import type {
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
  size = "md",
}: {
  item: NotificationItem;
  onDecide: (action: DecisionAction, item: NotificationItem) => void;
  onOpen: (item: NotificationItem) => void;
  size?: "sm" | "md";
}) {
  const actions: NotificationAction[] =
    item.actions ??
    (item.actionHref
      ? [
          {
            type: "open",
            label: item.actionLabel ?? "Open",
            href: item.actionHref,
          },
        ]
      : []);
  if (!actions.length) return null;
  return (
    <div className={`${css.row} ${size === "sm" ? css.small : ""}`}>
      {actions.map((action) =>
        action.type === "open" ? (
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
