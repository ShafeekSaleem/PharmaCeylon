"use client";

import { DISPLAY_LOCALE, stockRequestStatusLabel, type StockRequestView } from "@pharmaceylon/shared";
import { useCallback, useEffect, useState } from "react";
import { Alert } from "@/components/alert";
import { apiJson } from "@/lib/auth-client";
import tcss from "../transfers.module.css";

type Direction = "in" | "out";

type Props = {
  branchId: string | null;
  direction: Direction;
  canWrite: boolean;
  /** The request a notification linked to, highlighted. */
  focusId?: string | null;
  /** "Send": opens the new-transfer form filled in from the request. */
  onSend: (request: StockRequestView) => void;
  /** Bumped by the page after a transfer is sent, so the list reloads. */
  reloadKey?: number;
};

function shortDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(DISPLAY_LOCALE, { day: "numeric", month: "short" });
}

/** Which requests the panel lists: open ones, plus (for the asker) recent refusals to act on. */
export function visibleRequests(rows: ReadonlyArray<StockRequestView>, direction: Direction): StockRequestView[] {
  return rows.filter((r) => r.status === "open" || (direction === "in" && r.status === "declined"));
}

/**
 * "Request transfer" (UI1 #205 Phase 4) on the Transfers page. Going out: what other branches
 * asked this branch for, with Send and Decline. Coming in: what this branch asked others for,
 * with Cancel while it is open and the reason when it was declined. Once sent, a request is an
 * ordinary transfer in the list below.
 */
export function StockRequestsPanel({ branchId, direction, canWrite, focusId, onSend, reloadKey = 0 }: Props) {
  const [rows, setRows] = useState<StockRequestView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [decliningId, setDecliningId] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    if (!branchId) return;
    try {
      const data = await apiJson<StockRequestView[]>(`/stock-requests?direction=${direction}&scope=recent`);
      setRows(visibleRequests(data, direction));
      setError(null);
    } catch {
      setRows([]);
    }
  }, [branchId, direction]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  async function act(id: string, path: "cancel" | "decline", body?: unknown) {
    setBusyId(id);
    setError(null);
    try {
      await apiJson(`/stock-requests/${id}/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body ?? {}),
      });
      setDecliningId(null);
      setReason("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work. Try again.");
    } finally {
      setBusyId(null);
    }
  }

  if (!branchId || rows.length === 0) return null;
  const open = rows.filter((r) => r.status === "open").length;
  const title =
    direction === "out"
      ? `Asked for by other branches · ${open}`
      : `You asked other branches · ${rows.length}`;

  return (
    <section aria-label={direction === "out" ? "Asked for by other branches" : "You asked other branches"} className={tcss.requestPanel}>
      <h2 className={tcss.requestTitle}>{title}</h2>
      {error ? <Alert variant="error">{error}</Alert> : null}
      <ul className={tcss.requestList}>
        {rows.map((r) => {
          const need = shortDate(r.neededBy);
          const asked = shortDate(r.requestedAt);
          const who =
            direction === "out"
              ? `${r.toBranch.name} asked for ${r.qty} × ${r.product.name}`
              : `${r.qty} × ${r.product.name} from ${r.fromBranch.name}`;
          const meta = [
            direction === "out" ? `by ${r.requester.fullName}` : null,
            asked ? `asked ${asked}` : null,
            need ? `needed by ${need}` : null,
          ]
            .filter(Boolean)
            .join(" · ");
          const busy = busyId === r.id;
          return (
            <li
              key={r.id}
              className={`${tcss.requestRow}${focusId === r.id ? ` ${tcss.requestRowFocus}` : ""}`}
              aria-current={focusId === r.id ? "true" : undefined}
            >
              <div className={tcss.requestText}>
                <span className={tcss.requestWhat}>{who}</span>
                <span className={tcss.requestMeta}>{meta}</span>
                {r.note ? <span className={tcss.requestMeta}>“{r.note}”</span> : null}
                {r.status === "declined" && r.declineReason ? (
                  <span className={tcss.requestDeclined}>
                    {stockRequestStatusLabel(r, direction)}: {r.declineReason}
                  </span>
                ) : null}
              </div>
              {r.status === "open" && canWrite ? (
                direction === "out" ? (
                  decliningId === r.id ? (
                    <form
                      className={tcss.requestActions}
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (reason.trim()) void act(r.id, "decline", { reason: reason.trim() });
                      }}
                    >
                      <input
                        aria-label={`Why you can't send ${r.product.name}`}
                        className={tcss.requestReason}
                        placeholder="Why not? They'll see this"
                        maxLength={500}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        autoFocus
                      />
                      <button type="submit" className={tcss.requestPrimary} disabled={busy || !reason.trim()}>
                        Decline
                      </button>
                      <button type="button" className={tcss.requestLink} onClick={() => setDecliningId(null)}>
                        Back
                      </button>
                    </form>
                  ) : (
                    <div className={tcss.requestActions}>
                      <button type="button" className={tcss.requestPrimary} onClick={() => onSend(r)} disabled={busy}>
                        Send
                      </button>
                      <button
                        type="button"
                        className={tcss.requestLink}
                        onClick={() => {
                          setDecliningId(r.id);
                          setReason("");
                        }}
                        disabled={busy}
                      >
                        Decline
                      </button>
                    </div>
                  )
                ) : (
                  <div className={tcss.requestActions}>
                    <span className={tcss.requestMeta}>{stockRequestStatusLabel(r, direction)}</span>
                    <button type="button" className={tcss.requestLink} onClick={() => void act(r.id, "cancel")} disabled={busy}>
                      Cancel request
                    </button>
                  </div>
                )
              ) : r.status === "open" ? (
                <span className={tcss.requestMeta}>{stockRequestStatusLabel(r, direction)}</span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
