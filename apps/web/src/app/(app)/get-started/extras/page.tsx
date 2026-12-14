"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  validateCounterPolicy,
  type CounterPolicyView,
  type LoyaltySettings,
} from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconCheck } from "@/components/icons";
import { PageHeader } from "@/components/ui";
import { apiJson } from "@/lib/auth-client";
import {
  fetchNotificationPreferences,
  saveNotificationPreferences,
  type NotificationPreferences,
} from "@/lib/notifications-client";
import { useAuth } from "@/lib/use-auth";
import { useRoleAccess } from "@/lib/use-role-access";
import { loyaltyApi } from "../../customers/loyalty/loyalty-api";
import {
  draftFrom,
  toLoyaltyInput,
} from "../../settings/loyalty/loyalty-model";
import { fetchCounterPolicy } from "../../settings/lib/counter-policy";
import css from "./extras.module.css";
import { emailRows, loyaltyRows } from "./extras-model";

type ExtraKey = "loyalty" | "credit" | "email";

/** "Not now" only hides a card's buttons on this device; it changes no setting. */
const SKIP_KEY = "pharmaceylon.get-started.extras-skipped";

function readSkipped(branchId: string): ExtraKey[] {
  try {
    const all = JSON.parse(localStorage.getItem(SKIP_KEY) ?? "{}") as Record<
      string,
      ExtraKey[]
    >;
    return Array.isArray(all[branchId]) ? all[branchId] : [];
  } catch {
    return [];
  }
}

function writeSkipped(branchId: string, keys: ExtraKey[]) {
  try {
    const all = JSON.parse(localStorage.getItem(SKIP_KEY) ?? "{}") as Record<
      string,
      ExtraKey[]
    >;
    all[branchId] = keys;
    localStorage.setItem(SKIP_KEY, JSON.stringify(all));
  } catch {
    // Private mode or storage full: the card simply shows again next time.
  }
}

/** OB1 B3, the approved "Optional extras" board: turn on loyalty, customer credit and email with
 * the values each one already starts with, change them first, or skip them for now. */
export default function ExtrasPage() {
  const { branchId } = useAuth();
  return <ExtrasContent key={branchId ?? "none"} branchId={branchId ?? null} />;
}

function ExtrasContent({ branchId }: { branchId: string | null }) {
  const { userRoles } = useRoleAccess();
  const [loyalty, setLoyalty] = useState<LoyaltySettings | null>(null);
  const [policy, setPolicy] = useState<CounterPolicyView | null>(null);
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [failed, setFailed] = useState<ExtraKey[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<ExtraKey | null>(null);
  const [skipped, setSkipped] = useState<ExtraKey[]>([]);

  const load = useCallback(() => {
    const fail = (key: ExtraKey) => () => setFailed((list) => [...list, key]);
    void loyaltyApi.settings().then(setLoyalty).catch(fail("loyalty"));
    if (branchId)
      void fetchCounterPolicy(branchId).then(setPolicy).catch(fail("credit"));
    void fetchNotificationPreferences().then(setPrefs).catch(fail("email"));
  }, [branchId]);

  useEffect(() => {
    load();
    if (branchId) setSkipped(readSkipped(branchId));
  }, [branchId, load]);

  function skip(key: ExtraKey, on: boolean) {
    const next = on
      ? [...new Set([...skipped, key])]
      : skipped.filter((k) => k !== key);
    setSkipped(next);
    if (branchId) writeSkipped(branchId, next);
  }

  async function run(key: ExtraKey, action: () => Promise<void>) {
    setSaving(key);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Couldn't turn this on.",
      );
    } finally {
      setSaving(null);
    }
  }

  const turnOnLoyalty = () =>
    run("loyalty", async () => {
      if (!loyalty) return;
      const result = toLoyaltyInput({ ...draftFrom(loyalty), enabled: true });
      if ("problem" in result) throw new Error(result.problem);
      setLoyalty(await loyaltyApi.saveSettings(result.input));
    });

  const turnOnCredit = () =>
    run("credit", async () => {
      if (!policy || !branchId) return;
      const parsed = validateCounterPolicy({
        ...policy.policy,
        onlinePaymentMethods: [...policy.policy.onlinePaymentMethods, "credit"],
      });
      if (!parsed.ok) throw new Error(parsed.message);
      setPolicy(
        await apiJson<CounterPolicyView>(
          `/tenant/branches/${branchId}/counter-policy`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              expectedVersion: policy.version,
              policy: parsed.value,
            }),
          },
        ),
      );
    });

  const turnOnEmail = () =>
    run("email", async () => {
      if (!prefs) return;
      const { emailCategoriesDefault: _default, ...input } = prefs;
      void _default;
      setPrefs(
        await saveNotificationPreferences({
          ...input,
          emailDigestEnabled: true,
          emailDigestFrequency: input.emailDigestFrequency ?? "daily",
        }),
      );
    });

  if (!userRoles.includes("owner")) {
    return (
      <Alert variant="error">
        The setup journey is available to workspace owners only.
      </Alert>
    );
  }

  const creditOn =
    policy?.policy.onlinePaymentMethods.includes("credit") ?? false;
  const emailOn = Boolean(
    prefs && (prefs.emailDigestEnabled || prefs.emailCategories.length > 0),
  );

  return (
    <div className={css.page}>
      <PageHeader
        title="Optional extras"
        description="Go live · turn these on now with sensible starting values, or skip them. Each one can be turned on later from Settings."
      />
      {error ? <Alert variant="error">{error}</Alert> : null}
      <div className={css.grid}>
        <ExtraCard
          title="Loyalty points"
          on={loyalty?.enabled ?? false}
          stateLabel={loyalty?.enabled ? "On" : "Off"}
          description="Customers earn points on retail and over-the-counter items and spend them at the counter."
          rows={loyalty ? loyaltyRows(loyalty) : null}
          failed={failed.includes("loyalty")}
          primary="Turn on loyalty"
          href="/settings/loyalty"
          note={
            loyalty && !loyalty.smsProvider
              ? "Customers can earn points straight away. Spending them needs a text-message provider for the redemption code; ask your PharmaCeylon contact to set one up."
              : undefined
          }
          saving={saving === "loyalty"}
          skipped={skipped.includes("loyalty")}
          onPrimary={turnOnLoyalty}
          onSkip={(value) => skip("loyalty", value)}
        />
        <ExtraCard
          title="Customer credit"
          on={creditOn}
          stateLabel={creditOn ? "On" : "Off"}
          description="Named customers can pay later. What they owe shows on Customers and in Daily work."
          rows={
            policy
              ? [
                  "Only customers you allow can pay later",
                  "Set each customer's limit on their page",
                  "Payments against what they owe at the counter or on the web",
                ]
              : null
          }
          failed={failed.includes("credit")}
          primary="Turn on credit"
          href="/settings/payments"
          saving={saving === "credit"}
          skipped={skipped.includes("credit")}
          onPrimary={turnOnCredit}
          onSkip={(value) => skip("credit", value)}
        />
        <ExtraCard
          title="Notifications and email"
          on={emailOn}
          stateLabel={emailOn ? "Email on" : "In-app only"}
          description="Who hears about stock, approvals and counters, and how. These are your own choices; each person sets theirs."
          rows={prefs ? emailRows(prefs) : null}
          failed={failed.includes("email")}
          primary="Turn on email"
          href="/settings/notifications"
          saving={saving === "email"}
          skipped={skipped.includes("email")}
          onPrimary={turnOnEmail}
          onSkip={(value) => skip("email", value)}
        />
      </div>
      <div className={css.footer}>
        <Link href="/get-started" className={css.secondaryButton}>
          Back to Get started
        </Link>
      </div>
    </div>
  );
}

function ExtraCard(props: {
  title: string;
  on: boolean;
  stateLabel: string;
  description: string;
  rows: string[] | null;
  failed: boolean;
  primary: string;
  href: string;
  note?: string;
  saving: boolean;
  skipped: boolean;
  onPrimary: () => void;
  onSkip: (skipped: boolean) => void;
}) {
  const id = `extra-${props.title.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  return (
    <section className={css.card} aria-labelledby={id}>
      <div className={css.cardHead}>
        <h2 id={id}>{props.title}</h2>
        <span className={props.on ? css.tagOn : css.tag}>
          {props.stateLabel}
        </span>
      </div>
      <p className={css.description}>{props.description}</p>
      {props.failed ? (
        <p className={css.note}>
          Couldn&apos;t load this setting. Open Settings to see it.
        </p>
      ) : props.rows ? (
        <>
          <p className={css.eyebrow}>{props.on ? "Set to" : "Starts with"}</p>
          <ul className={css.list}>
            {props.rows.map((row) => (
              <li key={row}>
                <IconCheck aria-hidden="true" />
                <span>{row}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className={css.loading}>Loading…</p>
      )}
      {props.note && !props.on ? (
        <p className={css.note}>{props.note}</p>
      ) : null}
      <div className={css.spacer} />
      <div className={css.actions}>
        {props.on ? (
          <>
            <span className={css.done}>
              <IconCheck aria-hidden="true" /> Turned on
            </span>
            <Link href={props.href} className={css.secondaryButton}>
              Change
            </Link>
          </>
        ) : props.skipped ? (
          <>
            <span className={css.skipped}>Skipped for now</span>
            <button
              type="button"
              className={css.quietButton}
              onClick={() => props.onSkip(false)}
            >
              Undo
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className={css.primaryButton}
              disabled={props.saving || props.failed || !props.rows}
              onClick={props.onPrimary}
            >
              {props.saving ? "Turning on…" : props.primary}
            </button>
            <Link href={props.href} className={css.secondaryButton}>
              Change first
            </Link>
            <button
              type="button"
              className={css.quietButton}
              onClick={() => props.onSkip(true)}
            >
              Not now
            </button>
          </>
        )}
      </div>
    </section>
  );
}
