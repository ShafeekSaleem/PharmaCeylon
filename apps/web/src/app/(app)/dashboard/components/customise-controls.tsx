"use client";

import { SelectField } from "@/components/ui/select-field";
import css from "./customise-controls.module.css";

export type FigureChoice = { id: string; label: string };

/** The line at the top of a view while it is being customised. */
export function CustomiseBanner({
  view,
  otherView,
}: {
  view: string;
  otherView: string;
}) {
  return (
    <p className={css.banner} role="note">
      <strong>Customising the {view} view.</strong> {otherView} keeps its own
      layout. Your changes are saved for you only.
    </p>
  );
}

/** How the widget area lays itself out, shown under the widgets while a view is customised. */
export function LayoutNote() {
  return (
    <p className={css.layoutNote}>
      Wide widgets take 2 of the 3 parts, narrow ones take 1. Each keeps the height its
      content needs. When you move or hide one, the widgets below move up to fill the space,
      so the page never has gaps.
    </p>
  );
}

/** Four key figure slots; each picks any figure the other slots don't already show. */
export function FigureSlots({
  options,
  value,
  onChange,
}: {
  options: FigureChoice[];
  value: string[];
  onChange: (next: string[]) => void;
}) {
  return (
    <section className={css.slots} aria-label="Choose key figures">
      {value.map((id, slot) => (
        <div key={slot} className={css.slot}>
          <SelectField
            label={`Key figure ${slot + 1}`}
            value={id}
            onChange={(picked) => {
              const next = [...value];
              next[slot] = picked;
              onChange(next);
            }}
            options={options
              .filter((option) => option.id === id || !value.includes(option.id))
              .map((option) => ({ value: option.id, label: option.label }))}
            compact
            wideMenu
          />
        </div>
      ))}
    </section>
  );
}
