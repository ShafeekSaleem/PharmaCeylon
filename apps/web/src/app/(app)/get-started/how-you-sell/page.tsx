"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  SALES_REVIEW_SECTIONS,
  type SalesReviewSection,
  type SalesReviewSectionKey,
  type SalesReviewView,
} from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconCheck } from "@/components/icons";
import { PageHeader } from "@/components/ui";
import { useAuth } from "@/lib/use-auth";
import { useRoleAccess } from "@/lib/use-role-access";
import {
  confirmSalesReview,
  fetchSalesReview,
  notifySetupJourneyChanged,
} from "@/lib/setup-readiness-client";
import css from "./how-you-sell.module.css";

/** OB1 B2, the approved "Review how you sell" board: today's selling settings for the branch,
 * confirmed one section at a time. Nothing here is guessed; "Change" opens the settings page. */
export default function HowYouSellPage() {
  const { branchId } = useAuth();
  return <HowYouSellContent key={branchId ?? "none"} />;
}

function HowYouSellContent() {
  const { userRoles } = useRoleAccess();
  const [data, setData] = useState<SalesReviewView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    void fetchSalesReview()
      .then(setData)
      .catch((cause) =>
        setError(
          cause instanceof Error ? cause.message : "Unable to load settings",
        ),
      );
  }, []);

  async function confirm(sections: SalesReviewSectionKey[], label: string) {
    setSaving(label);
    setError(null);
    try {
      const next = await confirmSalesReview(sections);
      setData(next);
      if (next.allConfirmed) notifySetupJourneyChanged();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to confirm this",
      );
    } finally {
      setSaving(null);
    }
  }

  if (!userRoles.includes("owner")) {
    return (
      <Alert variant="error">
        The setup journey is available to workspace owners only.
      </Alert>
    );
  }
  if (!data && !error)
    return <div className={css.loading}>Loading how you sell…</div>;
  if (!data) return <Alert variant="error">{error}</Alert>;

  const remaining = data.sections.filter((section) => !section.confirmedAt);
  const percent = Math.round(
    (data.confirmedCount / SALES_REVIEW_SECTIONS.length) * 100,
  );

  return (
    <div className={css.page}>
      <PageHeader
        title="Review how you sell"
        description={`Your pharmacy · these are today's settings for ${data.branchName}. Confirm each one or change it; nothing here was guessed silently.`}
      />
      <div className={css.progress}>
        <span
          className={css.bar}
          role="progressbar"
          aria-label="Sections confirmed"
          aria-valuemin={0}
          aria-valuemax={SALES_REVIEW_SECTIONS.length}
          aria-valuenow={data.confirmedCount}
        >
          <i style={{ width: `${percent}%` }} />
        </span>
        <span className={css.progressText}>
          {data.confirmedCount} of {SALES_REVIEW_SECTIONS.length} confirmed
        </span>
      </div>
      {error ? <Alert variant="error">{error}</Alert> : null}

      {data.sections.map((section) => (
        <ReviewCard
          key={section.key}
          section={section}
          saving={saving === section.key}
          disabled={saving !== null}
          onConfirm={() => void confirm([section.key], section.key)}
        >
          {section.key === "receipts" ? <MiniReceipt data={data} /> : null}
        </ReviewCard>
      ))}

      <div className={css.footer}>
        {remaining.length ? (
          <>
            <Link href="/get-started" className={css.secondaryButton}>
              Save and come back later
            </Link>
            <button
              type="button"
              className={css.primaryButton}
              disabled={saving !== null}
              onClick={() =>
                void confirm(
                  remaining.map((section) => section.key),
                  "all",
                )
              }
            >
              {saving === "all"
                ? "Saving…"
                : remaining.length === 1
                  ? "Confirm the last one"
                  : `Confirm the remaining ${remaining.length}`}
            </button>
          </>
        ) : (
          <Link href="/get-started" className={css.primaryButton}>
            Back to Get started
          </Link>
        )}
      </div>
    </div>
  );
}

function ReviewCard({
  section,
  saving,
  disabled,
  onConfirm,
  children,
}: {
  section: SalesReviewSection;
  saving: boolean;
  disabled: boolean;
  onConfirm: () => void;
  children?: React.ReactNode;
}) {
  const headingId = `review-${section.key}`;
  return (
    <section className={css.card} aria-labelledby={headingId}>
      <header className={css.cardHead}>
        <div className={css.cardTitle}>
          <h2 id={headingId}>{section.title}</h2>
          <p>{section.description}</p>
        </div>
        {section.confirmedAt ? (
          <span className={css.confirmed}>
            <IconCheck aria-hidden="true" />
            Confirmed by you
          </span>
        ) : (
          <div className={css.actions}>
            <Link href={section.href} className={css.secondaryButton}>
              Change
            </Link>
            <button
              type="button"
              className={css.primaryButton}
              disabled={disabled}
              onClick={onConfirm}
            >
              {saving ? "Saving…" : "Looks right"}
            </button>
          </div>
        )}
      </header>
      <div className={css.cardBody}>
        <dl className={css.rows}>
          {section.rows.map((row) => (
            <div key={row.label}>
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
        {children}
      </div>
    </section>
  );
}

function MiniReceipt({ data }: { data: SalesReviewView }) {
  return (
    <div className={css.receipt} aria-label="Receipt preview">
      <b>{data.receipt.header.toUpperCase()}</b>
      <span>{data.receipt.subline}</span>
      <span className={css.rule} />
      <span className={css.line}>
        <span>Panadol 500mg x2</span>
        <span>120.00</span>
      </span>
      <span className={css.rule} />
      <span className={css.line}>
        <b>Total</b>
        <b>120.00</b>
      </span>
      <span>{data.receipt.footer}</span>
    </div>
  );
}
