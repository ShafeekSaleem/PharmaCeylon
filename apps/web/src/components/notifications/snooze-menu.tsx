"use client";

import { useEffect, useRef, useState } from "react";
import { formatDayMonth, formatDisplayTime } from "@pharmaceylon/shared";
import { IconClock } from "@/components/icons";
import { Modal, ModalButton } from "@/components/ui";
import { DateTimeField } from "@/components/ui/date-time-field";
import {
  NOTIFICATION_SNOOZE_MAX_MS,
  type SnoozeChoice,
} from "@/lib/notifications-client";
import css from "./snooze-menu.module.css";

const HOUR = 60 * 60 * 1000;

function localInputValue(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Why a picked time can't be used, or null when it can. */
export function snoozeTimeProblem(
  value: string,
  now = Date.now(),
): string | null {
  if (!value) return "Choose a day and a time.";
  const at = new Date(value).getTime();
  if (Number.isNaN(at)) return "Choose a day and a time.";
  if (at <= now) return "Choose a time later than now.";
  if (at > now + NOTIFICATION_SNOOZE_MAX_MS)
    return "You can snooze for up to 3 days.";
  return null;
}

/**
 * Snooze · comes back unread (N1 #391, approved mockup): 1 hour, until the branch opens
 * tomorrow, 3 days, or a picked time up to 3 days away. The API works out "tomorrow" from the
 * branch's opening hours and refuses work that may not be snoozed (overdue, blocked).
 */
export function SnoozeMenu({
  onSnooze,
  disabled,
  label = "Snooze",
  compact = false,
  align = "right",
}: {
  onSnooze: (choice: SnoozeChoice) => void;
  disabled?: boolean;
  label?: string;
  /** Icon-only trigger, for tight rows. */
  compact?: boolean;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setNow(Date.now());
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

  function choose(choice: SnoozeChoice) {
    setOpen(false);
    onSnooze(choice);
  }

  const inThreeDays = new Date(now + 3 * 24 * HOUR);
  const problem = snoozeTimeProblem(picked, now);

  return (
    <div className={css.wrap} ref={ref}>
      <button
        type="button"
        className={compact ? css.iconTrigger : css.trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={compact ? label : undefined}
        data-tooltip={compact ? label : undefined}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
      >
        <IconClock size={compact ? 16 : 14} />
        {compact ? null : <span>{label}</span>}
      </button>
      {open ? (
        <div
          className={`${css.menu} ${align === "left" ? css.menuLeft : ""}`}
          role="menu"
        >
          <div className={css.heading}>Snooze · comes back unread</div>
          <button
            type="button"
            role="menuitem"
            className={css.option}
            onClick={() => choose({ preset: "1h" })}
          >
            <span>For 1 hour</span>
            <small>until {formatDisplayTime(now + HOUR)}</small>
          </button>
          <button
            type="button"
            role="menuitem"
            className={css.option}
            onClick={() => choose({ preset: "tomorrow" })}
          >
            <span>Until tomorrow</span>
            <small>when the branch opens</small>
          </button>
          <button
            type="button"
            role="menuitem"
            className={css.option}
            onClick={() => choose({ preset: "3d" })}
          >
            <span>For 3 days</span>
            <small>
              until {formatDayMonth(inThreeDays)},{" "}
              {formatDisplayTime(inThreeDays)}
            </small>
          </button>
          <button
            type="button"
            role="menuitem"
            className={css.option}
            onClick={() => {
              setOpen(false);
              setPicked(localInputValue(new Date(now + 2 * HOUR)));
              setPicking(true);
            }}
          >
            <span>Pick a time…</span>
            <small>up to 3 days</small>
          </button>
          <p className={css.note}>
            Snoozing a task snoozes it on your Daily work list too. Overdue and
            blocked work can&rsquo;t be snoozed.
          </p>
        </div>
      ) : null}
      <Modal
        open={picking}
        onClose={() => setPicking(false)}
        title="Snooze until"
        description="It comes back unread at this time. Up to 3 days from now."
        size="sm"
        footer={
          <>
            <ModalButton onClick={() => setPicking(false)}>Cancel</ModalButton>
            <ModalButton
              variant="primary"
              disabled={Boolean(problem)}
              onClick={() => {
                setPicking(false);
                onSnooze({ until: new Date(picked).toISOString() });
              }}
            >
              Snooze
            </ModalButton>
          </>
        }
      >
        <DateTimeField
          label="Snooze until"
          value={picked}
          onChange={setPicked}
          min={localInputValue(new Date(now)).slice(0, 10)}
          max={localInputValue(inThreeDays).slice(0, 10)}
        />
        {picked && problem ? <p className={css.problem}>{problem}</p> : null}
      </Modal>
    </div>
  );
}
