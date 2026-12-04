-- Data-integrity CHECK constraints (audit 2026-12-02, §4: non-negative money/quantities, valid ranges).
--
-- Additive only: no column, row or type changes. Every constraint is added NOT VALID, so it is
-- enforced for every new INSERT/UPDATE without scanning (or failing on) rows that already exist.
-- After confirming existing data is clean (docs/audits/2026-12-02-cache-customer-data-audit.md §7),
-- run `ALTER TABLE ... VALIDATE CONSTRAINT ...` for each one in a follow-up migration.
--
-- Stock columns are deliberately NOT constrained: markOrderPaid may push stock below zero on purpose
-- (the order is then flagged needsAttention instead of losing a paid order).
--
-- Rollback: docs/audits/rollback/20261202120000_integrity_checks.down.sql
-- Prisma does not model CHECK constraints, so later `prisma migrate dev` diffs will not try to drop them.

-- Catalogue
ALTER TABLE "ProductSize"     ADD CONSTRAINT "ProductSize_priceCents_nonneg"      CHECK ("priceCents" >= 0) NOT VALID;
ALTER TABLE "FlowerVariant"   ADD CONSTRAINT "FlowerVariant_priceCents_nonneg"    CHECK ("priceCents" >= 0) NOT VALID;
ALTER TABLE "FlowerVariant"   ADD CONSTRAINT "FlowerVariant_lowStockAt_nonneg"    CHECK ("lowStockAt" >= 0) NOT VALID;
ALTER TABLE "BouquetTemplate" ADD CONSTRAINT "BouquetTemplate_basePrice_nonneg"   CHECK ("basePriceCents" >= 0) NOT VALID;
ALTER TABLE "BouquetTemplate" ADD CONSTRAINT "BouquetTemplate_stems_range"        CHECK ("minStems" >= 1 AND "minStems" <= "maxStems") NOT VALID;
ALTER TABLE "WrapOption"      ADD CONSTRAINT "WrapOption_priceCents_nonneg"       CHECK ("priceCents" >= 0) NOT VALID;
ALTER TABLE "RibbonOption"    ADD CONSTRAINT "RibbonOption_priceCents_nonneg"     CHECK ("priceCents" >= 0) NOT VALID;
ALTER TABLE "Addon"           ADD CONSTRAINT "Addon_priceCents_nonneg"            CHECK ("priceCents" >= 0) NOT VALID;
ALTER TABLE "Design"          ADD CONSTRAINT "Design_priceCents_nonneg"           CHECK ("priceCents" >= 0) NOT VALID;

-- Delivery
ALTER TABLE "DeliveryZone"    ADD CONSTRAINT "DeliveryZone_feeCents_nonneg"       CHECK ("feeCents" >= 0) NOT VALID;
ALTER TABLE "DeliverySlot"    ADD CONSTRAINT "DeliverySlot_capacity_nonneg"       CHECK ("capacity" >= 0) NOT VALID;
ALTER TABLE "PeakDay"         ADD CONSTRAINT "PeakDay_extraCapacity_nonneg"       CHECK ("extraCapacity" >= 0) NOT VALID;
ALTER TABLE "PeakDay"         ADD CONSTRAINT "PeakDay_surchargeCents_nonneg"      CHECK ("surchargeCents" >= 0) NOT VALID;

-- Orders (bookings)
ALTER TABLE "Order" ADD CONSTRAINT "Order_money_nonneg" CHECK (
  "subtotalCents" >= 0 AND "deliveryFeeCents" >= 0 AND "discountCents" >= 0 AND "totalCents" >= 0
  AND "gstCents" >= 0 AND "peakSurchargeCents" >= 0
) NOT VALID;
ALTER TABLE "Order" ADD CONSTRAINT "Order_refund_range" CHECK ("refundedCents" >= 0 AND "refundedCents" <= "totalCents") NOT VALID;
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_quantity_positive"  CHECK ("quantity" > 0) NOT VALID;
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_unitPrice_nonneg"   CHECK ("unitPriceCents" >= 0) NOT VALID;

-- Coupons
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_values_range" CHECK (
  ("percentOff" IS NULL OR ("percentOff" BETWEEN 1 AND 100))
  AND ("amountOffCents" IS NULL OR "amountOffCents" >= 0)
  AND ("minSubtotalCents" IS NULL OR "minSubtotalCents" >= 0)
  AND ("maxUses" IS NULL OR "maxUses" >= 0)
  AND "uses" >= 0
) NOT VALID;
