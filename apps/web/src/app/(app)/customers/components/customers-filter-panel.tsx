"use client";

import { useEffect, useState } from "react";
import { FilterPopover, FilterRow, type FilterPill } from "@/components/ui";
import { InventoryFilterSelect } from "../../inventory/components/inventory-filter-select";
import { NO_PANEL_FILTERS, type CustomerPanelFilters } from "../types";
import css from "../customers.module.css";

type RewardsOption = { value: string; label: string; count?: number; group?: string };
type Choice<Key extends keyof CustomerPanelFilters> = { value: CustomerPanelFilters[Key]; label: string };

const OWES: Choice<"owes">[] = [
  { value: "", label: "Any amount" },
  { value: "over90", label: "Over 90 days old" },
  { value: "none", label: "Owes nothing" },
];
const LAST_VISIT: Choice<"lastVisit">[] = [
  { value: "", label: "Any time" },
  { value: "30", label: "In the last 30 days" },
  { value: "90", label: "In the last 90 days" },
  { value: "over90", label: "Over 90 days ago" },
  { value: "never", label: "Never" },
];
const PRESCRIPTIONS: Choice<"prescriptions">[] = [
  { value: "", label: "Any" },
  { value: "active", label: "Has an active one" },
  { value: "none", label: "None active" },
];

export function panelFiltersAreActive(filters: CustomerPanelFilters): boolean {
  return Object.values(filters).some(Boolean);
}

/** The applied filters in words, for the line above the list. */
export function panelFilterPills(
  filters: CustomerPanelFilters,
  rewardsOptions: readonly RewardsOption[],
): FilterPill[] {
  const named = (key: string, label: string, options: readonly { value: string; label: string }[], value: string) =>
    value ? [{ key, label: `${label}: ${options.find((o) => o.value === value)?.label ?? value}` }] : [];
  return [
    ...named("owes", "Owes", OWES, filters.owes),
    ...named("lastVisit", "Last visit", LAST_VISIT, filters.lastVisit),
    ...named("prescriptions", "Prescriptions", PRESCRIPTIONS, filters.prescriptions),
    ...named("loyalty", "Rewards", rewardsOptions, filters.loyalty),
  ];
}

/** Everything the chips don't cover behind one Filter button, as on Sales history and Products. */
export function CustomersFilterPanel({
  applied,
  rewardsOptions,
  onApply,
}: {
  applied: CustomerPanelFilters;
  /** Null hides the row: rewards are off, or not theirs to see. */
  rewardsOptions: readonly RewardsOption[] | null;
  onApply: (next: CustomerPanelFilters) => void;
}) {
  const [draft, setDraft] = useState(applied);
  useEffect(() => setDraft(applied), [applied]);

  function row<Key extends keyof CustomerPanelFilters>(
    key: Key,
    label: string,
    options: readonly { value: string; label: string }[],
  ) {
    return (
      <FilterRow
        label={label}
        hasSelection={draft[key] !== ""}
        onClear={() => setDraft((d) => ({ ...d, [key]: "" }))}
      >
        <InventoryFilterSelect
          label={label}
          value={draft[key]}
          options={options}
          onChange={(value) => setDraft((d) => ({ ...d, [key]: value }))}
        />
      </FilterRow>
    );
  }

  return (
    <FilterPopover active={panelFiltersAreActive(applied)} panelAriaLabel="Customer filters">
      {(close) => (
        <>
          {row("owes", "Owes", OWES)}
          {row("lastVisit", "Last visit", LAST_VISIT)}
          {row("prescriptions", "Prescriptions", PRESCRIPTIONS)}
          {rewardsOptions ? row("loyalty", "Rewards", rewardsOptions) : null}
          <div className={css.filterPanelActions}>
            <button
              type="button"
              className={css.filterPanelGhost}
              onClick={() => {
                setDraft(NO_PANEL_FILTERS);
                onApply(NO_PANEL_FILTERS);
              }}
            >
              Clear
            </button>
            <button
              type="button"
              className={css.filterPanelApply}
              onClick={() => {
                onApply(draft);
                close();
              }}
            >
              Apply
            </button>
          </div>
        </>
      )}
    </FilterPopover>
  );
}
