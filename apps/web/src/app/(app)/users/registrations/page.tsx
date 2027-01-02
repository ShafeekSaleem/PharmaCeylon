"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert } from "@/components/alert";
import { IconPlus, IconStethoscope } from "@/components/icons";
import { ActionButton, DataTable, PageHeader, StatusBadge, type Column } from "@/components/ui";
import type { TenantBranch } from "@/lib/auth-client";
import { useAuth } from "@/lib/use-auth";
import layoutCss from "../../purchasing/purchasing.module.css";
import { fetchAdminBranches } from "../api";
import { useAdminUsers } from "../hooks/use-admin-users";
import { formatDate } from "../utils";
import { fetchRegistrations } from "./api";
import { RecordRegistrationModal } from "./components/record-registration-modal";
import { RevokeRegistrationModal } from "./components/revoke-registration-modal";
import {
  branchesWithoutPharmacist,
  dayKey,
  daysLeft,
  EXPIRING_SOON_DAYS,
  expiresSoon,
  sortRegistrations,
  type PharmacistRegistration,
} from "./registration-model";
import css from "./registrations.module.css";

const STATUS_VARIANT = { current: "success", expired: "warning", revoked: "muted" } as const;

/**
 * Users & Roles → SLMC registrations (#301). Controlled checkout and prescriptions (at the counter
 * and on the web) are checked against the registrations recorded here. Managers see them; only an
 * owner records, renews or revokes one. The API enforces both.
 */
export default function SlmcRegistrationsPage() {
  const { user } = useAuth();
  const isOwner = Boolean(user?.roles.includes("owner"));
  const { users } = useAdminUsers();
  const [rows, setRows] = useState<PharmacistRegistration[]>([]);
  const [branches, setBranches] = useState<TenantBranch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [recording, setRecording] = useState<{ renewing: PharmacistRegistration | null } | null>(null);
  const [revoking, setRevoking] = useState<PharmacistRegistration | null>(null);
  const today = dayKey(new Date());

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [registrations, branchRows] = await Promise.all([fetchRegistrations(), fetchAdminBranches()]);
      setRows(registrations);
      setBranches(branchRows);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load SLMC registrations.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const sorted = useMemo(() => sortRegistrations(rows), [rows]);
  const nameById = useMemo(() => new Map(users.map((u) => [u.id, u.fullName])), [users]);
  const uncovered = useMemo(
    () => (loading ? [] : branchesWithoutPharmacist(branches, users, rows)),
    [branches, users, rows, loading],
  );
  const soon = sorted.filter((r) => expiresSoon(r, today));
  const activeStaff = useMemo(
    () => users.filter((u) => u.isActive).sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [users],
  );

  function saved(row: PharmacistRegistration, verb: string) {
    setRecording(null);
    setRevoking(null);
    setNotice(`${verb} ${row.fullName}'s registration ${row.slmcNumber}.`);
    void load();
  }

  const columns: Column<PharmacistRegistration>[] = [
    {
      key: "person",
      header: "Staff member",
      getValue: (r) => r.fullName,
      render: (r) => (
        <div className={css.person}>
          <div className={css.name}>{r.fullName}</div>
          <div className={css.email}>{r.email}</div>
          {!r.accountActive ? (
            <div className={css.soon}>Account inactive: the check refuses them</div>
          ) : null}
        </div>
      ),
    },
    {
      key: "number",
      header: "SLMC number",
      getValue: (r) => r.slmcNumber,
      render: (r) => <span className={css.number}>{r.slmcNumber}</span>,
    },
    {
      key: "expires",
      header: "Expires",
      getValue: (r) => r.expiresOn,
      render: (r) => (
        <>
          <div>{formatDate(`${r.expiresOn}T00:00:00`)}</div>
          {expiresSoon(r, today) ? (
            <div className={css.soon}>
              {daysLeft(r, today) === 0 ? "Last day today" : `${daysLeft(r, today)} days left`}
            </div>
          ) : null}
        </>
      ),
    },
    {
      key: "status",
      header: "Status",
      getValue: (r) => r.status,
      render: (r) => <StatusBadge status={r.status} variant={STATUS_VARIANT[r.status]} />,
    },
    {
      key: "recorded",
      header: "Recorded",
      getValue: (r) => r.recordedAt,
      render: (r) => (
        <>
          <div>
            {formatDate(r.recordedAt)} · {nameById.get(r.recordedByUserId) ?? "Someone"}
          </div>
          {r.revokedAt ? (
            <div className={css.detail}>
              Revoked {formatDate(r.revokedAt)}
              {r.revokedByUserId ? ` by ${nameById.get(r.revokedByUserId) ?? "someone"}` : ""}
              {r.revocationReason ? `: ${r.revocationReason}` : ""}
            </div>
          ) : null}
        </>
      ),
    },
    ...(isOwner
      ? [
          {
            key: "actions",
            header: "",
            mobileLabel: "",
            align: "right" as const,
            render: (r: PharmacistRegistration) =>
              r.status === "revoked" ? null : (
                <div className={css.actions}>
                  <ActionButton variant="secondary" onClick={() => setRecording({ renewing: r })}>
                    Renew
                  </ActionButton>
                  {r.status === "current" ? (
                    <ActionButton variant="secondary" onClick={() => setRevoking(r)}>
                      Revoke
                    </ActionButton>
                  ) : null}
                </div>
              ),
          },
        ]
      : []),
  ];

  return (
    <div className={layoutCss.page}>
      <PageHeader
        subtitleOnly
        floatingActions
        description="Pharmacists' SLMC registrations. Controlled medicines and prescriptions are checked against the current ones."
        actions={
          isOwner ? (
            <ActionButton icon={<IconPlus size={16} />} onClick={() => setRecording({ renewing: null })}>
              Record registration
            </ActionButton>
          ) : null
        }
      />

      <div className={css.notices}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        {notice ? (
          <Alert variant="success" onClose={() => setNotice(null)}>
            {notice}
          </Alert>
        ) : null}
        {uncovered.length ? (
          <Alert variant="warning" className={css.notice}>
            {uncovered.length === 1
              ? `Nobody at ${uncovered[0]!.name} holds a current SLMC registration.`
              : `${uncovered.length} branches have nobody with a current SLMC registration.`}{" "}
            Nobody there can dispense controlled medicines or check a prescription.
            {uncovered.length > 1 ? (
              <ul>
                {uncovered.map((b) => (
                  <li key={b.id}>{b.name}</li>
                ))}
              </ul>
            ) : null}
          </Alert>
        ) : null}
        {soon.length ? (
          <Alert variant="info">
            {soon.length === 1
              ? `${soon[0]!.fullName}'s registration expires within ${EXPIRING_SOON_DAYS} days.`
              : `${soon.length} registrations expire within ${EXPIRING_SOON_DAYS} days.`}{" "}
            {isOwner ? "Renew them before they lapse." : "Ask the owner to renew them before they lapse."}
          </Alert>
        ) : null}
        {!isOwner ? (
          <Alert variant="info">Only an owner can record, renew or revoke a registration.</Alert>
        ) : null}
      </div>

      <DataTable
        variant="list"
        minTableWidth="860px"
        columns={columns}
        data={sorted}
        rowKey={(r) => r.id}
        loading={loading}
        pageSize={25}
        emptyIcon={<IconStethoscope size={48} />}
        emptyTitle="No SLMC registrations yet"
        emptyDescription={
          isOwner
            ? "Record each pharmacist's registration so they can dispense controlled medicines and check prescriptions."
            : "Ask the owner to record each pharmacist's registration."
        }
      />

      <RecordRegistrationModal
        open={recording !== null}
        staff={activeStaff}
        renewing={recording?.renewing ?? null}
        onClose={() => setRecording(null)}
        onSaved={(row) => saved(row, recording?.renewing ? "Renewed" : "Recorded")}
      />
      <RevokeRegistrationModal
        registration={revoking}
        onClose={() => setRevoking(null)}
        onRevoked={(row) => saved(row, "Revoked")}
      />
    </div>
  );
}
