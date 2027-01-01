import { IconFileText } from "@/components/icons";
import css from "../customers.module.css";

/** Allergies and preferences, where staff see them before anything else. */
export function CustomerNotes({ notes }: { notes: string }) {
  return (
    <p className={css.notes}>
      <IconFileText size={16} aria-hidden />
      <span>
        <b>Notes</b> · {notes}
      </span>
    </p>
  );
}
