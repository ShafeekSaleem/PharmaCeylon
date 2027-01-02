"use client";

import { useState } from "react";
import { SelectField, type SelectFieldOption } from "@/components/ui";
import { SOLD_BY, boughtIn, contentsWord, holdsSeveral, unitPlural, unitWord } from "../utils/product-words";
import { BoxField } from "./product-fields";
import css from "./product-record.module.css";

export type PackValues = { unit: string; unitHolds: string; unitsPerPack: string; packLabel: string };

const USUAL_PACKS = [5, 6, 10, 12, 20, 24, 30, 50, 100];
const OTHER = "other";

/** STRIP and Strip are one answer. */
function soldByOptions(unit: string): SelectFieldOption[] {
  const known = SOLD_BY.some((word) => word.toLocaleLowerCase() === unit.trim().toLocaleLowerCase());
  const own = unit.trim() && !known ? [{ value: unit, label: sentence(unit) }] : [];
  return [...own, ...SOLD_BY.map((word) => ({ value: sameWord(word, unit) ? unit : word, label: word }))];
}

function sameWord(a: string, b: string): boolean {
  return a.toLocaleLowerCase() === b.trim().toLocaleLowerCase();
}

function sentence(text: string): string {
  const t = text.trim().toLocaleLowerCase();
  return `${t.charAt(0).toUpperCase()}${t.slice(1)}`;
}

/** "Sold by": the unit the counter sells and every price is for. */
export function SoldByField({
  unit,
  onChange,
  disabled,
}: {
  unit: string;
  onChange: (unit: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className={css.select}>
      <SelectField
        label="Sold by"
        value={unit}
        onChange={onChange}
        options={unit.trim() ? soldByOptions(unit) : [{ value: "", label: "Choose one" }, ...soldByOptions(unit)]}
        disabled={disabled}
      />
    </div>
  );
}

/** "One strip holds 10 capsules". Only asked of something that is opened to use. */
export function HoldsField({
  values,
  dosageForm,
  error,
  changed,
  onChange,
}: {
  values: PackValues;
  dosageForm?: string | null;
  error?: string | null;
  changed?: boolean;
  onChange: (unitHolds: string) => void;
}) {
  if (!holdsSeveral(values.unit)) return null;
  return (
    <BoxField
      label={`One ${unitWord(values.unit) ?? "unit"} holds`}
      inputMode="numeric"
      value={values.unitHolds}
      suffix={contentsWord(dosageForm)}
      error={error}
      changed={changed}
      onValue={onChange}
    />
  );
}

/** "Bought in": the pack an order and a delivery are counted in. */
export function BoughtInField({
  values,
  error,
  onChange,
}: {
  values: PackValues;
  error?: string | null;
  onChange: (next: Partial<PackValues>) => void;
}) {
  const units = Number(values.unitsPerPack) || 1;
  const usual = units === 1 || USUAL_PACKS.includes(units);
  const plainLabel = !values.packLabel.trim() || values.packLabel.trim() === `Box of ${units}`;
  const [other, setOther] = useState(false);
  const options: SelectFieldOption[] = [
    { value: "1", label: boughtIn({ unit: values.unit, unitsPerPack: 1, packLabel: null }) },
    ...USUAL_PACKS.map((n) => ({ value: String(n), label: `Box of ${n} ${unitPlural(values.unit)}` })),
    ...(usual && plainLabel
      ? []
      : [
          {
            value: "own",
            label: boughtIn({ unit: values.unit, unitsPerPack: units, packLabel: values.packLabel || null }),
          },
        ]),
    { value: OTHER, label: "Another size" },
  ];
  return (
    <>
      <div className={css.select}>
        <SelectField
          label="Bought in"
          value={other ? OTHER : usual && plainLabel ? String(units) : "own"}
          options={options}
          onChange={(value) => {
            setOther(value === OTHER);
            if (value === OTHER || value === "own") return;
            onChange({ unitsPerPack: value, packLabel: value === "1" ? "" : `Box of ${value}` });
          }}
        />
      </div>
      {other ? (
        <>
          <BoxField
            label="One pack holds"
            inputMode="numeric"
            autoFocus
            value={values.unitsPerPack}
            suffix={unitPlural(values.unit)}
            error={error}
            onValue={(unitsPerPack) => onChange({ unitsPerPack })}
          />
          <BoxField
            label="Pack name"
            note="optional"
            placeholder="Carton"
            maxLength={64}
            value={values.packLabel}
            onValue={(packLabel) => onChange({ packLabel })}
          />
        </>
      ) : null}
    </>
  );
}
