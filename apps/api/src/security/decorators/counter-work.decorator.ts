import { SetMetadata } from "@nestjs/common";

export const COUNTER_WORK_KEY = "counterWork";

/**
 * M2 #398 Phase 3 (D6): a counter job — selling, refunding money, receiving, posting stock
 * changes, taking customer payments. The phone app is for owners and managers to read and
 * decide, so `JwtAuthGuard` refuses a phone session on these routes with `TERMINAL_REQUIRED`,
 * whatever the person's permissions. Browser and counter logins are unaffected.
 */
export const CounterWork = () => SetMetadata(COUNTER_WORK_KEY, true);
