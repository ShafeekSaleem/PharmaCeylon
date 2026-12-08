"use client";

import { useEffect, useMemo, useState } from "react";
import { formatDisplayDate } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { ImageUpload, PageHeader } from "@/components/ui";
import { fetchTenantBranches, type TenantBranch } from "@/lib/auth-client";
import { useAuth } from "@/lib/use-auth";
import { formatAllowedRoles, type RoleName } from "@/lib/role-access";
import css from "../settings.module.css";
import sf from "../settings-form.module.css";
import { SaveBar, SettingsRow, SettingsSection } from "../settings-form";
import { fetchMyProfile, removeMyAvatar, saveMyProfile } from "./api";
import { branchSummary, profileChanges, splitName } from "./profile-model";
import type { MyProfile } from "./types";

/**
 * Settings › My profile (UI1 Phase 5, #205). Only your account: your name and photo appear on
 * approvals, receipts you print and the audit log. Where you work is read-only here and says
 * where it is changed.
 */
export default function MyProfilePage() {
  const { user, refreshUser } = useAuth();

  const [profile, setProfile] = useState<MyProfile | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [branches, setBranches] = useState<TenantBranch[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function reset(p: MyProfile) {
    const { first, last } = splitName(p.fullName);
    setFirstName(first);
    setLastName(last);
    setPhone(p.phone ?? "");
  }

  useEffect(() => {
    let cancelled = false;
    fetchMyProfile()
      .then((p) => {
        if (cancelled) return;
        setProfile(p);
        reset(p);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Your profile could not be loaded.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    fetchTenantBranches().then(
      (list) => !cancelled && setBranches(list),
      () => !cancelled && setBranches([]),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const changes = useMemo(
    () => (profile ? profileChanges(profile, { firstName, lastName, phone }) : []),
    [profile, firstName, lastName, phone],
  );

  async function handleSave() {
    const fullName = [firstName.trim(), lastName.trim()].filter(Boolean).join(" ");
    if (!fullName) {
      setError("Your name is required.");
      return;
    }
    setError(null);
    setSaved(false);
    setSaving(true);
    try {
      const updated = await saveMyProfile({ fullName, phone: phone.trim() || null });
      setProfile(updated);
      reset(updated);
      await refreshUser();
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Your profile could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  const roles = formatAllowedRoles(Array.from(new Set(user?.roles ?? [])) as RoleName[]);
  const isOwner = Boolean(user?.roles.includes("owner"));

  return (
    <div className={css.page}>
      <PageHeader
        title="My profile"
        description="Only your account. Your name and photo appear on approvals, receipts you print and the audit log."
      />
      <div className={css.panel}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        {saved && changes.length === 0 ? <Alert variant="success">Profile saved.</Alert> : null}

        {loading || !profile ? (
          <p className={sf.muted}>Loading…</p>
        ) : (
          <>
            <SettingsSection title="About you">
              <SettingsRow label="Photo" hint="JPEG, PNG or WebP, up to 2 MB. Click the photo to replace it.">
                <ImageUpload
                  value={profile.avatarUrl}
                  folder="avatars"
                  endpoint="/auth/me/avatar"
                  shape="avatar"
                  onRemove={removeMyAvatar}
                  onChange={(url) => {
                    setProfile((p) => (p ? { ...p, avatarUrl: url } : p));
                    void refreshUser();
                  }}
                />
              </SettingsRow>
              <SettingsRow label="First name" htmlFor="profile-first">
                <input id="profile-first" className={sf.input} value={firstName} onChange={(e) => setFirstName(e.target.value)} autoComplete="given-name" />
              </SettingsRow>
              <SettingsRow label="Last name" htmlFor="profile-last">
                <input id="profile-last" className={sf.input} value={lastName} onChange={(e) => setLastName(e.target.value)} autoComplete="family-name" />
              </SettingsRow>
              <SettingsRow
                label="Phone"
                htmlFor="profile-phone"
                hint="So colleagues and the owner can reach you"
              >
                <input
                  id="profile-phone"
                  className={sf.input}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. 077 123 4567"
                  inputMode="tel"
                  autoComplete="tel"
                />
              </SettingsRow>
              <SettingsRow label="Email" hint="You sign in with it. An owner changes it in Users & roles.">
                <span>{profile.email}</span>
              </SettingsRow>
            </SettingsSection>

            <SettingsSection title="Where you work" description="Set by an owner in Users & roles">
              <SettingsRow label="Role">
                <span>{roles || "—"}</span>
              </SettingsRow>
              <SettingsRow label="Branches">
                <span>{branchSummary(isOwner, user?.branchRoles ?? [], branches)}</span>
              </SettingsRow>
              <SettingsRow label="Member since">
                <span>{formatDisplayDate(profile.createdAt)}</span>
              </SettingsRow>
            </SettingsSection>

            <SaveBar changes={changes} saving={saving} onSave={handleSave} onDiscard={() => reset(profile)} />
          </>
        )}
      </div>
    </div>
  );
}
