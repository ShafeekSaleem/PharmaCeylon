import { Prisma } from "@prisma/client";

/** How long before the offline permission ends that it becomes Daily work. */
export const OFFLINE_PERMISSION_WORK_NOTICE_MS = 2 * 3_600_000;

/**
 * W9 #71: Daily work's `offline_permission.renew` source. The branch's offline counter (P3 #49)
 * sells through an outage only on its newest signed permission, which lasts 24 hours and renews
 * whenever the counter is online with someone signed in. A permission close to its end, or past
 * it, means the counter hasn't renewed, so the next outage would stop sales. Listed while offline
 * selling is on, for the nominated counter only, and only while its key and computer are current.
 * The row goes once the counter renews, or once offline selling is switched off.
 */
export function offlinePermissionWorkSource(
  tenantId: string,
  branchId: string,
  /** The service's "now", so ending and ended are judged at the same instant as the rest. */
  now: Date,
): Prisma.Sql {
  const nowMs = now.getTime();
  return Prisma.sql`
    SELECT 'offline-permission:' || e.id, 'offline_permission.renew', 'counter',
      CASE WHEN g.ended THEN 'Offline permission has ended' ELSE 'Offline permission ends soon' END,
      concat(COALESCE(k.label, t.label), CASE WHEN g.ended
        THEN ' · can''t sell through an outage until it is online with someone signed in'
        ELSE ' · renews when it is online with someone signed in' END),
      t.label, CASE WHEN g.ended THEN 'ended' ELSE 'ending' END,
      '/settings/counters', 'Open counters',
      (to_timestamp(g.issued_ms / 1000.0) AT TIME ZONE 'UTC'),
      (to_timestamp(g.expires_ms / 1000.0) AT TIME ZONE 'UTC'),
      'Branch managers', false, false, false, CASE WHEN g.ended THEN 0 ELSE 1 END
    FROM offline_terminal_nomination n
      JOIN branch b ON b.tenant_id = n.tenant_id AND b.id = n.branch_id
      JOIN terminal_enrollment e ON e.tenant_id = n.tenant_id AND e.branch_id = n.branch_id
        AND e.id = n.enrollment_id AND e.revoked_at IS NULL
      JOIN operational_terminal t ON t.tenant_id = e.tenant_id AND t.branch_id = e.branch_id
        AND t.id = e.terminal_id AND t.retired_at IS NULL
      LEFT JOIN terminal_counter k ON k.tenant_id = e.tenant_id AND k.branch_id = e.branch_id
        AND k.id = t.register_id
      JOIN LATERAL (
        SELECT x.issued_ms, x.expires_ms,
          x.expires_ms <= ${nowMs}::bigint AS ended
        FROM (
          SELECT ("grant" -> 'payload' ->> 'issuedAt')::bigint AS issued_ms,
            ("grant" -> 'payload' ->> 'expiresAt')::bigint AS expires_ms
          FROM offline_authority_issuance i
          WHERE i.tenant_id = e.tenant_id AND i.branch_id = e.branch_id AND i.enrollment_id = e.id
          ORDER BY expires_ms DESC LIMIT 1
        ) x
      ) g ON true
    WHERE n.tenant_id = ${tenantId}::uuid AND n.branch_id = ${branchId}::uuid
      AND b.counter_policy ->> 'offlineEnabled' = 'true'
      AND g.expires_ms - ${nowMs}::bigint <= ${OFFLINE_PERMISSION_WORK_NOTICE_MS}::bigint`;
}
