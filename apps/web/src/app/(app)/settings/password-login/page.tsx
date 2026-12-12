"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/alert";
import { PageHeader, ActionButton } from "@/components/ui";
import { useBranchRollout } from "@/lib/branch-rollout";
import { usePermissions } from "@/lib/permissions";
import css from "../settings.module.css";
import sf from "../settings-form.module.css";
import { SaveBar, SettingsRow, SettingsSection } from "../settings-form";
import {
  fetchTenantSettings,
  saveSecuritySettings,
  type TenantSettings,
} from "../lib/tenant-settings";
import { ChangePasswordModal } from "./components/change-password-modal";
import { apiJson } from "@/lib/auth-client";
import { useAuth } from "@/lib/use-auth";
import { sessionHint, sessionLabel, type UserSession } from "./sessions-model";

/** The most recent sign-ins shown before "Show all". */
const SESSIONS_SHOWN = 5;

export default function PasswordLoginPage() {
  const router = useRouter();
  const { logoutAll } = useAuth();
  const { permissionKeys, backOfficeAccess, accessResolved } = usePermissions();
  const { rollout } = useBranchRollout();
  const canEdit =
    accessResolved &&
    !!rollout &&
    (rollout.state === "not_live" || backOfficeAccess) &&
    permissionKeys.includes("tenant.management");

  const [modalOpen, setModalOpen] = useState(false);
  const [savedPolicy, setSavedPolicy] = useState<TenantSettings | null>(null);
  const [minLength, setMinLength] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [sessions, setSessions] = useState<UserSession[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [showAllSessions, setShowAllSessions] = useState(false);
  const shownSessions = showAllSessions ? sessions : sessions.slice(0, SESSIONS_SHOWN);

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    try {
      setSessions(await apiJson<UserSession[]>("/auth/me/sessions"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load active sessions");
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  async function revokeSession(sessionId: string) {
    setRevokingId(sessionId);
    setError(null);
    try {
      await apiJson<void>(`/auth/me/sessions/${sessionId}`, {
        method: "DELETE",
      });
      setSessions((current) => current.filter((session) => session.id !== sessionId));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to sign out that session");
    } finally {
      setRevokingId(null);
    }
  }

  useEffect(() => {
    if (!canEdit) return;
    let cancelled = false;
    fetchTenantSettings()
      .then((s) => {
        if (cancelled) return;
        setSavedPolicy(s);
        setMinLength(String(s.passwordMinLength));
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Failed to load settings");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canEdit]);

  const policyChanges =
    savedPolicy && minLength.trim() !== String(savedPolicy.passwordMinLength) ? ["minimum length"] : [];

  async function handleSave() {
    const n = Number(minLength);
    if (!Number.isInteger(n) || n < 8 || n > 64) {
      setError("Minimum length must be a whole number from 8 to 64.");
      return;
    }
    setError(null);
    setSaved(false);
    setSaving(true);
    try {
      const updated = await saveSecuritySettings({ passwordMinLength: n });
      setSavedPolicy(updated);
      setMinLength(String(updated.passwordMinLength));
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The password rule could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={css.page}>
      <PageHeader
        title="Password & sign-in"
        description={
          canEdit
            ? "Your password and where you are signed in. The last section applies to everyone."
            : "Only your account: your password and where you are signed in."
        }
      />
      <div className={css.panel}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        {saved && policyChanges.length === 0 ? <Alert variant="success">Password rule saved.</Alert> : null}

        <SettingsSection title="Password">
          <SettingsRow
            label="Password"
            hint={
              savedPolicy
                ? `At least ${savedPolicy.passwordMinLength} characters. Changing it signs you out everywhere.`
                : "Changing it signs you out everywhere."
            }
          >
            <ActionButton variant="secondary" onClick={() => setModalOpen(true)}>
              Change password
            </ActionButton>
          </SettingsRow>
        </SettingsSection>

        <SettingsSection
          title="Where you are signed in"
          description="Signing out a counter locks it until someone signs in there again; its shift and cash stay as they are. Signing out a phone stops the PharmaCeylon app there until someone signs in again."
          action={
            <ActionButton
              variant="secondary"
              onClick={async () => {
                await logoutAll();
                router.push("/login");
              }}
            >
              Sign out everywhere
            </ActionButton>
          }
        >
          {sessionsLoading ? (
            <SettingsRow label="Loading…">
              <span />
            </SettingsRow>
          ) : sessions.length === 0 ? (
            <SettingsRow label="No other sign-ins">
              <span />
            </SettingsRow>
          ) : (
            shownSessions.map((session) => (
              <SettingsRow
                key={session.id}
                label={sessionLabel(session)}
                hint={sessionHint(session)}
              >
                <ActionButton
                  variant="secondary"
                  onClick={() => void revokeSession(session.id)}
                  disabled={revokingId === session.id}
                  aria-label={`Sign out ${sessionLabel(session)}`}
                >
                  {revokingId === session.id ? "Signing out…" : "Sign out"}
                </ActionButton>
              </SettingsRow>
            ))
          )}
          {!showAllSessions && sessions.length > SESSIONS_SHOWN ? (
            <SettingsRow label={`${sessions.length - SESSIONS_SHOWN} more sign-ins`}>
              <ActionButton variant="secondary" onClick={() => setShowAllSessions(true)}>
                Show all {sessions.length}
              </ActionButton>
            </SettingsRow>
          ) : null}
        </SettingsSection>

        {canEdit ? (
          <>
            <SettingsSection title="Password rule for everyone" description="Owners and managers · applies to everyone in the pharmacy">
              {loading || !savedPolicy ? (
                <SettingsRow label="Loading…">
                  <span />
                </SettingsRow>
              ) : (
                <SettingsRow
                  label="Minimum length"
                  htmlFor="password-min-length"
                  hint="Applies the next time each person sets a password. 12 or more is recommended; passphrases work."
                >
                  <input
                    id="password-min-length"
                    className={sf.input}
                    style={{ width: 90 }}
                    type="number"
                    min={8}
                    max={64}
                    value={minLength}
                    onChange={(e) => setMinLength(e.target.value)}
                  />
                  <span className={sf.muted}>characters</span>
                </SettingsRow>
              )}
            </SettingsSection>
            <SaveBar
              changes={policyChanges}
              saving={saving}
              onSave={handleSave}
              onDiscard={() => savedPolicy && setMinLength(String(savedPolicy.passwordMinLength))}
            />
          </>
        ) : null}
      </div>

      <ChangePasswordModal open={modalOpen} onClose={() => setModalOpen(false)} />
    </div>
  );
}
