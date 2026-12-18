"use client";

import css from "./customise-controls.module.css";

export type FigureChoice = { id: string; label: string };
export type SignalChoice = { key: string; label: string };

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
        <label key={slot} className={css.slot}>
          <span className={css.slotLabel}>Key figure {slot + 1}</span>
          <select
            className={css.select}
            value={id}
            onChange={(event) => {
              const next = [...value];
              next[slot] = event.target.value;
              onChange(next);
            }}
          >
            {options.map((option) => (
              <option
                key={option.id}
                value={option.id}
                disabled={option.id !== id && value.includes(option.id)}
              >
                {option.label}
              </option>
            ))}
          </select>
        </label>
      ))}
    </section>
  );
}

/** On and off switches for the signals under the key figures. */
export function SignalToggles({
  signals,
  hidden,
  onChange,
}: {
  signals: SignalChoice[];
  hidden: string[];
  onChange: (next: string[]) => void;
}) {
  return (
    <section className={css.signals} aria-labelledby="customise-signals">
      <div>
        <h2 id="customise-signals" className={css.title}>
          Stock and operations
        </h2>
        <p className={css.hint}>Always shown. Hide single signals here.</p>
      </div>
      <div className={css.toggles} role="group" aria-label="Signals to show">
        {signals.map((signal) => {
          const shown = !hidden.includes(signal.key);
          return (
            <button
              key={signal.key}
              type="button"
              className={css.toggle}
              aria-pressed={shown}
              onClick={() =>
                onChange(
                  shown
                    ? [...hidden, signal.key]
                    : hidden.filter((key) => key !== signal.key),
                )
              }
            >
              {signal.label}
              <span className={css.toggleState}>{shown ? "Shown" : "Hidden"}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** Customise bar around a card in a view laid out in columns (All branches): move it up or down
 * its column, or hide it. The card itself stays visible underneath. */
export function EditableCard({
  title,
  width,
  first,
  last,
  onMove,
  onHide,
  children,
}: {
  title: string;
  width: "wide" | "narrow";
  first: boolean;
  last: boolean;
  onMove: (step: -1 | 1) => void;
  onHide: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className={css.card}>
      <div className={css.cardBar}>
        <span className={css.cardTitle}>
          {title}
          <span className={css.width}>{width === "wide" ? "Wide" : "Narrow"}</span>
        </span>
        <span className={css.cardActions}>
          <button
            type="button"
            className={css.cardButton}
            disabled={first}
            onClick={() => onMove(-1)}
            aria-label={`Move ${title} up`}
          >
            Up
          </button>
          <button
            type="button"
            className={css.cardButton}
            disabled={last}
            onClick={() => onMove(1)}
            aria-label={`Move ${title} down`}
          >
            Down
          </button>
          <button
            type="button"
            className={css.cardButton}
            onClick={onHide}
            aria-label={`Hide ${title}`}
          >
            Hide
          </button>
        </span>
      </div>
      {children}
    </div>
  );
}

/** Hidden cards, each with a button to put it back at the end of its column. */
export function HiddenCards({
  cards,
  onShow,
}: {
  cards: Array<{ key: string; title: string; width: "wide" | "narrow" }>;
  onShow: (key: string) => void;
}) {
  if (!cards.length) return null;
  return (
    <section className={css.signals} aria-labelledby="customise-hidden">
      <div>
        <h2 id="customise-hidden" className={css.title}>
          Hidden cards
        </h2>
        <p className={css.hint}>Show a card again and it goes to the end of its column.</p>
      </div>
      <div className={css.toggles}>
        {cards.map((card) => (
          <button
            key={card.key}
            type="button"
            className={css.toggle}
            onClick={() => onShow(card.key)}
            aria-label={`Show ${card.title}`}
          >
            {card.title}
            <span className={css.toggleState}>
              {card.width === "wide" ? "Wide" : "Narrow"} · Show
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
