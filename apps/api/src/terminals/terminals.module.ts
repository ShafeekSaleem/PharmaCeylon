import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { PricingModule } from "../pricing/pricing.module";
import { AttendanceProofsService } from "./attendance-proofs.service";
import { BusinessHoursAcknowledgements } from "./business-hours-acknowledgements.service";
import { HeldEvidenceVerifier } from "./held-evidence-verifier.service";
import { EnrollmentCodesController } from "./enrollment-codes.controller";
import { EnrollmentCodesService } from "./enrollment-codes.service";
import { LocalAttendanceVerifier } from "./local-attendance.verifier";
import { OfflineActivationController } from "./offline-activation.controller";
import { OfflineActivationClearance, OfflineActivationService } from "./offline-activation.service";
import { OfflineAssignmentController } from "./offline-assignment.controller";
import { OfflineAuthorityController } from "./offline-authority.controller";
import { CounterJournalStatusService } from "./journal/counter-journal-status.service";
import { OfflineJournalController } from "./journal/offline-journal.controller";
import { OfflineJournalService } from "./journal/offline-journal.service";
import { SupportEvidenceReconciler } from "./journal/support-evidence";
import { OfflineJournalRecoveriesController } from "./journal/journal-recoveries.controller";
import { OfflineJournalRecoveryController } from "./journal/journal-recovery.controller";
import { OfflineJournalRecoveryService } from "./journal/journal-recovery.service";
import { OfflineCounterRestoreController } from "./journal/counter-restore.controller";
import { OfflineCounterRestoreService } from "./journal/counter-restore.service";
import { OfflineCounterRestoresController } from "./journal/counter-restores.controller";
import { OfflineAssignmentService } from "./offline-assignment.service";
import { OfflineSupportRecords } from "./offline-support-records.service";
import { OperatingHoursEvidence } from "./operating-hours.evidence";
import { PinAlerts } from "./pin-alerts.service";
import { LostDeviceAlerts } from "./lost-device-alerts.service";
import { OfflineCounterCardService } from "./offline-counter-card.service";
import { DesktopReleaseController } from "./desktop-release.controller";
import { PinSignInService } from "./pin-sign-in.service";
import { StaffCredentialsService } from "./staff-credentials.service";
import { TerminalEnrollmentController } from "./terminal-enrollment.controller";
import { TerminalEnrollmentService } from "./terminal-enrollment.service";
import { TerminalTrustService } from "./terminal-trust.service";
import { TillShiftsController } from "./shifts/till-shifts.controller";
import { TillShiftsService } from "./shifts/till-shifts.service";
import { LoyaltyModule } from "../loyalty/loyalty.module";

@Module({
  imports: [AuthModule, NotificationsModule, PricingModule, LoyaltyModule],
  controllers: [
    OfflineAssignmentController,
    OfflineAuthorityController,
    OfflineJournalController,
    OfflineJournalRecoveryController,
    OfflineJournalRecoveriesController,
    OfflineCounterRestoreController,
    OfflineCounterRestoresController,
    OfflineActivationController,
    TerminalEnrollmentController,
    DesktopReleaseController,
    EnrollmentCodesController,
    TillShiftsController,
  ],
  providers: [
    LocalAttendanceVerifier,
    TerminalTrustService,
    OperatingHoursEvidence,
    BusinessHoursAcknowledgements,
    OfflineSupportRecords,
    HeldEvidenceVerifier,
    OfflineAssignmentService,
    AttendanceProofsService,
    TerminalEnrollmentService,
    StaffCredentialsService,
    PinSignInService,
    PinAlerts,
    LostDeviceAlerts,
    OfflineCounterCardService,
    EnrollmentCodesService,
    OfflineActivationClearance,
    OfflineActivationService,
    TillShiftsService,
    OfflineJournalService,
    SupportEvidenceReconciler,
    OfflineJournalRecoveryService,
    OfflineCounterRestoreService,
    CounterJournalStatusService,
  ],
  exports: [
    TerminalTrustService,
    TerminalEnrollmentService,
    LocalAttendanceVerifier,
    OperatingHoursEvidence,
    BusinessHoursAcknowledgements,
    OfflineSupportRecords,
    HeldEvidenceVerifier,
    OfflineAssignmentService,
    PinAlerts,
    TillShiftsService,
  ],
})
export class TerminalsModule {}
