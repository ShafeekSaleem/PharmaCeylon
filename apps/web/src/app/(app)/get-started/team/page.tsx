"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  normalizeSriLankaPhone,
  type TeamPerson,
  type TeamView,
} from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconPlus, IconX } from "@/components/icons";
import { PageHeader } from "@/components/ui";
import { apiJson } from "@/lib/auth-client";
import { useAuth } from "@/lib/use-auth";
import { useRoleAccess } from "@/lib/use-role-access";
import { notifySetupJourneyChanged } from "@/lib/setup-readiness-client";
import { createStaffInvitation, resendStaffInvitation } from "../../users/api";
import { useRoles } from "../../users/hooks/use-roles";
import css from "./team.module.css";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** One person being added: name, phone number and email each in their own box. */
type EntryRow = {
  id: number;
  name: string;
  phone: string;
  email: string;
  roleKey: string;
};
/** Someone added to the list but not invited yet. */
type Draft = {
  id: number;
  name: string;
  phone: string | null;
  email: string;
  roleKey: string;
  error?: string;
};

const fetchTeam = () => apiJson<TeamView>("/setup/readiness/team");
const setWorksAlone = (alone: boolean) =>
  apiJson<TeamView>("/setup/readiness/team/works-alone", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ alone }),
  });

let nextId = 1;
const emptyRow = (roleKey = "cashier"): EntryRow => ({
  id: nextId++,
  name: "",
  phone: "",
  email: "",
  roleKey,
});

/** OB1 B4, the approved "Team step" board, with the owner's change: one row per person and
 * separate Name, Phone number and Email boxes instead of one comma-separated box. */
export default function TeamStepPage() {
  const { branchId } = useAuth();
  return <TeamStepContent key={branchId ?? "none"} branchId={branchId ?? ""} />;
}

function TeamStepContent({ branchId }: { branchId: string }) {
  const { userRoles } = useRoleAccess();
  const { roles } = useRoles();
  const [team, setTeam] = useState<TeamView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<EntryRow[]>(() => [emptyRow()]);
  const [rowErrors, setRowErrors] = useState<Record<number, string>>({});
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    void fetchTeam()
      .then(setTeam)
      .catch((cause) =>
        setError(
          cause instanceof Error ? cause.message : "Unable to load your team",
        ),
      );
  }, []);
  useEffect(load, [load]);

  const roleOptions = useMemo(
    () => roles.filter((role) => role.key !== "owner"),
    [roles],
  );
  const roleName = (key: string) =>
    roles.find((role) => role.key === key)?.name ?? key;

  function updateRow(id: number, patch: Partial<EntryRow>) {
    setRows((list) =>
      list.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );
  }

  function addToList() {
    const errors: Record<number, string> = {};
    const added: Draft[] = [];
    const filled = rows.filter(
      (row) => row.name.trim() || row.phone.trim() || row.email.trim(),
    );
    if (filled.length === 0) {
      setRowErrors({ [rows[0].id]: "Enter at least one person." });
      return;
    }
    const known = new Set([
      ...(team?.people ?? []).map((p) => p.email.toLowerCase()),
      ...drafts.map((d) => d.email.toLowerCase()),
    ]);
    for (const row of filled) {
      const name = row.name.trim();
      const email = row.email.trim().toLowerCase();
      if (!name) errors[row.id] = "Enter their name.";
      else if (!EMAIL_RE.test(email))
        errors[row.id] = "Enter their email; they sign in with it.";
      else if (known.has(email))
        errors[row.id] = `${email} is already on the list.`;
      else if (!row.roleKey) errors[row.id] = "Choose a role.";
      let phone: string | null = null;
      if (!errors[row.id] && row.phone.trim()) {
        const checked = normalizeSriLankaPhone(row.phone);
        if (checked.ok) phone = checked.value;
        else errors[row.id] = checked.message;
      }
      if (!errors[row.id]) {
        known.add(email);
        added.push({ id: row.id, name, phone, email, roleKey: row.roleKey });
      }
    }
    setRowErrors(errors);
    setDrafts((list) => [...list, ...added]);
    const kept = rows.filter((row) => errors[row.id]);
    setRows(kept.length ? kept : [emptyRow(rows[rows.length - 1]?.roleKey)]);
  }

  async function sendInvites() {
    setSending(true);
    setError(null);
    setNotice(null);
    const failed: Draft[] = [];
    let sent = 0;
    for (const draft of drafts) {
      const role = roles.find((r) => r.key === draft.roleKey);
      if (!role) {
        failed.push({ ...draft, error: "That role no longer exists." });
        continue;
      }
      try {
        await createStaffInvitation({
          fullName: draft.name,
          email: draft.email,
          ...(draft.phone ? { phone: draft.phone } : {}),
          assignments: [
            {
              branchId,
              role: role.isSystem ? role.key : "custom",
              ...(role.isSystem ? {} : { roleId: role.id }),
            },
          ],
        });
        sent += 1;
      } catch (cause) {
        failed.push({
          ...draft,
          error:
            cause instanceof Error
              ? cause.message
              : "Couldn't send this invite.",
        });
      }
    }
    setDrafts(failed);
    setSending(false);
    if (sent) {
      setNotice(`${sent} ${sent === 1 ? "invite" : "invites"} sent.`);
      notifySetupJourneyChanged();
    }
    load();
  }

  async function resend(person: TeamPerson) {
    if (!person.invitationId) return;
    setBusy(person.key);
    setError(null);
    try {
      await resendStaffInvitation(person.invitationId);
      setNotice(`Invite sent again to ${person.name}.`);
      load();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Couldn't resend the invite.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function toggleAlone(alone: boolean) {
    setBusy("alone");
    setError(null);
    try {
      setTeam(await setWorksAlone(alone));
      notifySetupJourneyChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't save that.");
    } finally {
      setBusy(null);
    }
  }

  if (!userRoles.includes("owner")) {
    return (
      <Alert variant="error">
        The setup journey is available to workspace owners only.
      </Alert>
    );
  }
  if (!team && !error)
    return <div className={css.loading}>Loading your team…</div>;
  if (!team) return <Alert variant="error">{error}</Alert>;

  const readyPercent = team.counterTotal
    ? Math.round((team.counterReady / team.counterTotal) * 100)
    : 0;

  return (
    <div className={css.page}>
      <PageHeader
        title={`Your team at ${team.branchName}`}
        description="Your team · invite everyone who will work here. This step is done when each person has accepted, or when you work alone."
        actions={
          team.worksAlone ? null : (
            <button
              type="button"
              className={css.secondaryButton}
              disabled={busy === "alone"}
              onClick={() => void toggleAlone(true)}
            >
              I work alone at this branch
            </button>
          )
        }
      />
      {team.worksAlone ? (
        <div className={css.aloneBanner} role="status">
          <span>
            You said you work alone at {team.branchName}, so this step is done.
            Invite people any time.
          </span>
          <button
            type="button"
            className={css.quietButton}
            disabled={busy === "alone"}
            onClick={() => void toggleAlone(false)}
          >
            Undo
          </button>
        </div>
      ) : null}
      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      <div className={css.layout}>
        <section className={css.card} aria-label="Team">
          <div className={css.add}>
            <div>
              <h2>Add people</h2>
              <p>
                One row per person. They sign in with their email; the phone
                number is for you.
              </p>
            </div>
            <div className={css.entryHead} aria-hidden="true">
              <span>Name</span>
              <span>Phone number</span>
              <span>Email</span>
              <span>Role</span>
              <span />
            </div>
            {rows.map((row, index) => {
              const n = index + 1;
              return (
                <div key={row.id} className={css.entry}>
                  <div className={css.entryFields}>
                    <input
                      aria-label={`Name, person ${n}`}
                      placeholder="Kamal Silva"
                      value={row.name}
                      autoComplete="off"
                      onChange={(e) =>
                        updateRow(row.id, { name: e.target.value })
                      }
                    />
                    <input
                      aria-label={`Phone number, person ${n}`}
                      placeholder="077 345 6789"
                      type="tel"
                      inputMode="tel"
                      value={row.phone}
                      autoComplete="off"
                      onChange={(e) =>
                        updateRow(row.id, { phone: e.target.value })
                      }
                    />
                    <input
                      aria-label={`Email, person ${n}`}
                      placeholder="kamal@example.lk"
                      type="email"
                      value={row.email}
                      autoComplete="off"
                      onChange={(e) =>
                        updateRow(row.id, { email: e.target.value })
                      }
                    />
                    <select
                      aria-label={`Role, person ${n}`}
                      value={row.roleKey}
                      onChange={(e) =>
                        updateRow(row.id, { roleKey: e.target.value })
                      }
                    >
                      {roleOptions.length === 0 ? (
                        <option value="cashier">Cashier</option>
                      ) : null}
                      {roleOptions.map((role) => (
                        <option key={role.id} value={role.key}>
                          {role.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className={css.iconButton}
                      aria-label={`Remove person ${n}`}
                      disabled={rows.length === 1}
                      onClick={() =>
                        setRows((list) => list.filter((r) => r.id !== row.id))
                      }
                    >
                      <IconX size={14} />
                    </button>
                  </div>
                  {rowErrors[row.id] ? (
                    <p className={css.rowError}>{rowErrors[row.id]}</p>
                  ) : null}
                </div>
              );
            })}
            <div className={css.addActions}>
              <button
                type="button"
                className={css.linkButton}
                onClick={() =>
                  setRows((list) => [
                    ...list,
                    emptyRow(list[list.length - 1]?.roleKey),
                  ])
                }
              >
                <IconPlus size={14} /> Add another person
              </button>
              <span className={css.spacer} />
              <button
                type="button"
                className={css.primaryButton}
                onClick={addToList}
              >
                Add to list
              </button>
            </div>
          </div>

          <div className={css.tableWrap}>
            <table className={css.table}>
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Role</th>
                  <th>Branch</th>
                  <th>Invite</th>
                  <th>At the counter</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {team.people.map((person) => (
                  <tr key={person.key}>
                    <td>
                      <PersonCell
                        name={person.name}
                        email={person.email}
                        phone={person.phone}
                      />
                    </td>
                    <td>{person.roleLabel}</td>
                    <td>{team.branchName}</td>
                    <td>
                      <StatusTag status={person.status} />
                    </td>
                    <td>
                      {person.status === "you" ? (
                        <span className={css.muted}>
                          No PIN needed on the web
                        </span>
                      ) : person.counterReady ? (
                        <span className={css.ok}>PIN set at a counter</span>
                      ) : person.status === "accepted" ? (
                        <span className={css.muted}>
                          Not signed in at a counter yet
                        </span>
                      ) : (
                        <span className={css.muted}>
                          Waiting for the invite
                        </span>
                      )}
                    </td>
                    <td className={css.actionCell}>
                      {person.invitationId ? (
                        <button
                          type="button"
                          className={css.linkButton}
                          disabled={busy === person.key}
                          onClick={() => void resend(person)}
                        >
                          Resend
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
                {drafts.map((draft) => (
                  <tr key={`draft-${draft.id}`}>
                    <td>
                      <PersonCell
                        name={draft.name}
                        email={draft.email}
                        phone={draft.phone}
                      />
                      {draft.error ? (
                        <p className={css.rowError}>{draft.error}</p>
                      ) : null}
                    </td>
                    <td>{roleName(draft.roleKey)}</td>
                    <td>{team.branchName}</td>
                    <td>
                      <span className={css.tag}>Not sent</span>
                    </td>
                    <td>
                      <span className={css.muted}>
                        Signs in at a counter after accepting
                      </span>
                    </td>
                    <td className={css.actionCell}>
                      <button
                        type="button"
                        className={css.linkButton}
                        onClick={() =>
                          setDrafts((list) =>
                            list.filter((d) => d.id !== draft.id),
                          )
                        }
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={css.sendBar}>
            <span className={css.muted}>
              {drafts.length
                ? `${drafts.length} not sent yet · each person gets a link to set their password`
                : "Everyone on the list has been invited."}
            </span>
            <button
              type="button"
              className={css.primaryButton}
              disabled={drafts.length === 0 || sending}
              onClick={() => void sendInvites()}
            >
              {sending
                ? "Sending…"
                : drafts.length === 0
                  ? "Send invites"
                  : drafts.length === 1
                    ? "Send 1 invite"
                    : `Send ${drafts.length} invites`}
            </button>
          </div>
        </section>

        <aside className={css.side}>
          <section className={css.card} aria-label="Roles">
            <div className={css.sideBody}>
              <p className={css.eyebrow}>What each role can do</p>
              <ul className={css.roleList}>
                <li>
                  <b>Manager</b>: approvals, orders, transfers, counters
                </li>
                <li>
                  <b>Pharmacist</b>: prescriptions, controlled medicines,
                  dispensing checks
                </li>
                <li>
                  <b>Cashier</b>: sells and closes shifts at the counter only
                </li>
              </ul>
              <Link href="/users/roles" className={css.textLink}>
                Change what roles can do
              </Link>
            </div>
          </section>
          <section className={css.card} aria-label="Counter readiness">
            <div className={css.sideBody}>
              <b>
                Ready at the counter: {team.counterReady} of {team.counterTotal}
              </b>
              <span className={css.bar}>
                <i style={{ width: `${readyPercent}%` }} />
              </span>
              <p className={css.muted}>
                Each seller signs in once on an enrolled counter while it is
                online and chooses a PIN. Then they can sell offline too.
              </p>
            </div>
          </section>
          <Link href="/get-started" className={css.secondaryButton}>
            Back to Get started
          </Link>
        </aside>
      </div>
    </div>
  );
}

function PersonCell({
  name,
  email,
  phone,
}: {
  name: string;
  email: string;
  phone: string | null;
}) {
  return (
    <span className={css.person}>
      <b>{name}</b>
      <small>{email}</small>
      {phone ? <small>{phone}</small> : null}
    </span>
  );
}

function StatusTag({ status }: { status: TeamPerson["status"] }) {
  const label = {
    you: "You",
    accepted: "Accepted",
    invited: "Invited",
    expired: "Expired",
  }[status];
  const tone =
    status === "accepted"
      ? css.tagInfo
      : status === "invited"
        ? css.tagWarn
        : status === "expired"
          ? css.tagDanger
          : css.tag;
  return <span className={tone}>{label}</span>;
}
