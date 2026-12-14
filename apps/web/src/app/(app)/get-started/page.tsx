"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  DISPLAY_LOCALE,
  READINESS_STAGES,
  READINESS_STAGE_LABELS,
  READINESS_TASKS,
  readinessStageProgress,
  type ReadinessStage,
} from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import {
  IconAlertTriangle,
  IconCheck,
  IconCheckCircle,
  IconChevronRight,
  IconGrid,
  IconSparkles,
  IconUpload,
} from "@/components/icons";
import { PageHeader } from "@/components/ui";
import { useAuth } from "@/lib/use-auth";
import { useRoleAccess } from "@/lib/use-role-access";
import {
  completeSetupJourney,
  confirmSetupTask,
  fetchSetupBranches,
  fetchSetupReadiness,
  notifySetupJourneyChanged,
  type SetupBranchProgress,
  type SetupReadiness,
} from "@/lib/setup-readiness-client";
import { OpeningStockDrafts } from "../products/import/components/opening-stock-drafts";
import css from "./get-started.module.css";

type Task = SetupReadiness["tasks"][number];

/** What each stage covers, shown on the collapsed stage rows (OB1 board "Get started"). */
const STAGE_SUMMARY: Record<ReadinessStage, string> = {
  pharmacy: "Details, licence, pharmacist, how you sell",
  stock: "Products, opening stock, suppliers, customers",
  counters: "Install, enroll, test receipt, quick keys",
  team: "Invite, roles, PIN at a counter",
  go_live: "Optional extras, go-live check, first sale",
};

const PRIMARY_ACTION: Partial<Record<Task["key"], string>> = {
  products: "Set up products",
  enroll_counter: "Set up counter",
  licence_pharmacist: "Add details",
  sales_settings: "Review",
  invite_team: "Invite people",
  import_suppliers: "Import",
  import_customers: "Import",
  quick_keys: "Choose",
  prepare_staff: "See who is ready",
};

function stageOf(task: Task): ReadinessStage {
  return task.stage ?? READINESS_TASKS[task.key]?.stage ?? "go_live";
}

/** Steps completed by a decision on this page rather than by something happening elsewhere. */
function confirmedHere(task: Task): boolean {
  // "Review how you sell" has its own page, one confirmation per section (OB1 B2).
  return task.key === "opening_inventory" && Boolean(task.facts);
}

export default function GetStartedPage() {
  const { branchId } = useAuth();
  return <GetStartedContent key={branchId ?? "none"} />;
}

function GetStartedContent() {
  const router = useRouter();
  const { setBranchId } = useAuth();
  const { userRoles } = useRoleAccess();
  const [data, setData] = useState<SetupReadiness | null>(null);
  const [branches, setBranches] = useState<SetupBranchProgress[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [picked, setPicked] = useState<ReadinessStage | null>(null);

  useEffect(() => {
    setError(null);
    void fetchSetupReadiness()
      .then(setData)
      .catch((cause) =>
        setError(
          cause instanceof Error
            ? cause.message
            : "Unable to load setup progress",
        ),
      );
    // The picker is a convenience: without it the page still works for this branch.
    void fetchSetupBranches?.()
      .then((rows) => setBranches(Array.isArray(rows) ? rows : []))
      .catch(() => setBranches([]));
  }, []);

  useEffect(() => {
    if (data && !data.journeyEnabled) router.replace("/dashboard");
  }, [data, router]);

  const stages = useMemo(
    () => (data ? (data.stages ?? readinessStageProgress(data.tasks)) : []),
    [data],
  );
  const nextTask = useMemo(
    () => data?.tasks.find((task) => task.key === data.nextTask) ?? null,
    [data],
  );
  const defaultStage: ReadinessStage = nextTask
    ? stageOf(nextTask)
    : (stages.find((stage) => !stage.complete)?.key ?? "pharmacy");
  const stage = picked ?? defaultStage;

  async function confirm(task: "opening_inventory") {
    setConfirming(task);
    setError(null);
    try {
      setData(await confirmSetupTask(task));
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to confirm this step",
      );
    } finally {
      setConfirming(null);
    }
  }

  async function finishSetup() {
    setFinishing(true);
    setError(null);
    try {
      const result = await completeSetupJourney();
      notifySetupJourneyChanged();
      router.replace(result.nextPath);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to finish setup",
      );
      setFinishing(false);
    }
  }

  if (!userRoles.includes("owner")) {
    return (
      <Alert variant="error">
        The setup journey is available to workspace owners only.
      </Alert>
    );
  }
  if (!data && !error)
    return <div className={css.loading}>Loading your setup journey…</div>;
  if (!data) return <Alert variant="error">{error}</Alert>;
  if (!data.journeyEnabled) {
    return <div className={css.loading}>Opening your dashboard…</div>;
  }

  const stageIndex = READINESS_STAGES.indexOf(stage);
  const stageProgress = stages.find((item) => item.key === stage);
  const stageTasks = data.tasks.filter((task) => stageOf(task) === stage);
  const stillNeeded = data.tasks.filter(
    (task) => !task.optional && !task.complete,
  );
  const otherBranches = branches.filter(
    (branch) => branch.branchId !== data.branch.id,
  );

  return (
    <div className={css.page}>
      <PageHeader
        title={
          data.readyForSales
            ? `${data.branch.name} is ready to sell`
            : `Get ${data.branch.name} ready to sell`
        }
        description={`${data.tenant.name}${branches.length > 1 ? ` · ${branches.length} branches in setup` : ""} · each step ticks itself from what is really set up`}
        actions={
          <Link href="/dashboard" className={css.secondaryButton}>
            Explore the dashboard
          </Link>
        }
      />

      {error ? <Alert variant="error">{error}</Alert> : null}

      {otherBranches.length > 0 ? (
        <div role="group" aria-label="Branch" className={css.branchPicker}>
          <button type="button" aria-pressed="true" className={css.branchOn}>
            {data.branch.name}{" "}
            <span>
              {data.completedCount} of {data.totalCount}
            </span>
          </button>
          {otherBranches.map((branch) => (
            <button
              type="button"
              key={branch.branchId}
              aria-pressed="false"
              className={css.branchOff}
              onClick={() => setBranchId(branch.branchId)}
            >
              {branch.name}{" "}
              <span>
                {branch.isNew ? "new · " : ""}
                {branch.completedCount} of {branch.totalCount}
              </span>
            </button>
          ))}
          <Link href="/settings/branches" className={css.branchAdd}>
            + Add a branch
          </Link>
        </div>
      ) : null}

      <div className={css.stages} role="group" aria-label="Setup stages">
        {stages.map((item, index) => {
          const on = item.key === stage;
          const percent = item.total
            ? Math.round((item.completed / item.total) * 100)
            : 0;
          return (
            <button
              type="button"
              key={item.key}
              aria-pressed={on}
              className={`${css.stage}${on ? ` ${css.stageOn}` : ""}`}
              onClick={() => setPicked(item.key)}
            >
              <span className={css.stageTitle}>
                <StepDot
                  state={
                    item.complete && item.total > 0
                      ? "done"
                      : on
                        ? "now"
                        : "todo"
                  }
                  n={index + 1}
                />
                <b>{item.label}</b>
              </span>
              <span className={css.stageCount}>
                {item.total
                  ? `${item.completed} of ${item.total} done`
                  : data.tasks.some((task) => stageOf(task) === item.key)
                    ? "Optional steps only"
                    : "Nothing to do yet"}
              </span>
              <Bar percent={percent} label={`${item.label} progress`} />
            </button>
          );
        })}
      </div>

      <div className={css.layout}>
        <div className={css.mainColumn}>
          <section
            className={css.card}
            aria-label={READINESS_STAGE_LABELS[stage]}
          >
            <div className={css.cardHead}>
              <h2>{READINESS_STAGE_LABELS[stage]}</h2>
              <p>
                Stage {stageIndex + 1} of {READINESS_STAGES.length}
                {stageProgress && stageProgress.total
                  ? ` · ${stageProgress.completed} of ${stageProgress.total} done`
                  : ""}
              </p>
            </div>
            {stageTasks.length ? (
              <ol className={css.steps}>
                {stageTasks.map((task, index) => (
                  <StepRow
                    key={task.key}
                    task={task}
                    n={index + 1}
                    isNext={task.key === data.nextTask}
                    confirming={confirming === task.key}
                    onConfirm={() => void confirm("opening_inventory")}
                  />
                ))}
              </ol>
            ) : (
              <p className={css.emptyStage}>
                Nothing to do here yet for {data.branch.name}.
              </p>
            )}
          </section>

          {stage === "stock" ? <OpeningStockDrafts /> : null}

          {stage === "go_live" ? (
            <section className={css.card} aria-label="Go-live check">
              <div className={css.sideBody}>
                <p className={css.eyebrow}>Go-live check</p>
                <p className={css.sideNote}>
                  Before the first real sale, check counters, staff, stock and
                  your pharmacist in one place, then switch {data.branch.name}{" "}
                  live.
                </p>
                <div>
                  <Link href="/get-started/go-live" className={css.primaryButton}>
                    Run the go-live check
                  </Link>
                </div>
              </div>
            </section>
          ) : null}

          <section
            className={`${css.card} ${css.otherStages}`}
            aria-label="Other stages"
          >
            <ol>
              {stages
                .map((item, index) => ({ item, index }))
                .filter(({ item }) => item.key !== stage)
                .map(({ item, index }) => (
                  <li key={item.key}>
                    <button type="button" onClick={() => setPicked(item.key)}>
                      <StepDot
                        state={
                          item.complete && item.total > 0 ? "done" : "todo"
                        }
                        n={index + 1}
                      />
                      <b>{item.label}</b>
                      <span>{STAGE_SUMMARY[item.key]}</span>
                      <IconChevronRight size={16} />
                    </button>
                  </li>
                ))}
            </ol>
          </section>
        </div>

        <aside className={css.sideColumn}>
          <section className={css.card} aria-label="Still needed">
            <div className={css.sideBody}>
              {stillNeeded.length ? (
                <>
                  <p className={css.eyebrow}>
                    Still needed before {data.branch.name} can sell
                  </p>
                  <ul className={css.needList}>
                    {stillNeeded.map((task) => (
                      <li key={task.key}>
                        <IconAlertTriangle size={16} />
                        <span>{task.title}</span>
                      </li>
                    ))}
                  </ul>
                  <p className={css.sideNote}>
                    Selling stays off at this branch until these are done. Other
                    branches are not affected.
                  </p>
                </>
              ) : (
                <>
                  <p className={css.eyebrow}>Ready to sell</p>
                  <p className={css.readyLine}>
                    <IconCheckCircle size={18} />
                    Every required step for {data.branch.name} is done.
                  </p>
                  {data.readyForSales ? (
                    <button
                      type="button"
                      className={css.primaryButton}
                      disabled={finishing}
                      onClick={() => void finishSetup()}
                    >
                      {finishing
                        ? "Finishing setup…"
                        : "Finish setup and go to dashboard"}
                    </button>
                  ) : null}
                </>
              )}
            </div>
          </section>

          <section className={css.card} aria-label="Make it yours">
            <div className={css.sideBody}>
              <p className={css.eyebrow}>Make it yours · optional</p>
              {!data.optional.logoAdded ? (
                <Link href="/settings/tenant-profile" className={css.extra}>
                  <IconUpload size={18} />
                  <span>
                    <b>Add your logo</b>
                    <small>Printed on invoices and receipts.</small>
                  </span>
                  <IconChevronRight size={15} />
                </Link>
              ) : null}
              {data.optional.catalogCoverage.ranged > 0 ? (
                <Link
                  href="/products/manage?view=needs_category"
                  className={css.extra}
                >
                  <IconGrid size={18} />
                  <span>
                    <b>Organize your catalog</b>
                    <small>
                      {data.optional.catalogOrganized
                        ? "Everything you sell is filed under a category."
                        : `${data.optional.catalogCoverage.unplaced.toLocaleString(DISPLAY_LOCALE)} of ${data.optional.catalogCoverage.ranged.toLocaleString(DISPLAY_LOCALE)} products still need a category.`}
                    </small>
                  </span>
                  <IconChevronRight size={15} />
                </Link>
              ) : null}
              <Link href="/get-started/extras" className={css.extra}>
                <IconSparkles size={18} />
                <span>
                  <b>Optional extras</b>
                  <small>Loyalty points, customer credit and email.</small>
                </span>
                <IconChevronRight size={15} />
              </Link>
              <Link href="/practice" className={css.extra}>
                <IconSparkles size={18} />
                <span>
                  <b>Practice pharmacy</b>
                  <small>Try selling and receiving on sample data first.</small>
                </span>
                <IconChevronRight size={15} />
              </Link>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function StepDot({ state, n }: { state: "done" | "now" | "todo"; n: number }) {
  if (state === "done")
    return (
      <span className={`${css.dot} ${css.dotDone}`} aria-label="Done">
        <IconCheck size={14} />
      </span>
    );
  return (
    <span
      className={`${css.dot} ${state === "now" ? css.dotNow : css.dotTodo}`}
    >
      {n}
    </span>
  );
}

function Bar({ percent, label }: { percent: number; label: string }) {
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      className={css.bar}
    >
      <i style={{ width: `${percent}%` }} />
    </span>
  );
}

function StepRow({
  task,
  n,
  isNext,
  confirming,
  onConfirm,
}: {
  task: Task;
  n: number;
  isNext: boolean;
  confirming: boolean;
  onConfirm: () => void;
}) {
  const state = task.complete ? "done" : isNext ? "now" : "todo";
  return (
    <li className={`${css.step}${isNext ? ` ${css.stepNow}` : ""}`}>
      <StepDot state={state} n={n} />
      <div className={css.stepCopy}>
        <strong>
          {task.title}
          {task.optional ? (
            <span className={css.optionalMark}> · optional</span>
          ) : null}
        </strong>
        <p>{task.description}</p>
        {/* The values behind the decision. Without these, "Confirm" was a button that asked
            you to agree to something you were never shown. */}
        {task.facts && task.facts.length > 0 ? (
          <ul className={css.facts}>
            {task.facts.map((fact) => (
              <li
                key={fact.label}
                className={
                  fact.ok === false
                    ? css.factWarn
                    : fact.ok
                      ? css.factOk
                      : undefined
                }
              >
                {fact.label} <b>{fact.value}</b>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className={css.stepActions}>
        {task.complete ? (
          <>
            <span className={css.completeBadge}>Complete</span>
            <Link href={task.href} className={css.textLink}>
              View
            </Link>
          </>
        ) : !task.available && !task.optional ? (
          <span className={css.pendingBadge}>After previous step</span>
        ) : confirmedHere(task) ? (
          <>
            <Link href={task.href} className={css.textLink}>
              View batches
            </Link>
            <button
              type="button"
              className={css.primarySmall}
              disabled={confirming}
              onClick={onConfirm}
            >
              {confirming ? "Saving…" : "These are correct"}
            </button>
          </>
        ) : task.available ? (
          <Link
            href={task.href}
            className={task.optional ? css.textLink : css.primarySmall}
          >
            {PRIMARY_ACTION[task.key] ?? "Continue"}
          </Link>
        ) : null}
      </div>
    </li>
  );
}
