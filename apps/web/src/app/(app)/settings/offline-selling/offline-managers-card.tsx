"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type {
  CounterGrantSettings,
  OfflineCounterCardView,
  OfflineManagerAction,
} from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { apiJson } from "@/lib/auth-client";
import { useAuth } from "@/lib/use-auth";
import { SettingsRow, SettingsSection } from "../settings-form";
import { managerCounterStatus } from "./offline-manager-status";

const ACTION_LABELS: Record<OfflineManagerAction, string> = {
  acknowledge_business_hours: "After-hours selling",
  assist_shift_handover: "Shift handover",
};

/** Who may be the offline counter's local manager (role permissions), and whether each one is
 * actually prepared on it and carried by its offline permission (W3 #65, P2/P3). */
export function OfflineManagersCard({ refreshKey = 0 }: { refreshKey?: number }) {
  const { branchId } = useAuth();
  return branchId ? <Managers key={branchId} branchId={branchId} refreshKey={refreshKey} /> : null;
}

function Managers({ branchId, refreshKey }: { branchId: string; refreshKey: number }) {
  const [settings, setSettings] = useState<CounterGrantSettings | null>(null);
  const [card, setCard] = useState<OfflineCounterCardView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    // Readiness is extra detail: if it can't load, the list still shows who holds the permission.
    apiJson<OfflineCounterCardView>("/terminals/offline-counter").then(
      (result) => {
        if (!cancelled) setCard(result);
      },
      () => undefined,
    );
    apiJson<CounterGrantSettings>(`/tenant/branches/${branchId}/counter-settings`).then(
      (result) => {
        if (!cancelled) setSettings(result);
      },
      (err) => {
        if (!cancelled)
          setError(err instanceof Error ? err.message : "Couldn't load offline managers.");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [branchId, refreshKey]);

  return (
    <SettingsSection
      title="Offline managers"
      description={
        <>
          While a counter is offline, only these staff can let selling continue past closing time, or count and
          close an absent cashier&apos;s shift. Each signs in with their own PIN and gives a reason. Who holds
          this is set in <Link href="/users/roles">Users &amp; roles</Link>; each must also be prepared on the
          backup counter while it is online.
        </>
      }
    >
      {error ? <Alert variant="error">{error}</Alert> : null}
      {settings && !settings.offlineEnabled ? (
        <SettingsRow
          label="Nobody acts offline yet"
          hint="Offline selling is off at this branch, so nobody acts as an offline manager until it is turned on."
        >
          {null}
        </SettingsRow>
      ) : null}
      {settings ? (
        settings.offlineManagers.length === 0 ? (
          <SettingsRow label="Nobody holds the permission" hint="Nobody at this branch holds either permission.">
            {null}
          </SettingsRow>
        ) : (
          settings.offlineManagers.map((staff) => {
            const status =
              card && settings.offlineEnabled
                ? managerCounterStatus(staff.userId, staff.offlineManagerActions, card)
                : null;
            return (
              <SettingsRow
                key={staff.userId}
                label={staff.name}
                hint={
                  <>
                    {staff.offlineManagerActions.map((a) => ACTION_LABELS[a]).join(" · ")}
                    {status && status.tone === "ok" ? (
                      <>
                        <br />
                        <span data-tone={status.tone}>{status.text}</span>
                      </>
                    ) : null}
                  </>
                }
                warning={status && status.tone !== "ok" ? <span data-tone={status.tone}>{status.text}</span> : undefined}
              >
                {null}
              </SettingsRow>
            );
          })
        )
      ) : !error ? (
        <SettingsRow label="Loading…">{null}</SettingsRow>
      ) : null}
    </SettingsSection>
  );
}
