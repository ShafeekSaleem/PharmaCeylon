"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePermissions } from "@/lib/permissions";
import { slmcLabel } from "@/lib/slmc";
import { fetchRegistrations } from "../../../users/registrations/api";
import {
  counts,
  normaliseSlmcNumber,
  type PharmacistRegistration,
} from "../../../users/registrations/registration-model";
import { SettingsRow } from "../../settings-form";
import sf from "../../settings-form.module.css";

const NOT_SET = "";
const TYPED = "typed";

type Value = { name: string; slmcNumber: string };

/** The registration these details name, if it is one the clinical check would accept. */
export function matchingRegistration(
  rows: readonly PharmacistRegistration[],
  value: Value,
): PharmacistRegistration | undefined {
  const number = normaliseSlmcNumber(value.slmcNumber);
  return number ? rows.find((row) => counts(row) && row.slmcNumber === number) : undefined;
}

/**
 * The pharmacist printed on a branch's invoices, chosen from the people whose SLMC registration is
 * on record, so the name and number can't disagree with the ones prescriptions are checked against.
 * Details typed in before stay until someone picks a registered pharmacist.
 */
export function PharmacistInCharge({
  value,
  disabled,
  onChange,
}: {
  value: Value;
  disabled: boolean;
  onChange: (value: Value) => void;
}) {
  const canList = usePermissions().permissionKeys.includes("users.view");
  const [rows, setRows] = useState<PharmacistRegistration[] | null>(null);
  /** What was saved by hand, kept as a choice after someone tries a registered one. */
  const [typed] = useState(value);

  useEffect(() => {
    if (!canList) return;
    let live = true;
    // Without the list the fields below still work, as they did before.
    fetchRegistrations().then(
      (next) => live && setRows(next),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [canList]);

  const current = (rows ?? []).filter(counts);
  const match = matchingRegistration(current, value);
  const set = Boolean(value.name.trim() || value.slmcNumber.trim());

  if (current.length === 0) {
    return (
      <>
        <SettingsRow label="Pharmacist in charge" htmlFor="br-pharmacist">
          <input
            id="br-pharmacist"
            className={sf.input}
            value={value.name}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, name: e.target.value })}
          />
        </SettingsRow>
        <SettingsRow
          label="SLMC number"
          htmlFor="br-slmc"
          warning={
            rows ? (
              <>
                Nobody&apos;s SLMC registration is on record, so nobody can check prescriptions.{" "}
                <Link href="/users/registrations">Record one</Link>
              </>
            ) : undefined
          }
        >
          <input
            id="br-slmc"
            className={sf.input}
            value={value.slmcNumber}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, slmcNumber: e.target.value })}
          />
        </SettingsRow>
      </>
    );
  }

  const typedIsOther = Boolean(typed.name.trim() || typed.slmcNumber.trim()) && !matchingRegistration(current, typed);
  return (
    <SettingsRow
      label="Pharmacist in charge"
      htmlFor="br-pharmacist"
      hint={
        match ? (
          `${slmcLabel(match.slmcNumber)}, from their registration`
        ) : (
          <>
            From the people with a current <Link href="/users/registrations">SLMC registration</Link>
          </>
        )
      }
      warning={
        set && !match
          ? `${value.name.trim() || "This pharmacist"}${
              value.slmcNumber.trim() ? ` (${slmcLabel(value.slmcNumber.trim())})` : ""
            } has no current registration on record. Pick someone who has, or record theirs.`
          : undefined
      }
    >
      <select
        id="br-pharmacist"
        className={sf.input}
        value={match?.id ?? (set ? TYPED : NOT_SET)}
        disabled={disabled}
        onChange={(e) => {
          const picked = current.find((row) => row.id === e.target.value);
          if (picked) onChange({ name: picked.fullName, slmcNumber: picked.slmcNumber });
          else onChange(e.target.value === TYPED ? typed : { name: "", slmcNumber: "" });
        }}
      >
        <option value={NOT_SET}>Not set</option>
        {current.map((row) => (
          <option key={row.id} value={row.id}>
            {row.fullName} · {slmcLabel(row.slmcNumber)}
          </option>
        ))}
        {typedIsOther ? (
          <option value={TYPED}>{typed.name.trim() || slmcLabel(typed.slmcNumber.trim())} (not registered)</option>
        ) : null}
      </select>
    </SettingsRow>
  );
}
