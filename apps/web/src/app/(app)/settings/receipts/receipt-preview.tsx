"use client";

import { formatDisplayDate } from "@pharmaceylon/shared";
import type { TenantSettings } from "../lib/tenant-settings";
import type { TenantProfile } from "../tenant-profile/types";
import rc from "./receipts.module.css";

type Props = {
  settings: TenantSettings;
  profile: Pick<TenantProfile, "displayName" | "logoUrl" | "addressLine1" | "city" | "phone"> | null;
};

/** A sample sale drawn with the receipt settings as they stand in the form, saved or not. */
export function ReceiptPreview({ settings, profile }: Props) {
  const paper = settings.receiptPaperSize;
  const paperClass = paper === "58mm" ? rc.paper58 : paper === "a4" ? rc.paperA4 : "";
  const address = [profile?.addressLine1, profile?.city].filter(Boolean).join(", ");
  const label = paper === "a4" ? "A4" : paper.replace("mm", " mm");
  return (
    <div className={rc.previewWrap} aria-label="Receipt preview" role="figure">
      <span className={rc.previewLabel}>Preview · {label}</span>
      <div className={`${rc.paper} ${paperClass}`}>
        <div className={rc.center}>
          {settings.receiptShowLogo ? (
            <div className={rc.logo}>
              {/* A plain <img>, like the printed receipt: nothing to optimise in a preview. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {profile?.logoUrl ? <img src={profile.logoUrl} alt="" /> : "Logo"}
            </div>
          ) : null}
          <div className={rc.brand}>{profile?.displayName ?? "Your pharmacy"}</div>
          {address ? <div>{address}</div> : null}
          {profile?.phone ? <div>{profile.phone}</div> : null}
          {settings.receiptHeaderText?.trim() ? <div>{settings.receiptHeaderText.trim()}</div> : null}
        </div>
        <hr className={rc.rule} />
        <div>R-000123 · {formatDisplayDate(new Date())} 10:42</div>
        {settings.receiptShowStaffName ? <div>Cashier: Sachini R.</div> : null}
        <hr className={rc.rule} />
        <div className={rc.line}>
          <span>2 x Paracetamol 500mg</span>
          <span>240.00</span>
        </div>
        <div className={rc.line}>
          <span>1 x Cetirizine 10mg</span>
          <span>120.00</span>
        </div>
        <hr className={rc.rule} />
        <div className={`${rc.line} ${rc.total}`}>
          <span>TOTAL Rs</span>
          <span>360.00</span>
        </div>
        {settings.receiptShowVatBreakdown ? (
          <div className={`${rc.line} ${rc.muted}`}>
            <span>incl. VAT 18%</span>
            <span>54.92</span>
          </div>
        ) : null}
        <div className={rc.line}>
          <span>Cash</span>
          <span>500.00</span>
        </div>
        <div className={rc.line}>
          <span>Change</span>
          <span>140.00</span>
        </div>
        {settings.receiptShowLoyaltyPoints ? (
          <div className={rc.rewards} aria-label="Loyalty points box">
            <div className={rc.center}>Rewards</div>
            <div className={rc.line}>
              <span>Tier</span>
              <span>Gold</span>
            </div>
            <div className={rc.line}>
              <span>Points earned</span>
              <span>+3</span>
            </div>
            <div className={rc.line}>
              <span>New balance</span>
              <span>1,203</span>
            </div>
            <div className={rc.line}>
              <span>Member</span>
              <span>077***4521</span>
            </div>
          </div>
        ) : null}
        {settings.receiptFooterText?.trim() ? (
          <>
            <hr className={rc.rule} />
            <div className={rc.center}>{settings.receiptFooterText.trim()}</div>
          </>
        ) : null}
      </div>
    </div>
  );
}
