"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { formatDisplayDate } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { ActionButton, PageHeader } from "@/components/ui";
import { usePermissions } from "@/lib/permissions";
import { notifyBranchesChanged } from "@/lib/auth-client";
import { useAuth } from "@/lib/use-auth";
import css from "../settings.module.css";
import sf from "../settings-form.module.css";
import { SaveBar, SettingsNotice, SettingsRow, SettingsSection } from "../settings-form";
import { fetchAllBranches, updateBranch } from "./api";
import bc from "./branches.module.css";
import { BranchFormModal, hoursStatus } from "./components/branch-form-modal";
import { BranchHoursPanel } from "./components/branch-hours-panel";
import { BranchTargetsSection } from "./components/branch-targets-section";
import { PharmacistInCharge } from "./components/pharmacist-in-charge";
import { detailChanges, licenceState, toDraft, toUpdate, type DetailDraft, type DetailKey } from "./lib/branch-details";
import type { Branch } from "./types";

/**
 * Settings › Branches & hours (UI1 Phase 5, #205). The branch list sits beside the chosen
 * branch: its contact and licence details, then its opening hours, holidays and extended hours.
 * `?branch=<id>` picks the branch, so old opening-hours links still land on it.
 */
export default function BranchesPage() {
  return (
    <Suspense fallback={<p className={sf.muted}>Loading…</p>}>
      <BranchesContent />
    </Suspense>
  );
}

function BranchesContent() {
  const router = useRouter();
  const requested = useSearchParams().get("branch");
  const { permissionKeys } = usePermissions();
  const { refreshUser, user } = useAuth();
  const canManageSome = permissionKeys.includes("tenant.branches_manage");
  const canCreate = permissionKeys.includes("tenant.branches_create");
  const isOwner = user?.branchRoles.some((br) => br.role === "owner") ?? false;

  /** Owner may edit any branch in full; a manager may only edit a branch they hold the
   *  manager role on, and only its contact, licence and hours (enforced again server-side). */
  const canEditBranch = useCallback(
    (branch: Branch): boolean => {
      if (isOwner) return true;
      if (!canManageSome) return false;
      return user?.branchRoles.some((br) => br.branchId === branch.id && br.role === "manager") ?? false;
    },
    [isOwner, canManageSome, user],
  );

  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modal, setModal] = useState<{ branch: Branch | null } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setBranches(await fetchAllBranches());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The branches could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selected = branches.find((b) => b.id === requested) ?? branches[0] ?? null;

  function choose(branch: Branch) {
    router.replace(`/settings/branches?branch=${encodeURIComponent(branch.id)}`, { scroll: false });
  }

  function handleSaved(saved: Branch) {
    setBranches((prev) => {
      const exists = prev.some((b) => b.id === saved.id);
      return exists ? prev.map((b) => (b.id === saved.id ? saved : b)) : [...prev, saved];
    });
    notifyBranchesChanged();
    void refreshUser();
  }

  return (
    <div>
      <PageHeader
        title="Branches & hours"
        description="Opening hours decide when a shift counts as long-open and when offline selling permission ends."
      />
      {error ? <Alert variant="error">{error}</Alert> : null}

      {loading ? (
        <p className={sf.muted}>Loading…</p>
      ) : (
        <div className={bc.layout}>
          <nav className={bc.list} aria-label="Branches">
            {branches.map((b) => (
              <button
                key={b.id}
                type="button"
                className={`${bc.item} ${selected?.id === b.id ? bc.itemActive : ""}`}
                aria-current={selected?.id === b.id ? "true" : undefined}
                onClick={() => choose(b)}
              >
                <span className={bc.itemName}>{b.name}</span>
                <span className={bc.itemMeta}>
                  {[b.code, b.city, b.isActive ? null : "Inactive", b.operatingHoursOrigin === "editor" ? null : hoursStatus(b)]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </button>
            ))}
            {branches.length === 0 ? <p className={sf.muted}>No branches yet.</p> : null}
            {canCreate ? (
              <button type="button" className={bc.addBtn} onClick={() => setModal({ branch: null })}>
                Add branch
              </button>
            ) : null}
          </nav>

          {selected ? (
            <BranchDetail
              key={selected.id}
              branch={selected}
              canEdit={canEditBranch(selected)}
              isOwner={isOwner}
              onEditIdentity={() => setModal({ branch: selected })}
              onSaved={handleSaved}
            />
          ) : null}
        </div>
      )}

      {isOwner ? (
        <div style={{ marginTop: "1.5rem" }}>
          <BranchTargetsSection />
        </div>
      ) : null}

      <BranchFormModal
        open={modal !== null}
        onClose={() => setModal(null)}
        onSaved={(saved) => {
          handleSaved(saved);
          if (!modal?.branch) choose(saved);
        }}
        branch={modal?.branch ?? null}
        canEditIdentity={isOwner}
      />
    </div>
  );
}

type DetailProps = {
  branch: Branch;
  canEdit: boolean;
  isOwner: boolean;
  onEditIdentity: () => void;
  onSaved: (branch: Branch) => void;
};

function BranchDetail({ branch, canEdit, isOwner, onEditIdentity, onSaved }: DetailProps) {
  const saved = useMemo(() => toDraft(branch), [branch]);
  const [draft, setDraft] = useState<DetailDraft>(saved);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const changes = detailChanges(saved, draft);

  function set(key: DetailKey, value: string) {
    setJustSaved(false);
    setDraft((d) => ({ ...d, [key]: value }));
  }

  async function handleSave() {
    setError(null);
    setSaving(true);
    try {
      const updated = await updateBranch(branch.id, toUpdate(saved, draft));
      setDraft(toDraft(updated));
      onSaved(updated);
      setJustSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The branch could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  function field(key: DetailKey, id: string, opts: { type?: string; mono?: boolean } = {}) {
    return (
      <input
        id={id}
        className={`${sf.input} ${opts.mono ? bc.mono : ""}`}
        type={opts.type ?? "text"}
        value={draft[key]}
        onChange={(e) => set(key, e.target.value)}
        disabled={!canEdit}
      />
    );
  }

  const licence = licenceState(draft.pharmacyLicenceExpiry);
  const expiryText = draft.pharmacyLicenceExpiry ? formatDisplayDate(draft.pharmacyLicenceExpiry) : "";

  return (
    <div className={bc.detail}>
      <div className={bc.detailHead}>
        <div>
          <h2 className={bc.detailTitle}>{branch.name}</h2>
          <div className={bc.detailMeta}>
            <span className={bc.mono}>{branch.code}</span> · {branch.timezone}
            {branch.isActive ? "" : " · Inactive"}
          </div>
        </div>
        {isOwner ? (
          <ActionButton variant="secondary" onClick={onEditIdentity}>
            Rename or deactivate
          </ActionButton>
        ) : null}
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}
      {justSaved && changes.length === 0 ? <Alert variant="success">Branch details saved.</Alert> : null}
      {!canEdit ? (
        <SettingsNotice>Only the owner or this branch&apos;s manager can change its details and hours.</SettingsNotice>
      ) : null}

      <SettingsSection title="Address and contact">
        <SettingsRow label="Address" htmlFor="br-addr1">{field("addressLine1", "br-addr1")}</SettingsRow>
        <SettingsRow label="Address, second line" htmlFor="br-addr2">{field("addressLine2", "br-addr2")}</SettingsRow>
        <SettingsRow label="City" htmlFor="br-city">{field("city", "br-city")}</SettingsRow>
        <SettingsRow label="District" htmlFor="br-district">{field("district", "br-district")}</SettingsRow>
        <SettingsRow label="Postal code" htmlFor="br-postal">{field("postalCode", "br-postal")}</SettingsRow>
        <SettingsRow label="Phone" htmlFor="br-phone">{field("phone", "br-phone", { type: "tel" })}</SettingsRow>
        <SettingsRow label="Email" htmlFor="br-email">{field("email", "br-email", { type: "email" })}</SettingsRow>
      </SettingsSection>

      <SettingsSection title="Pharmacy licence" description="Printed on invoices from this branch.">
        <SettingsRow label="NMRA licence number" htmlFor="br-licence">
          {field("pharmacyLicenceNo", "br-licence", { mono: true })}
        </SettingsRow>
        <SettingsRow
          label="Licence expiry"
          htmlFor="br-expiry"
          hint={licence === "valid" ? `Valid until ${expiryText}` : undefined}
          warning={licence === "expired" ? `Expired on ${expiryText}` : undefined}
        >
          {field("pharmacyLicenceExpiry", "br-expiry", { type: "date" })}
        </SettingsRow>
        <PharmacistInCharge
          value={{ name: draft.responsiblePharmacist, slmcNumber: draft.pharmacistSlmcNo }}
          disabled={!canEdit}
          onChange={(next) => {
            setJustSaved(false);
            setDraft((d) => ({ ...d, responsiblePharmacist: next.name, pharmacistSlmcNo: next.slmcNumber }));
          }}
        />
      </SettingsSection>

      {canEdit ? (
        <SaveBar changes={changes} saving={saving} onSave={handleSave} onDiscard={() => setDraft(saved)} />
      ) : null}

      <BranchHoursPanel branchId={branch.id} canEdit={canEdit} isOwner={isOwner} />
    </div>
  );
}
