import { PaymentMethod } from "@prisma/client";

/** The methods a refund may be sent to. Points go back as points on their own (C1 #397). */
export const REFUND_METHODS: readonly PaymentMethod[] = Object.values(PaymentMethod).filter(
  (method) => method !== PaymentMethod.loyalty_points,
);
