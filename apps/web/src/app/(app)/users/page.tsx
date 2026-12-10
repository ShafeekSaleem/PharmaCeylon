"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Alert } from "@/components/alert";
import {
  IconMail,
  IconRefresh,
  IconSearch,
  IconTrash,
  IconUserPlus,
  IconUsers,
} from "@/components/icons";
import {
  ActionButton,
  ActiveFilterBanner,
  DataTable,
  PageHeader,
  FilterChips,
  StatusBadge,
  type Column,
  type FilterPill,
} from "@/components/ui";
import { apiJson, type TenantBranch } from "@/lib/auth-client";
import { usePermissions } from "@/lib/permissions";
import { useAuth } from "@/lib/use-auth";
import { InventoryFilterSelect } from "../inventory/components/inventory-filter-select";
import { ConfirmDialog } from "../products/components/confirm-dialog";
import layoutCss from "../purchasing/purchasing.module.css";
import {
  fetchAdminBranches,
  fetchStaffInvitations,
  resendStaffInvitation,
  revokeStaffInvitation,
} from "./api";
import { AddStaffModal } from "./components/add-staff-modal";
import { ManageStaffModal } from "./components/manage-staff-modal";
import { ROLE_COLORS, ROLE_FILTER_OPTIONS, ROLE_LABELS, STATUS_FILTER_OPTIONS } from "./constants";
import { useAdminUsers } from "./hooks/use-admin-users";
import type { AdminUser, BranchFilter, RoleFilter, StaffInvitation, StatusFilter } from "./types";
import { formatDate, staffInitials } from "./utils";
import { counterPinLine, lastActiveLine, staffBranches, staffRoles, type StaffChip } from "./staff-row-display";
import css from "./users.module.css";

const PAGE_SIZE = 10;

const isRole = (role: string) => (u: AdminUser) => u.isActive && u.userBranchRoles.some((r) => r.role === role);
const isOwnerOrManager = (u: AdminUser) => u.userBranchRoles.some((r) => r.role === "owner" || r.role === "manager");

/**
 * Chips from the UI1 Phase 5 board; each one replaces the role, status and owners filters.
 * The role chips count and list active staff only (deactivated people sit under Deactivated).
 */
const STAFF_CHIPS: { id: StaffChip; label: string; match: (u: AdminUser) => boolean }[] = [
  { id: "all", label: "All", match: () => true },
  {
    id: "owners-managers",
    label: "Owners and managers",
    match: (u) => u.isActive && isOwnerOrManager(u),
  },
  { id: "pharmacist", label: "Pharmacists", match: isRole("pharmacist") },
  { id: "cashier", label: "Cashiers", match: isRole("cashier") },
  { id: "inventory_clerk", label: "Inventory clerks", match: isRole("inventory_clerk") },
  { id: "inactive", label: "Deactivated", match: (u) => !u.isActive },
];

export default function UsersPage() {
  return (
    <Suspense fallback={<div className={layoutCss.loading}>Loading staff…</div>}>
      <UsersContent />
    </Suspense>
  );
}

function UsersContent() {
  const { user } = useAuth();
  const { permissionKeys } = usePermissions();
  const isOwner = Boolean(user?.roles.includes("owner"));
  const canCreateUsers = permissionKeys.includes("users.create");
  const canManageUsers = permissionKeys.includes("users.manage");
  const { users, loading, error, reload } = useAdminUsers();
  const searchParams = useSearchParams();

  const [branches, setBranches] = useState<TenantBranch[]>([]);
  const [invitations, setInvitations] = useState<StaffInvitation[]>([]);
  const [invitationAction, setInvitationAction] = useState<string | null>(null);
  const [invitationError, setInvitationError] = useState<string | null>(null);

  const reloadInvitations = useCallback(async () => {
    if (!canCreateUsers) return;
    try {
      setInvitations(await fetchStaffInvitations());
    } catch (cause) {
      setInvitationError(cause instanceof Error ? cause.message : "Could not load invitations");
    }
  }, [canCreateUsers]);

  useEffect(() => {
    void fetchAdminBranches().then(setBranches).catch(() => setBranches([]));
    void reloadInvitations();
  }, [reloadInvitations]);

  async function handleInvitationAction(id: string, action: "resend" | "revoke") {
    setInvitationAction(id);
    setInvitationError(null);
    try {
      if (action === "resend") await resendStaffInvitation(id);
      else await revokeStaffInvitation(id);
      await reloadInvitations();
    } catch (cause) {
      setInvitationError(cause instanceof Error ? cause.message : "Invitation action failed");
    } finally {
      setInvitationAction(null);
    }
  }

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [branchFilter, setBranchFilter] = useState<BranchFilter>(
    () => searchParams.get("branchId") ?? "all",
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [ownersManagersOnly, setOwnersManagersOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [addOpen, setAddOpen] = useState(false);
  const [manageStaffId, setManageStaffId] = useState<string | null>(null);
  const manageStaff = useMemo(
    () => users.find((u) => u.id === manageStaffId) ?? null,
    [users, manageStaffId],
  );
  const [deleteTarget, setDeleteTarget] = useState<AdminUser | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await apiJson(`/admin/users/${deleteTarget.id}`, { method: "DELETE" });
      setDeleteTarget(null);
      void reload();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Failed to delete account");
    } finally {
      setDeleting(false);
    }
  }

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search.trim().toLowerCase()), 250);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, roleFilter, branchFilter, statusFilter, ownersManagersOnly]);

  const branchOptions = useMemo(
    () => [
      { value: "all", label: "All branches" },
      ...branches.map((b) => ({ value: b.id, label: b.name })),
    ],
    [branches],
  );
  const branchNameById = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches]);

  const filteredRows = useMemo(() => {
    return users.filter((u) => {
      if (debouncedSearch) {
        const hay = `${u.fullName} ${u.email}`.toLowerCase();
        if (!hay.includes(debouncedSearch)) return false;
      }
      if (roleFilter !== "all" && !u.userBranchRoles.some((r) => r.role === roleFilter)) {
        return false;
      }
      if (branchFilter !== "all" && !u.userBranchRoles.some((r) => r.branchId === branchFilter)) {
        return false;
      }
      if (statusFilter === "active" && !u.isActive) return false;
      if (statusFilter === "inactive" && u.isActive) return false;
      if (ownersManagersOnly && !u.userBranchRoles.some((r) => r.role === "owner" || r.role === "manager")) {
        return false;
      }
      return true;
    });
  }, [
    users,
    debouncedSearch,
    roleFilter,
    branchFilter,
    statusFilter,
    ownersManagersOnly,
  ]);

  const hasActiveFilters =
    !!debouncedSearch ||
    roleFilter !== "all" ||
    branchFilter !== "all" ||
    statusFilter !== "all" ||
    ownersManagersOnly;

  const activeFilterPills: FilterPill[] = [
    ...(roleFilter !== "all"
      ? [{ key: "role", label: ROLE_FILTER_OPTIONS.find((o) => o.value === roleFilter)?.label ?? roleFilter }]
      : []),
    ...(branchFilter !== "all"
      ? [
          {
            key: "branch",
            label: `Branch: ${branchOptions.find((o) => o.value === branchFilter)?.label ?? "Selected"}`,
          },
        ]
      : []),
    ...(statusFilter !== "all"
      ? [
          {
            key: "status",
            label: STATUS_FILTER_OPTIONS.find((o) => o.value === statusFilter)?.label ?? statusFilter,
          },
        ]
      : []),
    ...(ownersManagersOnly ? [{ key: "ownersManagers", label: "Owners & managers only" }] : []),
  ];

  function clearFilters() {
    setSearch("");
    setDebouncedSearch("");
    setRoleFilter("all");
    setBranchFilter("all");
    setStatusFilter("all");
    setOwnersManagersOnly(false);
  }

  const paged = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [page, filteredRows]);

  const summary = useMemo(() => {
    const active = users.filter((u) => u.isActive);
    const ownersManagers = active.filter(isOwnerOrManager).length;
    return { active: active.length, ownersManagers };
  }, [users]);

  const chipCounts = useMemo(() => {
    const counts = {} as Record<StaffChip, number>;
    for (const chip of STAFF_CHIPS) counts[chip.id] = users.filter(chip.match).length;
    return counts;
  }, [users]);

  const activeChip: StaffChip | null = (() => {
    const roleChip = roleFilter === "pharmacist" || roleFilter === "cashier" || roleFilter === "inventory_clerk";
    if (statusFilter === "inactive") return roleFilter === "all" && !ownersManagersOnly ? "inactive" : null;
    if (statusFilter === "active") {
      if (ownersManagersOnly) return roleFilter === "all" ? "owners-managers" : null;
      return roleChip ? (roleFilter as StaffChip) : null;
    }
    return roleFilter === "all" && !ownersManagersOnly ? "all" : null;
  })();

  function applyChip(chip: StaffChip) {
    setOwnersManagersOnly(chip === "owners-managers");
    setStatusFilter(chip === "inactive" ? "inactive" : chip === "all" ? "all" : "active");
    setRoleFilter(chip === "pharmacist" || chip === "cashier" || chip === "inventory_clerk" ? chip : "all");
  }

  const columns: Column<AdminUser>[] = useMemo(
    () => [
      {
        key: "staff",
        header: "Staff",
        width: "230px",
        render: (row) => (
          <div className={css.personCell}>
            <span
              className={css.avatar}
              style={{ background: ROLE_COLORS[row.userBranchRoles[0]?.role ?? "cashier"] }}
              aria-hidden
            >
              {staffInitials(row.fullName)}
            </span>
            <div className={css.personText}>
              <button
                type="button"
                className={css.personName}
                style={{ background: "none", border: "none", padding: 0, cursor: "pointer" }}
                onClick={() => setManageStaffId(row.id)}
                disabled={!canManageUsers}
              >
                {row.fullName}
              </button>
              {row.id === user?.id ? <span className={css.youBadge}>You</span> : null}
              {row.isActive ? null : (
                <>
                  {" "}
                  <StatusBadge status="inactive" label="Deactivated" />
                </>
              )}
              <div className={css.personEmail}>{row.email}</div>
            </div>
          </div>
        ),
      },
      {
        key: "roles",
        header: "Role",
        width: "190px",
        render: (row) =>
          row.userBranchRoles.length === 0 ? (
            <span className={layoutCss.muted}>No role yet</span>
          ) : (
            <span className={css.roleLine}>
              <span
                className={css.roleDot}
                style={{ background: ROLE_COLORS[row.userBranchRoles[0].role] }}
                aria-hidden
              />
              {staffRoles(row)}
            </span>
          ),
      },
      {
        key: "branches",
        header: "Branches",
        width: "210px",
        render: (row) => {
          const b = staffBranches(row, (id) => branchNameById.get(id), branches.length);
          return (
            <div className={css.personText}>
              <span>{b.main}</span>
              {b.sub ? <div className={css.personEmail}>{b.sub}</div> : null}
            </div>
          );
        },
      },
      {
        key: "lastActive",
        header: "Last active",
        width: "140px",
        render: (row) => {
          const line = lastActiveLine(row);
          if (!line) return formatDate(row.createdAt);
          return <span className={line.stale ? css.staleText : undefined}>{line.label}</span>;
        },
      },
      {
        key: "counterPin",
        header: "At the counter",
        width: "170px",
        render: (row) => {
          const pin = counterPinLine(row);
          if (!pin) return <span className={layoutCss.muted}>—</span>;
          return (
            <span className={pin.tone === "warn" ? css.staleText : pin.tone === "muted" ? layoutCss.muted : undefined}>
              {pin.label}
            </span>
          );
        },
      },
      {
        key: "actions",
        header: "Actions",
        width: "96px",
        align: "right",
        render: (row) => {
          const targetIsOwner = row.userBranchRoles.some((r) => r.role === "owner");
          const canManage = canManageUsers && (isOwner || !targetIsOwner);
          return (
            <div className={layoutCss.actionsCell}>
              <button
                type="button"
                className={`${layoutCss.actionIcon} ${layoutCss.actionIconEdit}`}
                onClick={() => setManageStaffId(row.id)}
                disabled={!canManage}
                aria-label={`Manage ${row.fullName}`}
                data-tooltip={canManage ? "Manage staff" : "Only an owner can manage another owner"}
              >
                ✎
              </button>
              {!row.isActive ? (
                <button
                  type="button"
                  className={`${layoutCss.actionIcon} ${css.actionIconDanger}`}
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteTarget(row);
                  }}
                  disabled={!canManage}
                  aria-label={`Remove ${row.fullName} from this pharmacy`}
                  data-tooltip={canManage ? "Remove from pharmacy" : "Only an owner can remove another owner"}
                >
                  <IconTrash size={14} />
                </button>
              ) : null}
            </div>
          );
        },
      },
    ],
    [branchNameById, branches.length, canManageUsers, isOwner, user?.id],
  );

  return (
    <div className={layoutCss.page}>
      <PageHeader
        subtitleOnly
        floatingActions
        description={
          loading && users.length === 0
            ? "Who can sign in, what each role may do, and at which branches."
            : [
                `${summary.active} staff across ${branches.length} branch${branches.length === 1 ? "" : "es"}`,
                `${summary.ownersManagers} owner${summary.ownersManagers === 1 ? "" : "s"} and managers`,
                ...(canCreateUsers && invitations.length > 0
                  ? [`${invitations.length} invitation${invitations.length === 1 ? "" : "s"} not yet accepted`]
                  : []),
              ].join(" · ")
        }
        actions={
          canCreateUsers ? (
            <ActionButton
              icon={<IconUserPlus size={16} />}
              tooltip="Invite a staff member"
              onClick={() => setAddOpen(true)}
            >
              Invite staff
            </ActionButton>
          ) : null
        }
      />

      {error ? <Alert variant="error">{error}</Alert> : null}

      <FilterChips<StaffChip>
        label="Staff groups"
        chips={STAFF_CHIPS.map((c) => ({ id: c.id, label: c.label, count: chipCounts[c.id] }))}
        active={activeChip}
        onChange={applyChip}
      />

      <div className={layoutCss.toolbar}>
        <div className={layoutCss.searchWrap}>
          <IconSearch size={15} className={layoutCss.searchIcon} />
          <input
            type="search"
            className={layoutCss.searchInput}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or email…"
            aria-label="Search staff"
          />
        </div>
        <InventoryFilterSelect
          label="Role"
          value={roleFilter}
          options={ROLE_FILTER_OPTIONS}
          onChange={(v) => setRoleFilter(v as RoleFilter)}
        />
        <InventoryFilterSelect
          label="Branch"
          value={branchFilter}
          options={branchOptions}
          onChange={(v) => setBranchFilter(v as BranchFilter)}
        />
        <span className={layoutCss.toolbarSpacer} />
      </div>

      <ActiveFilterBanner
        active={hasActiveFilters}
        summary={`Filtered staff · ${filteredRows.length} staff member${filteredRows.length === 1 ? "" : "s"}`}
        pills={activeFilterPills}
        onClear={clearFilters}
      />

      {canCreateUsers && invitations.length > 0 ? (
        <section className={css.invitationSection} aria-labelledby="pending-invitations-title">
          <div className={css.invitationHeader}>
            <div>
              <h2 id="pending-invitations-title">Pending invitations</h2>
              <p>{invitations.length} invitation{invitations.length === 1 ? "" : "s"} waiting to be accepted</p>
            </div>
            <span className={css.invitationCount}>{invitations.length}</span>
          </div>
          {invitationError ? <Alert variant="error">{invitationError}</Alert> : null}
          <div className={css.invitationList}>
            {invitations.map((invitation) => (
              <div className={css.invitationRow} key={invitation.id}>
                <span className={css.invitationIcon}><IconMail size={16} /></span>
                <div className={css.invitationPerson}>
                  <strong>{invitation.fullName}</strong>
                  <span>{invitation.email}</span>
                </div>
                <div className={css.invitationAccess}>
                  {invitation.roles.map((role) => `${role.roleRef?.name ?? ROLE_LABELS[role.role]} · ${role.branch.name}`).join(", ")}
                </div>
                <span className={css.invitationExpiry}>Expires {formatDate(invitation.expiresAt)}</span>
                <div className={css.invitationActions}>
                  <button
                    type="button"
                    onClick={() => void handleInvitationAction(invitation.id, "resend")}
                    disabled={invitationAction === invitation.id}
                  ><IconRefresh size={13} /> Resend</button>
                  {canManageUsers ? (
                    <button
                      type="button"
                      className={css.revokeInvite}
                      onClick={() => void handleInvitationAction(invitation.id, "revoke")}
                      disabled={invitationAction === invitation.id}
                    >Revoke</button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <DataTable
        columns={columns}
        data={paged}
        rowKey={(r) => r.id}
        loading={loading}
        page={page}
        pageSize={PAGE_SIZE}
        total={filteredRows.length}
        onPageChange={setPage}
        emptyTitle={hasActiveFilters ? "No staff match your filters" : "No staff yet"}
        emptyDescription={
          hasActiveFilters
            ? "Try clearing filters or adjusting your search"
            : canCreateUsers
              ? "Invite your first staff member to get started"
              : "Staff members for this pharmacy will appear here"
        }
        emptyIcon={<IconUsers size={48} />}
        compact
      />

      {canCreateUsers ? (
        <AddStaffModal
          open={addOpen}
          onClose={() => setAddOpen(false)}
          onCreated={() => {
            void reload();
            void reloadInvitations();
          }}
        />
      ) : null}

      {canManageUsers ? (
        <ManageStaffModal
          open={!!manageStaff}
          staff={manageStaff}
          currentUserId={user?.id ?? null}
          actorIsOwner={isOwner}
          onClose={() => setManageStaffId(null)}
          onChanged={() => {
            void reload();
          }}
          onDeleted={() => {
            setManageStaffId(null);
            void reload();
          }}
        />
      ) : null}

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Remove this staff member?"
        confirmLabel="Remove"
        loading={deleting}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={() => void confirmDelete()}
      >
        {deleteError ? <Alert variant="error">{deleteError}</Alert> : null}
        <p>
          Remove {deleteTarget?.fullName} from this pharmacy? Their identity and access to any
          other pharmacy workspaces will remain unchanged.
        </p>
      </ConfirmDialog>
    </div>
  );
}
