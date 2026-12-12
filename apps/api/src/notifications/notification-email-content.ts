import type { NotificationCategory } from "@prisma/client";
import { escapeHtml, type OutgoingEmail } from "../email/send-email";

/** Plain names for each category, matching Settings › Notifications. */
export const CATEGORY_LABEL: Record<NotificationCategory, string> = {
  inventory: "Low stock",
  expiry: "Expiry",
  purchasing: "Purchase orders",
  transfers: "Transfers",
  stocktakes: "Stocktakes",
  sales: "Sales and refunds",
  compliance: "Staff and roles",
  system: "Branch and pharmacy settings",
};

export type EmailItem = {
  title: string;
  message: string;
  branchName: string | null;
  /** A path in the web app, such as /transfers/123. */
  actionHref: string | null;
};

const BUTTON =
  "display:inline-block;padding:10px 18px;background:#0d9488;color:#fff;text-decoration:none;border-radius:8px";

function link(webUrl: string, href: string | null): string {
  if (!href || !href.startsWith("/") || href.startsWith("//")) return `${webUrl}/notifications`;
  return `${webUrl}${href}`;
}

function itemLine(item: EmailItem): string {
  return item.branchName ? `${item.title} (${item.branchName})` : item.title;
}

/** One email for every new critical notification a person has, sent at most once per item. */
export function criticalEmail(input: {
  to: string;
  fullName: string;
  pharmacyName: string;
  items: EmailItem[];
  webUrl: string;
}): OutgoingEmail {
  const { items, webUrl } = input;
  const subject =
    items.length === 1
      ? `Needs attention: ${items[0].title}`
      : `${items.length} things need attention at ${input.pharmacyName}`;
  const settingsUrl = `${webUrl}/settings/notifications`;
  const text =
    `Hi ${input.fullName},\n\n` +
    items
      .map(
        (item) =>
          `- ${itemLine(item)}\n` +
          (item.message ? `  ${item.message}\n` : "") +
          `  ${link(webUrl, item.actionHref)}`,
      )
      .join("\n\n") +
    `\n\nAll notifications: ${webUrl}/notifications\n` +
    `Choose which emails you get: ${settingsUrl}`;
  const html =
    `<p>Hi ${escapeHtml(input.fullName)},</p>` +
    `<p>${items.length === 1 ? "This needs" : "These need"} attention at ${escapeHtml(input.pharmacyName)}:</p>` +
    items
      .map(
        (item) =>
          `<div style="border-left:4px solid #dc2626;padding:4px 12px;margin:12px 0">` +
          `<p style="margin:0;font-weight:600">${escapeHtml(itemLine(item))}</p>` +
          (item.message ? `<p style="margin:4px 0">${escapeHtml(item.message)}</p>` : "") +
          `<p style="margin:4px 0"><a href="${escapeHtml(link(webUrl, item.actionHref))}">Open</a></p></div>`,
      )
      .join("") +
    `<p><a href="${webUrl}/notifications" style="${BUTTON}">See all notifications</a></p>` +
    `<p style="color:#56617a;font-size:13px">You get this because critical alerts are on for you. <a href="${settingsUrl}">Choose which emails you get</a>.</p>`;
  return {
    to: input.to,
    subject,
    text,
    html,
    label: "Notification",
    headers: { "List-Unsubscribe": `<${settingsUrl}>` },
    consoleLine: `Critical notification email for ${input.to}: ${items.map((item) => item.title).join("; ")}`,
  };
}

export type DigestBranchFigures = {
  branchName: string;
  salesCount: number;
  salesTotal: number;
  refundsCount: number;
  refundsTotal: number;
};

export type DigestWaiting = {
  category: NotificationCategory;
  count: number;
};

export function formatRupees(amount: number): string {
  return `Rs ${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** The daily summary: the day's sales and refunds where the person may see them, and what is
 *  still waiting for them. */
export function digestEmail(input: {
  to: string;
  fullName: string;
  pharmacyName: string;
  /** Shown as written, e.g. "Thu 11 Dec". */
  dayLabel: string;
  figures: DigestBranchFigures[];
  waiting: DigestWaiting[];
  topItems: EmailItem[];
  webUrl: string;
  /** A Monday-to-Sunday summary rather than one day. */
  weekly?: boolean;
}): OutgoingEmail {
  const { webUrl } = input;
  const kind = input.weekly ? "weekly" : "daily";
  const waitingTotal = input.waiting.reduce((sum, row) => sum + row.count, 0);
  const subject = `${input.pharmacyName} summary for ${input.dayLabel}`;
  const figureText = input.figures
    .map(
      (row) =>
        `${row.branchName}: ${row.salesCount} sales, ${formatRupees(row.salesTotal)}; ` +
        `${row.refundsCount} refunds, ${formatRupees(row.refundsTotal)}`,
    )
    .join("\n");
  const waitingText =
    waitingTotal === 0
      ? "Nothing is waiting for you."
      : input.waiting.map((row) => `${CATEGORY_LABEL[row.category]}: ${row.count}`).join("\n");
  const topText = input.topItems.map((item) => `- ${itemLine(item)}`).join("\n");
  const text =
    `Hi ${input.fullName},\n\nHere is ${input.dayLabel} at ${input.pharmacyName}.\n\n` +
    (figureText ? `Sales and refunds\n${figureText}\n\n` : "") +
    `Waiting for you\n${waitingText}\n` +
    (topText ? `\n${topText}\n` : "") +
    `\nAll notifications: ${webUrl}/notifications\n` +
    `Turn this summary off: ${webUrl}/settings/notifications`;

  const cell = "padding:6px 10px;border-bottom:1px solid #edf0f4;text-align:left";
  const figureHtml = input.figures.length
    ? `<h3 style="margin:16px 0 6px">Sales and refunds</h3>` +
      `<table style="border-collapse:collapse"><tr><th style="${cell}">Branch</th><th style="${cell}">Sales</th><th style="${cell}">Refunds</th></tr>` +
      input.figures
        .map(
          (row) =>
            `<tr><td style="${cell}">${escapeHtml(row.branchName)}</td>` +
            `<td style="${cell}">${row.salesCount} · ${formatRupees(row.salesTotal)}</td>` +
            `<td style="${cell}">${row.refundsCount} · ${formatRupees(row.refundsTotal)}</td></tr>`,
        )
        .join("") +
      `</table>`
    : "";
  const waitingHtml =
    `<h3 style="margin:16px 0 6px">Waiting for you</h3>` +
    (waitingTotal === 0
      ? "<p>Nothing is waiting for you.</p>"
      : `<ul>${input.waiting
          .map((row) => `<li>${escapeHtml(CATEGORY_LABEL[row.category])}: ${row.count}</li>`)
          .join("")}</ul>`) +
    (input.topItems.length
      ? `<ul>${input.topItems
          .map(
            (item) =>
              `<li><a href="${escapeHtml(link(webUrl, item.actionHref))}">${escapeHtml(itemLine(item))}</a></li>`,
          )
          .join("")}</ul>`
      : "");
  const html =
    `<p>Hi ${escapeHtml(input.fullName)},</p>` +
    `<p>Here is ${escapeHtml(input.dayLabel)} at ${escapeHtml(input.pharmacyName)}.</p>` +
    figureHtml +
    waitingHtml +
    `<p><a href="${webUrl}/notifications" style="${BUTTON}">Open notifications</a></p>` +
    `<p style="color:#56617a;font-size:13px">You asked for a ${kind} summary. <a href="${webUrl}/settings/notifications">Turn it off or change the time</a>.</p>`;
  return {
    to: input.to,
    subject,
    text,
    html,
    label: input.weekly ? "Weekly summary" : "Daily summary",
    headers: { "List-Unsubscribe": `<${webUrl}/settings/notifications>` },
    consoleLine: `${input.weekly ? "Weekly" : "Daily"} summary for ${input.to} (${input.dayLabel}): ${waitingTotal} waiting`,
  };
}
