"use client";

import { useEffect, useMemo, useState } from "react";
import { Alert } from "@/components/alert";
import { PageHeader } from "@/components/ui";
import { usePermissions } from "@/lib/permissions";
import {
  fetchNotificationPreferences,
  saveNotificationPreferences,
  type DigestFrequency,
  type DigestTime,
  type NotificationCategory,
  type NotificationPreferences,
  type NotificationPreferencesInput,
} from "@/lib/notifications-client";
import css from "../settings.module.css";
import sf from "../settings-form.module.css";
import { SaveBar, SettingsRow, SettingsSection, SettingsToggle } from "../settings-form";
import { NOTIFICATION_GROUPS, NOTIFICATION_PREFERENCE_ROWS } from "./preference-rows";
import nc from "./notifications.module.css";

/** When the summary comes: every day (evening or next morning), or weekly on Monday morning. */
const DIGEST_SCHEDULES: {
  value: string;
  frequency: DigestFrequency;
  time: DigestTime;
  label: string;
}[] = [
  { value: "daily-20:00", frequency: "daily", time: "20:00", label: "Every day at 20:00" },
  { value: "daily-07:00", frequency: "daily", time: "07:00", label: "Every day at 07:00, for the day before" },
  { value: "weekly", frequency: "weekly", time: "07:00", label: "Every Monday at 07:00, for the week before" },
];

function scheduleOf(prefs: Pick<NotificationPreferences, "emailDigestFrequency" | "emailDigestTime">) {
  return prefs.emailDigestFrequency === "weekly" ? "weekly" : `daily-${prefs.emailDigestTime}`;
}

function sameCategories(a: readonly NotificationCategory[], b: readonly NotificationCategory[]) {
  return a.length === b.length && a.every((category) => b.includes(category));
}

/** The fields this page saves, never the stored row's ids or dates. */
function toInput(prefs: NotificationPreferences): NotificationPreferencesInput {
  return {
    inventoryEnabled: prefs.inventoryEnabled,
    expiryEnabled: prefs.expiryEnabled,
    purchasingEnabled: prefs.purchasingEnabled,
    transfersEnabled: prefs.transfersEnabled,
    stocktakesEnabled: prefs.stocktakesEnabled,
    salesEnabled: prefs.salesEnabled,
    complianceEnabled: prefs.complianceEnabled,
    systemEnabled: prefs.systemEnabled,
    desktopBannerEnabled: prefs.desktopBannerEnabled,
    emailCategories: prefs.emailCategories,
    emailDigestEnabled: prefs.emailDigestEnabled,
    emailDigestTime: prefs.emailDigestTime,
    emailDigestFrequency: prefs.emailDigestFrequency ?? "daily",
  };
}

/**
 * Settings › Notifications (UI1 Phase 5, #205; channels from N1 #391). Only your account. Each
 * kind of alert has an In app switch and an Email switch (email goes out at once, for critical
 * alerts only), grouped like the dashboard's work queue; you only see the kinds your role can
 * act on. Then the daily or weekly summary email and the banner on the desktop counter.
 */
export default function NotificationPreferencesPage() {
  const { permissionKeys, loading: permissionsLoading } = usePermissions();
  const [saved, setSaved] = useState<NotificationPreferences | null>(null);
  const [draft, setDraft] = useState<NotificationPreferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchNotificationPreferences()
      .then((prefs) => {
        if (cancelled) return;
        setSaved(prefs);
        setDraft(prefs);
      })
      .catch((reason) => {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : "Your notification choices could not be loaded.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const rows = NOTIFICATION_PREFERENCE_ROWS.filter((row) => permissionKeys.includes(row.permission));
  const changes = useMemo(() => {
    if (!saved || !draft) return [];
    const list: string[] = [];
    for (const row of rows) {
      const label = row.label.toLowerCase();
      if (saved[row.key] !== draft[row.key]) list.push(label);
      if (saved.emailCategories.includes(row.category) !== draft.emailCategories.includes(row.category)) {
        list.push(`${label} email`);
      }
    }
    if (saved.emailDigestEnabled !== draft.emailDigestEnabled) list.push("summary email");
    if (scheduleOf(saved) !== scheduleOf(draft)) list.push("summary time");
    if (saved.desktopBannerEnabled !== draft.desktopBannerEnabled) list.push("counter banner");
    return list;
    // rows is derived from permissionKeys
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved, draft, permissionKeys]);

  function update(next: Partial<NotificationPreferences>) {
    if (!draft) return;
    setJustSaved(false);
    setDraft({ ...draft, ...next });
  }

  function setEmail(category: NotificationCategory, on: boolean) {
    if (!draft) return;
    const rest = draft.emailCategories.filter((item) => item !== category);
    update({ emailCategories: on ? [...rest, category] : rest });
  }

  async function handleSave() {
    if (!draft || !saved) return;
    setError(null);
    setSaving(true);
    setJustSaved(false);
    try {
      const input = toInput(draft);
      // Untouched email choices stay on the role default instead of being pinned.
      if (saved.emailCategoriesDefault && sameCategories(saved.emailCategories, draft.emailCategories)) {
        delete (input as Partial<NotificationPreferencesInput>).emailCategories;
      }
      const next = await saveNotificationPreferences(input);
      setSaved(next);
      setDraft(next);
      setJustSaved(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Your notification choices could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={css.page}>
      <PageHeader
        title="Notifications"
        description="Only your account. You only hear about what your role lets you act on, at the branches you work at."
      />
      <div className={css.panel}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        {justSaved && changes.length === 0 ? <Alert variant="success">Notification choices saved.</Alert> : null}

        {loading || permissionsLoading || !draft || !saved ? (
          <p className={sf.muted}>Loading…</p>
        ) : (
          <>
            {rows.length === 0 ? <p className={sf.muted}>Your role has no alerts to choose from yet.</p> : null}
            {NOTIFICATION_GROUPS.filter((group) => rows.some((row) => row.group === group.key)).map((group, index) => {
              const inGroup = rows.filter((row) => row.group === group.key);
              return (
                <SettingsSection
                  key={group.key}
                  title={group.title}
                  description={
                    index === 0
                      ? "In app: the bell and the notifications page. Email: sent at once, for critical alerts only."
                      : undefined
                  }
                >
                  <div className={nc.channelHead} aria-hidden="true">
                    <span />
                    <span>In app</span>
                    <span>Email</span>
                  </div>
                  {inGroup.map((row) => {
                    const inApp = draft[row.key];
                    return (
                      <div key={row.key} className={nc.channelRow}>
                        <div className={nc.channelText}>
                          <div className={nc.channelLabel}>{row.label}</div>
                          <div className={nc.channelHint}>
                            {inApp ? row.hint : "Turn on In app to get these by email too"}
                          </div>
                        </div>
                        <SettingsToggle
                          checked={inApp}
                          label={`${row.label} alerts`}
                          onChange={(checked) => update({ [row.key]: checked })}
                        />
                        <SettingsToggle
                          checked={inApp && draft.emailCategories.includes(row.category)}
                          disabled={!inApp}
                          label={`${row.label} by email`}
                          onChange={(checked) => setEmail(row.category, checked)}
                        />
                      </div>
                    );
                  })}
                </SettingsSection>
              );
            })}

            <SettingsSection title="Summary email">
              <SettingsRow
                label="Email me a summary"
                hint="Sales and refunds at branches whose reports you can see, and what is waiting for you"
              >
                <span className={nc.controls}>
                  <SettingsToggle
                    checked={draft.emailDigestEnabled}
                    label="Summary email"
                    onChange={(checked) => update({ emailDigestEnabled: checked })}
                  />
                  <select
                    aria-label="Summary time"
                    className={`${sf.input} ${nc.timeSelect}`}
                    value={scheduleOf(draft)}
                    disabled={!draft.emailDigestEnabled}
                    onChange={(event) => {
                      const schedule = DIGEST_SCHEDULES.find((entry) => entry.value === event.target.value);
                      if (schedule)
                        update({ emailDigestFrequency: schedule.frequency, emailDigestTime: schedule.time });
                    }}
                  >
                    {DIGEST_SCHEDULES.map((schedule) => (
                      <option key={schedule.value} value={schedule.value}>
                        {schedule.label}
                      </option>
                    ))}
                  </select>
                </span>
              </SettingsRow>
            </SettingsSection>

            <SettingsSection title="At the counter">
              <SettingsRow
                label="Banner for critical alerts"
                hint="When you are signed in on PharmaCeylon POS. It waits while a sale is open."
              >
                <SettingsToggle
                  checked={draft.desktopBannerEnabled}
                  label="Counter banner"
                  onChange={(checked) => update({ desktopBannerEnabled: checked })}
                />
              </SettingsRow>
            </SettingsSection>

            <SaveBar changes={changes} saving={saving} onSave={handleSave} onDiscard={() => setDraft(saved)} />
          </>
        )}
      </div>
    </div>
  );
}
