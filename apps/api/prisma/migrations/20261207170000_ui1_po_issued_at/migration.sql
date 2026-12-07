-- UI1 #205 Phase 4 (Purchasing): the order list says "Issued 6 Nov", so an order records when it
-- went to the supplier. Earlier orders take the time from the audit trail (issued from draft, or
-- approved); an order with no such event (seeded data) keeps null and the list shows when it was
-- created instead.
ALTER TABLE "purchase_order" ADD COLUMN "issued_at" TIMESTAMP(3);

-- When an order was issued is progress, like its status, not approved material: recording it
-- must not advance the approval revision (which would void approvals pinned to the order).
CREATE OR REPLACE FUNCTION pc_document_approval_revision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE excluded text[] := ARRAY['approval_version','metadata_version','notes','status','updated_at',
  'created_at','approved_by','received_by','processed_by','issued_at'];
BEGIN
  IF ROW(NEW.id, NEW.tenant_id) IS DISTINCT FROM ROW(OLD.id, OLD.tenant_id) THEN
    RAISE EXCEPTION 'Document identity cannot be rewritten';
  END IF;
  IF NEW.approval_version < OLD.approval_version OR NEW.approval_version > OLD.approval_version + 1 THEN
    RAISE EXCEPTION 'Approval revision must advance monotonically';
  END IF;
  IF (to_jsonb(NEW) - excluded) IS DISTINCT FROM (to_jsonb(OLD) - excluded) THEN
    NEW.approval_version := OLD.approval_version + 1;
  END IF;
  NEW.metadata_version := OLD.metadata_version + CASE WHEN NEW.notes IS DISTINCT FROM OLD.notes THEN 1 ELSE 0 END;
  RETURN NEW;
END;
$$;

UPDATE "purchase_order" po
SET "issued_at" = ev.first_at
FROM (
  SELECT "tenant_id", "entity_id", MIN("created_at") AS first_at
  FROM "audit_event"
  WHERE "entity_name" = 'purchase_order'
    AND "event_name" IN ('purchase_order.issued', 'purchase_order.approved')
  GROUP BY "tenant_id", "entity_id"
) ev
WHERE ev."tenant_id" = po."tenant_id"
  AND ev."entity_id" = po."id"
  AND po."status" NOT IN ('draft', 'pending_approval');
