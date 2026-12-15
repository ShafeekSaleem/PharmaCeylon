import { Injectable, Logger, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { EmailOutboxService } from "../email/email-outbox.service";
import { publicWebUrl, sendEmail, type OutgoingEmail } from "../email/send-email";
import {
  ownerVerificationEmail,
  passwordChangedEmail,
  passwordResetEmail,
  staffInvitationEmail,
} from "../email/templates/account-emails";

export { DESKTOP_APP_OWNER_TEXT, DESKTOP_APP_STAFF_TEXT } from "../email/templates/account-emails";

/**
 * Account emails: sign-up codes, staff invitations, password resets and password-changed
 * notices. The copy lives in `email/templates/account-emails.ts`.
 *
 * With the outbox available (always, in the running API), emails that belong to a pharmacy are
 * queued so they survive a provider outage or a restart; a password reset is sent straight away,
 * because the person is waiting on the page, and only recorded. Without it (unit tests) every
 * email is sent straight away.
 */
@Injectable()
export class VerificationEmailService {
  private readonly logger = new Logger(VerificationEmailService.name);

  constructor(
    private readonly config: ConfigService,
    @Optional() private readonly outbox?: EmailOutboxService,
  ) {}

  /** Sign-up code. No pharmacy exists yet, so it is sent straight away and not recorded. */
  async sendOwnerVerification(input: { email: string; firstName: string; code: string }): Promise<void> {
    await this.deliver(ownerVerificationEmail(this.webUrl(), input));
  }

  async sendStaffInvitation(input: {
    tenantId?: string;
    email: string;
    fullName: string;
    pharmacyName: string;
    invitedByName: string;
    token: string;
  }): Promise<void> {
    const email = staffInvitationEmail(this.webUrl(), input);
    if (this.outbox && input.tenantId) {
      await this.outbox.enqueue(input.tenantId, "staff_invitation", email);
      return;
    }
    await this.deliver(email);
  }

  async sendPasswordReset(input: {
    tenantId?: string | null;
    email: string;
    fullName: string;
    token: string;
    expiresInMinutes: number;
  }): Promise<void> {
    const email = passwordResetEmail(this.webUrl(), input);
    try {
      const sent = await sendEmail(this.config, this.logger, email);
      if (this.outbox && input.tenantId) {
        await this.outbox.record(input.tenantId, "password_reset", email, { messageId: sent.messageId });
      }
    } catch (error) {
      if (this.outbox && input.tenantId) {
        await this.outbox.record(input.tenantId, "password_reset", email, { error });
      }
      throw error;
    }
  }

  /**
   * Tells the account holder their password changed. Best effort: the change already happened,
   * so a failure here is logged and never undoes it or fails the request.
   */
  async sendPasswordChanged(input: {
    tenantId?: string | null;
    email: string;
    fullName: string;
    via: "settings" | "reset";
  }): Promise<void> {
    const email = passwordChangedEmail(this.webUrl(), { ...input, at: new Date() });
    try {
      if (this.outbox && input.tenantId) {
        await this.outbox.enqueue(input.tenantId, "password_changed", email);
      } else {
        await this.deliver(email);
      }
    } catch (error) {
      this.logger.warn(
        `Password changed email could not be sent: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private webUrl(): string {
    return publicWebUrl(this.config);
  }

  private async deliver(input: OutgoingEmail): Promise<void> {
    await sendEmail(this.config, this.logger, input);
  }
}
