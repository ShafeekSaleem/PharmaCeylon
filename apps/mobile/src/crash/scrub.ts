import type { Breadcrumb, ErrorEvent } from "@sentry/react-native";

/**
 * Crash reports (M2 #398 Phase 4) say what broke, never whose business it was. The phone shows
 * sales, refunds and customers' names, so before a report leaves the phone it loses everything
 * that could carry them: who was signed in, request bodies and addresses' query strings, console
 * lines, and any long number or email address inside an error message. What stays is enough to
 * fix the bug: the error's type, a masked message, the stack, the screen and the phone model.
 */

const EMAIL = /[^\s@"'<>()]+@[^\s@"'<>()]+\.[A-Za-z]{2,}/g;
/** Amounts, phone numbers and ids: any number of three digits or more, or with a decimal part. */
const NUMBER = /\d[\d,]*\.\d+|\d{3,}(?:[\d,]*\d)?/g;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

export function maskText(text: string): string {
  return text.replace(EMAIL, "[email]").replace(UUID, "[id]").replace(NUMBER, "#");
}

/** Keeps the path of an address and drops its query string and fragment. */
export function pathOnly(url: string): string {
  const cut = url.search(/[?#]/);
  return maskText(cut === -1 ? url : url.slice(0, cut));
}

function maskValue(value: unknown): unknown {
  return typeof value === "string" ? maskText(value) : undefined;
}

export function scrubEvent(event: ErrorEvent): ErrorEvent {
  delete event.user;
  delete event.extra;
  delete event.server_name;
  if (event.request) {
    event.request = event.request.url ? { url: pathOnly(event.request.url) } : {};
  }
  if (event.message) event.message = maskText(event.message);
  if (event.logentry) {
    event.logentry = event.logentry.message ? { message: maskText(event.logentry.message) } : {};
  }
  for (const exception of event.exception?.values ?? []) {
    if (exception.value) exception.value = maskText(exception.value);
    for (const frame of exception.stacktrace?.frames ?? []) delete frame.vars;
  }
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.flatMap((crumb) => {
      const kept = scrubBreadcrumb(crumb);
      return kept ? [kept] : [];
    });
  }
  return event;
}

/**
 * Console lines can print anything, so they are dropped. Network calls keep their method, path
 * and status; screen changes keep the screen's path; anything else keeps a masked message.
 */
export function scrubBreadcrumb(crumb: Breadcrumb): Breadcrumb | null {
  if (crumb.category === "console") return null;
  const kept: Breadcrumb = {
    type: crumb.type,
    category: crumb.category,
    level: crumb.level,
    timestamp: crumb.timestamp,
  };
  if (crumb.message) kept.message = maskText(crumb.message);
  const data = crumb.data ?? {};
  if (crumb.category === "xhr" || crumb.category === "fetch") {
    kept.data = {
      method: maskValue(data.method),
      url: typeof data.url === "string" ? pathOnly(data.url) : undefined,
      status_code: typeof data.status_code === "number" ? data.status_code : undefined,
    };
  } else if (crumb.category === "navigation") {
    kept.data = {
      from: typeof data.from === "string" ? pathOnly(data.from) : undefined,
      to: typeof data.to === "string" ? pathOnly(data.to) : undefined,
    };
  }
  return kept;
}
