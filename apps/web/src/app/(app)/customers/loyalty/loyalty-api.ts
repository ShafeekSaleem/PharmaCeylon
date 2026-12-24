import type {
  CustomerLoyaltyResponse,
  LoyaltyLedgerPage,
  LoyaltyMemberBadge,
  LoyaltyMemberCounts,
  LoyaltyMemberSummary,
  LoyaltySettings,
  LoyaltySettingsInput,
  LoyaltyTierChangeItem,
} from "@pharmaceylon/shared";
import { apiJson } from "@/lib/auth-client";

/** C1 #397: the customer page's and Settings' calls to the loyalty API. */
const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });
const base = (customerId: string) => `/customers/${customerId}/loyalty`;

export const loyaltyApi = {
  customer: (customerId: string) => apiJson<CustomerLoyaltyResponse>(base(customerId)),
  ledger: (customerId: string, page = 1, pageSize = 25) =>
    apiJson<LoyaltyLedgerPage>(`${base(customerId)}/ledger?page=${page}&pageSize=${pageSize}`),
  tierHistory: (customerId: string) =>
    apiJson<{ items: LoyaltyTierChangeItem[] }>(`${base(customerId)}/tier-history`),
  enrol: (customerId: string, body: { consentText: string; branchId?: string }) =>
    apiJson<LoyaltyMemberSummary>(`${base(customerId)}/enrol`, post(body)),
  leave: (customerId: string, reason?: string) =>
    apiJson<LoyaltyMemberSummary>(`${base(customerId)}/leave`, post(reason ? { reason } : {})),
  adjust: (customerId: string, body: { points: number; reason: string; requestId: string }) =>
    apiJson<{ replayed: boolean; member: LoyaltyMemberSummary }>(`${base(customerId)}/adjustments`, post(body)),
  setTier: (customerId: string, body: { tierId: string; reason: string; until: string }) =>
    apiJson<LoyaltyMemberSummary>(`${base(customerId)}/tier-override`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  endTier: (customerId: string) =>
    apiJson<LoyaltyMemberSummary>(`${base(customerId)}/tier-override`, { method: "DELETE" }),
  badges: (customerIds: string[]) =>
    apiJson<{ items: LoyaltyMemberBadge[] }>(`/loyalty/members?customerIds=${customerIds.join(",")}`),
  memberCounts: () => apiJson<LoyaltyMemberCounts>("/loyalty/members/counts"),
  settings: () => apiJson<LoyaltySettings>("/loyalty/settings"),
  saveSettings: (input: LoyaltySettingsInput) =>
    apiJson<LoyaltySettings>("/loyalty/settings", { method: "PUT", body: JSON.stringify(input) }),
};
