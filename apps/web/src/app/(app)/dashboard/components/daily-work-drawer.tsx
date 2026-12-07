"use client";

import type { DailyWorkItem } from "@pharmaceylon/shared";
import { IconRefresh } from "@/components/icons";
import {
  approvalPermissionKey,
  priorityReason,
  taskStage,
  TASK_STAGE_LABELS,
  workCategoryLabel,
} from "../lib/daily-work-derivations";
import { formatWorkDeadline, updatedLabel } from "../lib/daily-work-deadline";
import { pillToneClass } from "../lib/daily-work-client-filters";
import { DailyWorkAssignPanel } from "./daily-work-assign-panel";
import { DailyWorkEscalatePanel } from "./daily-work-escalate-panel";
import css from "./daily-work.module.css";

type Props = {
  item: DailyWorkItem;
  activeBranchId: string;
  activeBranchName: string;
  timezone: string;
  asOf: string;
  onClose: () => void;
  onSwitchBranch: (branchId: string) => void;
  onItemUpdated: (item: DailyWorkItem) => void;
};

export function DailyWorkDrawer({
  item,
  activeBranchId,
  activeBranchName,
  timezone,
  asOf,
  onClose,
  onSwitchBranch,
  onItemUpdated,
}: Props) {
  const readOnly = item.branchId != null && item.branchId !== activeBranchId;
  const branchName = item.branchName ?? activeBranchName;
  const reason = priorityReason(item, asOf, timezone);
  const deadline = formatWorkDeadline(item, timezone, asOf);

  return (
    <>
      <div
        className={css.drawerBackdrop}
        role="presentation"
        onClick={onClose}
        onKeyDown={() => {}}
      />
      <aside className={css.drawer} aria-label="Task details">
        <header>
          <div className={css.eyebrow}>
            {item.reference}
            <button type="button" className={css.clearFilters} onClick={onClose}>
              Close ×
            </button>
          </div>
          <h2 className={css.taskCellTitle}>{item.title}</h2>
          <p className={css.taskCellMeta}>
            {branchName}
            <span
              className={`${css.pill} ${readOnly ? css.pillInfo : css.pillOk}`}
            >
              {readOnly ? "View only" : "Active"}
            </span>
            <span
              className={`${css.pill} ${pillToneClass(reason.tone, css)}`}
            >
              {reason.label}
            </span>
            <span
              className={`${css.pill} ${
                taskStage(item) === "blocked"
                  ? css.pillStageBlocked
                  : css.pillStageDecision
              }`}
            >
              {TASK_STAGE_LABELS[taskStage(item)]}
            </span>
          </p>
        </header>
        {readOnly ? (
          <div className={css.drawerNotice}>
            You are reading {branchName}&apos;s work. Your active branch is{" "}
            {activeBranchName}, so deciding here is switched off. Switch to{" "}
            {branchName} to act. Nothing is approved by switching.
          </div>
        ) : null}
        <dl className={css.taskCellMeta}>
          <div>
            <dt>Branch</dt>
            <dd>{branchName}</dd>
          </div>
          <div>
            <dt>Deadline</dt>
            <dd>
              {deadline.primary}
              <span className={css.deadlineSecondary}>{deadline.secondary}</span>
            </dd>
          </div>
          <div>
            <dt>Owner</dt>
            <dd>{item.mine ? "You" : item.owner}</dd>
          </div>
          <div>
            <dt>Module</dt>
            <dd>{workCategoryLabel(item.category)}</dd>
          </div>
          {item.approval ? (
            <div>
              <dt>Reason for decision authority</dt>
              <dd>{approvalPermissionKey(item.kind)}</dd>
            </div>
          ) : null}
          <div>
            <dt>Freshness</dt>
            <dd>{updatedLabel(asOf, timezone)}</dd>
          </div>
        </dl>
        {readOnly && item.branchId ? (
          <button
            type="button"
            className={css.primary}
            onClick={() => onSwitchBranch(item.branchId!)}
          >
            Switch to {branchName} to act
          </button>
        ) : null}
        <div className={readOnly ? css.drawerLocked : undefined}>
          <button type="button" className={css.taskAction} disabled={readOnly}>
            {readOnly ? "🔒 " : ""}
            {item.action}
          </button>
        </div>
        {readOnly ? null : (
          <DailyWorkAssignPanel item={item} onUpdated={onItemUpdated} />
        )}
        {readOnly ? null : (
          <DailyWorkEscalatePanel item={item} onUpdated={onItemUpdated} />
        )}
        <div className={css.drawerLocked}>
          <button type="button" className={css.taskAction} disabled>
            Snooze
          </button>
          <p className={css.note}>Snooze comes next.</p>
        </div>
        <footer className={css.footer}>
          <span>
            {readOnly ? `Read only · ${branchName}` : `Acting · ${branchName}`}
          </span>
          <button type="button" onClick={onClose}>
            Close
          </button>
        </footer>
      </aside>
    </>
  );
}