"use client";

import Link from "next/link";
import {
  validateBranchHours,
  WEEKDAYS,
  WEEKDAY_LABELS,
} from "@pharmaceylon/shared";
import { OnboardingHoursFields } from "@/components/branch-hours/onboarding-hours-fields";
import { describeDay } from "@/app/(app)/settings/branches/lib/hours-draft";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Alert } from "@/components/alert";
import {
  IconCheck,
  IconCloud,
  IconEdit,
  IconFileText,
  IconFirstAid,
  IconHome,
  IconInfo,
  IconPackage,
  IconUser,
  IconUsers,
} from "@/components/icons";
import { ImageUpload } from "@/components/ui/image-upload";
import { SelectField } from "@/components/ui/select-field";
import {
  COUNTRY_OPTIONS,
  CURRENCY_OPTIONS,
  DEFAULT_CURRENCY,
  DATE_FORMAT_OPTIONS,
  PHONE_CODE_OPTIONS,
  PROVINCE_OPTIONS,
  TIMEZONE_OPTIONS,
  countryDefaults,
  districtsForProvince,
  optionLabel,
} from "@/lib/onboarding-options";
import {
  completeOnboarding,
  fetchOnboardingDraft,
  OnboardingDraft,
  removeOnboardingLogo,
  saveOnboardingDraft,
} from "@/lib/onboarding-draft-client";
import {
  fetchOwnerRegistrationStatus,
  type VerifiedOwnerSession,
} from "@/lib/owner-registration-client";
import styles from "./wizard.module.css";

/**
 * Mirrors ONBOARDING_DEPARTMENT_GROUPS in the API's commercial-category-template. The API
 * validates `sellsDepartments` against the same labels, so the two lists have to stay in step.
 */
const SELLS_DEPARTMENTS = [
  "Medicines",
  "Vitamins & Supplements",
  "Baby & Mother Care",
  "Personal Care",
  "Beauty & Skin Care",
  "Medical Devices & First Aid",
  "Nutrition & Wellness",
  "Food & Beverages",
  "Household & Convenience",
];

const PAYMENT_METHODS = [
  { value: "cash", label: "Cash", hint: "Always on" },
  { value: "card", label: "Card", hint: "Through your card machine" },
  {
    value: "mobile_wallet",
    label: "Mobile wallet",
    hint: "Paid from the customer's phone",
  },
  {
    value: "credit",
    label: "Customer credit",
    hint: "Named customers only, with a limit",
  },
];

type Step = "pharmacy" | "branch" | "preferences" | "review";
type SaveState = "saved" | "saving" | "unsaved" | "error";
type Update = <K extends keyof OnboardingDraft>(
  key: K,
  value: OnboardingDraft[K],
) => void;
type Patch = (values: Partial<OnboardingDraft>) => void;

/** The four steps as on the approved OB1 wizard boards. */
const steps: Array<{
  key: Step;
  label: string;
  description: string;
  path: string;
}> = [
  {
    key: "pharmacy",
    label: "Your pharmacy",
    description: "Name, legal details, contact",
    path: "/onboarding/pharmacy",
  },
  {
    key: "branch",
    label: "First branch",
    description: "Address, licence, pharmacist, hours",
    path: "/onboarding/branch",
  },
  {
    key: "preferences",
    label: "How you’ll sell",
    description: "Counters, ways to pay, receipts",
    path: "/onboarding/preferences",
  },
  {
    key: "review",
    label: "Review",
    description: "Check and create",
    path: "/onboarding/review",
  },
];

export function OnboardingWizard({ step }: { step: Step }) {
  const router = useRouter();
  const index = steps.findIndex((item) => item.key === step);
  const [draft, setDraft] = useState<OnboardingDraft>({ currentStep: 1 });
  const [owner, setOwner] = useState<VerifiedOwnerSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const persisted = useRef("");
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    void Promise.all([fetchOnboardingDraft(), fetchOwnerRegistrationStatus()])
      .then(([draftResult, ownerResult]) => {
        setDraft(draftResult.draft);
        setOwner(ownerResult);
        persisted.current = JSON.stringify(draftResult.draft);
      })
      .catch((cause) =>
        setError(
          cause instanceof Error ? cause.message : "Unable to load your setup",
        ),
      )
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (loading) return;
    const payload = {
      ...draft,
      currentStep: Math.max(draft.currentStep, index + 1),
    };
    if (JSON.stringify(payload) === persisted.current) return;
    setSaveState("unsaved");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      setSaveState("saving");
      void saveOnboardingDraft(payload)
        .then((result) => {
          persisted.current = JSON.stringify(result.draft);
          setSaveState("saved");
        })
        .catch(() => setSaveState("error"));
    }, 900);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [draft, index, loading]);

  function update<K extends keyof OnboardingDraft>(
    key: K,
    value: OnboardingDraft[K],
  ) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function patch(values: Partial<OnboardingDraft>) {
    setDraft((current) => ({ ...current, ...values }));
  }

  async function saveAndNavigate(
    path?: string,
    nextStep = Math.max(draft.currentStep, index + 1),
  ) {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setSaveState("saving");
    const result = await saveOnboardingDraft({
      ...draft,
      currentStep: nextStep,
    });
    setDraft(result.draft);
    persisted.current = JSON.stringify(result.draft);
    setSaveState("saved");
    if (path) router.push(path);
  }

  async function continueSetup() {
    setError(null);
    if (step === "pharmacy" && !draft.businessName?.trim()) {
      setError("Enter your pharmacy business name.");
      return;
    }
    if (
      step === "branch" &&
      (!draft.branchName?.trim() || !draft.addressLine1?.trim())
    ) {
      setError("Enter the branch name and operating address.");
      return;
    }
    if (step === "preferences" && !draft.paymentMethods?.length) {
      setError("Select at least one payment method.");
      return;
    }
    if (step === "preferences") {
      const names = counterNamesFor(draft).map((name) => name.trim());
      if (names.some((name) => !name)) {
        setError("Give every counter a name, or remove the empty one.");
        return;
      }
      if (
        new Set(names.map((name) => name.toLowerCase())).size !== names.length
      ) {
        setError("Give each counter its own name.");
        return;
      }
    }
    if (step === "branch" && draft.branchHours) {
      const hours = validateBranchHours(draft.branchHours);
      if (!hours.ok) {
        setError(hours.errors.join(" "));
        return;
      }
    }
    try {
      if (step === "review") {
        await saveAndNavigate(undefined, 4);
        setCreating(true);
        const result = await completeOnboarding();
        router.replace(result.nextPath);
        return;
      }
      await saveAndNavigate(steps[index + 1].path, index + 2);
    } catch (cause) {
      setCreating(false);
      setSaveState("error");
      setError(
        cause instanceof Error ? cause.message : "Unable to save your setup",
      );
    }
  }

  async function goTo(path: string) {
    setError(null);
    try {
      await saveAndNavigate(path);
    } catch (cause) {
      setSaveState("error");
      setError(
        cause instanceof Error ? cause.message : "Unable to save your setup",
      );
    }
  }

  if (loading)
    return (
      <main className={styles.loading}>
        <span className={styles.loadingMark}>
          <IconFirstAid size={24} />
        </span>
        <b>Loading your workspace setup…</b>
      </main>
    );

  const initials =
    `${owner?.firstName?.[0] ?? ""}${owner?.lastName?.[0] ?? ""}` || "OW";
  const reachedStep = Math.max(draft.currentStep, index + 1);

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link href="/login" className={styles.brand}>
          <span className={styles.brandMark}>
            <IconFirstAid size={16} />
          </span>
          PharmaCeylon
        </Link>
        <span className={styles.headerContext}>
          Setting up {draft.businessName?.trim() || "your pharmacy"}
        </span>
        <span className={styles.spacer} />
        <SaveIndicator state={saveState} />
        <span
          className={styles.avatar}
          title={owner ? `${owner.firstName} ${owner.lastName}` : undefined}
          aria-label={
            owner ? `Account: ${owner.firstName} ${owner.lastName}` : "Account"
          }
        >
          {initials}
        </span>
      </header>

      <div className={styles.workspace}>
        <nav aria-label="Setup steps" className={styles.rail}>
          <p className={styles.railLabel}>
            Step {index + 1} of {steps.length} · about 6 minutes
          </p>
          <ol>
            {steps.map((item, itemIndex) => {
              const active = item.key === step;
              const complete = itemIndex + 1 < reachedStep && !active;
              const accessible = itemIndex + 1 <= reachedStep;
              return (
                <li
                  key={item.key}
                  aria-current={active ? "step" : undefined}
                  className={active ? styles.railActive : undefined}
                >
                  <button
                    type="button"
                    disabled={!accessible || active}
                    onClick={() => void goTo(item.path)}
                  >
                    <StepDot
                      state={complete ? "done" : active ? "now" : "todo"}
                      n={itemIndex + 1}
                    />
                    <span>
                      <b>{item.label}</b>
                      <small>{item.description}</small>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <p className={styles.railNote}>
            After this you land on Get started, where the rest of the setup is
            tracked: stock, counters, team and go-live.
          </p>
        </nav>

        <main className={styles.main}>
          {step === "pharmacy" ? (
            <PharmacyForm draft={draft} update={update} patch={patch} />
          ) : null}
          {step === "branch" ? (
            <BranchForm draft={draft} update={update} patch={patch} />
          ) : null}
          {step === "preferences" ? (
            <PreferencesForm draft={draft} update={update} patch={patch} />
          ) : null}
          {step === "review" ? (
            <Review draft={draft} owner={owner} goTo={goTo} />
          ) : null}
          {error ? <Alert variant="error">{error}</Alert> : null}
          <div className={styles.footer}>
            {index > 0 ? (
              <button
                type="button"
                className={styles.secondary}
                onClick={() => void goTo(steps[index - 1].path)}
              >
                Back
              </button>
            ) : (
              <button
                type="button"
                className={styles.secondary}
                onClick={() => void goTo("/login")}
              >
                Save and exit
              </button>
            )}
            <span className={styles.spacer} />
            <button
              className={styles.primary}
              type="button"
              onClick={() => void continueSetup()}
              disabled={saveState === "saving" || creating}
            >
              {step === "review"
                ? creating
                  ? "Creating your workspace…"
                  : "Create pharmacy workspace"
                : "Save and continue"}
            </button>
          </div>
        </main>

        <aside className={styles.aside}>
          <ContextPanel step={step} draft={draft} />
        </aside>
      </div>
    </div>
  );
}

function StepDot({ state, n }: { state: "done" | "now" | "todo"; n: number }) {
  if (state === "done")
    return (
      <span className={`${styles.dot} ${styles.dotDone}`} aria-label="Done">
        <IconCheck size={14} />
      </span>
    );
  return (
    <span
      className={`${styles.dot} ${state === "now" ? styles.dotNow : styles.dotTodo}`}
    >
      {n}
    </span>
  );
}

function Intro({ title, lead }: { title: string; lead: string }) {
  return (
    <div className={styles.intro}>
      <h1>{title}</h1>
      <p>{lead}</p>
    </div>
  );
}

/** A titled card holding one group of fields, as on the boards. */
function Group({
  title,
  sub,
  children,
}: {
  title: string;
  sub?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={styles.group} aria-label={title}>
      <div className={styles.groupHead}>
        <h2>{title}</h2>
        {sub ? <p>{sub}</p> : null}
      </div>
      <div className={styles.groupBody}>{children}</div>
    </section>
  );
}

function PharmacyForm({
  draft,
  update,
  patch,
}: {
  draft: OnboardingDraft;
  update: Update;
  patch: Patch;
}) {
  function changeCountry(value: string) {
    const defaults = countryDefaults(value);
    patch({
      country: value,
      // Timezone and phone code follow the country; currency does not. The app
      // can only render LKR correctly today (see CURRENCY_OPTIONS), so picking
      // India must not silently set INR on the tenant.
      currency: DEFAULT_CURRENCY,
      timezone: defaults.timezone,
      businessPhoneCountryCode: defaults.phoneCode,
      branchCountry: value,
      branchTimezone: defaults.timezone,
      branchPhoneCountryCode: defaults.phoneCode,
    });
  }
  return (
    <>
      <Intro
        title="Your pharmacy"
        lead="The business your branches, stock and team belong to. You can change any of this later in Settings."
      />
      <Group title="Business">
        <div className={styles.logoRow}>
          <ImageUpload
            value={draft.businessLogoUrl}
            endpoint="/onboarding/logo"
            size="compact"
            onChange={(url) => update("businessLogoUrl", url)}
            onRemove={removeOnboardingLogo}
          />
          <div className={styles.logoCopy}>
            <b>Business logo · optional</b>
            <span>Printed on receipts and invoices.</span>
            <small>JPEG, PNG or WebP · up to 2 MB</small>
          </div>
        </div>
        <Field
          label="Business name"
          value={draft.businessName}
          onChange={(value) => update("businessName", value)}
          hint="The name your team and customers know."
          required
        />
        <Field
          label="Legal name"
          value={draft.legalName}
          onChange={(value) => update("legalName", value)}
          hint="Optional. The registered company name, if different."
        />
      </Group>
      <Group title="Where you trade">
        <SelectField
          label="Country"
          value={draft.country ?? "LK"}
          onChange={changeCountry}
          options={COUNTRY_OPTIONS}
          required
          className={styles.half}
        />
        <SelectField
          label="Currency"
          value={draft.currency ?? DEFAULT_CURRENCY}
          onChange={(value) => update("currency", value)}
          options={CURRENCY_OPTIONS}
          hint="LKR is the only currency available today."
          disabled
          required
          className={styles.half}
        />
        <SelectField
          label="Time zone"
          value={draft.timezone ?? "Asia/Colombo"}
          onChange={(value) => update("timezone", value)}
          options={TIMEZONE_OPTIONS}
          hint="Used for sales dates, shifts and reports."
          required
          className={styles.full}
        />
      </Group>
      <Group title="Contact">
        <Field
          label="Business email"
          type="email"
          value={draft.businessEmail}
          onChange={(value) => update("businessEmail", value)}
        />
        <PhoneField
          label="Business phone"
          code={draft.businessPhoneCountryCode ?? "+94"}
          number={draft.businessPhone}
          onCodeChange={(value) => update("businessPhoneCountryCode", value)}
          onNumberChange={(value) => update("businessPhone", value)}
        />
      </Group>
    </>
  );
}

function BranchForm({
  draft,
  update,
  patch,
}: {
  draft: OnboardingDraft;
  update: Update;
  patch: Patch;
}) {
  const branchCountry = draft.branchCountry ?? draft.country ?? "LK";
  const districtOptions = useMemo(
    () => districtsForProvince(draft.province),
    [draft.province],
  );
  function changeProvince(value: string) {
    const stillValid = districtsForProvince(value).some(
      (option) => option.value === draft.district,
    );
    patch({
      province: value,
      district: stillValid ? draft.district : undefined,
    });
  }
  function changeCountry(value: string) {
    const defaults = countryDefaults(value);
    patch({
      branchCountry: value,
      branchTimezone: defaults.timezone,
      branchPhoneCountryCode: defaults.phoneCode,
      province: undefined,
      district: undefined,
    });
  }
  return (
    <>
      <Intro
        title="Your first branch"
        lead="Where it is, who is responsible for it, and when it opens. You can add more branches later; each one gets its own setup checklist."
      />
      <Group title="Where it is">
        <Field
          label="Branch name"
          value={draft.branchName}
          onChange={(value) => update("branchName", value)}
          required
        />
        <Field
          label="Short code"
          value={draft.branchCode}
          onChange={(value) => update("branchCode", value.toUpperCase())}
          placeholder="NUG"
          hint="Printed on receipts and invoice numbers"
          narrow
        />
        <Field
          label="Address"
          value={draft.addressLine1}
          onChange={(value) => update("addressLine1", value)}
          required
          full
        />
        <Field
          label="City"
          value={draft.city}
          onChange={(value) => update("city", value)}
        />
        <Field
          label="Postal code"
          value={draft.postalCode}
          onChange={(value) => update("postalCode", value)}
          narrow
        />
        <SelectField
          label="Country"
          value={branchCountry}
          onChange={changeCountry}
          options={COUNTRY_OPTIONS}
          className={styles.half}
        />
        {branchCountry === "LK" ? (
          <SelectField
            label="Province"
            value={draft.province ?? ""}
            onChange={changeProvince}
            options={[
              { value: "", label: "Select a province" },
              ...PROVINCE_OPTIONS,
            ]}
            className={styles.half}
          />
        ) : (
          <Field
            label="State or region"
            value={draft.province}
            onChange={(value) => update("province", value)}
          />
        )}
        {branchCountry === "LK" ? (
          <SelectField
            label="District"
            value={draft.district ?? ""}
            onChange={(value) => update("district", value)}
            options={[
              {
                value: "",
                label: draft.province
                  ? "Select a district"
                  : "Select a province first",
              },
              ...districtOptions,
            ]}
            disabled={!draft.province}
            className={styles.half}
          />
        ) : null}
        <SelectField
          label="Time zone"
          value={draft.branchTimezone ?? draft.timezone ?? "Asia/Colombo"}
          onChange={(value) => update("branchTimezone", value)}
          options={TIMEZONE_OPTIONS}
          hint="Same as the pharmacy unless you change it."
          className={styles.half}
        />
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={draft.useBusinessPhone ?? true}
            onChange={(event) =>
              update("useBusinessPhone", event.target.checked)
            }
          />
          <span>
            <b>Use the pharmacy&apos;s phone number</b>
            <small>Turn off to give this branch its own number.</small>
          </span>
        </label>
        {draft.useBusinessPhone === false ? (
          <PhoneField
            label="Branch phone"
            code={
              draft.branchPhoneCountryCode ??
              countryDefaults(branchCountry).phoneCode
            }
            number={draft.branchPhone}
            onCodeChange={(value) => update("branchPhoneCountryCode", value)}
            onNumberChange={(value) => update("branchPhone", value)}
          />
        ) : null}
      </Group>
      <Group
        title="Licence and pharmacist"
        sub="Needed before this branch can sell prescription or controlled medicines. Shown on receipts and the inspector pack."
      >
        <Field
          label="NMRA pharmacy licence number"
          value={draft.pharmacyLicenceNo}
          onChange={(value) => update("pharmacyLicenceNo", value)}
          placeholder="PH/WP/2024/0871"
        />
        <Field
          label="Licence expires"
          type="date"
          value={draft.pharmacyLicenceExpiry}
          onChange={(value) =>
            update("pharmacyLicenceExpiry", value || undefined)
          }
          hint="We remind you 60 days before"
          narrow
        />
        <Field
          label="Responsible pharmacist"
          value={draft.responsiblePharmacist}
          onChange={(value) => update("responsiblePharmacist", value)}
        />
        <Field
          label="SLMC registration number"
          value={draft.pharmacistSlmcNo}
          onChange={(value) => update("pharmacistSlmcNo", value)}
          hint="Checked at the counter when they dispense"
          narrow
        />
      </Group>
      <Group
        title="Opening hours"
        sub="Counters warn staff about sales outside these hours. Holidays and one-off changes go in Settings › Branches & hours."
      >
        <div className={`${styles.full} ${styles.hours}`}>
          <OnboardingHoursFields
            value={draft.branchHours}
            onChange={(hours) => update("branchHours", hours)}
          />
        </div>
      </Group>
    </>
  );
}

function PreferencesForm({
  draft,
  update,
  patch,
}: {
  draft: OnboardingDraft;
  update: Update;
  patch: Patch;
}) {
  const payments = withCash(draft.paymentMethods ?? ["cash", "card"]);
  function changePayments(next: string[]) {
    const methods = withCash(next);
    patch({
      paymentMethods: methods,
      defaultPaymentMethod:
        draft.defaultPaymentMethod &&
        methods.includes(draft.defaultPaymentMethod)
          ? draft.defaultPaymentMethod
          : undefined,
    });
  }
  // Medicines is always on — it is the one department every pharmacy has — so it shows
  // ticked and locked rather than as a choice someone could get wrong.
  const sells = draft.sellsDepartments ?? [];
  const mode = draft.migrationMode ?? "fresh";
  return (
    <>
      <Intro
        title="How you’ll sell"
        lead="Everything here is saved exactly as you set it, and you can change it later in Settings."
      />
      <Group title="How you are starting">
        <div
          role="radiogroup"
          aria-label="How you are starting"
          className={styles.choices}
        >
          {(
            [
              [
                "migrating",
                "Moving from another system",
                "Bring products, stock, suppliers and customers in from files",
              ],
              [
                "fresh",
                "Opening a new pharmacy",
                "Pick what you stock from the NMRA register, then add opening stock",
              ],
            ] as const
          ).map(([value, title, sub]) => (
            <label
              key={value}
              className={`${styles.choice}${mode === value ? ` ${styles.choiceOn}` : ""}`}
            >
              <input
                type="radio"
                name="migrationMode"
                checked={mode === value}
                onChange={() => update("migrationMode", value)}
              />
              <span>
                <b>{title}</b>
                <small>{sub}</small>
              </span>
            </label>
          ))}
        </div>
      </Group>
      <Group
        title={`Counters at ${draft.branchName?.trim() || "your first branch"}`}
        sub="Each one becomes a counter slot with this name. You install PharmaCeylon POS and enroll it from Get started."
      >
        <CounterNamesField
          names={counterNamesFor(draft)}
          onChange={(names) =>
            patch({ counterNames: names, plannedCounterCount: names.length })
          }
        />
      </Group>
      <Group
        title="Ways to pay"
        sub="Turned on for every counter at this branch."
      >
        <div className={styles.payments}>
          {PAYMENT_METHODS.map((method) => {
            // Cash is always taken at the counter, so it cannot be switched off.
            const locked = method.value === "cash";
            const on = locked || payments.includes(method.value);
            return (
              <label
                key={method.value}
                className={`${styles.payment}${on ? ` ${styles.paymentOn}` : ""}`}
              >
                <input
                  type="checkbox"
                  role="switch"
                  className={styles.switch}
                  checked={on}
                  disabled={locked}
                  onChange={(event) =>
                    changePayments(
                      event.target.checked
                        ? [...payments, method.value]
                        : payments.filter((item) => item !== method.value),
                    )
                  }
                />
                <span>
                  <b>{method.label}</b>
                  <small>{method.hint}</small>
                </span>
              </label>
            );
          })}
        </div>
        <SelectField
          label="New sales start as"
          value={
            draft.defaultPaymentMethod === "card" && payments.includes("card")
              ? "card"
              : "cash"
          }
          onChange={(value) => update("defaultPaymentMethod", value)}
          options={startingPayments(payments).map((value) => ({
            value,
            label: labelPayment(value),
          }))}
          className={styles.half}
        />
      </Group>
      <Group title="Receipts">
        <Field
          label="Name on receipts"
          value={draft.receiptDisplayName ?? draft.businessName}
          onChange={(value) => update("receiptDisplayName", value)}
        />
        <SelectField
          label="Date format"
          value={draft.dateFormat ?? "DD/MM/YYYY"}
          onChange={(value) => update("dateFormat", value)}
          options={DATE_FORMAT_OPTIONS}
          className={styles.half}
        />
      </Group>
      <Group
        title="What you sell"
        sub="Turns on the matching product departments. Change it later in Settings › Catalog › Categories."
      >
        <div className={styles.departments}>
          {SELLS_DEPARTMENTS.map((label) => {
            const locked = label === "Medicines";
            const checked = locked || sells.includes(label);
            return (
              <label
                key={label}
                className={`${styles.department}${checked ? ` ${styles.departmentOn}` : ""}`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={locked}
                  onChange={(event) =>
                    update(
                      "sellsDepartments",
                      event.target.checked
                        ? [...sells, label]
                        : sells.filter((item) => item !== label),
                    )
                  }
                />
                <span>{label}</span>
              </label>
            );
          })}
        </div>
      </Group>
    </>
  );
}

function Review({
  draft,
  owner,
  goTo,
}: {
  draft: OnboardingDraft;
  owner: VerifiedOwnerSession | null;
  goTo: (path: string) => Promise<void>;
}) {
  return (
    <>
      <Intro
        title="Review"
        lead="Check each part, then create your workspace. Everything stays editable in Settings."
      />
      <ReviewSection
        title="Your pharmacy"
        edit={() => void goTo("/onboarding/pharmacy")}
        rows={[
          ["Business name", draft.businessName],
          ["Legal name", draft.legalName],
          ["Country", optionLabel(COUNTRY_OPTIONS, draft.country)],
          ["Currency", draft.currency],
          ["Time zone", optionLabel(TIMEZONE_OPTIONS, draft.timezone)],
        ]}
      />
      <ReviewSection
        title="First branch"
        edit={() => void goTo("/onboarding/branch")}
        rows={[
          [
            "Branch",
            [draft.branchName, draft.branchCode].filter(Boolean).join(" · "),
          ],
          [
            "Address",
            [draft.addressLine1, draft.city, draft.district, draft.postalCode]
              .filter(Boolean)
              .join(", "),
          ],
          [
            "Licence",
            draft.pharmacyLicenceNo
              ? [
                  draft.pharmacyLicenceNo,
                  draft.pharmacyLicenceExpiry
                    ? `expires ${draft.pharmacyLicenceExpiry}`
                    : undefined,
                ]
                  .filter(Boolean)
                  .join(", ")
              : "Add later in Get started",
          ],
          [
            "Pharmacist",
            draft.responsiblePharmacist
              ? [
                  draft.responsiblePharmacist,
                  draft.pharmacistSlmcNo
                    ? `SLMC ${draft.pharmacistSlmcNo}`
                    : undefined,
                ]
                  .filter(Boolean)
                  .join(", ")
              : "Add later in Get started",
          ],
          [
            "Opening hours",
            draft.branchHours
              ? WEEKDAYS.map(
                  (day) =>
                    `${WEEKDAY_LABELS[day]}: ${describeDay(draft.branchHours!.weekly[day])}`,
                ).join("; ")
              : "Set later",
          ],
        ]}
      />
      <ReviewSection
        title="How you’ll sell"
        edit={() => void goTo("/onboarding/preferences")}
        rows={[
          [
            "Starting",
            draft.migrationMode === "migrating"
              ? "Moving from another system"
              : "Opening a new pharmacy",
          ],
          ["Counters", counterNamesFor(draft).join(", ")],
          [
            "Ways to pay",
            withCash(draft.paymentMethods ?? [])
              .map(labelPayment)
              .join(", "),
          ],
          [
            "New sales start as",
            labelPayment(
              draft.defaultPaymentMethod === "card" &&
                (draft.paymentMethods ?? []).includes("card")
                ? "card"
                : "cash",
            ),
          ],
          ["Name on receipts", draft.receiptDisplayName ?? draft.businessName],
        ]}
      />
      <ReviewSection
        title="Owner account"
        rows={[
          ["Owner", owner ? `${owner.firstName} ${owner.lastName}` : undefined],
          ["Email", owner ? `${owner.email} · verified` : undefined],
        ]}
      />
    </>
  );
}

function SetsUpItem({
  icon,
  title,
  sub,
}: {
  icon: ReactNode;
  title: string;
  sub: string;
}) {
  return (
    <div className={styles.setsUp}>
      <span>{icon}</span>
      <div>
        <b>{title}</b>
        <small>{sub}</small>
      </div>
    </div>
  );
}

function ContextPanel({ step, draft }: { step: Step; draft: OnboardingDraft }) {
  if (step === "pharmacy")
    return (
      <section className={styles.sideCard} aria-label="What this sets up">
        <p className={styles.eyebrow}>What this sets up</p>
        <SetsUpItem
          icon={<IconHome size={18} />}
          title={draft.businessName?.trim() || "Your pharmacy"}
          sub="One workspace for every branch"
        />
        <SetsUpItem
          icon={<IconPackage size={18} />}
          title="One product catalog"
          sub="Shared by every branch, with stock kept per branch"
        />
        <SetsUpItem
          icon={<IconUsers size={18} />}
          title="Team access by role"
          sub="Owner, manager, pharmacist and cashier"
        />
      </section>
    );
  if (step === "branch")
    return (
      <>
        <section className={styles.sideCard} aria-label="What this sets up">
          <p className={styles.eyebrow}>What this sets up</p>
          <SetsUpItem
            icon={<IconHome size={18} />}
            title={`${draft.branchName?.trim() || "Your first"} branch`}
            sub="Its own stock, counters and checklist"
          />
          <SetsUpItem
            icon={<IconFileText size={18} />}
            title="Licence on documents"
            sub="Receipts, invoices and the inspector pack"
          />
          <SetsUpItem
            icon={<IconUser size={18} />}
            title="Pharmacist in charge"
            sub="Checks prescriptions and controlled sales at this branch"
          />
        </section>
        <section className={styles.sideCard} aria-label="Licence later">
          <p className={styles.sideNote}>
            <b>Don&apos;t have the licence to hand?</b>
            Leave it empty and finish setup. Get started keeps it on the list,
            and prescription and controlled sales stay off until it is filled
            in.
          </p>
        </section>
      </>
    );
  if (step === "preferences") {
    const counter = counterNamesFor(draft)[0] ?? "Counter 1";
    const code = (draft.branchCode?.trim() || "MAIN").toUpperCase();
    const paidBy = labelPayment(
      draft.defaultPaymentMethod ?? draft.paymentMethods?.[0] ?? "cash",
    );
    return (
      <section className={styles.sideCard} aria-label="Receipt preview">
        <p className={styles.eyebrow}>Receipt preview · 80 mm</p>
        <div className={styles.receipt}>
          <b>
            {(
              draft.receiptDisplayName ||
              draft.businessName ||
              "Your pharmacy"
            ).toUpperCase()}
          </b>
          <span>
            {[draft.addressLine1, draft.city].filter(Boolean).join(", ") ||
              "Branch address"}
          </span>
          {draft.pharmacyLicenceNo ? (
            <span>Licence {draft.pharmacyLicenceNo}</span>
          ) : null}
          {draft.responsiblePharmacist ? (
            <span>Pharmacist: {draft.responsiblePharmacist}</span>
          ) : null}
          <i />
          <div className={styles.receiptLines}>
            <span>
              Panadol 500mg x2 <em>120.00</em>
            </span>
            <span>
              Vitamin C 1000 <em>850.00</em>
            </span>
          </div>
          <i />
          <div className={styles.receiptLines}>
            <span>
              <b>Total</b> <em>970.00</em>
            </span>
            <span>
              {paidBy} <em>970.00</em>
            </span>
          </div>
          <i />
          <span>
            {counter} · {code}-000001
          </span>
        </div>
      </section>
    );
  }
  return (
    <section className={styles.sideCard} aria-label="What happens next">
      <p className={styles.eyebrow}>What happens next</p>
      <SetsUpItem
        icon={<IconHome size={18} />}
        title="Your workspace is created"
        sub="Pharmacy, first branch, counters and your owner access, together"
      />
      <SetsUpItem
        icon={<IconPackage size={18} />}
        title="Get started"
        sub="Stock, counters, team and go-live, ticked off as you go"
      />
      <p className={styles.sideNote}>
        Selling stays off until the required steps are done.
      </p>
    </section>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  required = false,
  placeholder,
  hint,
  narrow = false,
  full = false,
}: {
  label: string;
  value?: string;
  onChange: (value: string) => void;
  type?: string;
  required?: boolean;
  placeholder?: string;
  hint?: string;
  narrow?: boolean;
  full?: boolean;
}) {
  return (
    <label
      className={`${styles.field}${narrow ? ` ${styles.narrow}` : ""}${full ? ` ${styles.full}` : ""}`}
    >
      <span className={styles.fieldName}>
        {label}
        {required ? <em aria-hidden="true"> *</em> : null}
      </span>
      <input
        type={type}
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value)}
        required={required}
        placeholder={placeholder}
      />
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

function PhoneField({
  label,
  code,
  number,
  onCodeChange,
  onNumberChange,
}: {
  label: string;
  code: string;
  number?: string;
  onCodeChange: (value: string) => void;
  onNumberChange: (value: string) => void;
}) {
  return (
    <div className={styles.field}>
      <span className={styles.fieldName}>{label}</span>
      <span className={styles.phoneControl}>
        <SelectField
          label={`${label} country code`}
          ariaLabel={`${label} country code`}
          hideLabel
          value={code}
          onChange={onCodeChange}
          options={PHONE_CODE_OPTIONS}
          className={styles.phoneCode}
          wideMenu
        />
        <input
          aria-label={label}
          inputMode="tel"
          value={number ?? ""}
          onChange={(event) => onNumberChange(event.target.value)}
          placeholder="Phone number"
        />
      </span>
    </div>
  );
}

function SaveIndicator({ state }: { state: SaveState }) {
  const label =
    state === "saving"
      ? "Saving…"
      : state === "unsaved"
        ? "Changes pending"
        : state === "error"
          ? "Couldn’t save"
          : "Saved";
  return (
    <span
      className={`${styles.saveState} ${styles[state]}`}
      role="status"
      aria-live="polite"
    >
      {state === "saved" ? (
        <IconCheck size={14} />
      ) : state === "error" ? (
        <IconInfo size={14} />
      ) : (
        <IconCloud size={14} />
      )}
      {label}
    </span>
  );
}

function ReviewSection({
  title,
  rows,
  edit,
}: {
  title: string;
  rows: Array<[string, string | undefined]>;
  edit?: () => void;
}) {
  return (
    <section className={styles.group} aria-label={title}>
      <div className={`${styles.groupHead} ${styles.reviewHead}`}>
        <h2>{title}</h2>
        {edit ? (
          <button type="button" className={styles.textButton} onClick={edit}>
            <IconEdit size={14} />
            Edit
          </button>
        ) : null}
      </div>
      <dl className={styles.reviewRows}>
        {rows
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
    </section>
  );
}

function labelPayment(value: string): string {
  return (
    {
      cash: "Cash",
      card: "Card",
      mobile_wallet: "Mobile wallet",
      credit: "Customer credit",
    }[value] ?? value
  );
}

function withCash(methods: string[]): string[] {
  return methods.includes("cash") ? methods : ["cash", ...methods];
}

const MAX_COUNTERS = 20;

/** Counter names to show: the saved names, else one "Counter N" per planned counter. */
function counterNamesFor(draft: OnboardingDraft): string[] {
  if (draft.counterNames?.length) return draft.counterNames;
  const count = Math.min(
    Math.max(draft.plannedCounterCount ?? 1, 1),
    MAX_COUNTERS,
  );
  return Array.from({ length: count }, (_, i) => `Counter ${i + 1}`);
}

function CounterNamesField({
  names,
  onChange,
}: {
  names: string[];
  onChange: (names: string[]) => void;
}) {
  const seen = new Set<string>();
  const duplicates = new Set<number>();
  names.forEach((name, index) => {
    const key = name.trim().toLowerCase();
    if (key && seen.has(key)) duplicates.add(index);
    seen.add(key);
  });
  return (
    <div className={styles.full}>
      <ol className={styles.counterList}>
        {names.map((name, index) => (
          <li key={index}>
            <span className={styles.counterNumber}>{index + 1}</span>
            <input
              aria-label={`Counter ${index + 1} name`}
              value={name}
              maxLength={120}
              aria-invalid={duplicates.has(index) || !name.trim()}
              onChange={(event) =>
                onChange(
                  names.map((item, i) =>
                    i === index ? event.target.value : item,
                  ),
                )
              }
            />
            {names.length > 1 ? (
              <button
                type="button"
                className={styles.textButton}
                aria-label={`Remove counter ${index + 1}`}
                onClick={() => onChange(names.filter((_, i) => i !== index))}
              >
                Remove
              </button>
            ) : null}
            {duplicates.has(index) ? (
              <small role="alert" className={styles.counterError}>
                Another counter already has this name.
              </small>
            ) : null}
          </li>
        ))}
      </ol>
      {names.length < MAX_COUNTERS ? (
        <button
          type="button"
          className={styles.addButton}
          onClick={() => onChange([...names, `Counter ${names.length + 1}`])}
        >
          + Add a counter
        </button>
      ) : null}
    </div>
  );
}

/** Counters start a sale on cash or card only, so those are the only starting choices. */
function startingPayments(payments: readonly string[]): string[] {
  return payments.includes("card") ? ["cash", "card"] : ["cash"];
}
