"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import {
  IconAlertTriangle,
  IconBarcodeScan,
  IconCalendar,
  IconCheck,
  IconPill,
  IconPlus,
  IconShield,
  IconShoppingBag,
  IconUpload,
} from "@/components/icons";
import { ImageUpload, Modal, ModalButton, ModalFooter } from "@/components/ui";
import { ApiError } from "@/lib/api-error";
import { apiJson } from "@/lib/auth-client";
import { useBranchRollout } from "@/lib/branch-rollout";
import { randomUuid } from "@/lib/idempotency";
import { formatMoney } from "@/lib/money";
import { useAuth } from "@/lib/use-auth";
import customersCss from "../../customers/customers.module.css";
import { productsApi } from "../api/products-api";
import { useProductFinder } from "../hooks/use-product-finder";
import { useProductMeta } from "../hooks/use-product-meta";
import { useProductMetaMutations } from "../hooks/use-product-meta-mutations";
import type { Product } from "../types";
import { addBody, addErrors, addForm, addTouched, type AddErrors, type AddForm, type AddKind } from "../utils/add-model";
import { noAnswer } from "../utils/no-answer";
import { medicinesDepartment, retailDepartments } from "../utils/product-kind";
import {
  countUnits,
  expiryFromMonth,
  isMedicineRow,
  looksLikeBarcode,
  marginOf,
  readPrice,
  readWhole,
  typeMonth,
  unitPlural,
} from "../utils/product-words";
import { ConfirmDialog } from "./confirm-dialog";
import { MoreSection } from "./more-section";
import { BoughtInField, HoldsField, SoldByField } from "./pack-fields";
import { SaleClassPill } from "./product-cards";
import { Toggle } from "./product-edit-form";
import { BoxField, CategoryChips, Key, MoneyField, ScanField } from "./product-fields";
import { RelationMultiSelect } from "./relation-multi-select";
import css from "./product-record.module.css";

type Step =
  | { at: "find" }
  | { at: "form"; kind: AddKind; reference: Product | null; start: AddForm; fromScan: boolean };

/** Where someone was going when the form still had typing in it. */
type Leaving = "close" | "find" | Pick<Product, "id" | "name">;

/** A question the server answered a save with. The answer saves what is in the form by then. */
type Ask =
  | { about: "barcode"; owner: { id: string; name: string }; then: "close" | "next"; reviewed: boolean }
  | { about: "review"; message: string; then: "close" | "next"; move: boolean };

type Permissions = {
  canPrice: boolean;
  /** Stock can be counted straight in, where the web keeps the branch's stock. */
  canStock: boolean;
  /** Stock can be drafted for a counter to post, at a branch that sells from PharmaCeylon POS. */
  canDraftStock: boolean;
  canImport: boolean;
  canUpload: boolean;
};

/**
 * Add a product from one box. A scan or a few letters search what the shop sells and the NMRA
 * register first, so nothing is added twice; what is left asks only for what nobody else knows.
 */
export function AddProductSheet({
  may,
  reference = null,
  startWith = "",
  onClose,
  onAdded,
  onOpen,
  onSeeRegister,
}: {
  may: Permissions;
  /** Straight to the form, for a register row picked from the list. */
  reference?: Product | null;
  /** Already in the box: a code a counter scanned that nothing has. */
  startWith?: string;
  onClose: () => void;
  onAdded: (product: Product) => void;
  onOpen: (product: Pick<Product, "id" | "name">) => void;
  onSeeRegister: (q: string) => void;
}) {
  const [step, setStep] = useState<Step>(() => (reference ? formStep("register", { reference }) : { at: "find" }));
  const [form, setForm] = useState<AddForm>(() => (step.at === "form" ? step.start : addForm("item")));
  const [errors, setErrors] = useState<AddErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [saving, setSaving] = useState<"close" | "next" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const branch = useBranchName();

  function open(kind: AddKind, seed: { name?: string; barcode?: string; reference?: Product } = {}) {
    const next = formStep(kind, seed);
    setStep(next);
    setForm(next.start);
    setErrors({});
    setError(null);
    setAsk(null);
    setNotice(null);
  }

  function leave(to: Leaving) {
    if (saving) return;
    if (step.at === "form" && addTouched(form, step.start)) setLeaving(to);
    else go(to);
  }

  function go(to: Leaving) {
    if (typeof to === "object") onOpen(to);
    else if (to === "close") onClose();
    else {
      setStep({ at: "find" });
      setError(null);
      setAsk(null);
    }
  }

  const rollout = useBranchRollout();
  const live = rollout.rollout !== null && rollout.rollout.state !== "not_live";
  const mayCount = !rollout.resolved || !branch ? null : live ? (may.canDraftStock ? "draft" : null) : may.canStock ? "now" : null;
  // A batch carries a selling price, so stock can't be counted in by someone who can't set one.
  const stockMode = may.canPrice ? mayCount : null;

  async function save(then: "close" | "next", { move = false, reviewed = false } = {}) {
    if (step.at !== "form" || saving) return;
    const problems = addErrors(step.kind, form, may.canPrice);
    setErrors(problems);
    if (Object.keys(problems).length) {
      setAsk(null);
      setError("Check the boxes marked in red. Nothing was added.");
      return;
    }
    setSaving(then);
    setError(null);
    setAsk(null);
    try {
      const body = addBody(step.kind, form, may.canPrice);
      if (move) {
        // The code is taken from its old product once the new one exists.
        delete body.barcode;
      }
      const added =
        step.kind === "register" && step.reference
          ? await productsApi.addFromRegister(step.reference.id, { ...body, acknowledgeWarnings: reviewed })
          : await productsApi.create(body);
      const trouble: string[] = [];
      if (move) {
        await productsApi
          .addBarcode(added.id, { code: form.barcode.trim(), quantity: 1, moveHere: true })
          .catch((err) => trouble.push(`its barcode wasn't moved: ${message(err)}`));
      }
      const qty = readWhole(form.qty) ?? 0;
      let stock = "";
      if (qty > 0 && stockMode) {
        const row = {
          productId: added.id,
          name: added.name,
          categoryName: null,
          qty,
          costPrice: readPrice(form.cost) ?? 0,
          sellingPrice: readPrice(form.price) ?? 0,
          expiryDate: expiryFromMonth(form.expiry)!,
          batchNo: `OPENING-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}`,
        };
        const key = randomUuid();
        const count = () => (stockMode === "draft" ? productsApi.openingStockDraft(row, key) : productsApi.openingStock(row, key));
        await count()
          // No answer came back, so it may have been counted. The same key never counts it twice.
          .catch((err) => (noAnswer(err) ? count() : Promise.reject(err)))
          .then(() => {
            stock =
              stockMode === "draft"
                ? `. A counter has to confirm the ${countUnits(qty, form.unit)} under Get started before they can be sold`
                : ` with ${countUnits(qty, form.unit)} in stock`;
          })
          .catch((err) => trouble.push(
            noAnswer(err)
              ? "no answer came back about its stock, so check the count before adding it again"
              : `the stock wasn't counted: ${message(err)}`,
          ));
      }
      onAdded(added);
      if (trouble.length) {
        // The product exists now, so the form must not be sent again.
        setStep({ at: "find" });
        setNotice(null);
        setError(`${added.name} was added, but ${trouble.join(", and ")}. Open it to finish.`);
        return;
      }
      if (then === "close") onClose();
      else {
        setStep({ at: "find" });
        setNotice(`${added.name} was added${stock}.`);
      }
    } catch (err) {
      const owner = err instanceof ApiError && err.code === "BARCODE_TAKEN" ? (err.body as { owner?: { id: string; name: string } }).owner : null;
      if (owner) setAsk({ about: "barcode", owner, then, reviewed });
      else if (err instanceof ApiError && err.code === "REFERENCE_REVIEW") setAsk({ about: "review", message: err.message, then, move });
      else setError(message(err));
    } finally {
      setSaving(null);
    }
  }

  const title = step.at === "find" ? "Add a product" : step.kind === "register" ? form.name : step.kind === "medicine" ? "New medicine" : "New item";
  const description =
    step.at === "find" ? (
      branch
    ) : step.kind === "register" ? (
      "Medicine · added from the register"
    ) : (
      <>
        {step.kind === "medicine" ? "Medicine" : "Not a medicine"} ·{" "}
        <button
          type="button"
          className={css.linkButton}
          onClick={() => {
            const kind = step.kind === "medicine" ? "item" : "medicine";
            setStep({ ...step, kind });
            setForm({ ...form, categoryId: "", unit: kind === "item" ? "Pack" : "Strip", unitHolds: "" });
            setErrors({});
          }}
        >
          {step.kind === "medicine" ? "Change to other item" : "Change to medicine"}
        </button>
      </>
    );

  return (
    <>
      <Modal
        open
        variant="sheet"
        size="lg"
        title={title}
        description={description ?? undefined}
        onClose={() => leave("close")}
        canDismiss={!saving}
        closeOnBackdrop={step.at === "find"}
        footer={
          step.at === "find" ? (
            <ModalFooter>
              {may.canImport ? (
                <Link href="/products/import" className={`${customersCss.sheetLink} ${css.iconLink}`}>
                  <IconUpload size={15} aria-hidden />
                  Import a list instead
                </Link>
              ) : null}
              <ModalButton onClick={onClose}>Close</ModalButton>
            </ModalFooter>
          ) : (
            <ModalFooter className={css.footLine}>
              <span className={css.footNote}>
                {step.kind === "register" ? "Only the price is needed" : step.kind === "medicine" ? "Only name, generic name, category and price are needed" : "Only name, category and price are needed"}
              </span>
              <ModalButton loading={saving === "next"} disabled={saving !== null} onClick={() => void save("next")}>
                Save and scan next <Key>Ctrl Enter</Key>
              </ModalButton>
              <ModalButton variant="primary" loading={saving === "close"} disabled={saving !== null} onClick={() => void save("close")}>
                <IconCheck size={15} aria-hidden />
                {step.kind === "register" ? "Add to my products" : "Save"}
              </ModalButton>
            </ModalFooter>
          )
        }
      >
        {error ? (
          <div className={css.sheetAlert}>
            <Alert variant="error">{error}</Alert>
          </div>
        ) : null}
        {ask ? (
          <div className={css.sheetAlert}>
            <Alert variant="error">
              {ask.about === "barcode" ? (
                <>
                  <strong>That barcode belongs to {ask.owner.name}.</strong> Check the pack in your hand. Nothing was added.{" "}
                  <button type="button" className={css.noteLink} onClick={() => void save(ask.then, { move: true, reviewed: ask.reviewed })}>
                    Move it here
                  </button>{" "}
                  or{" "}
                  <button type="button" className={css.noteLink} onClick={() => leave(ask.owner)}>
                    open {ask.owner.name}
                  </button>
                </>
              ) : (
                <>
                  {ask.message} Nothing was added.{" "}
                  <button type="button" className={css.noteLink} onClick={() => void save(ask.then, { move: ask.move, reviewed: true })}>
                    Add it anyway
                  </button>
                </>
              )}
            </Alert>
          </div>
        ) : null}
        {step.at === "find" ? (
          <FindStep
            // Only the first time: after an add, the box starts empty for the next one.
            startWith={notice || error ? "" : startWith}
            notice={notice}
            onOpen={onOpen}
            onPick={(kind, seed) => open(kind, seed)}
            onSeeRegister={onSeeRegister}
          />
        ) : (
          <div
            onKeyDown={(e) => {
              if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return;
              e.preventDefault();
              void save("next");
            }}
          >
            <FormStep
              key={`${step.kind}-${step.reference?.id ?? "new"}`}
              kind={step.kind}
              reference={step.reference}
              fromScan={step.fromScan}
              form={form}
              errors={errors}
              may={may}
              stockMode={stockMode}
              stockNeedsPrice={mayCount !== null && !may.canPrice}
              onOpen={leave}
              onScanAgain={() => leave("find")}
              onChange={(next) => {
                setForm((current) => ({ ...current, ...next }));
                // Another code may belong to nobody, or to someone else: ask again.
                if ("barcode" in next) setAsk(null);
                setErrors((current) => {
                  const left = { ...current };
                  for (const key of Object.keys(next) as Array<keyof AddForm>) delete left[key];
                  return left;
                });
              }}
            />
          </div>
        )}
      </Modal>
      <ConfirmDialog
        open={leaving !== null}
        title="Leave without adding it?"
        confirmLabel="Discard"
        cancelLabel="Keep typing"
        onCancel={() => setLeaving(null)}
        onConfirm={() => {
          const to = leaving!;
          setLeaving(null);
          go(to);
        }}
      >
        <p>{form.name.trim() || "This product"} isn&apos;t saved yet.</p>
      </ConfirmDialog>
    </>
  );
}

function formStep(
  kind: AddKind,
  seed: { name?: string; barcode?: string; reference?: Product },
): Extract<Step, { at: "form" }> {
  return { at: "form", kind, reference: seed.reference ?? null, start: addForm(kind, seed), fromScan: Boolean(seed.barcode) };
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : "something went wrong";
}

function useBranchName(): string | null {
  const { branchId } = useAuth();
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    if (!branchId) return;
    let on = true;
    apiJson<{ branchRoles?: Array<{ branchId: string; branch?: { name?: string } }> }>("/tenant/context")
      .then((ctx) => on && setName(ctx.branchRoles?.find((row) => row.branchId === branchId)?.branch?.name ?? "This branch"))
      .catch(() => on && setName("This branch"));
    return () => {
      on = false;
    };
  }, [branchId]);
  return name;
}

/* ── One box to start ── */

function FindStep({
  startWith,
  notice,
  onOpen,
  onPick,
  onSeeRegister,
}: {
  startWith: string;
  notice: string | null;
  onOpen: (product: Product) => void;
  onPick: (kind: AddKind, seed: { name?: string; barcode?: string; reference?: Product }) => void;
  onSeeRegister: (q: string) => void;
}) {
  const [text, setText] = useState(startWith);
  /** A scanned code nobody has: kept while its name is typed. */
  const [code, setCode] = useState<string | null>(null);
  /** Enter was pressed on a code before its answer came back. */
  const [entered, setEntered] = useState<string | null>(startWith || null);
  const { found, searching, error } = useProductFinder(text);
  const boxRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    boxRef.current?.focus();
  }, []);

  const current = found?.q === text.trim() ? found : null;
  useEffect(() => {
    if (!entered || !current || current.q !== entered) return;
    setEntered(null);
    if (!current.newCode) return;
    setCode(current.newCode);
    setText("");
    boxRef.current?.focus();
  }, [current, entered]);

  const newCode = code ?? current?.newCode ?? null;
  const q = text.trim();
  const seed = { barcode: newCode ?? undefined, name: q && !looksLikeBarcode(q) ? q : undefined };
  const nothing = current && current.mineTotal === 0 && current.registerTotal === 0 && !current.newCode;

  return (
    <div className={css.stack}>
      {notice ? <Alert variant="success">{notice}</Alert> : null}
      <ScanField
        ref={boxRef}
        label="Scan a barcode or type a name"
        hideLabel
        large
        placeholder={code ? "Now type its name, to look on the register" : "Scan a barcode or type a name"}
        trailing={<Key>Enter</Key>}
        value={text}
        error={error}
        hint="Scan the pack or type a few letters. Your products and the NMRA register are searched first, so nothing is added twice."
        onValue={setText}
        onEnter={(value) => {
          if (looksLikeBarcode(value)) setEntered(value.trim());
        }}
      />

      {newCode ? (
        <div className={`${css.note} ${css.noteAccent}`} role="status">
          <IconBarcodeScan size={17} aria-hidden />
          <div>
            <strong>{newCode}</strong> is new. None of your products has it. Type its name to look on the register, or add it
            as new below.{" "}
            {code ? (
              <button type="button" className={css.noteLink} onClick={() => setCode(null)}>
                Scan again
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {current && current.mine.length > 0 ? (
        <ResultCard title="You already sell" count={current.mineTotal}>
          {current.mine.map((p) => (
            <ResultRow
              key={p.id}
              product={p}
              sub={[
                p.manufacturer || p.brandName,
                p.barcode,
                p.qtyOnHand === null || p.qtyOnHand === undefined ? null : `${p.qtyOnHand.toLocaleString(DISPLAY_LOCALE)} in stock`,
              ]}
            >
              <button type="button" className={css.smallButton} onClick={() => onOpen(p)}>
                Open
              </button>
            </ResultRow>
          ))}
        </ResultCard>
      ) : null}

      {current && current.register.length > 0 ? (
        <ResultCard title="On the NMRA register" count={current.registerTotal}>
          {current.register.map((p) => (
            <ResultRow key={p.id} product={p} sub={[p.genericName, p.manufacturer, p.registrationNo]}>
              <button
                type="button"
                className={css.smallButton}
                aria-label={`Add ${p.name}`}
                onClick={() => onPick("register", { reference: p, barcode: newCode ?? (looksLikeBarcode(q) ? q : undefined) })}
              >
                <IconPlus size={15} aria-hidden />
                Add
              </button>
            </ResultRow>
          ))}
          {current.registerTotal > current.register.length ? (
            <div className={`${css.row} ${css.rowQuiet}`}>
              <button type="button" className={css.headButton} onClick={() => onSeeRegister(current.q)}>
                See all {current.registerTotal.toLocaleString(DISPLAY_LOCALE)} on the register
              </button>
            </div>
          ) : null}
        </ResultCard>
      ) : null}

      {searching && !current ? (
        <p className={css.quiet} role="status">
          Searching…
        </p>
      ) : null}
      {nothing ? <p className={css.quiet}>Nothing you sell and nothing on the register matches “{q}”.</p> : null}

      <div>
        <strong className={css.optionTitle}>Not in the list? Add it as new</strong>
        <div className={css.choices}>
          <Choice
            icon={<IconPill size={19} />}
            title="Medicine"
            sub="Asks for generic name, strength and schedule"
            onClick={() => onPick("medicine", seed)}
          />
          <Choice
            icon={<IconShoppingBag size={19} />}
            title="Other item"
            sub="Baby care, cosmetics, devices, food, anything else"
            onClick={() => onPick("item", seed)}
          />
        </div>
      </div>
    </div>
  );
}

function ResultCard({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <section className={css.card}>
      <div className={css.cardHead}>
        <div className={css.cardHeadText}>
          <h3 className={css.cardTitle}>{title}</h3>
        </div>
        <span className={css.count}>{count.toLocaleString(DISPLAY_LOCALE)}</span>
      </div>
      {children}
    </section>
  );
}

function ResultRow({
  product,
  sub,
  children,
}: {
  product: Product;
  sub: Array<string | null | undefined>;
  children: ReactNode;
}) {
  return (
    <div className={css.row}>
      <span className={css.rowIcon}>{isMedicineRow(product) ? <IconPill size={16} /> : <IconShoppingBag size={16} />}</span>
      <div className={css.rowMain}>
        <span className={css.rowTitle}>{product.name}</span>
        <span className={css.rowSub}>{sub.filter(Boolean).join(" · ")}</span>
      </div>
      {children}
    </div>
  );
}

function Choice({ icon, title, sub, onClick }: { icon: ReactNode; title: string; sub: string; onClick: () => void }) {
  return (
    <button type="button" className={css.choice} onClick={onClick}>
      <span className={css.choiceIcon}>{icon}</span>
      <span>
        <span className={css.optionTitle}>{title}</span>
        <span className={css.optionSub}>{sub}</span>
      </span>
    </button>
  );
}

/* ── The short form ── */

const GUESS_WAIT_MS = 350;
const CHIPS_SHOWN = 7;

function FormStep({
  kind,
  reference,
  fromScan,
  form,
  errors,
  may,
  stockMode,
  stockNeedsPrice,
  onOpen,
  onScanAgain,
  onChange,
}: {
  kind: AddKind;
  reference: Product | null;
  fromScan: boolean;
  form: AddForm;
  errors: AddErrors;
  may: Permissions;
  stockMode: "now" | "draft" | null;
  /** They count stock, but this product has no price until someone else sets it. */
  stockNeedsPrice: boolean;
  onOpen: (product: Product) => void;
  onScanAgain: () => void;
  onChange: (next: Partial<AddForm>) => void;
}) {
  const { categories, tags, refresh } = useProductMeta();
  const { createTag } = useProductMetaMutations(refresh);
  const [guess, setGuess] = useState<{ id: string; name: string } | null>(null);
  /** The person tapped a category: the guess stops moving it. */
  const [picked, setPicked] = useState(false);
  const [similar, setSimilar] = useState<Product | null>(null);
  const [skipped, setSkipped] = useState(false);
  const barcodeRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const priceRef = useRef<HTMLInputElement>(null);
  const isMedicine = kind !== "item";
  const change = useRef(onChange);
  change.current = onChange;

  // The dialog focuses its first box on its own; this is the one that is needed next.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = kind === "register" ? (form.barcode ? priceRef : barcodeRef) : form.name ? priceRef : nameRef;
      next.current?.focus();
    }, 60);
    // Someone already in another box keeps it, or the rest of what they type lands in this one.
    const stay = () => window.clearTimeout(timer);
    document.addEventListener("pointerdown", stay, true);
    document.addEventListener("keydown", stay, true);
    return () => {
      stay();
      document.removeEventListener("pointerdown", stay, true);
      document.removeEventListener("keydown", stay, true);
    };
    // Only when the form opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The category follows the name until someone picks one.
  const guessName = form.name.trim();
  const guessGeneric = isMedicine ? form.genericName.trim() : undefined;
  useEffect(() => {
    if (picked || guessName.length < 3) return;
    let on = true;
    const timer = window.setTimeout(() => {
      productsApi
        .guessCategory(guessName, guessGeneric)
        .then((category) => {
          if (!on) return;
          setGuess(category);
          change.current({ categoryId: category?.id ?? "" });
        })
        .catch(() => undefined);
    }, GUESS_WAIT_MS);
    return () => {
      on = false;
      window.clearTimeout(timer);
    };
  }, [guessName, guessGeneric, picked]);

  // The same medicine from another maker is often a second brand, and sometimes a mistake.
  const generic = reference?.genericName?.trim() || (kind === "medicine" ? form.genericName.trim() : "");
  useEffect(() => {
    if (generic.length < 4) {
      setSimilar(null);
      return;
    }
    let on = true;
    const timer = window.setTimeout(() => {
      productsApi
        .find(generic, "RANGED", 1)
        .then((res) => on && setSimilar(res.items[0] ?? null))
        .catch(() => undefined);
    }, GUESS_WAIT_MS);
    return () => {
      on = false;
      window.clearTimeout(timer);
    };
  }, [generic]);

  const chips = useMemo(() => {
    const active = categories.filter((c) => c.isActive !== false);
    if (!isMedicine) return [...(guess ? [guess.id] : []), ...retailDepartments(active).map((c) => c.id)].slice(0, CHIPS_SHOWN);
    const department = medicinesDepartment(active);
    const under = active.filter((c) => c.parentCategoryId && c.parentCategoryId === department?.id);
    const unsorted = under.find((c) => /UNCLASSIFIED/.test(c.canonicalKey ?? ""));
    const parent = guess ? active.find((c) => c.id === guess.id)?.parentCategoryId : null;
    const beside = parent && parent !== department?.id ? [parent] : [];
    return [...(guess ? [guess.id] : []), ...beside, ...(unsorted ? [unsorted.id] : [])];
  }, [categories, guess, isMedicine]);

  // A medicine nobody can place still needs a category: the "unsorted" one, until the work queue sorts it.
  useEffect(() => {
    if (!isMedicine || picked || form.categoryId || !chips.length || guessName.length < 3) return;
    const timer = window.setTimeout(() => change.current({ categoryId: chips[chips.length - 1]! }), GUESS_WAIT_MS * 3);
    return () => window.clearTimeout(timer);
  }, [chips, form.categoryId, guessName, isMedicine, picked]);

  const price = readPrice(form.price);
  const margin = marginOf(price, readPrice(form.cost));
  const maximum = readPrice(form.maximum);
  const priceHint =
    maximum && price && price <= maximum
      ? `Below the maximum, ${formatMoney(maximum)}`
      : margin === null
        ? undefined
        : margin < 0
          ? "Less than it cost"
          : `${margin}% margin`;
  const text = (key: keyof AddForm, label: string, extra: { note?: string; placeholder?: string } = {}) => (
    <BoxField label={label} value={String(form[key] ?? "")} error={errors[key]} onValue={(value) => onChange({ [key]: value })} {...extra} />
  );
  const costField = (
    <MoneyField
      label="Cost"
      note="optional"
      value={form.cost}
      error={errors.cost}
      onValue={(cost) => onChange({ cost })}
    />
  );
  const reorderField = (
    <BoxField
      label="Reorder at"
      inputMode="numeric"
      value={form.reorderLevel}
      suffix={unitPlural(form.unit)}
      error={errors.reorderLevel}
      onValue={(reorderLevel) => onChange({ reorderLevel })}
    />
  );
  const priceField = may.canPrice ? (
    <MoneyField
      ref={priceRef}
      label="Selling price"
      value={form.price}
      error={errors.price}
      hint={priceHint}
      hintTone={margin !== null && margin < 0 ? "warn" : maximum ? "ok" : undefined}
      onValue={(next) => onChange({ price: next })}
    />
  ) : null;
  const shelf = stockMode ? (
    <section className={css.card}>
      <div className={css.cardHead}>
        <div className={css.cardHeadText}>
          <h3 className={css.cardTitle}>On the shelf now</h3>
          <p className={css.cardSub}>Leave empty if it comes in with a delivery</p>
        </div>
      </div>
      <div className={`${css.cardBody} ${css.three}`}>
        <BoxField
          label="Quantity"
          inputMode="numeric"
          value={form.qty}
          suffix={unitPlural(form.unit)}
          error={errors.qty}
          onValue={(qty) => onChange({ qty })}
        />
        <BoxField
          label="Expiry"
          inputMode="numeric"
          placeholder="MM / YYYY"
          value={form.expiry}
          suffix={<IconCalendar size={16} />}
          error={errors.expiry}
          onValue={(next) => onChange({ expiry: typeMonth(next, form.expiry) })}
        />
        {kind === "item" ? reorderField : null}
      </div>
    </section>
  ) : stockNeedsPrice ? (
    <p className={css.hint}>Someone who sets prices has to price it first. Then you can count its stock in from Inventory.</p>
  ) : null;

  const barcodeField = (
    <ScanField
      ref={barcodeRef}
      label="Barcode"
      placeholder="Scan the strip or box now"
      value={form.barcode}
      trailing={
        form.barcode || skipped ? null : (
          <button
            type="button"
            className={css.skip}
            onClick={() => {
              setSkipped(true);
              priceRef.current?.focus();
            }}
          >
            Skip
          </button>
        )
      }
      hint={
        kind === "register"
          ? "The register has no barcodes, so this is the one thing to scan."
          : skipped
            ? "You can scan it later from the product."
            : undefined
      }
      onValue={(barcode) => onChange({ barcode })}
      onEnter={() => priceRef.current?.focus()}
    />
  );

  return (
    <div className={css.stack}>
      {kind !== "register" && fromScan && form.barcode ? (
        <div className={`${css.note} ${css.noteAccent}`}>
          <IconBarcodeScan size={17} aria-hidden />
          <div>
            <strong>{form.barcode}</strong> is new. It is not in your products or on the register, so this will be its barcode.{" "}
            <button type="button" className={css.noteLink} onClick={onScanAgain}>
              Scan again
            </button>
          </div>
        </div>
      ) : null}

      {reference ? (
        <section className={css.card}>
          <div className={`${css.cardHead} ${css.cardHeadTinted}`}>
            <span className={css.cardHeadIcon}>
              <IconShield size={18} />
            </span>
            <div className={css.cardHeadText}>
              <h3 className={css.cardTitle}>From the NMRA register</h3>
            </div>
            {reference.nmraRegistrationValid === false ? (
              <span className={`${css.pill} ${css.pillWarn}`}>Registration not current</span>
            ) : reference.nmraRegistrationValid ? (
              <span className={`${css.pill} ${css.pillOk}`}>Registration valid</span>
            ) : null}
          </div>
          <dl className={css.facts}>
            <Fact label="Generic name">{reference.genericName ?? "—"}</Fact>
            <Fact label="Maker">
              {[reference.manufacturer, reference.countryOfOrigin].filter(Boolean).join(", ") || "—"}
            </Fact>
            <Fact label="Registration">{reference.registrationNo ?? "—"}</Fact>
            <Fact label="How it is sold">
              <SaleClassPill product={reference} />{" "}
              <span className={css.quiet}>
                {reference.isControlled
                  ? "needs a pharmacist"
                  : reference.requiresPrescription
                    ? "needs a prescription"
                    : "no prescription needed"}
              </span>
            </Fact>
          </dl>
        </section>
      ) : (
        <div className={css.two}>
          <BoxField ref={nameRef} label="Name" value={form.name} error={errors.name} onValue={(name) => onChange({ name })} />
          {kind === "medicine"
            ? text("genericName", "Generic name", { placeholder: "Amoxicillin" })
            : text("brandName", "Brand", { note: "optional" })}
        </div>
      )}

      {similar ? (
        <div className={`${css.note} ${css.noteWarn}`}>
          <IconAlertTriangle size={17} aria-hidden />
          <div>
            <strong>You already sell {similar.name}</strong>, the same medicine
            {similar.manufacturer ? ` from ${similar.manufacturer}` : ""}. Carry on if this is a second brand.{" "}
            <button type="button" className={css.noteLink} onClick={() => onOpen(similar)}>
              Open {similar.name}
            </button>
          </div>
        </div>
      ) : null}

      {kind === "medicine" ? (
        <div className={css.three}>
          {text("strength", "Strength", { note: "optional", placeholder: "500 mg" })}
          {text("dosageForm", "Form", { note: "optional", placeholder: "Capsule" })}
          {text("manufacturer", "Maker", { note: "optional" })}
        </div>
      ) : null}

      {kind === "register" || !fromScan ? barcodeField : null}

      {kind === "item" ? (
        <CategoryField
          {...{ categories, chips, form, errors, guess, picked }}
          onPick={(categoryId) => {
            setPicked(true);
            onChange({ categoryId });
          }}
        />
      ) : null}

      <div className={css.three}>
        {priceField}
        {costField}
        {kind === "item" ? <SoldByField unit={form.unit} onChange={(unit) => onChange({ unit })} /> : reorderField}
      </div>

      {isMedicine ? (
        <>
          <div className={css.three}>
            <SoldByField unit={form.unit} onChange={(unit) => onChange({ unit })} />
            <HoldsField
              values={form}
              dosageForm={form.dosageForm || form.genericName}
              error={errors.unitHolds}
              onChange={(unitHolds) => onChange({ unitHolds })}
            />
            <BoughtInField values={form} error={errors.unitsPerPack} onChange={onChange} />
          </div>
          <CategoryField
            {...{ categories, chips, form, errors, guess, picked }}
            onPick={(categoryId) => {
              setPicked(true);
              onChange({ categoryId });
            }}
          />
          {kind === "medicine" ? (
            <div>
              <Toggle
                title="Needs a prescription"
                sub={form.isControlled ? "A controlled medicine always does" : "The counter asks for one before selling it"}
                checked={form.requiresPrescription || form.isControlled}
                disabled={form.isControlled}
                onChange={(requiresPrescription) => onChange({ requiresPrescription })}
              />
              <Toggle
                title="Controlled medicine"
                sub="A pharmacist has to approve each sale"
                checked={form.isControlled}
                onChange={(isControlled) => onChange({ isControlled })}
              />
            </div>
          ) : null}
        </>
      ) : (
        shelf
      )}

      <MoreSection
        title="More details"
        sub={
          kind === "item"
            ? "Photo, buying pack, code (SKU), storage, tags. The code is made for you."
            : stockMode
              ? "On the shelf now, photo, NMRA maximum, storage, tags"
              : "Photo, NMRA maximum, storage, tags"
        }
        open={Boolean(errors.qty || errors.expiry || errors.maximum || errors.unitsPerPack) || undefined}
      >
        {isMedicine ? shelf : null}
        <div className={css.photoRow}>
          {may.canUpload ? (
            <ImageUpload value={form.imageUrl} onChange={(imageUrl) => onChange({ imageUrl })} folder="products" size="compact" />
          ) : null}
          <div className={`${css.two} ${css.grow}`}>
            {kind === "item" ? <BoughtInField values={form} error={errors.unitsPerPack} onChange={onChange} /> : null}
            {isMedicine && may.canPrice ? (
              <MoneyField
                label="NMRA maximum"
                note="optional"
                value={form.maximum}
                error={errors.maximum}
                onValue={(next) => onChange({ maximum: next })}
              />
            ) : null}
            {kind === "item" && !stockMode ? reorderField : null}
            {kind === "item" ? text("manufacturer", "Maker", { note: "optional" }) : null}
            {kind === "medicine" ? text("brandName", "Brand", { note: "optional" }) : null}
            {kind === "medicine" ? text("registrationNo", "Registration number", { note: "optional", placeholder: "M009669" }) : null}
            {kind === "medicine" ? text("schedule", "Schedule", { note: "optional", placeholder: "II B" }) : null}
            {text("storage", "Storage", { note: "optional", placeholder: "Below 25 °C" })}
            {kind === "register" ? null : text("sku", "Code (SKU)", { note: "optional", placeholder: "Made for you" })}
          </div>
        </div>
        <RelationMultiSelect
          label="Tags"
          options={tags}
          selected={form.tagIds}
          onChange={(tagIds) => onChange({ tagIds })}
          onCreateNew={createTag}
        />
      </MoreSection>
    </div>
  );
}

function CategoryField({
  categories,
  chips,
  form,
  errors,
  guess,
  picked,
  onPick,
}: {
  categories: Parameters<typeof CategoryChips>[0]["categories"];
  chips: string[];
  form: AddForm;
  errors: AddErrors;
  guess: { id: string; name: string } | null;
  picked: boolean;
  onPick: (id: string) => void;
}) {
  return (
    <CategoryChips
      categories={categories.filter((c) => c.isActive !== false)}
      shown={chips}
      value={form.categoryId}
      error={errors.categoryId}
      hint={guess && !picked && form.categoryId === guess.id ? `${guess.name} was picked from the name. Tap another to change it.` : undefined}
      onChange={onPick}
    />
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
