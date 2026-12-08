"use client";

import { useEffect, useMemo, useState } from "react";
import { Alert } from "@/components/alert";
import { PageHeader } from "@/components/ui";
import { usePermissions } from "@/lib/permissions";
import {
  fetchNotificationPreferences,
  saveNotificationPreferences,
  type NotificationPreferences,
} from "@/lib/notifications-client";
import css from "../settings.module.css";
import sf from "../settings-form.module.css";
import { SaveBar, SettingsRow, SettingsSection, SettingsToggle } from "../settings-form";
import { NOTIFICATION_GROUPS, NOTIFICATION_PREFERENCE_ROWS } from "./preference-rows";

/**
 * Settings › Notifications (UI1 Phase 5, #205). Only your account. One switch per kind of
 * alert, grouped like the dashboard's work queue; you only see the kinds your role can act on.
 * Alerts arrive in the bell in the top bar.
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
  const changes = useMemo(
    () =>
      saved && draft
        ? rows.filter((row) => saved[row.key] !== draft[row.key]).map((row) => row.label.toLowerCase())
        : [],
    // rows is derived from permissionKeys
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [saved, draft, permissionKeys],
  );

  async function handleSave() {
    if (!draft) return;
    setError(null);
    setSaving(true);
    setJustSaved(false);
    try {
      const next = await saveNotificationPreferences(draft);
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
        description="Only your account. Alerts arrive in the bell in the top bar. You only see the kinds your role lets you act on, at the branches you work at."
      />
      <div className={css.panel}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        {justSaved && changes.length === 0 ? <Alert variant="success">Notification choices saved.</Alert> : null}

        {loading || permissionsLoading || !draft || !saved ? (
          <p className={sf.muted}>Loading…</p>
        ) : rows.length === 0 ? (
          <p className={sf.muted}>Your role has no alerts to choose from yet.</p>
        ) : (
          <>
            {NOTIFICATION_GROUPS.map((group) => {
              const inGroup = rows.filter((row) => row.group === group.key);
              if (inGroup.length === 0) return null;
              return (
                <SettingsSection key={group.key} title={group.title}>
                  {inGroup.map((row) => (
                    <SettingsRow key={row.key} label={row.label} hint={row.hint}>
                      <SettingsToggle
                        checked={draft[row.key]}
                        label={`${row.label} alerts`}
                        onChange={(checked) => {
                          setJustSaved(false);
                          setDraft({ ...draft, [row.key]: checked });
                        }}
                      />
                    </SettingsRow>
                  ))}
                </SettingsSection>
              );
            })}
            <SaveBar changes={changes} saving={saving} onSave={handleSave} onDiscard={() => setDraft(saved)} />
          </>
        )}
      </div>
    </div>
  );
}
