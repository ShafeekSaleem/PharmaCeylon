import { escapeHtml, type OutgoingEmail } from "../send-email";
import { button, layout, paragraph, textFooter } from "./layout";

/**
 * W3 #65: sales happen on the desktop app, PharmaCeylon POS, not in the browser. Plain text with
 * no markup or user input, so the same sentence goes in the text and HTML parts.
 */
export const DESKTOP_APP_OWNER_TEXT =
  "Counter sales run on PharmaCeylon POS, the Windows app. Once your pharmacy is set up, download it from Settings → Counters and install it on each counter computer.";
export const DESKTOP_APP_STAFF_TEXT =
  "If you work at the counter, you will sign in to PharmaCeylon POS, the Windows app on the pharmacy's counter computer, with this email and password, then choose your PIN there.";

/** Footer for emails about someone's own account: they come whatever the email settings say. */
const ACCOUNT_FOOTER =
  "You received this email because of activity on your PharmaCeylon account. Account and security emails are always sent.";

export function ownerVerificationEmail(
  webUrl: string,
  input: { email: string; firstName: string; code: string },
): OutgoingEmail {
  const verifyUrl = `${webUrl}/verify-email`;
  return {
    to: input.email,
    subject: "Verify your PharmaCeylon account",
    consoleLine: `Owner verification code for ${input.email}: ${input.code}`,
    label: "Verification",
    text:
      `Hi ${input.firstName},\n\nYour PharmaCeylon verification code is ${input.code}.\n\n` +
      `Enter it at ${verifyUrl}. This code expires soon. If you did not request it, ignore this email.\n\n` +
      DESKTOP_APP_OWNER_TEXT +
      textFooter(ACCOUNT_FOOTER),
    html: layout({
      footer: ACCOUNT_FOOTER,
      bodyHtml:
        `<p>Hi ${escapeHtml(input.firstName)},</p>` +
        paragraph("Use this verification code to continue setting up your pharmacy:") +
        `<p style="font-size:32px;font-weight:700;letter-spacing:8px">${escapeHtml(input.code)}</p>` +
        `<p>Enter it at <a href="${verifyUrl}">PharmaCeylon</a>. This code expires soon.</p>` +
        paragraph("If you did not request it, ignore this email.") +
        // Trusted constant, kept unescaped so the text and HTML parts match word for word.
        `<p>${DESKTOP_APP_OWNER_TEXT}</p>`,
    }),
  };
}

export function staffInvitationEmail(
  webUrl: string,
  input: { email: string; fullName: string; pharmacyName: string; invitedByName: string; token: string },
): OutgoingEmail {
  const invitationUrl = `${webUrl}/invite/${encodeURIComponent(input.token)}`;
  const footer = `${input.invitedByName} invited this address to ${input.pharmacyName}. If you weren't expecting it, you can ignore this email.`;
  return {
    to: input.email,
    subject: `You’re invited to ${input.pharmacyName} on PharmaCeylon`,
    consoleLine: `Staff invitation for ${input.email}: ${invitationUrl}`,
    label: "Invitation",
    text:
      `Hi ${input.fullName},\n\n${input.invitedByName} invited you to join ${input.pharmacyName} on PharmaCeylon.\n\n` +
      `Accept your invitation: ${invitationUrl}\n\nThis invitation expires in 7 days.\n\n` +
      DESKTOP_APP_STAFF_TEXT +
      textFooter(footer),
    html: layout({
      footer,
      bodyHtml:
        `<p>Hi ${escapeHtml(input.fullName)},</p>` +
        `<p>${escapeHtml(input.invitedByName)} invited you to join <strong>${escapeHtml(input.pharmacyName)}</strong> on PharmaCeylon.</p>` +
        button(invitationUrl, "Accept invitation") +
        paragraph("This invitation expires in 7 days.") +
        // Trusted constant, kept unescaped so the text and HTML parts match word for word.
        `<p>${DESKTOP_APP_STAFF_TEXT}</p>`,
    }),
  };
}

/** Password recovery. The link is the only credential, so the copy tells a recipient who did not
 *  request it that no action is needed: their password is unchanged until the link is used. */
export function passwordResetEmail(
  webUrl: string,
  input: { email: string; fullName: string; token: string; expiresInMinutes: number },
): OutgoingEmail {
  const resetUrl = `${webUrl}/reset-password/${encodeURIComponent(input.token)}`;
  const window = `${input.expiresInMinutes} minutes`;
  const ignore = "If you did not request this, you can ignore this email — your password has not changed.";
  return {
    to: input.email,
    subject: "Reset your PharmaCeylon password",
    consoleLine: `Password reset for ${input.email}: ${resetUrl}`,
    label: "Password reset",
    text:
      `Hi ${input.fullName},\n\nWe received a request to reset your PharmaCeylon password.\n\n` +
      `Choose a new password: ${resetUrl}\n\nThis link works once and expires in ${window}.\n\n` +
      ignore +
      textFooter(ACCOUNT_FOOTER),
    html: layout({
      footer: ACCOUNT_FOOTER,
      bodyHtml:
        `<p>Hi ${escapeHtml(input.fullName)},</p>` +
        paragraph("We received a request to reset your PharmaCeylon password.") +
        button(resetUrl, "Choose a new password") +
        paragraph(`This link works once and expires in ${window}.`) +
        paragraph(ignore),
    }),
  };
}

/**
 * Sent after a password change or a completed reset, so the account holder hears about a change
 * they did not make. Every session was already signed out, so the copy says so; it carries no
 * link that changes anything, only where to go to reset again.
 */
export function passwordChangedEmail(
  webUrl: string,
  input: { email: string; fullName: string; via: "settings" | "reset"; at: Date },
): OutgoingEmail {
  const forgotUrl = `${webUrl}/forgot-password`;
  const when = `${input.at.toISOString().slice(0, 16).replace("T", " ")} UTC`;
  const how = input.via === "reset" ? "with a password reset link" : "from your account settings";
  const notYou =
    "If you didn't do this, reset your password now and tell your pharmacy's owner, so they can check who has access.";
  return {
    to: input.email,
    subject: "Your PharmaCeylon password was changed",
    consoleLine: `Password changed email for ${input.email}`,
    label: "Password changed",
    text:
      `Hi ${input.fullName},\n\nThe password for your PharmaCeylon account was changed ${how} on ${when}. ` +
      "Every device that was signed in has been signed out.\n\n" +
      `${notYou}\n\nReset your password: ${forgotUrl}` +
      textFooter(ACCOUNT_FOOTER),
    html: layout({
      footer: ACCOUNT_FOOTER,
      bodyHtml:
        `<p>Hi ${escapeHtml(input.fullName)},</p>` +
        paragraph(
          `The password for your PharmaCeylon account was changed ${how} on ${when}. Every device that was signed in has been signed out.`,
        ) +
        paragraph(notYou) +
        button(forgotUrl, "Reset your password"),
    }),
  };
}
