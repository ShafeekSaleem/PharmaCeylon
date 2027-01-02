"use client";

import { useEffect, useState } from "react";
import { FilterPopover, FilterRow, type FilterPill } from "@/components/ui";
import { InventoryFilterSelect } from "../../inventory/components/inventory-filter-select";
import customersCss from "../../customers/customers.module.css";
import { NO_PANEL_FILTERS, type RegisterPanelFilters } from "../types";

type Key = keyof RegisterPanelFilters;
type Option = { value: string; label: string; count?: number };

const CHOICES: Record<Exclude<Key, "prescriber">, { label: string; options: Option[] }> = {
  validity: {
    label: "Validity",
    options: [
      { value: "", label: "Any" },
      { value: "valid", label: "Still valid" },
      { value: "expired", label: "Expired" },
      { value: "by_rule", label: "End date set by pharmacy rule" },
      { value: "no_end", label: "No end date" },
    ],
  },
  issued: {
    label: "Issued",
    options: [
      { value: "", label: "Any time" },
      { value: "30", label: "In the last 30 days" },
      { value: "90", label: "In the last 90 days" },
      { value: "over90", label: "Over 90 days ago" },
    ],
  },
  checked: {
    label: "Checked",
    options: [
      { value: "", label: "Any" },
      { value: "yes", label: "By a pharmacist" },
      { value: "no", label: "Not checked" },
    ],
  },
  dispensed: {
    label: "Dispensed",
    options: [
      { value: "", label: "Any" },
      { value: "yes", label: "Dispensed" },
      { value: "no", label: "Not yet" },
    ],
  },
};
/** Top to bottom in the panel, and in the line above the list. */
const ORDER: Key[] = ["validity", "issued", "prescriber", "checked", "dispensed"];

export function panelIsActive(filters: RegisterPanelFilters): boolean {
  return Object.values(filters).some(Boolean);
}

/** The applied filters in words, for the line above the list. */
export function panelPills(filters: RegisterPanelFilters): FilterPill[] {
  return ORDER.filter((key) => filters[key]).map((key) => {
    if (key === "prescriber") return { key, label: `Doctor: Dr ${filters.prescriber}` };
    const { label, options } = CHOICES[key];
    return { key, label: `${label}: ${options.find((o) => o.value === filters[key])?.label ?? filters[key]}` };
  });
}

/** Everything the quick filters don't cover behind one Filter button, as on Customers. */
export function PrescriptionsFilterPanel({
  applied,
  prescribers,
  validityMonths,
  onApply,
}: {
  applied: RegisterPanelFilters;
  prescribers: readonly { name: string; count: number }[];
  /** The pharmacy's rule: with it on none is left without an end date, and with it off none is ruled. */
  validityMonths: number | undefined;
  onApply: (next: RegisterPanelFilters) => void;
}) {
  const [draft, setDraft] = useState(applied);
  useEffect(() => setDraft(applied), [applied]);

  const doctors: Option[] = [
    { value: "", label: "Any doctor" },
    ...prescribers.map((p) => ({ value: p.name, label: `Dr ${p.name}`, count: p.count })),
  ];

  const validity = CHOICES.validity.options.filter(
    (option) => option.value !== (validityMonths ? "no_end" : "by_rule"),
  );

  return (
    <FilterPopover active={panelIsActive(applied)} panelAriaLabel="Prescription filters">
      {(close) => (
        <>
          {ORDER.map((key) => {
            const label = key === "prescriber" ? "Doctor" : CHOICES[key].label;
            return (
              <FilterRow
                key={key}
                label={label}
                hasSelection={draft[key] !== ""}
                onClear={() => setDraft((d) => ({ ...d, [key]: "" }))}
              >
                <InventoryFilterSelect
                  label={label}
                  value={draft[key]}
                  options={key === "prescriber" ? doctors : key === "validity" ? validity : CHOICES[key].options}
                  searchable={key === "prescriber" && prescribers.length > 8}
                  searchPlaceholder="Find a doctor"
                  onChange={(value) => setDraft((d) => ({ ...d, [key]: value }))}
                />
              </FilterRow>
            );
          })}
          <div className={customersCss.filterPanelActions}>
            <button
              type="button"
              className={customersCss.filterPanelGhost}
              onClick={() => {
                setDraft(NO_PANEL_FILTERS);
                onApply(NO_PANEL_FILTERS);
              }}
            >
              Clear
            </button>
            <button
              type="button"
              className={customersCss.filterPanelApply}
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
