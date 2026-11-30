import alertStyles from "@/components/alert.module.css";
import css from "../sales.module.css";

export function SalesQueueDeepLinkNotice({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss: () => void;
}) {
  return (
    <div className={css.deepLinkNotice}>
      <p className={css.muted} role="status">
        {message}
      </p>
      <button
        type="button"
        className={alertStyles.close}
        onClick={onDismiss}
        aria-label="Dismiss"
      >
        <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden width="14" height="14">
          <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
        </svg>
      </button>
    </div>
  );
}