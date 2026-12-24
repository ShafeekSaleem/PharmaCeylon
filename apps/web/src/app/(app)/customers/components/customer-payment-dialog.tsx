"use client";

import { useEffect } from "react";
import type { RecordCustomerPaymentResult } from "@pharmaceylon/shared";
import { useCustomerProfile } from "../hooks/use-customers";
import { unpaidSales } from "../payments/payments-display";
import { TakePaymentDialog } from "../payments/take-payment-dialog";

/** Take a payment straight from a row's menu: reads what they owe first, then opens the dialog. */
export function CustomerPaymentDialog({
  customerId,
  onClose,
  onDone,
  onError,
}: {
  customerId: string;
  onClose: () => void;
  onDone: (result: RecordCustomerPaymentResult) => void;
  onError: (message: string) => void;
}) {
  const { profile, error } = useCustomerProfile(customerId);

  useEffect(() => {
    if (error) onError(error);
    // Reports each error once; the callback is read as it stands then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error]);

  if (!profile?.account) return null;
  return (
    <TakePaymentDialog
      open
      customerId={customerId}
      customerName={profile.customer.fullName}
      owes={profile.account.owes}
      sales={unpaidSales(profile.account)}
      onClose={onClose}
      onDone={onDone}
    />
  );
}
