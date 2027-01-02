"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { formatDisplayDate } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { PageHeader, StatusBadge } from "@/components/ui";
import { usePermissions } from "@/lib/permissions";
import { slmcLabel } from "@/lib/slmc";
import { fetchRegistrations } from "../../users/registrations/api";
import {
  counts,
  dayKey,
  expiresSoon,
  sortRegistrations,
  type PharmacistRegistration,
} from "../../users/registrations/registration-model";
import { savePrescriptionSettings } from "../lib/tenant-settings";
import { useTenantSettings } from "../lib/use-tenant-settings";
import { SaveBar, SettingsNotice, SettingsRow, SettingsSection } from "../settings-form";
import css from "../settings.module.css";
import sf from "../settings-form.module.css";

const MONTH_CHOICES = [1, 2, 3, 6, 12];

const monthsLabel = (months: number) =>
  months === 0 ? "No end date" : `${months} month${months === 1 ? "" : "s"}`;

/**
 * Settings › Prescriptions: how long one lasts when the doctor wrote no end date, and who may check
 * them. Registrations themselves are recorded in Users & Roles, which this page links to.
 */
export default function PrescriptionSettingsPage() {
  const { permissionKeys } = usePermissions();
  const { settings, setSettings, error: loadError, canEdit } = useTenantSettings();
  const [draft, setDraft] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);

  const saved = settings?.prescriptionValidityMonths;
  const months = draft ?? saved ?? 3;
  const changed = draft !== null && draft !== saved;
  // A length set outside this list still shows as it is.
  const choices = [...new Set([...MONTH_CHOICES, ...(months > 0 ? [months] : [])])].sort((a, b) => a - b);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      setSettings(await savePrescriptionSettings({ prescriptionValidityMonths: months }));
      setDraft(null);
      setJustSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The prescription settings could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={css.page}>
      <PageHeader title="Prescriptions" description="How long a prescription lasts, and who may check one." />
      <div className={css.panel}>
        {loadError || error ? <Alert variant="error">{loadError ?? error}</Alert> : null}
        {justSaved && !changed ? <Alert variant="success">Prescription settings saved.</Alert> : null}

        {!settings ? (
          loadError ? null : <p className={sf.muted}>Loading…</p>
        ) : (
          <>
            <SettingsSection title="End date" description="The doctor's own end date always wins.">
              <SettingsRow
                label="When the doctor wrote no end date"
                htmlFor="rx-months"
                hint="Counted from the date on the prescription. After its last day a counter can't dispense on it."
                warning={months === 0 ? "Such a prescription can be dispensed on however old it is." : undefined}
              >
                <select
                  id="rx-months"
                  className={sf.input}
                  value={months}
                  disabled={!canEdit || saving}
                  onChange={(e) => {
                    setJustSaved(false);
                    setDraft(Number(e.target.value));
                  }}
                >
                  {choices.map((n) => (
                    <option key={n} value={n}>
                      {monthsLabel(n)}
                    </option>
                  ))}
                  <option value={0}>{monthsLabel(0)}</option>
                </select>
              </SettingsRow>
            </SettingsSection>
            <SettingsNotice>
              A change applies to new prescriptions, and to older ones recorded before this setting with no end date.
              Ask your pharmacist or the NMRA which length suits your pharmacy.
            </SettingsNotice>

            {permissionKeys.includes("users.view") ? <RegisteredPharmacists /> : null}

            {canEdit ? (
              <SaveBar
                changes={changed ? ["end date"] : []}
                saving={saving}
                onSave={() => void save()}
                onDiscard={() => setDraft(null)}
              />
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

/** Who can check prescriptions and dispense controlled medicines today. */
function RegisteredPharmacists() {
  const [rows, setRows] = useState<PharmacistRegistration[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const today = dayKey(new Date());

  useEffect(() => {
    let live = true;
    fetchRegistrations().then(
      (next) => live && setRows(next),
      (e: unknown) => live && setError(e instanceof Error ? e.message : "The registrations could not be loaded."),
    );
    return () => {
      live = false;
    };
  }, []);

  // A lapsed one is worth showing until it is renewed or revoked; revoked ones are history.
  const shown = sortRegistrations(rows ?? []).filter((row) => row.status !== "revoked");
  return (
    <SettingsSection
      title="Registered pharmacists"
      description="Only they can check a prescription or dispense a controlled medicine, with their own PIN."
      action={
        <Link href="/users/registrations" className="pc-btn-outline" style={{ textDecoration: "none" }}>
          Manage registrations
        </Link>
      }
    >
      {error ? <Alert variant="error">{error}</Alert> : null}
      {!rows && !error ? (
        <SettingsRow label="Loading…">
          <span />
        </SettingsRow>
      ) : null}
      {rows && !shown.some(counts) ? (
        <SettingsRow
          label="Nobody holds a current registration"
          warning="Counters can't record or check prescriptions, or sell controlled medicines, until someone does."
        >
          <span />
        </SettingsRow>
      ) : null}
      {shown.map((row) => (
        <SettingsRow
          key={row.id}
          label={row.fullName}
          hint={`${slmcLabel(row.slmcNumber)} · ${row.status === "expired" ? "expired" : "valid to"} ${formatDisplayDate(
            `${row.expiresOn}T00:00:00Z`,
            { timeZone: "UTC" },
          )}`}
          warning={!row.accountActive ? "Their account is inactive, so the check refuses them." : undefined}
        >
          <StatusBadge
            status={row.status}
            label={row.status === "expired" ? "Expired" : expiresSoon(row, today) ? "Expires soon" : "Current"}
            variant={row.status === "expired" ? "danger" : expiresSoon(row, today) ? "warning" : "success"}
          />
        </SettingsRow>
      ))}
    </SettingsSection>
  );
}
