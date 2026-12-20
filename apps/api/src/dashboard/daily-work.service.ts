import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  DEFAULT_DAILY_WORK_SNAPSHOT_CAP,
  UNSNOOZABLE_DAILY_WORK_KINDS,
  type DailyWorkBranchSummary,
  type DailyWorkDoneResponse,
  type DailyWorkKind,
  type DailyWorkItem,
  type DailyWorkResponse,
  type DailyWorkWebTaskCount,
  type ExpiryPlanResponse,
  type WorkCategory,
  type WorkFilter,
} from "@pharmaceylon/shared";
import {
  businessDateKey,
  businessToday,
  safeTimeZone,
  startOfBusinessDay,
} from "../common/business-date.util";
import { PrismaService } from "../prisma/prisma.service";
import { SetupReadinessService } from "../setup/setup-readiness.service";
import {
  isWorkspaceOwner,
  setupWorkRows,
  setupWorkSource,
  wantsSetupKinds,
} from "../setup/setup-work-source";
import { AccessService } from "../security/access.service";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { stuckJournalWorkSource } from "../terminals/journal/counter-journal-status";
import { offlinePermissionWorkSource } from "../terminals/offline-permission-work-source";
import { POS_ROLLOUT_SELECT, resolvePosRollout } from "../tenant/pos-rollout";
import {
  assertDailyWorkBranchesScopeEligible,
  branchIncludedInOverview,
  buildNotIncludedBranches,
  resolveBranchScope,
} from "./daily-work-branches-scope";
import {
  earliestDueAt,
  isWorkScopeTruncated,
  matchesOverviewFilters,
  matchesWorkFilter,
  overviewFiltersActive,
} from "./daily-work-filter";
import { counterKinds, wantedDailyWorkKinds } from "./daily-work-kinds";
import { compactSql } from "../prisma/compact-sql";
import { sortDailyWorkItems } from "./daily-work-sort";
import { DailyWorkQueryDto } from "./dto/daily-work-query.dto";
import { refundNeedsApprovalSql } from "../sales/refund-approval-queue";
import {
  collectedMoneyWorkSource,
  paymentRecoveryWorkSource,
  saleIncidentWorkSource,
} from "../sales/sales-recovery-work-sources";
import { ownerLabelsForTeamWork } from "./daily-work-team";
import {
  enrichDailyWorkItems,
  type RawDailyWorkRow,
} from "./daily-work-enrichment";
import { loadDailyWorkRequesters } from "./daily-work-requester";
import { loadDailyWorkFacts, withDailyWorkFacts } from "./daily-work-facts";
import {
  type ExpiryPlanRow,
  expiryPlanListSql,
  expiryPlanSource,
  reorderSuggestionSource,
  stockRequestSource,
} from "./daily-work-suggestions";
import { autoPrioritySql, outOfStockSellerSql, priorityRulesSql } from "./daily-work-priority-rules";
import {
  DAILY_WORK_DONE_EVENTS,
  DAILY_WORK_DONE_LIMIT,
  visibleDoneEvents,
} from "./daily-work-done";
import { canManageDailyWorkAssignment } from "./daily-work-access";
import { routineWorkSource, todoWorkSource } from "./work-todo-sources";
const PAGE_SIZE = 6;

function emptyWorkCounts(): Record<WorkFilter, number> {
  return { all: 0, mine: 0, team: 0, approvals: 0, overdue: 0, counter: 0, blocked: 0 };
}

function addWorkCounts(
  left: Record<WorkFilter, number>,
  right: Record<WorkFilter, number>,
): Record<WorkFilter, number> {
  const keys: WorkFilter[] = ["all", "mine", "team", "approvals", "overdue", "counter", "blocked"];
  return Object.fromEntries(
    keys.map((key) => [key, (left[key] ?? 0) + (right[key] ?? 0)]),
  ) as Record<WorkFilter, number>;
}

/** A read model of real workflows. No independent task-completion state to drift from stock/money. */
@Injectable()
export class DailyWorkService {
  private readonly logger = new Logger(DailyWorkService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    /** Supplies onboarding steps (W8 #70); absent in tests that read other sources only. */
    private readonly readiness?: SetupReadinessService,
  ) {}

  async get(
    user: RequestUser,
    branchId: string,
    query: DailyWorkQueryDto,
    /** Server callers (notifications) read more than a page, or only some kinds. */
    opts: {
      pageSize?: number;
      kinds?: readonly DailyWorkKind[];
      /** Return every row matching the active list filter (for cross-branch merge). */
      snapshot?: boolean;
      snapshotCap?: number;
      /** Keep tasks the viewer snoozed (look-ups by id, which must find them to un-snooze). */
      includeSnoozed?: boolean;
      /** Read the phone's short facts for the rows (default on); counts and look-ups skip it. */
      facts?: boolean;
    } = {},
  ): Promise<DailyWorkResponse> {
    const pageSize = opts.pageSize ?? query.pageSize ?? PAGE_SIZE;
    const snapshot = opts.snapshot === true;
    const snapshotCap = opts.snapshotCap ?? DEFAULT_DAILY_WORK_SNAPSHOT_CAP;
    const actor = await this.access.resolve(user, branchId);
    const branch = await this.prisma.branch.findFirst({
      where: { tenantId: user.tenantId, id: branchId },
      select: { name: true, timezone: true, createdAt: true, setupRequired: true, ...POS_ROLLOUT_SELECT },
    });
    if (!branch) throw new NotFoundException("Branch not found");
    const timezone = safeTimeZone(branch.timezone);
    const now = new Date();
    const rollout = resolvePosRollout(branch, now).state;
    const counterLive = rollout !== "not_live";
    const today = businessToday(timezone, now);
    const tenant = user.tenantId;
    const uid = user.userId;
    const teamOwnerLabels = ownerLabelsForTeamWork(
      Array.isArray(actor.roleKeys) ? actor.roleKeys : [],
    );
    const sources: Prisma.Sql[] = [];
    // A caller that wants only some kinds (the notification scan, a module's pending list) gets
    // only the sources that can produce them. Every answer is read from rows of those kinds
    // anyway (source_scope below), so the result is the same; the statement sent to the database
    // is much shorter (bandwidth on the hosted test server).
    const wanted = wantedDailyWorkKinds(opts.kinds, query.kind);
    const add = (kinds: readonly DailyWorkKind[], source: Prisma.Sql) => {
      if (!wanted || kinds.some((kind) => wanted.has(kind))) sources.push(source);
    };
    const allowed = (...keys: string[]) => keys.every((key) => actor.has(key));
    const blocked = (creator: Prisma.Sql) =>
      Prisma.sql`(NOT ${actor.canSelfApprove} AND ${creator} = ${uid}::uuid)`;
    // @db.Date deadlines are inclusive business dates, not UTC instants at midnight.
    const deadline = (date: Prisma.Sql) =>
      Prisma.sql`((${date}::date + interval '1 day' - interval '1 millisecond') AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC'`;

    if (allowed("purchasing.view")) {
      const approve = actor.has("purchasing.approve");
      const receive = actor.has("purchasing.receive");
      const manage = actor.has("purchasing.manage");
      add(["purchase_order.approve", "purchase_order.draft", "purchase_order.receive"], Prisma.sql`
        SELECT 'po:' || p.id AS id,
          CASE WHEN p.status = 'pending_approval' THEN 'purchase_order.approve' WHEN p.status = 'draft' THEN 'purchase_order.draft' ELSE 'purchase_order.receive' END AS kind,
          'purchasing' AS category,
          CASE WHEN p.status = 'pending_approval' THEN 'Review purchase order'
            WHEN p.status = 'draft' AND p.sent_back_at IS NOT NULL THEN 'Answer question on purchase order'
            WHEN p.status = 'draft' THEN 'Finish purchase order' ELSE 'Receive purchase order' END AS title,
          s.name AS detail, p.po_number AS reference, p.status::text AS status,
          '/purchasing?po=' || p.id AS href,
          CASE WHEN p.status = 'pending_approval' THEN 'Review order'
            WHEN p.status = 'draft' AND p.sent_back_at IS NOT NULL THEN 'Answer question'
            WHEN p.status = 'draft' THEN 'Continue order' ELSE 'Open receiving' END AS action,
          p.created_at AS created_at, ${deadline(Prisma.sql`p.expected_on`)} AS due_at,
          CASE WHEN p.status = 'pending_approval' THEN 'Branch approvers' WHEN p.status = 'draft' THEN u.full_name ELSE 'Receiving team' END AS owner,
          (p.status = 'draft' AND p.created_by = ${uid}::uuid) AS source_mine,
          (p.status = 'pending_approval') AS approval,
          (p.status = 'pending_approval' AND ${blocked(Prisma.sql`p.created_by`)}) AS blocked,
          CASE WHEN p.priority = 'urgent' THEN 0 WHEN p.priority = 'high' THEN 1
            WHEN p.status = 'pending_approval' AND ${outOfStockSellerSql(
              tenant,
              now,
              Prisma.sql`(SELECT i.product_id FROM purchase_order_item i WHERE i.tenant_id = p.tenant_id AND i.purchase_order_id = p.id) li`,
              Prisma.sql`p.branch_id`,
            )} THEN 1 ELSE 2 END AS priority_auto
        FROM purchase_order p JOIN supplier s ON s.id = p.supplier_id AND s.tenant_id = p.tenant_id
          JOIN app_user u ON u.id = p.created_by
        WHERE p.tenant_id = ${tenant}::uuid AND p.branch_id = ${branchId}::uuid AND (
          (${approve} AND p.status = 'pending_approval') OR
          (${manage} AND p.status = 'draft' AND p.created_by = ${uid}::uuid) OR
          (${receive} AND p.status IN ('issued', 'partially_received')))`);
      if (approve || receive)
        add(["held_delivery.approve", "held_delivery.post"], Prisma.sql`
        SELECT 'delivery:' || h.id, CASE WHEN h.status = 'approved' THEN 'held_delivery.post' ELSE 'held_delivery.approve' END, 'purchasing', CASE WHEN h.status = 'approved' THEN 'Post approved delivery' ELSE 'Review held delivery' END,
          concat(p.po_number, ' · ', array_to_string(h.reasons, ', ')), p.po_number, h.status::text,
          '/purchasing?po=' || p.id || '&held=' || h.id, CASE WHEN h.status = 'approved' THEN 'Post receipt' ELSE 'Review delivery' END, h.requested_at, NULL::timestamp,
          CASE WHEN h.status = 'approved' THEN 'Receiving team' ELSE 'Branch approvers' END, false,
          (h.status = 'awaiting_approval'), (h.status = 'awaiting_approval' AND ${blocked(Prisma.sql`h.requested_by`)}), 1
        FROM held_delivery h JOIN purchase_order p ON p.id = h.purchase_order_id AND p.tenant_id = h.tenant_id AND p.branch_id = h.branch_id
        WHERE h.tenant_id = ${tenant}::uuid AND h.branch_id = ${branchId}::uuid AND ((h.status = 'awaiting_approval' AND ${approve}) OR (h.status = 'approved' AND ${receive}))`);
      // Deliveries prepared remotely (P6): approve on the web, receive when the goods arrive.
      if (approve || receive)
        add(["prepared_receipt.approve", "prepared_receipt.post"], Prisma.sql`
        SELECT 'prepared:' || r.id, CASE WHEN r.status = 'approved' THEN 'prepared_receipt.post' ELSE 'prepared_receipt.approve' END, 'purchasing', CASE WHEN r.status = 'approved' THEN 'Receive prepared delivery' ELSE 'Review prepared delivery' END,
          concat(p.po_number, ' · ', s.name), p.po_number, r.status::text,
          '/purchasing?po=' || p.id, CASE WHEN r.status = 'approved' THEN 'Post receipt' ELSE 'Review delivery' END, r.prepared_at, ${deadline(Prisma.sql`p.expected_on`)},
          CASE WHEN r.status = 'approved' THEN 'Receiving team' ELSE 'Branch approvers' END, false,
          (r.status = 'draft'), (r.status = 'draft' AND ${blocked(Prisma.sql`r.prepared_by`)}), 1
        FROM prepared_receipt r JOIN purchase_order p ON p.id = r.purchase_order_id AND p.tenant_id = r.tenant_id AND p.branch_id = r.branch_id
          JOIN supplier s ON s.id = p.supplier_id AND s.tenant_id = p.tenant_id
        WHERE r.tenant_id = ${tenant}::uuid AND r.branch_id = ${branchId}::uuid AND p.status IN ('issued', 'partially_received')
          AND ((r.status = 'draft' AND ${approve}) OR (r.status = 'approved' AND ${receive}))`);
    }
    if (allowed("inventory.view", "inventory.write_off"))
      add(["held_adjustment.approve", "held_adjustment.post"], Prisma.sql`
      SELECT 'adjustment:' || h.id, CASE WHEN h.status = 'approved' THEN 'held_adjustment.post' ELSE 'held_adjustment.approve' END, 'inventory', CASE WHEN h.status = 'approved' THEN 'Post approved write-off' ELSE 'Review write-off request' END,
        concat(p.name, ' · ', h.qty, ' units · ', h.kind), b.batch_no, h.status::text,
        '/inventory?heldAdjustment=' || h.id, CASE WHEN h.status = 'approved' THEN 'Post write-off' ELSE 'Review write-off' END, h.requested_at, NULL::timestamp,
        'Branch approvers', false, (h.status = 'awaiting_approval'),
        (h.status = 'awaiting_approval' AND ${blocked(Prisma.sql`h.requested_by`)}),
        CASE WHEN p.is_controlled AND h.status = 'awaiting_approval' THEN 0 ELSE 1 END
      FROM held_adjustment h JOIN product p ON p.id = h.product_id AND p.tenant_id = h.tenant_id
        JOIN batch b ON b.id = h.batch_id AND b.tenant_id = h.tenant_id AND b.branch_id = h.branch_id
      WHERE h.tenant_id = ${tenant}::uuid AND h.branch_id = ${branchId}::uuid AND h.status IN ('awaiting_approval','approved')`);

    if (allowed("transfers.view"))
      add(["transfer.approve", "transfer.ship", "transfer.receive"], Prisma.sql`
      SELECT 'transfer:' || t.id,
        CASE WHEN t.status = 'requested' THEN 'transfer.approve' WHEN t.status = 'approved' THEN 'transfer.ship' ELSE 'transfer.receive' END, 'transfers',
        CASE WHEN t.status = 'requested' THEN 'Review transfer request'
          WHEN t.status = 'approved' THEN 'Dispatch approved transfer' ELSE 'Receive incoming transfer' END,
        concat(f.name, ' → ', b.name), t.transfer_number, t.status::text,
        '/transfers?transfer=' || t.id,
        CASE WHEN t.status = 'requested' THEN 'Review transfer' WHEN t.status = 'approved' THEN 'Open dispatch' ELSE 'Open receiving' END,
        t.created_at, ${deadline(Prisma.sql`t.expected_on`)},
        CASE WHEN t.status = 'requested' THEN 'Branch approvers' WHEN t.status = 'approved' THEN 'Dispatch team' ELSE 'Receiving team' END,
        false, (t.status = 'requested'), (t.status = 'requested' AND ${blocked(Prisma.sql`t.requested_by`)}),
        CASE WHEN t.status = 'requested' AND ${outOfStockSellerSql(
          tenant,
          now,
          Prisma.sql`(SELECT i.product_id FROM transfer_item i WHERE i.tenant_id = t.tenant_id AND i.transfer_id = t.id) li`,
          Prisma.sql`t.to_branch_id`,
        )} THEN 1 ELSE 2 END
      FROM transfer t JOIN branch f ON f.id = t.from_branch_id AND f.tenant_id = t.tenant_id
        JOIN branch b ON b.id = t.to_branch_id AND b.tenant_id = t.tenant_id
      WHERE t.tenant_id = ${tenant}::uuid AND (
        (t.from_branch_id = ${branchId}::uuid AND ((${actor.has("transfers.approve")} AND t.status = 'requested') OR (${actor.has("transfers.manage")} AND t.status = 'approved')))
        OR (t.to_branch_id = ${branchId}::uuid AND ${actor.has("transfers.manage")} AND t.status IN ('in_transit', 'partially_received')))`);

    if (allowed("returns.view"))
      add(["goods_return.approve", "goods_return.draft", "goods_return.complete"], Prisma.sql`
      SELECT 'return:' || r.id,
        CASE WHEN r.status = 'pending_approval' THEN 'goods_return.approve' WHEN r.status = 'draft' THEN 'goods_return.draft' ELSE 'goods_return.complete' END, 'returns',
        CASE WHEN r.status = 'pending_approval' THEN 'Review supplier return' WHEN r.status = 'draft' THEN 'Finish supplier return' ELSE 'Continue supplier return' END,
        COALESCE(s.name, 'Supplier return'), r.return_number, r.status::text, '/returns?return=' || r.id,
        CASE WHEN r.status = 'pending_approval' THEN 'Review return' ELSE 'Continue return' END,
        r.created_at, NULL::timestamp,
        CASE WHEN r.status = 'pending_approval' THEN 'Branch approvers' WHEN r.status = 'draft' THEN u.full_name ELSE 'Returns team' END,
        (r.status != 'pending_approval' AND r.requested_by = ${uid}::uuid), (r.status = 'pending_approval'),
        (r.status = 'pending_approval' AND ${blocked(Prisma.sql`r.requested_by`)}), 2
      FROM goods_return r LEFT JOIN supplier s ON s.id = r.supplier_id AND s.tenant_id = r.tenant_id
        JOIN app_user u ON u.id = r.requested_by
      WHERE r.tenant_id = ${tenant}::uuid AND r.branch_id = ${branchId}::uuid AND r.type = 'supplier' AND (
        (${actor.has("returns.approve")} AND r.status = 'pending_approval') OR
        (${actor.has("returns.process")} AND (r.status IN ('awaiting_logistics', 'in_review') OR (r.status = 'draft' AND r.requested_by = ${uid}::uuid))))`);

    if (allowed("stocktakes.use")) {
      const review = Prisma.sql`s.status IN ('submitted', 'under_review', 'approved', 'posted')`;
      const needsApproval = Prisma.sql`(s.status IN ('submitted', 'under_review') OR (s.status = 'approved' AND s.execution_approval_id IS NULL))`;
      add(["stocktake.approve", "stocktake.post", "stocktake.complete", "stocktake.count", "stocktake.prepare"], Prisma.sql`
        SELECT 'stocktake:' || s.id,
          CASE WHEN ${needsApproval} THEN 'stocktake.approve' WHEN s.status = 'approved' THEN 'stocktake.post' WHEN s.status = 'posted' THEN 'stocktake.complete'
            WHEN s.status = 'counting' THEN 'stocktake.count' ELSE 'stocktake.prepare' END, 'stocktakes',
          CASE WHEN s.status = 'approved' AND s.execution_approval_id IS NULL THEN 'Review legacy stocktake approval' WHEN s.status = 'approved' THEN 'Post approved stocktake' WHEN s.status = 'posted' THEN 'Complete posted stocktake'
            WHEN ${review} THEN 'Review stocktake' WHEN s.status = 'counting' THEN 'Continue stock count' ELSE 'Prepare stock count' END,
          concat(COALESCE(s.title, 'Stocktake'), CASE WHEN s.area_label IS NOT NULL THEN ' · ' || s.area_label ELSE '' END),
          s.stocktake_number, s.status::text, '/stocktakes/' || s.id,
          CASE WHEN ${review} THEN 'Open review' WHEN s.status = 'counting' THEN 'Resume count' ELSE 'Open stocktake' END,
          s.created_at, COALESCE(s.expected_completion_at, CASE WHEN s.status IN ('draft', 'scheduled') THEN s.scheduled_for END),
          CASE WHEN ${review} THEN COALESCE(reviewer.full_name, 'Branch reviewers') ELSE counter.full_name END,
          CASE WHEN ${review} THEN s.reviewer_id = ${uid}::uuid ELSE
            (s.counted_by = ${uid}::uuid OR EXISTS(SELECT 1 FROM stocktake_assignment a WHERE a.tenant_id = ${tenant}::uuid AND a.stocktake_id = s.id AND a.user_id = ${uid}::uuid)) END,
          (${needsApproval}) AS approval,
          (${needsApproval} AND NOT ${actor.canSelfApprove} AND (s.counted_by = ${uid}::uuid OR EXISTS(
            SELECT 1 FROM stocktake_count_entry e WHERE e.tenant_id = ${tenant}::uuid AND e.stocktake_id = s.id AND e.counted_by = ${uid}::uuid))), 2
        FROM stocktake s JOIN app_user counter ON counter.id = s.counted_by LEFT JOIN app_user reviewer ON reviewer.id = s.reviewer_id
        WHERE s.tenant_id = ${tenant}::uuid AND s.branch_id = ${branchId}::uuid AND (
          (${actor.has("stocktakes.review")} AND ${review}) OR
          (s.status IN ('draft', 'scheduled', 'counting') AND (${actor.has("stocktakes.review")} OR s.counted_by = ${uid}::uuid OR EXISTS(
            SELECT 1 FROM stocktake_assignment a WHERE a.tenant_id = ${tenant}::uuid AND a.stocktake_id = s.id AND a.user_id = ${uid}::uuid))))`);
    }
    // Refunds prepared remotely (P6): over the threshold they need an approver; once approved, or
    // under the threshold, they wait at the counter. A threshold lowered since preparation counts.
    if (actor.has("sales.refund") || actor.has("returns.approve")) {
      const needsApproval = refundNeedsApprovalSql();
      add(["sale_refund.approve", "sale_refund.execute"], Prisma.sql`
        SELECT 'refund:' || r.id, CASE WHEN ${needsApproval} THEN 'sale_refund.approve' ELSE 'sale_refund.execute' END, 'counter',
          CASE WHEN ${needsApproval} THEN 'Approve prepared refund' ELSE 'Refund the customer' END,
          concat(s.invoice_no, ' · LKR ', r.amount::text), r.request_number, r.status::text,
          CASE WHEN ${needsApproval} THEN '/sales?view=pending-approvals&request=' || r.id ELSE '/sales/' || r.sale_id END,
          CASE WHEN ${needsApproval} THEN 'Review refund' ELSE 'Open sale' END,
          r.requested_at, NULL::timestamp,
          CASE WHEN ${needsApproval} THEN 'Branch approvers' ELSE 'Counter team' END,
          (r.requested_by = ${uid}::uuid AND NOT ${needsApproval}), ${needsApproval},
          (${needsApproval} AND ${blocked(Prisma.sql`r.requested_by`)}), 1
        FROM sale_refund_request r JOIN sale s ON s.id = r.sale_id AND s.tenant_id = r.tenant_id AND s.branch_id = r.branch_id
          LEFT JOIN tenant_settings ts ON ts.tenant_id = r.tenant_id
          LEFT JOIN management_approval a ON a.tenant_id = r.tenant_id AND a.branch_id = r.branch_id AND a.id = r.execution_approval_id
        WHERE r.tenant_id = ${tenant}::uuid AND r.branch_id = ${branchId}::uuid AND r.status IN ('prepared', 'approved')
          AND ((${actor.has("returns.approve")} AND ${needsApproval}) OR (${actor.has("sales.refund")} AND NOT ${needsApproval}))`);
    }
    // Supplier cash payouts: a prepared payout waits for an approver (purchasing.approve); once
    // approved with its execution evidence it waits at the counter for someone who may pay
    // suppliers (suppliers.pay), out of the open shift's drawer.
    if (actor.has("purchasing.approve") || actor.has("suppliers.pay")) {
      add(["supplier_cash_payout.approve", "supplier_cash_payout.execute"], Prisma.sql`
        SELECT 'payout:' || p.id, CASE WHEN p.status = 'prepared' THEN 'supplier_cash_payout.approve' ELSE 'supplier_cash_payout.execute' END,
          CASE WHEN p.status = 'prepared' THEN 'purchasing' ELSE 'counter' END,
          CASE WHEN p.status = 'prepared' THEN 'Approve supplier cash payout' ELSE 'Pay the supplier from the drawer' END,
          concat(s.name, ' · LKR ', p.amount::text), p.payout_number, p.status::text,
          '/purchasing/cash-payouts?payout=' || p.id,
          CASE WHEN p.status = 'prepared' THEN 'Review payout' ELSE 'Open payout' END,
          p.requested_at, NULL::timestamp,
          CASE WHEN p.status = 'prepared' THEN 'Branch approvers' ELSE 'Counter team' END,
          (p.status = 'approved' AND p.requested_by = ${uid}::uuid), (p.status = 'prepared'),
          (p.status = 'prepared' AND ${blocked(Prisma.sql`p.requested_by`)}), 1
        FROM supplier_cash_payout p JOIN supplier s ON s.id = p.supplier_id AND s.tenant_id = p.tenant_id
        WHERE p.tenant_id = ${tenant}::uuid AND p.branch_id = ${branchId}::uuid AND (
          (${actor.has("purchasing.approve")} AND p.status = 'prepared') OR
          (${actor.has("suppliers.pay")} AND p.status = 'approved' AND p.execution_approval_id IS NOT NULL))`);
    }
    // P5 #51: offline sales whose stock waits on a case. Reviewers see open cases until a plan is
    // approved; once approved, the plan waits at the counter for someone who manages inventory.
    // An approved plan whose approval no longer holds goes back to reviewers: revoked, or another
    // case opened on one of its batches since (the only content change an approval can see).
    if (actor.has("inventory.resolve_stock_cases") || actor.has("inventory.manage")) {
      const stale = Prisma.sql`COALESCE(p.status = 'approved' AND (a.id IS NULL OR a.revoked_at IS NOT NULL OR EXISTS(
          SELECT 1 FROM offline_stock_discrepancy_line mine
            JOIN offline_stock_discrepancy_line other ON other.tenant_id = mine.tenant_id AND other.batch_id = mine.batch_id AND other.case_id <> mine.case_id
            JOIN offline_stock_discrepancy oc ON oc.tenant_id = other.tenant_id AND oc.id = other.case_id
          WHERE mine.tenant_id = c.tenant_id AND mine.case_id = c.id AND oc.opened_at > a.approved_at)), false)`;
      const ready = Prisma.sql`(COALESCE(p.status = 'approved', false) AND NOT ${stale})`;
      add(["offline_stock_case.review", "offline_stock_case.resolve"], Prisma.sql`
        SELECT 'stock_case:' || c.id, CASE WHEN ${ready} THEN 'offline_stock_case.resolve' ELSE 'offline_stock_case.review' END, 'inventory',
          CASE WHEN ${ready} THEN 'Count and settle offline sale stock' WHEN ${stale} THEN 'Approve stock case plan again'
            WHEN p.status = 'prepared' THEN 'Approve stock case plan' ELSE 'Review offline stock case' END,
          concat(s.invoice_no, ' · ', (SELECT count(*) FROM offline_stock_discrepancy_line l WHERE l.tenant_id = c.tenant_id AND l.case_id = c.id), ' batch(es) paused'),
          s.invoice_no, CASE WHEN ${stale} THEN 'changed' ELSE COALESCE(p.status::text, 'open') END, '/inventory/stock-cases?caseId=' || c.id,
          CASE WHEN ${ready} THEN 'Open case' ELSE 'Review case' END,
          c.opened_at, NULL::timestamp,
          CASE WHEN ${ready} THEN 'Counter team' ELSE 'Branch managers' END,
          COALESCE(p.requested_by = ${uid}::uuid AND ${ready}, false), NOT ${ready},
          COALESCE((p.status = 'prepared' OR ${stale}) AND ${blocked(Prisma.sql`p.requested_by`)}, false), 1
        FROM offline_stock_discrepancy c JOIN sale s ON s.id = c.sale_id AND s.tenant_id = c.tenant_id AND s.branch_id = c.branch_id
          LEFT JOIN offline_stock_resolution p ON p.tenant_id = c.tenant_id AND p.case_id = c.id AND p.status IN ('prepared', 'approved')
          LEFT JOIN management_approval a ON a.tenant_id = p.tenant_id AND a.branch_id = p.branch_id AND a.id = p.execution_approval_id
        WHERE c.tenant_id = ${tenant}::uuid AND c.branch_id = ${branchId}::uuid AND c.status = 'open'
          AND ((${actor.has("inventory.resolve_stock_cases")} AND NOT ${ready})
            OR (${actor.has("inventory.manage")} AND ${ready}))`);
    }
    // P6 #52 decision 1: the counter says an approved document doesn't match what is in front
    // of it. Listed to the document's approvers while the report is open and still about the
    // approval the document carries: approving a corrected version replaces that approval, and
    // the row goes. A transfer in is listed while it is still on the way.
    if (actor.has("purchasing.approve") || actor.has("transfers.approve")) {
      const purchasing = actor.has("purchasing.approve");
      const transfers = actor.has("transfers.approve");
      add(["counter_mismatch.review"], Prisma.sql`
        SELECT 'mismatch:' || m.id, 'counter_mismatch.review',
          CASE WHEN m.kind = 'prepared_receipt' OR m.kind = 'held_delivery' THEN 'purchasing' ELSE 'transfers' END,
          CASE WHEN m.problem = 'cannot_pick' THEN 'Counter can''t pick all of it' ELSE 'Counter says something doesn''t match' END,
          concat_ws(' · ', COALESCE(m.line_label, 'Not on the delivery note'),
            CASE m.problem WHEN 'fewer_arrived' THEN 'Fewer arrived' WHEN 'more_arrived' THEN 'More arrived'
              WHEN 'different_batch_or_expiry' THEN 'Different batch or expiry' WHEN 'damaged' THEN 'Damaged'
              WHEN 'not_on_note' THEN 'Not on the delivery note' ELSE 'Can''t pick all of it' END
              || CASE WHEN m.counted_qty IS NULL THEN '' ELSE ': ' || m.counted_qty || ' ' || COALESCE(m.count_unit, 'units') END,
            m.note),
          m.reference, m.problem::text,
          CASE WHEN m.kind = 'prepared_receipt' THEN '/purchasing?po=' || pr.purchase_order_id
            WHEN m.kind = 'held_delivery' THEN '/purchasing?po=' || hd.purchase_order_id || '&held=' || hd.id
            ELSE '/transfers?transfer=' || t.id END,
          'Review report', m.reported_at, NULL::timestamp,
          COALESCE(approver.full_name, 'Branch approvers'),
          COALESCE(a.approved_by_user_id = ${uid}::uuid, false), true,
          (m.reported_by = ${uid}::uuid AND NOT ${actor.canSelfApprove}), 0
        FROM counter_mismatch_report m
          LEFT JOIN prepared_receipt pr ON m.kind = 'prepared_receipt' AND pr.tenant_id = m.tenant_id AND pr.branch_id = m.branch_id AND pr.id = m.document_id
          LEFT JOIN held_delivery hd ON m.kind = 'held_delivery' AND hd.tenant_id = m.tenant_id AND hd.branch_id = m.branch_id AND hd.id = m.document_id
          LEFT JOIN transfer t ON (m.kind = 'transfer_ship' OR m.kind = 'transfer_receive') AND t.tenant_id = m.tenant_id AND t.id = m.document_id
          LEFT JOIN management_approval a ON a.tenant_id = m.tenant_id AND a.id = m.approval_id
          LEFT JOIN app_user approver ON approver.id = a.approved_by_user_id
        WHERE m.tenant_id = ${tenant}::uuid AND m.branch_id = ${branchId}::uuid AND m.status = 'open' AND (
          (${purchasing} AND m.kind = 'prepared_receipt' AND pr.status = 'approved' AND pr.execution_approval_id IS NOT DISTINCT FROM m.approval_id) OR
          (${purchasing} AND m.kind = 'held_delivery' AND hd.status = 'approved' AND hd.execution_approval_id IS NOT DISTINCT FROM m.approval_id) OR
          (${transfers} AND m.kind = 'transfer_ship' AND t.from_branch_id = m.branch_id AND t.status = 'approved' AND t.execution_approval_id IS NOT DISTINCT FROM m.approval_id) OR
          (${transfers} AND m.kind = 'transfer_receive' AND t.to_branch_id = m.branch_id AND t.status IN ('in_transit', 'partially_received')))`);
    }
    // P5 #51: a current counter's offline journal stopped on an entry the server rejected.
    // Nothing after it can be accepted, so its later offline sales stay off the server until the
    // entry is settled. Conflicts and revoked or retired counters are D11 recovery's (#154).
    // Shown to whoever can settle it: the same permission the review endpoints require.
    if (actor.has("sales.review_offline_entries"))
      add(["offline_journal.review"], stuckJournalWorkSource(tenant, branchId));
    // W9 #71: the offline counter's permission is ending or has ended without renewing, so the
    // next outage would stop sales. Managers see it: the Counters settings it opens are theirs.
    if (actor.has("tenant.management"))
      add(["offline_permission.renew"], offlinePermissionWorkSource(tenant, branchId, now));
    // Held bills live in the web POS. At a live branch it is hidden, so they leave the web (W9);
    // during a fallback the web POS is back and so are its holds.
    if (allowed("sales.pos_use") && rollout !== "live") {
      const pharmacist = Prisma.sql`(h.payload #>> '{meta,needsPharmacist}' = 'true' OR h.payload #>> '{meta,holdReason}' = 'awaiting_pharmacist')`;
      add(["held_sale.pharmacist_review", "held_sale.resume"], Prisma.sql`
        SELECT 'hold:' || h.id, CASE WHEN ${pharmacist} THEN 'held_sale.pharmacist_review' ELSE 'held_sale.resume' END, 'counter', CASE WHEN ${pharmacist} THEN 'Pharmacist review requested' ELSE 'Resume held bill' END,
          concat(COALESCE(h.label, h.hold_ref), ' · ', h.item_count, ' items'), h.hold_ref,
          CASE WHEN ${pharmacist} THEN 'needs_review' ELSE 'held' END,
          '/pos?panel=holds&holdId=' || h.id,
          CASE WHEN ${pharmacist} AND ${actor.has("sales.approve_controlled")} THEN 'Review hold' ELSE 'Open held bill' END,
          h.created_at, NULL::timestamp, u.full_name, (h.held_by = ${uid}::uuid), false, false,
          CASE WHEN ${pharmacist} THEN 1 ELSE 2 END
        FROM held_sale h JOIN app_user u ON u.id = h.held_by
        WHERE h.tenant_id = ${tenant}::uuid AND h.branch_id = ${branchId}::uuid AND (
          h.held_by = ${uid}::uuid OR (${actor.has("sales.approve_controlled")} AND ${pharmacist}))`);
    }
    // Staged opening stock (D-W2, #79) waits to be posted, in one go or by category.
    if (allowed("products.import"))
      add(["import_stock.post"], Prisma.sql`
      SELECT 'import:' || i.id, 'import_stock.post', 'inventory', 'Post staged opening stock',
        concat(i.filename, ' · ', (SELECT count(*) FROM jsonb_array_elements(i.staged_stock) r WHERE r->>'postedBatchId' IS NULL), ' rows to post'),
        i.filename, 'staged', '/products?importId=' || i.id, 'Open import', i.created_at, NULL::timestamp,
        COALESCE(u.full_name, 'Stock team'), (COALESCE(i.stock_staged_by, i.created_by) = ${uid}::uuid), false, false, 2
      FROM product_import i LEFT JOIN app_user u ON u.id = COALESCE(i.stock_staged_by, i.created_by)
      WHERE i.tenant_id = ${tenant}::uuid AND i.branch_id = ${branchId}::uuid AND i.stock_staged AND i.status = 'completed'
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(i.staged_stock) r WHERE r->>'postedBatchId' IS NULL)`);
    // W4 #66 / W11 #145: sales recovery tabs (same predicates as GET /sales/*-queues).
    if (actor.has("tenant.management")) {
      add(["sale_incident.review"], saleIncidentWorkSource(tenant, branchId));
      add(["payment_recovery.review"], paymentRecoveryWorkSource(tenant, branchId));
      add(["collected_money.review"], collectedMoneyWorkSource(tenant, branchId));
    }
    if (allowed("inventory.view", "inventory.quarantine"))
      add(["batch.expiry_review"], Prisma.sql`
      SELECT 'expiry:' || b.id, 'batch.expiry_review', 'inventory', CASE WHEN b.expiry_date < ${today}::date THEN 'Isolate expired stock' ELSE 'Review near-expiry batch' END,
        concat(p.name, ' · ', (bs.on_hand_qty - bs.quarantined_qty), ' units'), b.batch_no,
        CASE WHEN b.expiry_date < ${today}::date THEN 'expired' ELSE 'near_expiry' END,
        '/inventory/batches?productId=' || b.product_id ||
          CASE WHEN b.expiry_date < ${today}::date THEN '&expired=1' ELSE '&nearExpiryDays=30' END,
        'Review batch', b.created_at,
        ${deadline(Prisma.sql`b.expiry_date`)}, 'Stock team', false, false, false,
        CASE WHEN b.expiry_date < ${today}::date THEN 0 ELSE 3 END
      FROM batch b JOIN batch_stock bs ON bs.batch_id = b.id AND bs.tenant_id = b.tenant_id AND bs.branch_id = b.branch_id
        JOIN product p ON p.id = b.product_id AND p.tenant_id = b.tenant_id
      WHERE b.tenant_id = ${tenant}::uuid AND b.branch_id = ${branchId}::uuid AND NOT b.needs_expiry_review
        AND b.expiry_date <= ${today}::date + 30 AND bs.on_hand_qty > bs.quarantined_qty`);

    // Phone Work phase 3b: suggestions to start from, and other branches' stock requests.
    if (allowed("purchasing.view", "purchasing.manage"))
      add(["reorder.suggest"], reorderSuggestionSource(tenant, branchId, today, now));
    if (allowed("transfers.view", "transfers.manage"))
      add(["stock_request.respond"], stockRequestSource(tenant, branchId, today, deadline));
    if (allowed("inventory.view"))
      add(["batch.expiry_plan"], expiryPlanSource(tenant, branchId, today, now, actor.has("costs.view")));

    // Phone Work phase 4: to-dos and routine runs, marked done from Work.
    if (allowed("products.view")) {
      const manager =
        Array.isArray(user.branchRoles) && canManageDailyWorkAssignment(user, branchId, actor);
      add(["todo.do"], todoWorkSource(tenant, branchId, uid, manager));
      add(["routine.check"], routineWorkSource(tenant, branchId, uid, manager, today, timezone, deadline));
    }

    // W8 #70: required get-started steps, while the branch's setup journey is still open. The
    // readiness service owns what is done; only an owner sees them, as on the get-started page.
    if (
      this.readiness &&
      branch.setupRequired &&
      isWorkspaceOwner(user) &&
      wantsSetupKinds(opts.kinds, query.kind)
    ) {
      try {
        const setup = setupWorkSource(
          setupWorkRows(await this.readiness.get(tenant, branchId), branchId),
          branch.createdAt,
        );
        if (setup) sources.push(setup);
      } catch (error) {
        // Onboarding must never take the rest of Daily work down with it.
        this.logger.warn(`Setup steps left out of Daily work: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    if (sources.length === 0)
      return {
        items: [],
        total: 0,
        page: query.page,
        pageSize,
        counts: emptyWorkCounts(),
        categories: {},
        snoozed: 0,
        dueToday: 0,
        asOf: now.toISOString(),
        timezone,
        branchName: branch.name,
        counterLive,
      };
    const filter =
      query.filter === "mine"
        ? Prisma.sql`mine`
        : query.filter === "team"
          ? Prisma.sql`team`
          : query.filter === "approvals"
          ? Prisma.sql`approval AND NOT blocked`
          : query.filter === "overdue"
            ? Prisma.sql`overdue`
            : query.filter === "counter"
              ? Prisma.sql`place = 'counter'`
              : query.filter === "blocked"
                ? Prisma.sql`blocked`
                : Prisma.sql`true`;
    const atCounter = counterKinds(counterLive);
    const place = atCounter.length
      ? Prisma.sql`CASE WHEN kind IN (${Prisma.join(atCounter)}) THEN 'counter' ELSE 'web' END`
      : Prisma.sql`'web'`;
    const category = query.category ? Prisma.sql`category = ${query.category}` : Prisma.sql`true`;
    const term = query.q?.trim() ?? "";
    // The search follows the "Refund or invoice number" placeholder: reference and detail only. `title` is a fixed
    // per-kind phrase ("Approve prepared refund"), so matching it made "refund" or "approve" hit every row.
    // Category counts below come from source_scope, so they follow kind / q on purpose; the dashboard sends neither.
    // W11 #145: the viewer's own snoozes. `snoozed=only` lists just those. Look-ups by id and
    // module pending views (`kind`, e.g. Sales → Pending approvals) keep them: snooze hides a task
    // from Daily work, not from the module that owns the document.
    const unsnoozable = Prisma.join([...UNSNOOZABLE_DAILY_WORK_KINDS]);
    const snoozeScope = opts.includeSnoozed || (query.kind && query.snoozed !== "only")
      ? Prisma.sql`true`
      : query.snoozed === "only"
        ? Prisma.sql`snoozed`
        : Prisma.sql`NOT snoozed`;
    const sourceScope = Prisma.sql`${query.kind ? Prisma.sql`kind = ${query.kind}` : Prisma.sql`true`} AND ${
      opts.kinds
        ? opts.kinds.length
          ? Prisma.sql`kind IN (${Prisma.join([...opts.kinds])})`
          : Prisma.sql`false`
        : Prisma.sql`true`
    } AND (${term} = '' OR strpos(lower(reference), lower(${term})) > 0
      OR strpos(lower(detail), lower(${term})) > 0)`;
    const dueToday = Prisma.sql`NOT overdue AND due_at <= ${deadline(Prisma.sql`${today}`)}`;
    const deadlineFilter = query.deadline === "due"
      ? Prisma.sql` AND (overdue OR (${dueToday}))`
      : Prisma.empty;
    const rule = autoPrioritySql(now);
    // One statement: page, total and filter counts describe the same database snapshot.
    const [result] = await this.prisma.$queryRaw<
      Array<{
        items: DailyWorkResponse["items"];
        total: number;
        counts: DailyWorkResponse["counts"];
        categories: Partial<Record<WorkCategory, number>>;
        snoozed: number;
        dueToday: number;
      }>
    >(compactSql(Prisma.sql`
      WITH work (id, kind, category, title, detail, reference, status, href, action, created_at, due_at, owner, source_mine, approval, blocked, priority_auto)
        AS (${Prisma.join(sources, " UNION ALL ")}),
      rules AS (${priorityRulesSql(tenant)}),
      joined AS (
        SELECT w.id, w.kind, w.category, w.title, w.detail, w.reference, w.status, w.href, w.action, w.created_at,
          -- Phase 2: a due time set with the assignment counts like the document's own; the earlier wins.
          LEAST(w.due_at, s.due_at) AS due_at,
          w.owner, w.source_mine, w.approval, w.blocked,
          ${rule.priority} AS priority_auto, ${rule.reason} AS priority_auto_reason,
          s.note AS assignment_note, s.due_at AS assignment_due_at,
          s.assignee_user_id, s.assigned_by_user_id, s.assigned_at,
          s.priority_override AS priority_override_level, s.priority_reason, s.priority_set_by AS priority_set_by_user_id,
          s.priority_set_at,
          COALESCE(s.version, 0) AS assignment_version,
          COALESCE(s.priority_override, ${rule.priority}) AS priority,
          -- Rows nobody has assigned have no state row, so s.* is NULL: COALESCE keeps mine/team
          -- two-valued (NOT NULL is NULL, which used to leave every unassigned row out of Team).
          COALESCE(s.assignee_user_id = ${uid}::uuid OR (s.assignee_user_id IS NULL AND w.source_mine), false) AS mine,
          COALESCE(NOT w.blocked AND NOT COALESCE(s.assignee_user_id = ${uid}::uuid OR (s.assignee_user_id IS NULL AND w.source_mine), false) AND (
            (s.assignee_user_id IS NULL AND w.owner = ANY(${teamOwnerLabels}::text[]))
            OR (s.assignee_user_id IS NOT NULL AND s.assignee_user_id <> ${uid}::uuid AND s.assigned_by_user_id = ${uid}::uuid)
          ), false) AS team
        FROM work w CROSS JOIN rules r
        LEFT JOIN daily_work_item_state s
          ON s.tenant_id = ${tenant}::uuid AND s.branch_id = ${branchId}::uuid AND s.item_id = w.id
      ),
      classified AS (SELECT *, COALESCE(due_at <= ${now}::timestamp, false) AS overdue, ${place} AS place FROM joined),
      marked AS (
        SELECT c.*, z.until AS snoozed_until,
          COALESCE(z.until > ${now}::timestamp AND NOT c.blocked AND NOT c.overdue AND c.kind NOT IN (${unsnoozable}), false) AS snoozed
        FROM classified c
        LEFT JOIN daily_work_snooze z ON z.tenant_id = ${tenant}::uuid AND z.branch_id = ${branchId}::uuid
          AND z.item_id = c.id AND z.user_id = ${uid}::uuid
      ),
      source_scope AS (SELECT * FROM marked WHERE ${sourceScope} AND ${snoozeScope}),
      scoped AS (SELECT * FROM source_scope WHERE ${category}),
      filtered AS (SELECT * FROM scoped WHERE ${filter}${deadlineFilter}),
      page AS (SELECT * FROM filtered ORDER BY blocked ASC, overdue DESC, priority, (approval AND NOT blocked) DESC,
        mine DESC NULLS LAST, due_at ASC NULLS LAST, created_at, id
        LIMIT ${snapshot ? snapshotCap : pageSize} OFFSET ${snapshot ? 0 : (query.page - 1) * pageSize})
      SELECT COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', id, 'kind', kind, 'where', place, 'category', category, 'title', title, 'detail', detail, 'reference', reference, 'status', status,
        'href', href, 'action', CASE WHEN blocked THEN 'View request' WHEN place = 'counter' THEN 'View details' ELSE action END,
        'createdAt', to_char(created_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'dueAt', CASE WHEN due_at IS NULL THEN NULL ELSE to_char(due_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
        'owner', CASE WHEN blocked THEN 'Another approver needed' ELSE owner END,
        'mine', COALESCE(mine, false), 'team', COALESCE(team, false), 'approval', approval, 'blocked', blocked, 'overdue', overdue,
        'priority', priority, 'priorityAuto', priority_auto,
        'assigneeUserId', assignee_user_id, 'assignedByUserId', assigned_by_user_id,
        'assignedAt', CASE WHEN assigned_at IS NULL THEN NULL ELSE to_char(assigned_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
        'priorityOverrideLevel', priority_override_level, 'priorityReason', priority_reason,
        'prioritySetByUserId', priority_set_by_user_id,
        'prioritySetAt', CASE WHEN priority_set_at IS NULL THEN NULL ELSE to_char(priority_set_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
        'assignmentVersion', assignment_version,
        'assignmentNote', assignment_note,
        'assignmentDueAt', CASE WHEN assignment_due_at IS NULL THEN NULL ELSE to_char(assignment_due_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
        'priorityAutoReason', priority_auto_reason,
        'snoozedUntil', CASE WHEN snoozed THEN to_char(snoozed_until, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') ELSE NULL END
      )) FROM page), '[]'::jsonb) AS items,
      (SELECT count(*)::int FROM filtered) AS total,
      (SELECT jsonb_build_object('all', count(*), 'mine', count(*) FILTER (WHERE mine), 'team', count(*) FILTER (WHERE team),
        'approvals', count(*) FILTER (WHERE approval AND NOT blocked), 'overdue', count(*) FILTER (WHERE overdue),
        'counter', count(*) FILTER (WHERE place = 'counter'),
        'blocked', count(*) FILTER (WHERE blocked)) FROM scoped) AS counts,
      COALESCE((SELECT jsonb_object_agg(category, n) FROM (SELECT category, count(*)::int n FROM source_scope GROUP BY category) c), '{}'::jsonb) AS categories,
      (SELECT count(*)::int FROM marked WHERE snoozed AND ${sourceScope}) AS snoozed,
      (SELECT count(*)::int FROM scoped WHERE ${dueToday}) AS "dueToday"`));
    const items = await this.hydrateItems(
      result.items as RawDailyWorkRow[],
      user,
      branchId,
      actor,
    );
    const facts =
      opts.facts === false
        ? new Map<string, string[]>()
        : await loadDailyWorkFacts(this.prisma, tenant, items, actor.has("costs.view"));
    const enrichedItems = items.map((item) =>
      withDailyWorkFacts(enrichCounterExecution(item), facts),
    );
    const truncated =
      snapshot &&
      isWorkScopeTruncated(
        enrichedItems.length,
        result.counts[query.filter],
        enrichedItems.length,
        result.total,
      );
    return {
      ...result,
      items: enrichedItems,
      page: snapshot ? 1 : query.page,
      pageSize: snapshot ? enrichedItems.length : pageSize,
      asOf: now.toISOString(),
      timezone,
      branchName: branch.name,
      counterLive,
      ...(truncated ? { truncated: true } : {}),
    };
  }

  async getBranchesScope(
    user: RequestUser,
    activeBranchId: string,
    query: DailyWorkQueryDto,
    opts: { snapshotCap?: number } = {},
  ): Promise<DailyWorkResponse> {
    assertDailyWorkBranchesScopeEligible(user);
    const pageSize = query.pageSize ?? PAGE_SIZE;
    const snapshotCap = opts.snapshotCap ?? DEFAULT_DAILY_WORK_SNAPSHOT_CAP;
    const branches = await this.prisma.branch.findMany({
      where: { tenantId: user.tenantId, isActive: true },
      select: { id: true, name: true, timezone: true },
    });
    const branchNames = new Map(branches.map((row) => [row.id, row.name]));
    const branchTimezones = new Map(branches.map((row) => [row.id, row.timezone]));
    const tenantBranchIds = new Set(branches.map((row) => row.id));
    const { included: scopedIds } = resolveBranchScope(
      user,
      tenantBranchIds,
      query.branchIds,
    );

    const notIncluded = buildNotIncludedBranches(user, tenantBranchIds, branchNames);

    const summaries: DailyWorkBranchSummary[] = [];
    const mergedItems: DailyWorkResponse["items"] = [];
    let mergedCounts = emptyWorkCounts();
    const mergedCategories: Partial<Record<WorkCategory, number>> = {};
    let latestAsOf = new Date(0).toISOString();
    const listFilter = query.filter;
    const overviewFilters = {
      modules: query.modules,
      stages: query.stages,
      urgencies: query.urgencies,
    };
    const narrowing = overviewFiltersActive(overviewFilters);
    // Rows the active view chip matched before the Module/Stage/Urgency filters, so a narrowed
    // list is not mistaken for a capped one.
    let loadedForFilter = 0;
    let dueTotal = 0;

    for (const branchId of scopedIds) {
      if (!branchIncludedInOverview(user, branchId)) {
        continue;
      }
      try {
        const snapshot = await this.get(
          user,
          branchId,
          { ...query, filter: query.deadline === "due" ? listFilter : "all", page: 1 },
          { snapshot: true, snapshotCap },
        );
        const expected = query.deadline === "due"
          ? snapshot.total
          : snapshot.counts[listFilter];
        dueTotal += snapshot.dueToday ?? 0;
        const filtered = snapshot.items.filter((item) => matchesWorkFilter(item, listFilter));
        loadedForFilter += filtered.length;
        const branchZone = safeTimeZone(snapshot.timezone);
        const narrowed = narrowing
          ? filtered.filter((item) =>
              matchesOverviewFilters(item, overviewFilters, snapshot.asOf, branchZone),
            )
          : filtered;
        const tagged = narrowed.map((item) => ({
          ...item,
          branchId,
          branchName: snapshot.branchName,
        }));
        const branchTruncated = isWorkScopeTruncated(
          filtered.length,
          expected,
          snapshot.items.length,
          query.deadline === "due" ? snapshot.total : snapshot.counts.all,
        );
        summaries.push({
          branchId,
          branchName: snapshot.branchName,
          timezone: snapshot.timezone,
          counterLive: snapshot.counterLive,
          counts: snapshot.counts,
          earliestDueAt: earliestDueAt(snapshot.items),
          asOf: snapshot.asOf,
          status: "ok",
          truncated: branchTruncated,
        });
        mergedItems.push(...tagged);
        mergedCounts = addWorkCounts(mergedCounts, snapshot.counts);
        for (const [key, value] of Object.entries(snapshot.categories)) {
          const cat = key as WorkCategory;
          mergedCategories[cat] = (mergedCategories[cat] ?? 0) + (value ?? 0);
        }
        if (snapshot.asOf > latestAsOf) latestAsOf = snapshot.asOf;
      } catch (error) {
        const err = error instanceof Error ? error : new Error(String(error));
        this.logger.warn(
          `Daily work branch snapshot failed tenantId=${user.tenantId} branchId=${branchId} error=${err.name}`,
          err.stack,
        );
        const rawTz = branchTimezones.get(branchId);
        summaries.push({
          branchId,
          branchName: branchNames.get(branchId) ?? "Branch",
          timezone: rawTz ? safeTimeZone(rawTz) : null,
          counterLive: false,
          counts: emptyWorkCounts(),
          earliestDueAt: null,
          asOf: new Date().toISOString(),
          status: "error",
          truncated: false,
        });
      }
    }

    const sorted = sortDailyWorkItems(mergedItems);
    if (query.deadline === "due") {
      const owner = user.branchRoles.some(
        (role) => role.branchId === activeBranchId && role.role === "owner",
      );
      const prioritise = (item: DailyWorkItem) =>
        !item.blocked && (owner ? item.approval : item.overdue && !item.approval);
      sorted.sort((a, b) => Number(prioritise(b)) - Number(prioritise(a)));
    }
    const offset = (query.page - 1) * pageSize;
    const pageItems = sorted.slice(offset, offset + pageSize);
    const scopeTruncated =
      (query.deadline !== "due" && loadedForFilter < mergedCounts[listFilter]) ||
      summaries.some((row) => row.status === "ok" && row.truncated);

    const active = await this.prisma.branch.findFirst({
      where: { tenantId: user.tenantId, id: activeBranchId },
      select: { name: true, timezone: true, ...POS_ROLLOUT_SELECT },
    });
    if (!active) throw new NotFoundException("Branch not found");
    const activeTimezone = safeTimeZone(active.timezone);
    const rollout = resolvePosRollout(active, new Date()).state;

    return {
      items: pageItems.map((item) => enrichCounterExecution(item)),
      total: sorted.length,
      page: query.page,
      pageSize,
      counts: mergedCounts,
      dueToday: dueTotal,
      categories: mergedCategories,
      asOf: latestAsOf === new Date(0).toISOString() ? new Date().toISOString() : latestAsOf,
      timezone: activeTimezone,
      branchName: active.name,
      counterLive: rollout !== "not_live",
      scope: "branches",
      branches: summaries,
      notIncluded,
      truncated: scopeTruncated,
    };
  }

  /**
   * W11 #145: the desktop counter's "N tasks need you on the web". Counts this person's web-side
   * tasks at the branch that are theirs to do: assigned to them or theirs by the source, or a
   * decision they may make now. Snoozed tasks are left out, as in their own list.
   */
  async webTaskCount(user: RequestUser, branchId: string): Promise<DailyWorkWebTaskCount> {
    const res = await this.get(
      user,
      branchId,
      { filter: "all", page: 1 },
      { snapshot: true, facts: false },
    );
    const count = res.items.filter(
      (item) => item.where === "web" && (item.mine || (item.approval && !item.blocked)),
    ).length;
    return { count, asOf: res.asOf, ...(res.truncated ? { truncated: true } : {}) };
  }

  /**
   * Phone Work phase 3b: the batches behind the branch's expiry plan row, for the phone's Review
   * screen. The route asks for `inventory.view`, like the row; the value at cost needs `costs.view`.
   */
  async expiryPlan(user: RequestUser, branchId: string): Promise<ExpiryPlanResponse> {
    const actor = await this.access.resolve(user, branchId);
    const branch = await this.prisma.branch.findFirst({
      where: { tenantId: user.tenantId, id: branchId },
      select: { timezone: true },
    });
    if (!branch) throw new NotFoundException("Branch not found");
    const timezone = safeTimeZone(branch.timezone);
    const now = new Date();
    const today = businessToday(timezone, now);
    const canSeeCosts = actor.has("costs.view");
    const rows = await this.prisma.$queryRaw<ExpiryPlanRow[]>(
      expiryPlanListSql(user.tenantId, branchId, today, now),
    );
    return {
      asOf: now.toISOString(),
      timezone,
      batches: rows.map((row) => ({
        batchId: row.batch_id,
        productId: row.product_id,
        productName: row.product_name,
        batchNo: row.batch_no,
        expiryDate: row.expiry_date.toISOString().slice(0, 10),
        available: Number(row.available),
        excess: Number(row.excess),
        soldLast90Days: Number(row.sold_90),
        value: canSeeCosts ? Number(row.cost_price) * Number(row.excess) : null,
        supplier:
          row.supplier_id && row.supplier_name ? { id: row.supplier_id, name: row.supplier_name } : null,
        busierBranch:
          row.busier_id && row.busier_name
            ? { id: row.busier_id, name: row.busier_name, soldLast90Days: Number(row.busier_sold ?? 0) }
            : null,
      })),
    };
  }

  /**
   * Phone Work list (17 Dec 2026): steps finished at this branch since the start of its business
   * day, newest first, from the audit trail. Only events whose open task the viewer could see.
   */
  async doneToday(user: RequestUser, branchId: string): Promise<DailyWorkDoneResponse> {
    const actor = await this.access.resolve(user, branchId);
    const branch = await this.prisma.branch.findFirst({
      where: { tenantId: user.tenantId, id: branchId },
      select: { timezone: true },
    });
    if (!branch) throw new NotFoundException("Branch not found");
    const timezone = safeTimeZone(branch.timezone);
    const now = new Date();
    const names = visibleDoneEvents((key) => actor.has(key));
    const dayStart = startOfBusinessDay(timezone, businessDateKey(timezone, now));
    // Phone Work phase 4: finished to-dos and routine runs, from the table (a to-do can be
    // reopened). Managers see the branch's; anyone else what they finished or added.
    const todoWhere = {
      tenantId: user.tenantId,
      branchId,
      doneAt: { gte: dayStart },
      ...(Array.isArray(user.branchRoles) && canManageDailyWorkAssignment(user, branchId, actor)
        ? {}
        : { OR: [{ doneBy: user.userId }, { createdBy: user.userId }] }),
    };
    type DoneTodo = {
      id: string;
      title: string;
      routineId: string | null;
      doneAt: Date | null;
      doer: { fullName: string } | null;
    };
    const todosPromise: Promise<[DoneTodo[], number]> = actor.has("products.view")
      ? Promise.all([
          this.prisma.workTodo.findMany({
            where: todoWhere,
            orderBy: { doneAt: "desc" },
            take: DAILY_WORK_DONE_LIMIT,
            select: {
              id: true,
              title: true,
              routineId: true,
              doneAt: true,
              doer: { select: { fullName: true } },
            },
          }),
          this.prisma.workTodo.count({ where: todoWhere }),
        ])
      : Promise.resolve([[], 0]);
    const where = {
      tenantId: user.tenantId,
      branchId,
      eventName: { in: names },
      createdAt: { gte: dayStart },
    };
    type DoneEvent = {
      id: string;
      eventName: string;
      entityName: string;
      entityId: string;
      createdAt: Date;
      actor: { fullName: string } | null;
    };
    const [events, auditCount, [todos, todoCount]] = await Promise.all([
      names.length === 0
        ? Promise.resolve<DoneEvent[]>([])
        : this.prisma.auditEvent.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: DAILY_WORK_DONE_LIMIT,
        select: {
          id: true,
          eventName: true,
          entityName: true,
          entityId: true,
          createdAt: true,
          actor: { select: { fullName: true } },
        },
      }),
      names.length === 0 ? Promise.resolve<number>(0) : this.prisma.auditEvent.count({ where }),
      todosPromise,
    ]);
    const count = auditCount + todoCount;
    const idsOf = (entity: string) => [
      ...new Set(events.filter((row) => row.entityName === entity).map((row) => row.entityId)),
    ];
    const [orders, transfers] = await Promise.all([
      idsOf("purchase_order").length === 0
        ? Promise.resolve([])
        : this.prisma.purchaseOrder.findMany({
            where: { tenantId: user.tenantId, id: { in: idsOf("purchase_order") } },
            select: { id: true, poNumber: true },
          }),
      idsOf("transfer").length === 0
        ? Promise.resolve([])
        : this.prisma.transfer.findMany({
            where: { tenantId: user.tenantId, id: { in: idsOf("transfer") } },
            select: { id: true, transferNumber: true },
          }),
    ]);
    const references = new Map<string, string>();
    for (const row of orders) references.set(`purchase_order:${row.id}`, row.poNumber);
    for (const row of transfers) references.set(`transfer:${row.id}`, row.transferNumber);
    const items: DailyWorkDoneResponse["items"] = [
      ...events.map((row) => ({
        id: row.id,
        eventName: row.eventName,
        title: DAILY_WORK_DONE_EVENTS[row.eventName]?.title ?? "Finished task",
        reference: references.get(`${row.entityName}:${row.entityId}`) ?? null,
        actorName: row.actor?.fullName ?? null,
        at: row.createdAt.toISOString(),
      })),
      ...todos.map((row) => ({
        id: row.id,
        eventName: row.routineId ? "work_routine.run_done" : "work_todo.done",
        title: row.title,
        reference: null,
        actorName: row.doer?.fullName ?? null,
        at: (row.doneAt ?? now).toISOString(),
      })),
    ]
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, DAILY_WORK_DONE_LIMIT);
    return {
      items,
      count,
      asOf: now.toISOString(),
      timezone,
    };
  }

  /** Resolve one queue row for write paths (`x-branch-id` must match the item branch). */
  async findItem(
    user: RequestUser,
    branchId: string,
    itemId: string,
  ): Promise<DailyWorkResponse["items"][number] | undefined> {
    const response = await this.get(
      user,
      branchId,
      { filter: "all", page: 1, pageSize: 25 },
      { snapshot: true, includeSnoozed: true, facts: false },
    );
    return response.items.find((row) => row.id === itemId);
  }

  private async hydrateItems(
    items: RawDailyWorkRow[],
    user: RequestUser,
    branchId: string,
    actor: Awaited<ReturnType<AccessService["resolve"]>>,
  ): Promise<DailyWorkResponse["items"]> {
    if (items.length === 0) return [];
    const userIds = new Set<string>();
    for (const row of items) {
      if (row.assigneeUserId) userIds.add(row.assigneeUserId);
      if (row.assignedByUserId) userIds.add(row.assignedByUserId);
      if (row.prioritySetByUserId) userIds.add(row.prioritySetByUserId);
    }
    const [profiles, requesters] = await Promise.all([
      this.prisma.userBranchRole.findMany({
        where: {
          tenantId: user.tenantId,
          branchId,
          userId: { in: [...userIds] },
        },
        include: { roleRef: { select: { name: true } } },
      }),
      loadDailyWorkRequesters(
        this.prisma,
        user.tenantId,
        items.map((row) => row.id),
      ),
    ]);
    const roleByUser = new Map(
      profiles.map((row) => [row.userId, row.roleRef?.name ?? row.role]),
    );
    const users = await this.prisma.appUser.findMany({
      where: { tenantId: user.tenantId, id: { in: [...userIds] } },
      select: { id: true, fullName: true },
    });
    const cards = new Map<string, { id: string; fullName: string; role: string }>();
    for (const profile of users) {
      cards.set(profile.id, {
        id: profile.id,
        fullName: profile.fullName,
        role: roleByUser.get(profile.id) ?? "staff",
      });
    }
    return enrichDailyWorkItems(items, user, branchId, actor, cards, requesters);
  }
}

/** Maps daily-work rows to the signed counter step the desktop prepares (#173). */
function enrichCounterExecution(item: DailyWorkResponse["items"][number]): DailyWorkResponse["items"][number] {
  if (item.kind !== "batch.expiry_review" || item.where !== "counter") return item;
  const batchId = item.id.startsWith("expiry:") ? item.id.slice("expiry:".length) : null;
  if (!batchId) return item;
  return {
    ...item,
    counterExecution: {
      operation: "POST /api/v1/inventory/batches/:id/quarantine",
      signedBody: { batchId, reasonCode: "expired", reason: null, qty: null },
    },
  };
}
