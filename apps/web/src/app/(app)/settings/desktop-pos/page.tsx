"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatDisplayDate } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import {
  ActionButton,
  DateTimeField,
  FormField,
  Modal,
  ModalButton,
  ModalFooter,
  PageHeader,
  StatusBadge,
} from "@/components/ui";
import { IconMonitor } from "@/components/icons";
import { fetchTenantBranches } from "@/lib/auth-client";
import { notifyPosRolloutChanged } from "@/lib/branch-rollout";
import { useAuth } from "@/lib/use-auth";
import { useRoleAccess } from "@/lib/use-role-access";
import { formatFallbackEnd } from "@/components/app-shell/pos-fallback-banner";
import css from "../settings.module.css";
import {
  defaultFallbackEnd,
  fallbackEndProblem,
  rolloutApi,
  toLocalInput,
  type GoLiveCheck,
  type PosRolloutAdminView,
} from "./rollout-api";

const CHECK_BADGE: Record<GoLiveCheck["status"], { text: string; variant: "success" | "danger" | "warning" }> = {
  passed: { text: "Done", variant: "success" },
  missing: { text: "Not yet", variant: "danger" },
  pending: { text: "Can't check yet", variant: "warning" },
};

type Confirm = "live" | "not_live" | "end_fallback" | null;

const errorText = (err: unknown, fallback: string) =>
  err instanceof Error && err.message ? err.message : fallback;

/**
 * W2 #64 Phase B: the owner's switch for the selected branch. Go live (counter work moves to
 * PharmaCeylon POS only), and the web fallback (D-W1) for a live branch whose counters can't
 * do it: the owner sets when it ends, and it ends on its own then. The web till itself was
 * removed under P7 #53, so sales are rung up only in PharmaCeylon POS whatever the state.
 * The server enforces owner-only and audits every change; managers see the state read-only.
 */
export default function DesktopPosSettingsPage() {
  const { branchId } = useAuth();
  const { userRoles } = useRoleAccess();
  const isOwner = userRoles.includes("owner");
  const [branchName, setBranchName] = useState<string | null>(null);
  const [view, setView] = useState<PosRolloutAdminView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [endsAt, setEndsAt] = useState("");
  const [reason, setReason] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!branchId) return;
    setError(null);
    try {
      setView(await rolloutApi.get(branchId));
    } catch (err) {
      setError(errorText(err, "Couldn't load this branch's desktop POS state."));
    }
  }, [branchId]);

  useEffect(() => {
    setView(null);
    void load();
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    fetchTenantBranches().then(
      (branches) => {
        if (!cancelled) setBranchName(branches.find((b) => b.id === branchId)?.name ?? null);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [branchId]);

  async function run(action: () => Promise<PosRolloutAdminView>, failure: string) {
    setBusy(true);
    setError(null);
    try {
      setView(await action());
      notifyPosRolloutChanged();
      return true;
    } catch (err) {
      setError(errorText(err, failure));
      // Someone else may have changed it meanwhile; show what it is now.
      void load();
      return false;
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  }

  function openFallback() {
    setEndsAt(
      view?.state === "fallback" && view.fallback
        ? toLocalInput(new Date(view.fallback.endsAt))
        : defaultFallbackEnd(),
    );
    setReason("");
    setFormError(null);
    setFallbackOpen(true);
  }

  async function submitFallback() {
    if (!branchId || !view) return;
    const problem = fallbackEndProblem(endsAt, view.maxFallbackHours);
    if (problem) {
      setFormError(problem);
      return;
    }
    const ok = await run(
      () =>
        rolloutApi.startFallback(branchId, new Date(endsAt).toISOString(), reason.trim() || undefined),
      "Couldn't start the web POS fallback.",
    );
    if (ok) setFallbackOpen(false);
  }

  const where = branchName ? `at ${branchName}` : "at this branch";

  return (
    <div>
      <PageHeader
        title="Desktop POS"
        description="Move this branch's counter work to PharmaCeylon POS, and let the web do it for a while if the counters can't."
      />
      {error ? <Alert variant="error">{error}</Alert> : null}
      {!view ? (
        !error ? <p className={css.rowHint}>Loading…</p> : null
      ) : (
        <>
          <section className={css.card} aria-labelledby="desktop-pos-state">
            <h2 id="desktop-pos-state" className={css.cardTitle}>
              <IconMonitor size={16} /> Checkout {where}
            </h2>
            {view.state === "not_live" ? (
              <p className={css.cardDesc}>
                <StatusBadge status="not_live" label="Not live" variant="muted" /> Sales are rung up
                in PharmaCeylon POS. Until this branch goes live, the web can still post its stock
                adjustments, counts and prescriptions; after that, only its counters can.
              </p>
            ) : view.state === "live" ? (
              <p className={css.cardDesc}>
                <StatusBadge status="live" label="Live" variant="success" /> This branch sells from PharmaCeylon
                POS
                {view.liveSince ? ` since ${formatDisplayDate(view.liveSince)}` : ""}.
                Its counter work is done at the counters.
              </p>
            ) : (
              <p className={css.cardDesc} role="status">
                <StatusBadge status="fallback" label="Fallback" variant="warning" /> The web can do
                counter work {where} until{" "}
                <time dateTime={view.fallback?.endsAt}>
                  {view.fallback ? formatFallbackEnd(view.fallback.endsAt) : ""}
                </time>
                . Sales stay at the counters, and the fallback ends on its own then.
              </p>
            )}

            {!isOwner ? (
              <p className={css.rowHint}>Only an owner can change this.</p>
            ) : view.state === "not_live" ? (
              <>
                <div className={css.saveRow}>
                  <ActionButton disabled={busy || !view.canGoLive} onClick={() => setConfirm("live")}>
                    Go live
                  </ActionButton>
                </div>
                <p className={css.rowHint}>
                  Before going live, the <Link href="/get-started/go-live">go-live check</Link> also looks
                  at setup steps, opening stock and your registered pharmacist.
                </p>
              </>
            ) : view.state === "live" ? (
              <div className={css.saveRow}>
                <ActionButton variant="secondary" disabled={busy} onClick={() => setConfirm("not_live")}>
                  Move back to not live
                </ActionButton>
                <ActionButton disabled={busy} onClick={openFallback}>
                  Start web fallback
                </ActionButton>
              </div>
            ) : (
              <div className={css.saveRow}>
                <ActionButton variant="secondary" disabled={busy} onClick={openFallback}>
                  Change end time
                </ActionButton>
                <ActionButton disabled={busy} onClick={() => setConfirm("end_fallback")}>
                  End fallback now
                </ActionButton>
              </div>
            )}
          </section>

          {view.state === "not_live" ? (
            <section className={css.card} aria-labelledby="desktop-pos-checklist">
              <h2 id="desktop-pos-checklist" className={css.cardTitle}>
                Go-live checklist
              </h2>
              <p className={css.cardDesc}>
                Every item has to be done before the branch can go live, so it always has somewhere
                to sell. Counters are set up under Settings › Counters.
              </p>
              <ul aria-label="Go-live checklist" style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {view.checklist.map((check) => (
                  <li key={check.key} className={css.rowItem}>
                    <span className={css.rowLabel} style={{ flex: 1 }}>
                      {check.label}
                    </span>
                    <StatusBadge
                      status={check.status}
                      label={CHECK_BADGE[check.status].text}
                      variant={CHECK_BADGE[check.status].variant}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}

      <Modal
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={
          confirm === "live"
            ? "Go live with PharmaCeylon POS?"
            : confirm === "not_live"
              ? "Move this branch back to not live?"
              : "End the web fallback now?"
        }
        size="sm"
        footer={
          <ModalFooter>
            <ModalButton onClick={() => setConfirm(null)}>Cancel</ModalButton>
            <ModalButton
              variant={confirm === "live" ? "primary" : "danger"}
              loading={busy}
              onClick={() => {
                if (!branchId) return;
                if (confirm === "live") void run(() => rolloutApi.goLive(branchId), "Couldn't go live.");
                else if (confirm === "not_live")
                  void run(() => rolloutApi.goNotLive(branchId), "Couldn't move the branch back.");
                else void run(() => rolloutApi.endFallback(branchId), "Couldn't end the fallback.");
              }}
            >
              {confirm === "live"
                ? "Go live"
                : confirm === "not_live"
                  ? "Move back"
                  : "End fallback"}
            </ModalButton>
          </ModalFooter>
        }
      >
        <p className={css.rowHint}>
          {confirm === "live"
            ? `Counter work ${where} moves to PharmaCeylon POS: the browser can no longer post its stock adjustments, counts or prescriptions.`
            : confirm === "not_live"
              ? `The web can post counter work ${where} again for good. Sales still happen only in PharmaCeylon POS. To bridge a few hours or days, start a fallback instead.`
              : `Counter work ${where} goes back to the counters straight away.`}
        </p>
      </Modal>

      <Modal
        open={fallbackOpen}
        onClose={() => setFallbackOpen(false)}
        title={view?.state === "fallback" ? "Change when the fallback ends" : "Start web fallback"}
        description={`Lets the web do counter work ${where}, online only, until the time you set. Sales stay in PharmaCeylon POS.`}
        footer={
          <ModalFooter>
            <ModalButton onClick={() => setFallbackOpen(false)}>Cancel</ModalButton>
            <ModalButton variant="primary" loading={busy} onClick={() => void submitFallback()}>
              {view?.state === "fallback" ? "Save end time" : "Start fallback"}
            </ModalButton>
          </ModalFooter>
        }
      >
        {formError ? <Alert variant="error">{formError}</Alert> : null}
        <div className={css.formGrid}>
          <label className={css.subLabel} htmlFor="fallback-ends-at">
            Ends at
          </label>
          <DateTimeField
            id="fallback-ends-at"
            label="Ends at"
            value={endsAt}
            onChange={(value) => {
              setEndsAt(value);
              setFormError(null);
            }}
            min={toLocalInput(new Date()).slice(0, 10)}
          />
        </div>
        {view?.state !== "fallback" ? (
          <FormField
            as="textarea"
            label="Why the counters can't do it (optional)"
            value={reason}
            maxLength={500}
            rows={2}
            onChange={(e) => setReason(e.target.value)}
          />
        ) : null}
        <ul className={css.rowHint}>
          <li>A banner shows on every page for this branch.</li>
          <li>
            A prescription recorded on the web needs the recorder&apos;s current SLMC registration at
            this branch.
          </li>
          <li>It ends on its own at the time you set, and starting and ending it are both audited.</li>
        </ul>
      </Modal>
    </div>
  );
}
