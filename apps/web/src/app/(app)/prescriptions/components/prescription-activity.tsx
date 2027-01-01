"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { saleHref } from "@/lib/sale-href";
import salesCss from "../../sales/sales.module.css";
import { formatDateTime } from "../../sales/utils";
import { refundNote } from "../prescription-people";
import { addPrescriptionNote, fetchPrescriptionActivity } from "../prescriptions-api";
import type { PrescriptionActivityEntry } from "../types";

const NOTE_MAX = 1000;

/** What an entry is called. A voided sale dispensed nothing in the end, so it says so. */
export function activityTitle(entry: PrescriptionActivityEntry): string {
  if (entry.kind === "prescription.note") return "Note";
  if (entry.kind === "prescription.recorded") return "Recorded";
  return entry.details.saleStatus === "voided" ? "Sold, then voided" : "Dispensed";
}

function detail(entry: PrescriptionActivityEntry, canOpenSale: boolean) {
  const { saleId, invoiceNo, saleStatus, dispensedBy, checkedBy } = entry.details;
  if (entry.kind === "prescription.recorded")
    return checkedBy ? `Checked by ${checkedBy.fullName} · SLMC ${checkedBy.slmcNumber}` : "Not checked by a pharmacist";
  if (!saleId) return null;
  return (
    <>
      {canOpenSale ? <Link href={saleHref(saleId)}>{invoiceNo}</Link> : invoiceNo}
      {refundNote(saleStatus ?? "")} · {dispensedBy ? `dispensed by ${dispensedBy}` : "dispenser not recorded"}
    </>
  );
}

/** What happened to a prescription, newest first, with notes the team adds; as a sale's Activity. */
export function PrescriptionActivity({
  prescriptionId,
  canOpenSale,
}: {
  prescriptionId: string;
  /** Without `sales.view` a receipt is named, not linked. */
  canOpenSale: boolean;
}) {
  const [entries, setEntries] = useState<PrescriptionActivityEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);
  const mounted = useRef(true);
  /** Only the newest read may fill the list: an older one may have missed a note saved since. */
  const latest = useRef(0);
  const loaded = useRef(false);

  const load = useCallback(async () => {
    const request = ++latest.current;
    const current = () => mounted.current && request === latest.current;
    setError(null);
    try {
      const next = await fetchPrescriptionActivity(prescriptionId);
      if (!current()) return;
      loaded.current = true;
      setEntries(next);
    } catch (err) {
      if (current()) setError(err instanceof Error ? err.message : "Couldn't load the activity");
    }
  }, [prescriptionId]);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
    };
  }, [load]);

  async function save() {
    const body = note.trim();
    if (!body || saving) return;
    setSaving(true);
    setNoteError(null);
    try {
      const entry = await addPrescriptionNote(prescriptionId, body);
      if (!mounted.current) return;
      // With no list to add it to yet, read the list again rather than lose the note from it.
      if (loaded.current)
        setEntries((current) => [entry, ...(current ?? []).filter((known) => known.id !== entry.id)]);
      else void load();
      setNote("");
    } catch (err) {
      if (mounted.current) setNoteError(err instanceof Error ? err.message : "Couldn't save the note");
    } finally {
      if (mounted.current) setSaving(false);
    }
  }

  const noteId = `rx-note-${prescriptionId}`;
  return (
    <>
      <form
        className={salesCss.noteForm}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label className={salesCss.srOnly} htmlFor={noteId}>
          Note for the team
        </label>
        <textarea
          id={noteId}
          className={salesCss.noteInput}
          placeholder="Add a note for the team…"
          rows={2}
          maxLength={NOTE_MAX}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        <div className={salesCss.noteActions}>
          <span className={salesCss.panelNote}>Notes can&apos;t be edited later.</span>
          <button type="submit" className={salesCss.primaryButton} disabled={!note.trim() || saving}>
            {saving ? "Saving…" : "Add note"}
          </button>
        </div>
        {noteError ? (
          <p className={salesCss.panelError} role="alert">
            {noteError}
          </p>
        ) : null}
      </form>

      {error ? (
        <p className={salesCss.panelError} role="alert">
          {error}{" "}
          <button type="button" className={salesCss.linkButton} onClick={() => void load()}>
            Try again
          </button>
        </p>
      ) : entries === null ? (
        <p className={salesCss.cellSub}>Loading activity…</p>
      ) : (
        <ol className={salesCss.activityList} aria-label="Prescription activity">
          {entries.map((entry) => (
            <li
              key={entry.id}
              className={`${salesCss.activityItem}${entry.kind === "prescription.note" ? ` ${salesCss.activityNote}` : ""}`}
            >
              <span
                className={`${salesCss.activityDot} ${entry.kind === "prescription.note" ? salesCss.activityDot_note : salesCss.lookDot_muted}`}
                aria-hidden
              />
              <div className={salesCss.lookText}>
                <span className={salesCss.itemName}>{activityTitle(entry)}</span>
                {entry.body ? <span className={salesCss.activityBody}>{entry.body}</span> : null}
                {entry.kind === "prescription.note" ? null : (
                  <span className={salesCss.panelNote}>{detail(entry, canOpenSale)}</span>
                )}
                <span className={salesCss.panelNote}>
                  {formatDateTime(entry.at)}
                  {entry.actor ? ` · ${entry.actor.fullName}` : ""}
                </span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
