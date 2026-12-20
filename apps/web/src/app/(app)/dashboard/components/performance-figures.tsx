import { IconBanknote, IconTarget } from "@/components/icons";
import { formatMoney } from "@/app/(app)/inventory/utils";
import { Figure } from "./dashboard-figure";
import css from "./branch-overview.module.css";

type Performance = {
  sales: number;
  completed: number;
  dailyTarget?: number | null;
};

export function PerformanceFigures({
  records,
  trend,
  branches,
  only,
}: {
  records: Performance[];
  trend?: (number | undefined)[];
  branches?: number;
  /** Render just one of the two figures, when key figures are picked one by one. */
  only?: "average" | "target";
}) {
  const sales = records.reduce((total, row) => total + row.sales, 0);
  const count = records.reduce((total, row) => total + row.completed, 0);
  const targets = records.filter((row) => (row.dailyTarget ?? 0) > 0);
  const met = targets.filter((row) => row.sales >= row.dailyTarget!).length;
  const target = targets[0]?.dailyTarget;
  const all = branches !== undefined;
  const percent = all
    ? targets.length
      ? (100 * met) / targets.length
      : null
    : target
      ? (100 * sales) / target
      : null;
  return (
    <>
      {only !== "target" && <Figure
        title="Average sale"
        trend={trend}
        icon={<IconBanknote size={16} />}
        value={count ? formatMoney(sales / count) : "—"}
        detail={
          records.length
            ? `Net sales across ${count} transactions${all && records.length < branches ? " · partial coverage" : ""}`
            : "Sales unavailable"
        }
      />}
      {only !== "average" && <Figure
        // Today's daily target, as against Branch performance's month to target (Dec 20).
        title={all ? "At today's target" : "Daily target"}
        icon={<IconTarget size={16} />}
        value={
          percent == null
            ? "—"
            : all
              ? `${met} / ${targets.length}`
              : `${Math.round(percent)}%`
        }
        detail={
          <>
            {all
              ? `Branches at today's daily target · ${targets.length} of ${branches} set`
              : target
                ? `${formatMoney(target)} target`
                : records.length
                  ? "No target set"
                  : "Target unavailable"}
            {percent != null && (
              <progress
                aria-label={
                  all ? "Share of branches at target" : "Daily target progress"
                }
                className={css.targetProgress}
                max={100}
                value={Math.max(0, Math.min(100, percent))}
              />
            )}
          </>
        }
      />}
    </>
  );
}
