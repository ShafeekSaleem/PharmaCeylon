import {
  OFFLINE_SALE_SYNC_STATE_OPTIONS,
  SALE_CHANNELS,
  type SaleChannel,
} from "@pharmaceylon/shared";
import type { OfflineSyncStateOption, PaymentMethod, SalesChannelChip, SalesFilters } from "./types";

export const PAGE_SIZE = 25;

export const CHANNEL_OPTIONS: { value: SalesChannelChip; label: string }[] = [
  { value: "all", label: "Anywhere" },
  ...SALE_CHANNELS.map((channel) => ({
    value: channel as SalesChannelChip,
    label: { desktop_online: "Desktop", offline: "Offline", web_legacy: "Web", fallback: "Fallback" }[channel],
  })),
];

export const CHANNEL_LABELS: Record<SaleChannel, string> = {
  desktop_online: "Desktop",
  offline: "Offline",
  web_legacy: "Web",
  fallback: "Fallback",
};

export const DEFAULT_FILTERS: SalesFilters = {
  from: "",
  to: "",
  soldBy: "all",
  paymentMethod: "all",
  q: "",
  minTotal: "",
  maxTotal: "",
  customerPhone: "",
  channel: "all",
  registerId: "all",
  tillId: "all",
  shiftId: "all",
  offlineSyncState: "all",
  view: "all",
  branchScope: "current",
};

/** Matches `offlineSyncStates` on `GET /sales/history/options` (merged #247 / shared catalog). */
export const OFFLINE_SYNC_STATE_OPTIONS_FALLBACK: OfflineSyncStateOption[] = [
  ...OFFLINE_SALE_SYNC_STATE_OPTIONS,
];

export function offlineSyncFilterOptions(
  fromApi: OfflineSyncStateOption[] | undefined,
): { value: SalesFilters["offlineSyncState"]; label: string }[] {
  const states = fromApi?.length ? fromApi : OFFLINE_SYNC_STATE_OPTIONS_FALLBACK;
  return [{ value: "all", label: "All sync states" }, ...states];
}

/** Branch-only attribution filters to reset when the top-bar branch changes. */
export const BRANCH_SCOPED_FILTER_DEFAULTS: Pick<
  SalesFilters,
  "registerId" | "tillId" | "shiftId" | "offlineSyncState" | "customerPhone"
> = {
  registerId: "all",
  tillId: "all",
  shiftId: "all",
  offlineSyncState: "all",
  // The next branch may not grant customers.view, and the filter is then a 403.
  customerPhone: "",
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: "Cash",
  card: "Card",
  mobile_wallet: "Mobile wallet",
  credit: "Credit",
  loyalty_points: "Rewards points",
};

export const PAYMENT_METHOD_OPTIONS: { value: PaymentMethod | "all"; label: string }[] = [
  { value: "all", label: "All payment methods" },
  { value: "cash", label: "Cash" },
  { value: "card", label: "Card" },
  { value: "mobile_wallet", label: "Mobile wallet" },
  { value: "credit", label: "Credit" },
  { value: "loyalty_points", label: "Rewards points" },
];
