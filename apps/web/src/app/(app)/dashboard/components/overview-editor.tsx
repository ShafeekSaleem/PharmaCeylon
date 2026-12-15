"use client";
import { useState } from "react";
import { IconChevronUp, IconChevronDown } from "@/components/icons";
import {
  available,
  catalog,
  defaults,
  pack,
  type OverviewLayout,
  type WidgetId,
} from "../lib/overview-layout";
import css from "./management.module.css";
export function OverviewEditor({
  current,
  allowed = available(current),
  initial,
  onSave,
  onClose,
}: {
  current: boolean;
  allowed?: WidgetId[];
  initial: OverviewLayout;
  onSave: (next: OverviewLayout) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [query, setQuery] = useState("");
  const [error, setError] = useState(false);
  const { order, wide } = draft;
  const results = [
    ...order,
    ...allowed.filter((id) => !order.includes(id)),
  ].filter((id) =>
    catalog[id].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
  );
  function move(index: number, step: number) {
    const next = [...order];
    const [id] = next.splice(index, 1);
    next.splice(index + step, 0, id);
    setDraft({ ...draft, order: next });
  }
  function toggle(id: WidgetId) {
    setDraft({
      ...draft,
      order: order.includes(id)
        ? order.filter((x) => x !== id)
        : [...order, id],
      wide: wide.filter((x) => x !== id),
    });
  }
  return (
    <div className={css.editor}>
      <p>
        {current ? "Current branch" : "All branches"} · Saved on this device
      </p>
      <input
        type="search"
        aria-label="Search widgets"
        placeholder="Search widgets"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {results.map((id) => {
        const [label, description] = catalog[id],
          index = order.indexOf(id);
        return (
          <div className={css.choice} key={id}>
            <label>
              <input
                type="checkbox"
                checked={index >= 0}
                onChange={() => toggle(id)}
              />
              <span>
                <strong>{label}</strong>
                <small>{description}</small>
              </span>
            </label>
            {index >= 0 && (
              <>
                <button
                  aria-label={"Full width for " + label}
                  aria-pressed={wide.includes(id)}
                  onClick={() =>
                    setDraft({
                      ...draft,
                      wide: wide.includes(id)
                        ? wide.filter((x) => x !== id)
                        : [...wide, id],
                    })
                  }
                >
                  Full width
                </button>
                <button
                  aria-label={"Move " + label + " up"}
                  disabled={!index}
                  onClick={() => move(index, -1)}
                >
                  <IconChevronUp size={14} />
                </button>
                <button
                  aria-label={"Move " + label + " down"}
                  disabled={index === order.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <IconChevronDown size={14} />
                </button>
              </>
            )}
          </div>
        );
      })}
      {!query && !order.includes("connectivity") && (
        <label>
          <input
            type="checkbox"
            checked={draft.footer}
            onChange={() => setDraft({ ...draft, footer: !draft.footer })}
          />
          Counter summary strip
        </label>
      )}
      {!results.length && <p>No matching widgets</p>}
      <div aria-live="polite">
        <strong>Layout preview</strong>
        {pack(draft).map((group) => (
          <div className={css.preview} key={group[0]}>
            {group.map((id) => (
              <span key={id}>{catalog[id][0]}</span>
            ))}
          </div>
        ))}
        {!order.length && <p>Key figures only</p>}
        {draft.footer && !order.includes("connectivity") && (
          <small>Counter summary strip</small>
        )}
      </div>
      {error && (
        <p role="alert">
          Could not save on this device. Check browser storage and try again.
        </p>
      )}
      <div className={css.controls}>
        <button
          onClick={() => {
            setQuery("");
            setDraft(defaults(current));
          }}
        >
          Restore defaults
        </button>
        <button onClick={onClose}>Cancel</button>
        <button
          onClick={() => {
            try {
              onSave(draft);
            } catch {
              setError(true);
            }
          }}
        >
          Save layout
        </button>
      </div>
    </div>
  );
}
