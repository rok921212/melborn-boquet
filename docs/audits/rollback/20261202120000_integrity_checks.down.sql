-- Rollback for apps/api/prisma/migrations/20261202120000_integrity_checks.
-- Drops only the CHECK constraints that migration added; no data is touched.
-- After running it, mark the migration as rolled back so Prisma can re-apply it later:
--   pnpm --filter @bloom/api exec prisma migrate resolve --rolled-back 20261202120000_integrity_checks

ALTER TABLE "ProductSize"     DROP CONSTRAINT IF EXISTS "ProductSize_priceCents_nonneg";
ALTER TABLE "FlowerVariant"   DROP CONSTRAINT IF EXISTS "FlowerVariant_priceCents_nonneg";
ALTER TABLE "FlowerVariant"   DROP CONSTRAINT IF EXISTS "FlowerVariant_lowStockAt_nonneg";
ALTER TABLE "BouquetTemplate" DROP CONSTRAINT IF EXISTS "BouquetTemplate_basePrice_nonneg";
ALTER TABLE "BouquetTemplate" DROP CONSTRAINT IF EXISTS "BouquetTemplate_stems_range";
ALTER TABLE "WrapOption"      DROP CONSTRAINT IF EXISTS "WrapOption_priceCents_nonneg";
ALTER TABLE "RibbonOption"    DROP CONSTRAINT IF EXISTS "RibbonOption_priceCents_nonneg";
ALTER TABLE "Addon"           DROP CONSTRAINT IF EXISTS "Addon_priceCents_nonneg";
ALTER TABLE "Design"          DROP CONSTRAINT IF EXISTS "Design_priceCents_nonneg";
ALTER TABLE "DeliveryZone"    DROP CONSTRAINT IF EXISTS "DeliveryZone_feeCents_nonneg";
ALTER TABLE "DeliverySlot"    DROP CONSTRAINT IF EXISTS "DeliverySlot_capacity_nonneg";
ALTER TABLE "PeakDay"         DROP CONSTRAINT IF EXISTS "PeakDay_extraCapacity_nonneg";
ALTER TABLE "PeakDay"         DROP CONSTRAINT IF EXISTS "PeakDay_surchargeCents_nonneg";
ALTER TABLE "Order"           DROP CONSTRAINT IF EXISTS "Order_money_nonneg";
ALTER TABLE "Order"           DROP CONSTRAINT IF EXISTS "Order_refund_range";
ALTER TABLE "OrderItem"       DROP CONSTRAINT IF EXISTS "OrderItem_quantity_positive";
ALTER TABLE "OrderItem"       DROP CONSTRAINT IF EXISTS "OrderItem_unitPrice_nonneg";
ALTER TABLE "Coupon"          DROP CONSTRAINT IF EXISTS "Coupon_values_range";
