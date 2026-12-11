-- C1 #397 phase 6: the part of a sale line's discount that was the member's tier discount, so the
-- receipt can name it. `discount_amount` stays the line's whole discount, as before. Existing rows
-- read 0: they were sold before member discounts existed or carry them only in the audit log.
ALTER TABLE "sale_item" ADD COLUMN "member_discount_amount" DECIMAL(12,2) NOT NULL DEFAULT 0;
