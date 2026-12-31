"use client";

import { useEffect, useMemo, useState } from "react";
import { FilterPopover, FilterRow } from "@/components/ui";
import { InventoryFilterSelect } from "../../inventory/components/inventory-filter-select";
import {
  BRANCH_SCOPED_FILTER_DEFAULTS,
  CHANNEL_OPTIONS,
  DEFAULT_FILTERS,
  offlineSyncFilterOptions,
  PAYMENT_METHOD_OPTIONS,
} from "../constants";
import { shiftOptionLabel, shiftsForPicker } from "../shift-options";
import {
  counterFilterOptions,
  hasTillFilterOptions,
  tillFilterOptions,
  type RegisterPickOption,
} from "../register-options";
import type { SalesFilters, SalesHistoryOptions, SalesHistoryShiftOption } from "../types";
import css from "../sales.module.css";

/**
 * Every filter of the sales list behind one Filter button, as on Products. Dates sit in the
 * header, and the quick chips beside the search split the list by what happened to the sale.
 */
export type SalesPanelFilters = Pick<
  SalesFilters,
  | "branchScope"
  | "registerId"
  | "paymentMethod"
  | "soldBy"
  | "tillId"
  | "shiftId"
  | "offlineSyncState"
  | "channel"
  | "minTotal"
  | "maxTotal"
  | "customerPhone"
>;

const MONEY = /^\d{1,10}(\.\d{1,2})?$/;

export function salesPanelFiltersAreActive(filters: SalesPanelFilters): boolean {
  return (
    filters.branchScope !== "current" ||
    filters.registerId !== "all" ||
    filters.paymentMethod !== "all" ||
    filters.soldBy !== "all" ||
    filters.channel !== "all" ||
    filters.tillId !== "all" ||
    filters.shiftId !== "all" ||
    filters.offlineSyncState !== "all" ||
    Boolean(filters.minTotal.trim() || filters.maxTotal.trim() || filters.customerPhone.trim())
  );
}

export function salesPanelFiltersFrom(filters: SalesFilters): SalesPanelFilters {
  return {
    branchScope: filters.branchScope,
    registerId: filters.registerId,
    paymentMethod: filters.paymentMethod,
    soldBy: filters.soldBy,
    channel: filters.channel,
    tillId: filters.tillId,
    shiftId: filters.shiftId,
    offlineSyncState: filters.offlineSyncState,
    minTotal: filters.minTotal,
    maxTotal: filters.maxTotal,
    customerPhone: filters.customerPhone,
  };
}

type Props = {
  applied: SalesPanelFilters;
  options: SalesHistoryOptions;
  registerPicks: RegisterPickOption[];
  branchId: string | null;
  onApply: (next: SalesPanelFilters) => void;
  onClear: () => void;
  /** Phone search needs `customers.view`; without it the row isn't offered. */
  mayViewCustomers?: boolean;
  /** The list on show has no filters (Needs a look): the button stays put, greyed out. */
  disabled?: boolean;
  hint?: string;
};

export function SalesFilterPanel({
  applied,
  options,
  registerPicks,
  branchId,
  onApply,
  onClear,
  mayViewCustomers = false,
  disabled = false,
  hint,
}: Props) {
  const [draft, setDraft] = useState(applied);
  // Under All branches the counters, tills and shifts on offer are this branch's, so they're
  // hidden.
  const allBranches = draft.branchScope === "all";

  useEffect(() => {
    setDraft(applied);
  }, [applied]);

  const sellerOptions = useMemo(
    () => [
      { value: "all", label: "All staff" },
      ...options.sellers.map((s) => ({ value: s.id, label: s.fullName })),
    ],
    [options.sellers],
  );

  const branchOptions = useMemo(
    () => [
      { value: "current", label: options.branches.find((b) => b.id === branchId)?.name ?? "This branch" },
      { value: "all", label: `All ${options.branches.length} branches` },
    ],
    [options.branches, branchId],
  );
  const counterOptions = useMemo(
    () => counterFilterOptions(registerPicks, "All counters"),
    [registerPicks],
  );
  const tillOptions = useMemo(() => tillFilterOptions(registerPicks), [registerPicks]);
  const showTillFilter = !allBranches && hasTillFilterOptions(registerPicks);

  const shiftOptions: SalesHistoryShiftOption[] = useMemo(
    () => shiftsForPicker(options.shifts ?? [], branchId),
    [options.shifts, branchId],
  );
  const shiftSelectOptions = useMemo(
    () => [
      { value: "all", label: "All shifts" },
      ...shiftOptions.map((s) => ({
        value: s.shiftId,
        label: shiftOptionLabel(s, branchId, options.branches),
      })),
    ],
    [shiftOptions, branchId, options.branches],
  );
  const showShiftFilter = !allBranches && shiftOptions.length > 0;
  const syncOptions = useMemo(
    () => offlineSyncFilterOptions(options.offlineSyncStates),
    [options.offlineSyncStates],
  );

  const active = salesPanelFiltersAreActive(applied);
  const min = draft.minTotal.trim();
  const max = draft.maxTotal.trim();
  const amountError =
    (min && !MONEY.test(min)) || (max && !MONEY.test(max))
      ? "Enter amounts as numbers, like 1250 or 1250.50"
      : min && max && Number(min) > Number(max)
        ? "The lowest amount is more than the highest"
        : null;
  const phoneDigits = draft.customerPhone.replace(/\D/g, "").length;
  const phoneError = draft.customerPhone.trim() && phoneDigits < 4 ? "Enter at least 4 digits" : null;

  return (
    <FilterPopover
      active={active}
      panelAriaLabel="Sales filters"
      disabled={disabled}
      hint={hint}
    >
      {(close) => (
        <>
          {options.branches.length > 1 ? (
            <FilterRow
              label="Branch"
              hasSelection={allBranches}
              onClear={() =>
                setDraft((d) => ({ ...d, ...BRANCH_SCOPED_FILTER_DEFAULTS, branchScope: "current" }))
              }
            >
              <InventoryFilterSelect
                label="Branch"
                value={draft.branchScope}
                defaultValue="current"
                options={branchOptions}
                onChange={(v) =>
                  setDraft((d) => ({
                    ...d,
                    ...BRANCH_SCOPED_FILTER_DEFAULTS,
                    branchScope: v === "all" ? "all" : "current",
                  }))
                }
              />
            </FilterRow>
          ) : null}

          {allBranches ? null : (
            <FilterRow
              label="Counter"
              hasSelection={draft.registerId !== "all"}
              onClear={() => setDraft((d) => ({ ...d, registerId: "all" }))}
            >
              <InventoryFilterSelect
                label="Counter"
                value={draft.registerId}
                options={counterOptions}
                onChange={(v) => setDraft((d) => ({ ...d, registerId: v || "all", tillId: "all" }))}
              />
            </FilterRow>
          )}

          <FilterRow
            label="Payment"
            hasSelection={draft.paymentMethod !== "all"}
            onClear={() => setDraft((d) => ({ ...d, paymentMethod: "all" }))}
          >
            <InventoryFilterSelect
              label="Payment"
              value={draft.paymentMethod}
              options={PAYMENT_METHOD_OPTIONS}
              onChange={(v) =>
                setDraft((d) => ({ ...d, paymentMethod: (v || "all") as SalesFilters["paymentMethod"] }))
              }
            />
          </FilterRow>

          {showTillFilter ? (
            <FilterRow
              label="Till"
              hasSelection={draft.tillId !== "all"}
              onClear={() => setDraft((d) => ({ ...d, tillId: "all" }))}
            >
              <InventoryFilterSelect
                label="Till"
                value={draft.tillId}
                options={tillOptions}
                onChange={(v) => setDraft((d) => ({ ...d, tillId: v || "all" }))}
              />
            </FilterRow>
          ) : null}

          {showShiftFilter ? (
            <FilterRow
              label="Shift"
              hasSelection={draft.shiftId !== "all"}
              onClear={() => setDraft((d) => ({ ...d, shiftId: "all" }))}
            >
              <InventoryFilterSelect
                label="Shift"
                value={draft.shiftId}
                options={shiftSelectOptions}
                onChange={(v) => setDraft((d) => ({ ...d, shiftId: v || "all" }))}
              />
            </FilterRow>
          ) : null}

          <FilterRow
            label="Sold by"
            hasSelection={draft.soldBy !== "all"}
            onClear={() => setDraft((d) => ({ ...d, soldBy: "all" }))}
          >
            <InventoryFilterSelect
              label="Staff"
              value={draft.soldBy}
              options={sellerOptions}
              searchable
              searchPlaceholder="Find a person…"
              onChange={(v) => setDraft((d) => ({ ...d, soldBy: v || "all" }))}
            />
          </FilterRow>

          <FilterRow
            label="Sold from"
            hasSelection={draft.channel !== "all"}
            onClear={() => setDraft((d) => ({ ...d, channel: "all" }))}
          >
            <InventoryFilterSelect
              label="Sold from"
              value={draft.channel}
              options={CHANNEL_OPTIONS}
              onChange={(v) =>
                setDraft((d) => ({ ...d, channel: (v || "all") as SalesFilters["channel"] }))
              }
            />
          </FilterRow>

          <FilterRow
            label="Amount"
            hasSelection={Boolean(min || max)}
            onClear={() => setDraft((d) => ({ ...d, minTotal: "", maxTotal: "" }))}
          >
            <div className={css.amountRange}>
              <input
                className={css.panelInput}
                inputMode="decimal"
                aria-label="Lowest total"
                placeholder="From"
                value={draft.minTotal}
                onChange={(e) => setDraft((d) => ({ ...d, minTotal: e.target.value }))}
              />
              <span aria-hidden>to</span>
              <input
                className={css.panelInput}
                inputMode="decimal"
                aria-label="Highest total"
                placeholder="To"
                value={draft.maxTotal}
                onChange={(e) => setDraft((d) => ({ ...d, maxTotal: e.target.value }))}
              />
            </div>
            {amountError ? (
              <p className={css.panelError} role="alert">
                {amountError}
              </p>
            ) : null}
          </FilterRow>

          {mayViewCustomers ? (
            <FilterRow
              label="Customer phone"
              hasSelection={Boolean(draft.customerPhone.trim())}
              onClear={() => setDraft((d) => ({ ...d, customerPhone: "" }))}
            >
              <input
                className={css.panelInput}
                inputMode="tel"
                aria-label="Customer phone"
                placeholder="071 482 0937"
                value={draft.customerPhone}
                onChange={(e) => setDraft((d) => ({ ...d, customerPhone: e.target.value }))}
              />
              {phoneError ? (
                <p className={css.panelError} role="alert">
                  {phoneError}
                </p>
              ) : null}
            </FilterRow>
          ) : null}

          <FilterRow
            label="Sync"
            hasSelection={draft.offlineSyncState !== "all"}
            onClear={() => setDraft((d) => ({ ...d, offlineSyncState: "all" }))}
          >
            <InventoryFilterSelect
              label="Sync"
              value={draft.offlineSyncState}
              options={syncOptions}
              onChange={(v) =>
                setDraft((d) => ({
                  ...d,
                  offlineSyncState: (v || "all") as SalesFilters["offlineSyncState"],
                }))
              }
            />
          </FilterRow>

          <div className={css.filterPanelActions}>
            <button
              type="button"
              className={css.filterPanelGhost}
              onClick={() => {
                setDraft(salesPanelFiltersFrom(DEFAULT_FILTERS));
                onClear();
              }}
            >
              Clear
            </button>
            <button
              type="button"
              className={css.filterPanelApply}
              disabled={Boolean(amountError || phoneError)}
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
