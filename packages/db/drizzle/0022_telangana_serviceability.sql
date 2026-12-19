-- COM-ADR-035: Telangana-first delivery. shipping_serviceability moves from
-- the Delhivery/India Post booleans and the fixed 3–7 day window to one
-- courier value (shiprocket | manual), per-PIN delivery days (1..15) and the
-- PIN's state (ISO 3166-2:IN code without `IN-`, Telangana = TS) and district.
--
-- Safe on a non-empty table: a row written before this migration has no known
-- state or approved courier (India Post is retired and the PIN prefix is not
-- proof of state), so it is deactivated and keeps NULL courier/state_code.
-- Ops must re-import approved PINs. Production had no rows when this was
-- written. Days already satisfy the new range (the old check forced 3 and 7).
--
-- Grants are table-level and unchanged; reapply the grant scripts anyway as
-- part of the manual apply sequence in docs/OPERATIONS.md.
ALTER TABLE "shipping_serviceability" DROP CONSTRAINT "shipping_serviceability_courier_check";--> statement-breakpoint
ALTER TABLE "shipping_serviceability" DROP CONSTRAINT "shipping_serviceability_delivery_check";--> statement-breakpoint
ALTER TABLE "shipping_serviceability" ADD COLUMN "courier" text;--> statement-breakpoint
ALTER TABLE "shipping_serviceability" ADD COLUMN "state_code" text;--> statement-breakpoint
ALTER TABLE "shipping_serviceability" ADD COLUMN "district" text;--> statement-breakpoint
UPDATE "shipping_serviceability" SET "active" = false, "updated_at" = now() WHERE "active" AND "state_code" IS NULL;--> statement-breakpoint
ALTER TABLE "shipping_serviceability" ALTER COLUMN "delivery_min_business_days" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "shipping_serviceability" ALTER COLUMN "delivery_max_business_days" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "shipping_serviceability" DROP COLUMN "delhivery_enabled";--> statement-breakpoint
ALTER TABLE "shipping_serviceability" DROP COLUMN "india_post_enabled";--> statement-breakpoint
ALTER TABLE "shipping_serviceability" ADD CONSTRAINT "shipping_serviceability_courier_check" CHECK ("shipping_serviceability"."courier" IS NULL OR "shipping_serviceability"."courier" IN ('shiprocket', 'manual'));--> statement-breakpoint
ALTER TABLE "shipping_serviceability" ADD CONSTRAINT "shipping_serviceability_state_check" CHECK ("shipping_serviceability"."state_code" IS NULL OR "shipping_serviceability"."state_code" IN ('AN', 'AP', 'AR', 'AS', 'BR', 'CG', 'CH', 'DH', 'DL', 'GA', 'GJ', 'HP', 'HR', 'JH', 'JK', 'KA', 'KL', 'LA', 'LD', 'MH', 'ML', 'MN', 'MP', 'MZ', 'NL', 'OD', 'PB', 'PY', 'RJ', 'SK', 'TN', 'TR', 'TS', 'UK', 'UP', 'WB'));--> statement-breakpoint
ALTER TABLE "shipping_serviceability" ADD CONSTRAINT "shipping_serviceability_district_check" CHECK ("shipping_serviceability"."district" IS NULL OR (btrim("shipping_serviceability"."district") <> '' AND char_length("shipping_serviceability"."district") <= 120));--> statement-breakpoint
ALTER TABLE "shipping_serviceability" ADD CONSTRAINT "shipping_serviceability_active_check" CHECK (NOT "shipping_serviceability"."active" OR ("shipping_serviceability"."courier" IS NOT NULL AND "shipping_serviceability"."state_code" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "shipping_serviceability" ADD CONSTRAINT "shipping_serviceability_delivery_check" CHECK ("shipping_serviceability"."delivery_min_business_days" >= 1 AND "shipping_serviceability"."delivery_min_business_days" <= "shipping_serviceability"."delivery_max_business_days" AND "shipping_serviceability"."delivery_max_business_days" <= 15);
