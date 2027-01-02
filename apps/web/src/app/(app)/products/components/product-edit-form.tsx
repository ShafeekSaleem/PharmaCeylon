"use client";

import { useState } from "react";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import { IconAlertTriangle, IconBarcodeScan, IconFileText, IconX } from "@/components/icons";
import { CategoryPicker, FormField, ImageUpload, ToggleSwitch } from "@/components/ui";
import { formatMoney } from "@/lib/money";
import { useProductMeta } from "../hooks/use-product-meta";
import { useProductMetaMutations } from "../hooks/use-product-meta-mutations";
import type { Product, ProductPrices } from "../types";
import { isChanged, stagedBarcodes, type EditErrors, type EditForm, type TextField } from "../utils/edit-model";
import { medicineCategoryIds } from "../utils/product-kind";
import { scheduleBadge } from "../utils/list-cells";
import { barcodeSays, countUnits, marginOf, readPrice, unitPlural } from "../utils/product-words";
import { MoreSection } from "./more-section";
import { BoughtInField, HoldsField, SoldByField, type PackValues } from "./pack-fields";
import { ProductAliasesEditor } from "./product-aliases-editor";
import { BoxField, MoneyField } from "./product-fields";
import { RelationMultiSelect } from "./relation-multi-select";
import { ScanBarcodeDialog } from "./scan-barcode-dialog";
import css from "./product-record.module.css";

/** Everything about a product in one panel: what changes often first, the rest folded away. */
export function ProductEditForm({
  product,
  prices,
  form,
  saved,
  errors,
  branchId,
  canManage,
  canPrice,
  onChange,
  onAliasesChanged,
}: {
  product: Product;
  prices: ProductPrices | null;
  form: EditForm;
  saved: EditForm;
  errors: EditErrors;
  branchId: string | null;
  canManage: boolean;
  canPrice: boolean;
  onChange: (next: Partial<EditForm>) => void;
  onAliasesChanged: () => void;
}) {
  const { categories, tags, refresh } = useProductMeta();
  const { createTag } = useProductMetaMutations(refresh);
  const [scanning, setScanning] = useState(false);

  const changed = (key: keyof EditForm) => isChanged(key, form, saved);
  const medicines = medicineCategoryIds(categories);
  const isMedicine = medicines.has(form.categoryId) || Boolean(product.registrationNo || form.genericName.trim());
  const held = prices?.branches.find((b) => b.branchId === branchId)?.unitsHeld ?? 0;
  const heldAnywhere = prices?.branches.reduce((sum, b) => sum + b.unitsHeld, 0) ?? 0;
  const maximum = readPrice(form.maximum);
  const priceChanged = changed("price") || changed("branchPrices");
  const pack: PackValues = form;

  const cost = prices?.lastCost ? Number(prices.lastCost) : null;
  const before = marginOf(readPrice(saved.price), cost);
  const after = marginOf(readPrice(form.price), cost);
  const priceHint = changed("price")
    ? [
        saved.price ? `Was ${Number(saved.price).toLocaleString(DISPLAY_LOCALE, { minimumFractionDigits: 2 })}` : "Had no price",
        after === null ? null : before === null ? `margin ${after}%` : `margin ${before}% to ${after}%`,
      ]
        .filter(Boolean)
        .join(" · ")
    : after === null
      ? undefined
      : `${after}% margin`;

  const text = (key: TextField, label: string, placeholder?: string) => (
    <BoxField
      label={label}
      value={form[key]}
      placeholder={placeholder}
      changed={changed(key)}
      onValue={(value) => onChange({ [key]: value })}
    />
  );

  const schedule = scheduleBadge({
    isControlled: form.isControlled,
    requiresPrescription: form.requiresPrescription,
    schedule: form.schedule,
  });

  return (
    <div className={css.stack}>
      {canManage ? (
        <div className={css.two}>
          <BoxField
            label="Name"
            value={form.name}
            error={errors.name}
            changed={changed("name")}
            onValue={(name) => onChange({ name })}
          />
          {isMedicine ? text("manufacturer", "Maker") : text("brandName", "Brand")}
        </div>
      ) : null}

      {canPrice ? (
        <section className={css.card}>
          <div className={css.cardHead}>
            <div className={css.cardHeadText}>
              <h3 className={css.cardTitle}>Price</h3>
            </div>
            {maximum ? <span className={css.quiet}>NMRA maximum {formatMoney(maximum)}</span> : null}
          </div>
          <div className={`${css.cardBody} ${css.stack}`}>
            <div className={css.three}>
              <MoneyField
                label="Selling price"
                value={form.price}
                changed={changed("price")}
                error={errors.price}
                hint={priceHint}
                onValue={(price) => onChange({ price })}
              />
              {(prices?.branches.length ?? 0) > 1
                ? prices!.branches.map((b) => {
                    const own = form.branchPrices[b.branchId] ?? "";
                    return (
                      <MoneyField
                        key={b.branchId}
                        label={b.branchName}
                        note={b.canPrice === false ? "you can't change this" : own ? "own price" : undefined}
                        disabled={b.canPrice === false}
                        placeholder="Same as above"
                        value={own}
                        changed={Number(own || 0) !== Number(saved.branchPrices[b.branchId] || 0)}
                        error={errors.branch?.[b.branchId]}
                        onValue={(value) => onChange({ branchPrices: { ...form.branchPrices, [b.branchId]: value } })}
                      />
                    );
                  })
                : null}
              {isMedicine || saved.maximum ? (
                <MoneyField
                  label="NMRA maximum"
                  note="optional"
                  value={form.maximum}
                  changed={changed("maximum")}
                  error={errors.maximum}
                  onValue={(next) => onChange({ maximum: next })}
                />
              ) : null}
            </div>
            {priceChanged && heldAnywhere > 0 ? (
              <div className={css.options} role="radiogroup" aria-label="Which stock gets the new price">
                <Option
                  name="apply-to"
                  checked={form.applyTo === "stock"}
                  onPick={() => onChange({ applyTo: "stock" })}
                  title="All stock, from now"
                  sub={`${held > 0 ? `${countUnits(held, product.unit)} here. ` : ""}Counters get it at their next sync.`}
                />
                <Option
                  name="apply-to"
                  checked={form.applyTo === "deliveries"}
                  onPick={() => onChange({ applyTo: "deliveries" })}
                  title="New deliveries only"
                  sub="Stock on the shelf keeps the printed price"
                />
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {canManage ? (
        <>
          <section className={css.card}>
            <div className={css.cardHead}>
              <div className={css.cardHeadText}>
                <h3 className={css.cardTitle}>Barcodes</h3>
              </div>
              <button type="button" className={css.smallButton} onClick={() => setScanning(true)}>
                <IconBarcodeScan size={15} aria-hidden />
                {stagedBarcodes(product, form).length ? "Scan another" : "Scan a barcode"}
              </button>
            </div>
            {stagedBarcodes(product, form).length === 0 ? <p className={css.empty}>No barcode yet.</p> : null}
            {stagedBarcodes(product, form).map((row) => {
              const main = row.id !== null && "isPrimary" in row && row.isPrimary;
              return (
                <div key={row.code} className={`${css.row}${row.id === null ? ` ${css.rowNew}` : ""}`}>
                  <div className={css.rowMain}>
                    <span className={css.rowTitle}>{row.code}</span>
                    <span className={css.rowSub}>
                      {barcodeSays(row, { ...product, ...numbers(form) }).what}
                      {main ? " · main barcode" : row.id === null ? " · new" : ""}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={css.iconButton}
                    aria-label={`Remove barcode ${row.code}`}
                    onClick={() =>
                      onChange(
                        row.id === null
                          ? { addedBarcodes: form.addedBarcodes.filter((b) => b.code !== row.code) }
                          : { removedBarcodes: [...form.removedBarcodes, row.id] },
                      )
                    }
                  >
                    <IconX size={15} aria-hidden />
                  </button>
                </div>
              );
            })}
          </section>

          <div className={css.three}>
            <BoxField
              label="Reorder at"
              inputMode="numeric"
              value={form.reorderLevel}
              suffix={unitPlural(form.unit)}
              changed={changed("reorderLevel")}
              error={errors.reorderLevel}
              hint={changed("reorderLevel") ? `Was ${saved.reorderLevel}` : undefined}
              onValue={(reorderLevel) => onChange({ reorderLevel })}
            />
            <div className={css.field}>
              <span className={css.label}>Category</span>
              <CategoryPicker
                categories={categories.filter((c) => c.isActive !== false || c.id === form.categoryId)}
                value={form.categoryId}
                onChange={(categoryId) => onChange({ categoryId })}
                label="Category"
                shortName
                className={`${css.pickerButton}${changed("categoryId") ? ` ${css.pickerChanged}` : ""}`}
              />
            </div>
            <BoughtInField values={pack} error={errors.unitsPerPack} onChange={onChange} />
          </div>

          {isMedicine ? (
            <MoreSection
              title="Register details"
              icon={<IconFileText size={17} />}
              showLink
              sub={[
                form.registrationNo || "No registration number",
                schedule.label,
                product.source === "NMRA" || product.nmraReferenceId ? "filled in from the NMRA register" : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            >
              <div className={css.two}>
                {text("genericName", "Generic name", "Paracetamol")}
                {text("brandName", "Brand")}
                {text("dosageForm", "Form", "Tablet")}
                {text("strength", "Strength", "500 mg")}
                {text("registrationNo", "Registration number", "M009669")}
                <FormField
                  label="Registered on"
                  type="date"
                  value={form.registrationDate}
                  onChange={(e) => onChange({ registrationDate: e.target.value })}
                />
                {text("schedule", "Schedule", "II B")}
                {text("regType", "Registration type")}
                {text("dossierNo", "Dossier number")}
                {text("countryOfOrigin", "Country")}
                {text("localAgent", "Local agent")}
                {text("packType", "Pack type", "Alu-Alu blister")}
              </div>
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
                  onChange={(isControlled) =>
                    onChange(isControlled ? { isControlled, requiresPrescription: true } : { isControlled })
                  }
                />
              </div>
            </MoreSection>
          ) : null}

          <MoreSection title="More details" sub="Photo, how it is sold, other names, storage, tags">
            <div className={css.photoRow}>
              <ImageUpload value={form.imageUrl} onChange={(imageUrl) => onChange({ imageUrl })} folder="products" size="compact" />
              <div className={`${css.two} ${css.grow}`}>
                <SoldByField unit={form.unit} onChange={(unit) => onChange({ unit })} />
                <HoldsField
                  values={pack}
                  dosageForm={form.dosageForm}
                  error={errors.unitHolds}
                  changed={changed("unitHolds")}
                  onChange={(unitHolds) => onChange({ unitHolds })}
                />
              </div>
            </div>
            <div className={css.two}>
              {isMedicine ? null : text("manufacturer", "Maker")}
              {text("storage", "Storage", "Below 25 °C")}
              {text("shelfLife", "Shelf life", "24 months")}
              {text("packSize", "Pack size on the label")}
              {text("taxCategory", "Tax category")}
              <BoxField label="Code (SKU)" value={form.sku} disabled hint="Made when the product was added" onValue={() => undefined} />
            </div>
            <div className={css.field}>
              <span className={css.label}>
                Other names <span className={css.labelNote}>saved as you add them</span>
              </span>
              <ProductAliasesEditor
                productId={product.id}
                aliases={product.aliases ?? []}
                canWrite
                onChanged={onAliasesChanged}
              />
            </div>
            <RelationMultiSelect
              label="Tags"
              options={tags}
              selected={form.tagIds}
              onChange={(tagIds) => onChange({ tagIds })}
              onCreateNew={createTag}
            />
            <Toggle
              title="Selling"
              sub="Off: it keeps its history and leaves the counter"
              checked={form.isActive}
              onChange={(isActive) => onChange({ isActive })}
            />
          </MoreSection>
        </>
      ) : null}

      {changed("unit") && heldAnywhere > 0 ? (
        <div className={`${css.note} ${css.noteWarn}`}>
          <IconAlertTriangle size={17} aria-hidden />
          <div>
            <strong>Stock is counted in {unitPlural(saved.unit)}.</strong> Changing what it is sold by changes the word, not
            the count. Adjust the stock too if the amount is different.
          </div>
        </div>
      ) : null}

      {scanning ? (
        <ScanBarcodeDialog
          product={{
            id: product.id,
            barcodes: (product.barcodes ?? []).filter((b) => !form.removedBarcodes.includes(b.id)),
            ...numbers(form),
          }}
          staged={form.addedBarcodes.map((b) => b.code)}
          onClose={() => setScanning(false)}
          onAdd={(row) => onChange({ addedBarcodes: [...form.addedBarcodes, row] })}
        />
      ) : null}
    </div>
  );
}

function numbers(form: EditForm) {
  return { unit: form.unit, unitsPerPack: Number(form.unitsPerPack) || 1, packLabel: form.packLabel || null };
}

export function Option({
  name,
  checked,
  onPick,
  title,
  sub,
}: {
  name: string;
  checked: boolean;
  onPick: () => void;
  title: string;
  sub: string;
}) {
  return (
    <label className={css.option}>
      <input type="radio" name={name} checked={checked} onChange={onPick} />
      <span>
        <span className={css.optionTitle}>{title}</span>
        <span className={css.optionSub}>{sub}</span>
      </span>
    </label>
  );
}

export function Toggle({
  title,
  sub,
  checked,
  disabled,
  onChange,
}: {
  title: string;
  sub?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className={css.toggleRow}>
      <span>
        <span className={css.optionTitle}>{title}</span>
        {sub ? <span className={css.optionSub}>{sub}</span> : null}
      </span>
      <ToggleSwitch label={title} checked={checked} disabled={disabled} onChange={onChange} />
    </div>
  );
}
