"use client";

import { useMemo, useState } from "react";
import { IconSearch } from "@/components/icons";
import { CATEGORIES, type CategoryKey, type ReportKey } from "../lib/nav-config";
import css from "../reports.module.css";

type Props = {
  category: CategoryKey;
  report: ReportKey;
  onNavigate: (category: CategoryKey, report?: ReportKey) => void;
  /** See `ReportDef.minBranches`; pass `Infinity` while branches load so nothing flashes hidden. */
  branchCount: number;
};

/**
 * Every report in one list down the left, grouped Sales / Profit / Stock / Buying, with a
 * "Find a report" box (UI1 Phase 5 board). Replaces the category tabs and the report pill row.
 */
export function ReportsSidebar({ category, report, onNavigate, branchCount }: Props) {
  const [query, setQuery] = useState("");
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CATEGORIES.map((c) => ({
      ...c,
      reports: c.reports.filter(
        (r) =>
          (r.minBranches == null || branchCount >= r.minBranches) &&
          (!q || r.label.toLowerCase().includes(q) || c.label.toLowerCase().includes(q)),
      ),
    })).filter((c) => c.reports.length > 0);
  }, [query, branchCount]);

  return (
    <nav className={css.sidebar} aria-label="Reports">
      <label className={css.sidebarSearch}>
        <IconSearch size={14} aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a report"
          aria-label="Find a report"
        />
      </label>
      {groups.length === 0 ? <p className={css.sidebarEmpty}>No report matches.</p> : null}
      {groups.map((c) => (
        <div key={c.key} className={css.sidebarGroup}>
          <div className={css.sidebarHeading}>{c.label}</div>
          {c.reports.map((r) => {
            const current = c.key === category && r.key === report;
            return (
              <button
                key={r.key}
                type="button"
                className={`${css.sidebarItem}${current ? ` ${css.sidebarItemActive}` : ""}`}
                aria-current={current ? "page" : undefined}
                onClick={() => onNavigate(c.key, r.key)}
              >
                {r.label}
                {r.comingSoon ? <span className={css.soonTag}>Soon</span> : null}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
