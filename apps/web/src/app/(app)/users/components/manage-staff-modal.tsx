"use client";

import { useEffect, useMemo, useState } from "react";
import { Alert } from "@/components/alert";
import {
  IconAlertTriangle,
  IconLock,
  IconLogOut,
  IconRotateCcw,
  IconTrash,
  IconX,
} from "@/components/icons";
import { FormField, Modal, ModalButton, ModalFooter } from "@/components/ui";
import { apiJson, type TenantBranch } from "@/lib/auth-client";
import { ConfirmDialog } from "../../products/components/confirm-dialog";
import { PurchasingSelect } from "../../purchasing/components/purchasing-select";
import { fetchAdminBranches, fetchStaffSecurity, forceStaffLogout, resetStaffPin } from "../api";
import { ROLE_COLORS } from "../constants";
import { useRoles } from "../hooks/use-roles";
import type { AdminUser, SecurityInfo } from "../types";
import { formatDate, roleDisplayName } from "../utils";
import css from "../users.module.css";
import { formatDisplayTime } from "@pharmaceylon/shared";

/**
 * D-W5: the PIN is set and changed on the desktop, never here. Each counter keeps its own
 * verifier, so a person can unlock a counter offline only after preparing it at their current
 * PIN version; a change or reset makes every earlier preparation stale.
 */
export function PinStatus({ security }: { security: SecurityInfo }) {
  const { pin, preparedCounters } = security;
  const state = pin.switchedOff
    ? "Switched off after too many wrong PINs"
    : pin.isLocked
      ? `Locked until ${formatDisplayTime(pin.lockedUntil!)}`
      : pin.isSet
        ? "Set"
        : "Not set";
  const stale = preparedCounters.filter((c) => !c.current);
  const signedInAt = security.counterSessions ?? [];
  const last = security.lastCounterSignIn ?? null;
  return (
    <div style={{ marginBottom: "0.75rem" }} aria-label="PIN status">
      <p style={{ margin: "0 0 0.35rem" }} aria-label="Last counter sign-in">
        Last counter sign-in:{" "}
        {last ? (
          <>
            <strong>{formatDisplayTime(last.signedInAt)}</strong>{" "}
            <span className={css.mutedText}>
              at {last.counterLabel} ({last.branchName})
            </span>
          </>
        ) : (
          <strong>Never</strong>
        )}
      </p>
      {signedInAt.length > 0 ? (
        <p style={{ margin: "0 0 0.35rem" }}>
          Signed in now at{" "}
          {signedInAt.map((c, i) => (
            <span key={c.id}>
              {i > 0 ? ", " : ""}
              <strong>{c.counterLabel}</strong> <span className={css.mutedText}>({c.branchName})</span>
            </span>
          ))}
        </p>
      ) : null}
      <p style={{ margin: "0 0 0.35rem" }}>
        PIN: <strong>{state}</strong>
        {pin.isSet ? <span className={css.mutedText}> · version {pin.version}</span> : null}
      </p>
      {pin.switchedOff ? (
        <p className={css.mutedText} style={{ margin: "0 0 0.35rem" }}>
          It works again once they sign in with their password. If they didn&apos;t make these
          attempts, check who has had access to the counters.
        </p>
      ) : null}
      {preparedCounters.length === 0 ? (
        <p className={css.mutedText} style={{ margin: 0 }}>
          {pin.isSet
            ? "Not prepared on any counter yet. They sign in once at each counter while online to use it offline."
            : "They set their PIN when they first sign in at a counter."}
        </p>
      ) : (
        <ul style={{ margin: 0, paddingLeft: "1.1rem" }}>
          {preparedCounters.map((c) => (
            <li key={c.terminalId}>
              {c.counterLabel} <span className={css.mutedText}>({c.branchName})</span> —{" "}
              {c.current ? "prepared" : "needs preparing again since their PIN changed"}
            </li>
          ))}
        </ul>
      )}
      {stale.length > 0 && pin.isSet ? (
        <p className={css.mutedText} style={{ margin: "0.35rem 0 0" }}>
          Until then, {stale.length === 1 ? "that counter" : "those counters"} can&apos;t unlock for them
          offline.
        </p>
      ) : null}
    </div>
  );
}

type Props = {
  open: boolean;
  staff: AdminUser | null;
  currentUserId: string | null;
  actorIsOwner: boolean;
  onClose: () => void;
  onChanged: () => void;
  /** Called after a successful delete — the row is gone, no point reopening it. */
  onDeleted: () => void;
};

export function ManageStaffModal({
  open,
  staff,
  currentUserId,
  actorIsOwner,
  onClose,
  onChanged,
  onDeleted,
}: Props) {
  const [fullName, setFullName] = useState("");
  const [branches, setBranches] = useState<TenantBranch[]>([]);
  const { roles } = useRoles();
  const [newRoleKey, setNewRoleKey] = useState("");
  const [newBranchId, setNewBranchId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);
  const [security, setSecurity] = useState<SecurityInfo | null>(null);
  const [pinBusy, setPinBusy] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    "logout" | "deactivate" | "reactivate" | "resetPin" | "delete" | null
  >(null);

  function reloadSecurity(userId: string) {
    return fetchStaffSecurity(userId)
      .then(setSecurity)
      .catch(() => setSecurity(null));
  }

  // Re-init only when the modal opens for a (possibly different) staff member —
  // not on every reference change of `staff`, which also happens when an
  // in-modal role add/remove reloads the parent list mid-edit and would
  // otherwise clobber an in-progress full-name edit.
  useEffect(() => {
    if (!open || !staff) return;
    setFullName(staff.fullName);
    setNewRoleKey("");
    setNewBranchId("");
    setError(null);
    setSecurity(null);
    setPendingAction(null);
    void fetchAdminBranches().then(setBranches).catch(() => setBranches([]));
    void reloadSecurity(staff.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, staff?.id]);

  const branchName = useMemo(() => {
    const map = new Map(branches.map((b) => [b.id, b.name]));
    return (id: string) => map.get(id) ?? "Unknown branch";
  }, [branches]);

  const branchOptions = branches.map((b) => ({ value: b.id, label: b.name }));

  if (!staff) return null;

  const isSelf = staff.id === currentUserId;
  const assignableRoles = actorIsOwner ? roles : roles.filter((r) => r.key !== "owner");

  async function saveName() {
    if (!staff) return;
    if (fullName.trim() === staff.fullName) return onClose();
    setSaving(true);
    setError(null);
    try {
      await apiJson(`/admin/users/${staff.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: fullName.trim() }),
      });
      onChanged();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save changes");
    } finally {
      setSaving(false);
    }
  }

  async function removeMapping(mappingId: string) {
    if (!staff) return;
    setRowBusyId(mappingId);
    setError(null);
    try {
      await apiJson(`/admin/users/${staff.id}/branch-roles/${mappingId}`, { method: "DELETE" });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove role");
    } finally {
      setRowBusyId(null);
    }
  }

  async function addMapping() {
    if (!staff || !newRoleKey || !newBranchId) return;
    const roleRow = roles.find((r) => r.key === newRoleKey);
    if (!roleRow) return;
    setRowBusyId("new");
    setError(null);
    try {
      await apiJson(`/admin/users/${staff.id}/branch-roles`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branchId: newBranchId,
          role: roleRow.isSystem ? roleRow.key : "custom",
          ...(roleRow.isSystem ? {} : { roleId: roleRow.id }),
        }),
      });
      setNewRoleKey("");
      setNewBranchId("");
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add role");
    } finally {
      setRowBusyId(null);
    }
  }

  async function setActive(isActive: boolean) {
    if (!staff) return;
    setSaving(true);
    setError(null);
    try {
      await apiJson(`/admin/users/${staff.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive }),
      });
      onChanged();
      setPendingAction(null);
      if (!isActive) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update status");
    } finally {
      setSaving(false);
    }
  }

  async function resetPin() {
    if (!staff) return;
    setPinBusy(true);
    setError(null);
    try {
      await resetStaffPin(staff.id);
      await reloadSecurity(staff.id);
      setPendingAction(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reset PIN");
    } finally {
      setPinBusy(false);
    }
  }

  async function forceLogout() {
    if (!staff) return;
    setLogoutBusy(true);
    setError(null);
    try {
      await forceStaffLogout(staff.id);
      await reloadSecurity(staff.id);
      setPendingAction(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to sign out sessions");
    } finally {
      setLogoutBusy(false);
    }
  }

  async function deleteAccount() {
    if (!staff) return;
    setSaving(true);
    setError(null);
    try {
      await apiJson(`/admin/users/${staff.id}`, { method: "DELETE" });
      onDeleted();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete account");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={staff.fullName}
      description={`${staff.email} · added ${formatDate(staff.createdAt)}`}
      size="md"
      canDismiss={!saving}
      footer={
        <ModalFooter>
          <ModalButton variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </ModalButton>
          <ModalButton variant="primary" onClick={() => void saveName()} loading={saving}>
            Save changes
          </ModalButton>
        </ModalFooter>
      }
    >
      {error ? <Alert variant="error">{error}</Alert> : null}

      <FormField
        label="Full name"
        value={fullName}
        onChange={(e) => setFullName(e.target.value)}
        disabled={saving}
      />
      <FormField
        label="Email"
        value={staff.email}
        disabled
        readOnly
        onChange={() => {}}
        hint="Login identifier — can't be changed here."
      />

      <div style={{ marginTop: "1rem" }}>
        <div className={css.miniLabel} style={{ marginBottom: "0.5rem" }}>
          Roles &amp; branches
        </div>

        {staff.userBranchRoles.length === 0 ? (
          <p style={{ fontSize: "0.8rem", color: "var(--pc-muted-fg)", marginBottom: "0.7rem" }}>
            No roles assigned yet — this account can log in but has no branch access.
          </p>
        ) : (
          <div className={css.roleTableWrap}>
            <table className={css.roleTable}>
              <thead>
                <tr>
                  <th>Role</th>
                  <th>Branch</th>
                  <th aria-hidden />
                </tr>
              </thead>
              <tbody>
                {staff.userBranchRoles.map((mapping) => (
                  <tr key={mapping.id}>
                    <td>
                      <span className={css.roleDisplay}>
                        <span
                          className={css.roleDot}
                          style={{ background: ROLE_COLORS[mapping.role] }}
                          aria-hidden
                        />
                        {roleDisplayName(mapping)}
                      </span>
                    </td>
                    <td>
                      <span className={css.branchDisplay}>{branchName(mapping.branchId)}</span>
                    </td>
                    <td className={css.roleTableCellAction}>
                      <button
                        type="button"
                        className={css.removeRowBtn}
                        onClick={() => void removeMapping(mapping.id)}
                        disabled={rowBusyId === mapping.id || (mapping.role === "owner" && isSelf)}
                        aria-label={`Remove ${roleDisplayName(mapping)} at ${branchName(mapping.branchId)}`}
                        data-tooltip={
                          mapping.role === "owner" && isSelf
                            ? "You can't remove your own owner role"
                            : "Remove"
                        }
                      >
                        <IconX size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className={css.addRoleBar}>
          <PurchasingSelect
            label="Role"
            hideLabel
            value={newRoleKey}
            options={assignableRoles.map((r) => ({ value: r.key, label: r.name }))}
            onChange={setNewRoleKey}
            placeholder="Select role…"
            disabled={rowBusyId === "new"}
          />
          <PurchasingSelect
            label="Branch"
            hideLabel
            value={newBranchId}
            options={branchOptions}
            onChange={setNewBranchId}
            placeholder="Select branch…"
            disabled={rowBusyId === "new"}
          />
          <ModalButton
            variant="secondary"
            onClick={() => void addMapping()}
            disabled={!newRoleKey || !newBranchId || rowBusyId === "new"}
            loading={rowBusyId === "new"}
          >
            Add
          </ModalButton>
        </div>
      </div>

      <div style={{ marginTop: "1.1rem" }}>
        <div className={css.miniLabel} style={{ marginBottom: "0.5rem" }}>
          Security
        </div>

        {security ? <PinStatus security={security} /> : null}

        <div className={css.actionsRow}>
          <ModalButton
            variant="secondary"
            onClick={() => setPendingAction("logout")}
            data-tooltip="Sign this account out of every browser and counter immediately"
          >
            <IconLogOut size={14} /> Force logout
          </ModalButton>

          {security ? (
            <ModalButton
              variant="secondary"
              onClick={() => setPendingAction("resetPin")}
              disabled={!security.pin.isSet && !security.pin.isLocked && !security.pin.switchedOff}
              data-tooltip={
                security.pin.switchedOff
                  ? "PIN is switched off after too many wrong PINs — clear it so they set a new one"
                  : security.pin.isLocked
                  ? `PIN is locked (${security.pin.failedAttempts} failed attempt${security.pin.failedAttempts === 1 ? "" : "s"}) — clear it so they can set a new one`
                  : security.pin.isSet
                    ? "PIN is set — clear it so they set a new one at the counter"
                    : "No PIN set yet"
              }
            >
              <IconLock size={14} /> Reset PIN
            </ModalButton>
          ) : null}

          {!isSelf && staff.isActive ? (
            <ModalButton
              variant="danger"
              onClick={() => setPendingAction("deactivate")}
              data-tooltip="Blocks login immediately"
            >
              <IconAlertTriangle size={14} /> Deactivate
            </ModalButton>
          ) : null}
          {!isSelf && !staff.isActive ? (
            <>
              <ModalButton
                variant="secondary"
                onClick={() => setPendingAction("reactivate")}
                data-tooltip="Allow this account to log in again"
              >
                <IconRotateCcw size={14} /> Reactivate
              </ModalButton>
              <ModalButton
                variant="danger"
                onClick={() => setPendingAction("delete")}
                data-tooltip="Permanently delete — only works if this account has no activity on record"
              >
                <IconTrash size={14} /> Delete
              </ModalButton>
            </>
          ) : null}
        </div>
      </div>

      <ConfirmDialog
        open={pendingAction !== null}
        title={
          pendingAction === "logout"
            ? "Sign out of every browser and counter?"
            : pendingAction === "deactivate"
              ? "Deactivate this account?"
              : pendingAction === "reactivate"
                ? "Reactivate this account?"
                : pendingAction === "resetPin"
                  ? "Reset PIN?"
                  : "Delete this account?"
        }
        confirmLabel={
          pendingAction === "logout"
            ? "Sign out"
            : pendingAction === "deactivate"
              ? "Deactivate"
              : pendingAction === "reactivate"
                ? "Reactivate"
                : pendingAction === "resetPin"
                  ? "Reset PIN"
                  : "Delete"
        }
        variant={pendingAction === "resetPin" || pendingAction === "reactivate" ? "primary" : "danger"}
        loading={
          pendingAction === "logout"
            ? logoutBusy
            : pendingAction === "resetPin"
              ? pinBusy
              : saving
        }
        onCancel={() => setPendingAction(null)}
        onConfirm={() => {
          if (pendingAction === "logout") void forceLogout();
          else if (pendingAction === "deactivate") void setActive(false);
          else if (pendingAction === "reactivate") void setActive(true);
          else if (pendingAction === "resetPin") void resetPin();
          else if (pendingAction === "delete") void deleteAccount();
        }}
      >
        <p>
          {pendingAction === "logout" &&
            `Sign ${staff.fullName} out of every browser and counter? They'll need to sign in again. A counter they're signed in at locks; its shift and cash stay as they are.`}
          {pendingAction === "deactivate" &&
            `Deactivate ${staff.fullName}? They will be signed out immediately and won't be able to log in until reactivated.`}
          {pendingAction === "reactivate" &&
            `Reactivate ${staff.fullName}'s account? They'll be able to log in again immediately.`}
          {pendingAction === "resetPin" &&
            `Reset ${staff.fullName}'s PIN? They'll set a new one at the counter, then prepare each counter they use offline again.`}
          {pendingAction === "delete" &&
            `Permanently delete ${staff.fullName}'s account? This can't be undone. It will only succeed if the account has no sales, purchases, or other activity on record.`}
        </p>
      </ConfirmDialog>
    </Modal>
  );
}
