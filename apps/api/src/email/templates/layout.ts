import { escapeHtml } from "../send-email";

/** Brand teal, used for buttons and links in every email. */
export const BRAND_COLOR = "#0d9488";

/** A call-to-action button. `href` must already be a safe, absolute URL that we built. */
export function button(href: string, label: string): string {
  return (
    `<p><a href="${href}" style="display:inline-block;padding:12px 20px;background:${BRAND_COLOR};` +
    `color:#fff;text-decoration:none;border-radius:8px">${escapeHtml(label)}</a></p>`
  );
}

/** A paragraph of plain text, escaped. */
export function paragraph(text: string): string {
  return `<p>${escapeHtml(text)}</p>`;
}

/**
 * The shared frame for account emails: a narrow column, the PharmaCeylon name at the top and a
 * short footer saying why the email came. `bodyHtml` is trusted markup built from the helpers
 * here; every user-supplied value in it must already be escaped.
 */
export function layout(input: { bodyHtml: string; footer: string }): string {
  return (
    '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f2937;' +
    'max-width:560px;margin:0 auto;padding:24px">' +
    `<p style="font-size:18px;font-weight:700;color:${BRAND_COLOR};margin:0 0 16px">PharmaCeylon</p>` +
    input.bodyHtml +
    '<hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0 12px">' +
    `<p style="font-size:12px;color:#6b7280;margin:0">${escapeHtml(input.footer)}</p>` +
    "</div>"
  );
}

/** The plain-text part's footer, matching `layout`. */
export function textFooter(footer: string): string {
  return `\n\n--\n${footer}`;
}
