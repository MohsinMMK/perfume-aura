-- Customer address book, shipment tracking columns and the append-only
-- shipment audit trail. The three shipment_status values added here are not
-- referenced by any default, CHECK, index predicate or row in this migration:
-- PostgreSQL rejects a newly added enum value until its transaction commits,
-- and migrations apply in one transaction.
--
-- Batched-migration guard: a later migration that uses 'packed',
-- 'out_for_delivery' or 'delivery_failed' (in data, a default, a CHECK or an
-- index predicate) must NOT be applied in the same transaction as 0021. Apply
-- and commit 0021 on its own run first.
CREATE TYPE "public"."storefront_address_type" AS ENUM('home', 'work', 'other');--> statement-breakpoint
CREATE TYPE "public"."shipment_event_source" AS ENUM('manual', 'webhook', 'poll');--> statement-breakpoint
ALTER TYPE "public"."shipment_status" ADD VALUE 'packed' BEFORE 'booked';--> statement-breakpoint
ALTER TYPE "public"."shipment_status" ADD VALUE 'out_for_delivery' BEFORE 'delivered';--> statement-breakpoint
ALTER TYPE "public"."shipment_status" ADD VALUE 'delivery_failed' BEFORE 'delivered';--> statement-breakpoint
CREATE TABLE "storefront_customer_addresses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"address_type" "storefront_address_type" DEFAULT 'home' NOT NULL,
	"recipient_name" text NOT NULL,
	"phone" text NOT NULL,
	"alternate_phone" text,
	"address_line_1" text NOT NULL,
	"address_line_2" text NOT NULL,
	"landmark" text,
	"city" text NOT NULL,
	"state_code" text NOT NULL,
	"postal_code" text NOT NULL,
	"country" text DEFAULT 'IN' NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "storefront_customer_addresses_country_check" CHECK ("storefront_customer_addresses"."country" = 'IN'),
	CONSTRAINT "storefront_customer_addresses_postal_check" CHECK ("storefront_customer_addresses"."postal_code" ~ '^[1-9][0-9]{5}$'),
	CONSTRAINT "storefront_customer_addresses_phone_check" CHECK ("storefront_customer_addresses"."phone" ~ '^\+91[6-9][0-9]{9}$'),
	CONSTRAINT "storefront_customer_addresses_alternate_phone_check" CHECK ("storefront_customer_addresses"."alternate_phone" IS NULL OR ("storefront_customer_addresses"."alternate_phone" ~ '^\+91[6-9][0-9]{9}$' AND "storefront_customer_addresses"."alternate_phone" <> "storefront_customer_addresses"."phone")),
	CONSTRAINT "storefront_customer_addresses_state_check" CHECK ("storefront_customer_addresses"."state_code" IN ('AN', 'AP', 'AR', 'AS', 'BR', 'CG', 'CH', 'DH', 'DL', 'GA', 'GJ', 'HP', 'HR', 'JH', 'JK', 'KA', 'KL', 'LA', 'LD', 'MH', 'ML', 'MN', 'MP', 'MZ', 'NL', 'OD', 'PB', 'PY', 'RJ', 'SK', 'TN', 'TR', 'TS', 'UK', 'UP', 'WB')),
	CONSTRAINT "storefront_customer_addresses_text_check" CHECK (btrim("storefront_customer_addresses"."recipient_name") <> '' AND char_length("storefront_customer_addresses"."recipient_name") <= 160
        AND btrim("storefront_customer_addresses"."address_line_1") <> '' AND char_length("storefront_customer_addresses"."address_line_1") <= 240
        AND btrim("storefront_customer_addresses"."address_line_2") <> '' AND char_length("storefront_customer_addresses"."address_line_2") <= 240
        AND ("storefront_customer_addresses"."landmark" IS NULL OR (btrim("storefront_customer_addresses"."landmark") <> '' AND char_length("storefront_customer_addresses"."landmark") <= 160))
        AND btrim("storefront_customer_addresses"."city") <> '' AND char_length("storefront_customer_addresses"."city") <= 120)
);
--> statement-breakpoint
CREATE TABLE "shipment_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shipment_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"source" "shipment_event_source" NOT NULL,
	"from_status" "shipment_status",
	"to_status" "shipment_status" NOT NULL,
	"courier" text,
	"tracking_number" text,
	"carrier_status_code" text,
	"carrier_status_text" text,
	"location" text,
	"occurred_at" timestamp with time zone NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"raw_payload" jsonb,
	"idempotency_key" text NOT NULL,
	CONSTRAINT "shipment_events_idempotency_key_check" CHECK (btrim("shipment_events"."idempotency_key") <> '' AND char_length("shipment_events"."idempotency_key") <= 200),
	CONSTRAINT "shipment_events_actor_source_check" CHECK (("shipment_events"."source" = 'manual') = ("shipment_events"."actor_id" IS NOT NULL)),
	CONSTRAINT "shipment_events_raw_payload_check" CHECK ("shipment_events"."raw_payload" IS NULL OR "shipment_events"."source" <> 'manual'),
	CONSTRAINT "shipment_events_metadata_check" CHECK (jsonb_typeof("shipment_events"."metadata") = 'object'),
	CONSTRAINT "shipment_events_text_check" CHECK (("shipment_events"."courier" IS NULL OR char_length("shipment_events"."courier") <= 100)
        AND ("shipment_events"."tracking_number" IS NULL OR char_length("shipment_events"."tracking_number") <= 100)
        AND ("shipment_events"."carrier_status_code" IS NULL OR char_length("shipment_events"."carrier_status_code") <= 100)
        AND ("shipment_events"."carrier_status_text" IS NULL OR char_length("shipment_events"."carrier_status_text") <= 500)
        AND ("shipment_events"."location" IS NULL OR char_length("shipment_events"."location") <= 200))
);
--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "tracking_url" text;--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "packed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "out_for_delivery_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "last_delivery_failure_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "delivery_failure_reason" text;--> statement-breakpoint
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_id_order_unique" UNIQUE("id","order_id");--> statement-breakpoint
ALTER TABLE "storefront_customer_addresses" ADD CONSTRAINT "storefront_customer_addresses_user_id_storefront_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."storefront_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shipment_events" ADD CONSTRAINT "shipment_events_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shipment_events" ADD CONSTRAINT "shipment_events_shipment_order_fk" FOREIGN KEY ("shipment_id","order_id") REFERENCES "public"."shipments"("id","order_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "storefront_customer_addresses_user_created_idx" ON "storefront_customer_addresses" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "storefront_customer_addresses_one_default_unique" ON "storefront_customer_addresses" USING btree ("user_id") WHERE "storefront_customer_addresses"."is_default";--> statement-breakpoint
CREATE UNIQUE INDEX "shipment_events_idempotency_key_unique" ON "shipment_events" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "shipment_events_shipment_occurred_idx" ON "shipment_events" USING btree ("shipment_id","occurred_at");--> statement-breakpoint
CREATE INDEX "shipment_events_order_occurred_idx" ON "shipment_events" USING btree ("order_id","occurred_at");--> statement-breakpoint
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_tracking_url_check" CHECK ("shipments"."tracking_url" IS NULL OR ("shipments"."tracking_url" ~ '^https://[^[:space:]/?#@]+([/?#][^[:space:]]*)?$' AND char_length("shipments"."tracking_url") <= 2048));--> statement-breakpoint
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_delivery_failure_check" CHECK ("shipments"."delivery_failure_reason" IS NULL OR ("shipments"."last_delivery_failure_at" IS NOT NULL AND btrim("shipments"."delivery_failure_reason") <> '' AND char_length("shipments"."delivery_failure_reason") <= 280));
--> statement-breakpoint
CREATE FUNCTION "enforce_storefront_customer_address_limit"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'storefront_customer_addresses rows cannot move between customers'
        USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;

  -- Serialize concurrent inserts for one customer so the count is exact.
  PERFORM pg_advisory_xact_lock(
    hashtextextended('storefront_customer_addresses:' || NEW.user_id, 0)
  );
  IF (
    SELECT count(*)
    FROM public.storefront_customer_addresses
    WHERE user_id = NEW.user_id
  ) >= 10 THEN
    RAISE EXCEPTION 'a customer may keep at most 10 saved addresses'
      USING ERRCODE = '23514', CONSTRAINT = 'storefront_customer_addresses_limit';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "enforce_storefront_customer_address_limit"() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER "storefront_customer_addresses_limit"
BEFORE INSERT OR UPDATE OF "user_id" ON "storefront_customer_addresses"
FOR EACH ROW
EXECUTE FUNCTION "enforce_storefront_customer_address_limit"();--> statement-breakpoint
CREATE FUNCTION "prevent_shipment_event_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION
    'shipment_events is append-only; record a new event instead of %',
    TG_OP
    USING ERRCODE = '55000';
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "prevent_shipment_event_mutation"() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER "shipment_events_append_only"
BEFORE UPDATE OR DELETE ON "shipment_events"
FOR EACH ROW
EXECUTE FUNCTION "prevent_shipment_event_mutation"();--> statement-breakpoint
-- Backfill the single delivery profile as each customer's default address.
-- Free-text states map case-insensitively by name, common alias, current ISO
-- code (bare or IN-prefixed) or pre-2023 code (TG, CT, OR, UT, DD, DN). "&" is
-- read as "and", so "J&K" maps through "j and k".
-- Rows that cannot satisfy the new constraints (unknown state, missing area or
-- street line) are skipped, not guessed: storefront_customer_profile is kept
-- unchanged, so nothing is lost and the customer re-enters it in Wave 2.
INSERT INTO "storefront_customer_addresses" (
  "user_id", "address_type", "recipient_name", "phone", "address_line_1",
  "address_line_2", "city", "state_code", "postal_code", "country",
  "is_default", "created_at", "updated_at"
)
SELECT
  profile."user_id", 'home', btrim(profile."recipient_name"), profile."phone",
  btrim(profile."address_line_1"), btrim(profile."address_line_2"),
  btrim(profile."city"), state_alias.code, profile."postal_code",
  profile."country", true, profile."created_at", profile."updated_at"
FROM "storefront_customer_profile" AS profile
INNER JOIN (VALUES
    ('an', 'AN'),
    ('andaman and nicobar', 'AN'),
    ('andaman and nicobar islands', 'AN'),
    ('andhra pradesh', 'AP'),
    ('ap', 'AP'),
    ('ar', 'AR'),
    ('arunachal pradesh', 'AR'),
    ('as', 'AS'),
    ('assam', 'AS'),
    ('bihar', 'BR'),
    ('br', 'BR'),
    ('cg', 'CG'),
    ('ch', 'CH'),
    ('chandigarh', 'CH'),
    ('chattisgarh', 'CG'),
    ('chhattisgarh', 'CG'),
    ('ct', 'CG'),
    ('dadra and nagar haveli', 'DH'),
    ('dadra and nagar haveli and daman and diu', 'DH'),
    ('daman and diu', 'DH'),
    ('dd', 'DH'),
    ('delhi', 'DL'),
    ('dh', 'DH'),
    ('dl', 'DL'),
    ('dn', 'DH'),
    ('ga', 'GA'),
    ('gj', 'GJ'),
    ('goa', 'GA'),
    ('gujarat', 'GJ'),
    ('haryana', 'HR'),
    ('himachal pradesh', 'HP'),
    ('hp', 'HP'),
    ('hr', 'HR'),
    ('in-an', 'AN'),
    ('in-ap', 'AP'),
    ('in-ar', 'AR'),
    ('in-as', 'AS'),
    ('in-br', 'BR'),
    ('in-cg', 'CG'),
    ('in-ch', 'CH'),
    ('in-ct', 'CG'),
    ('in-dd', 'DH'),
    ('in-dh', 'DH'),
    ('in-dl', 'DL'),
    ('in-dn', 'DH'),
    ('in-ga', 'GA'),
    ('in-gj', 'GJ'),
    ('in-hp', 'HP'),
    ('in-hr', 'HR'),
    ('in-jh', 'JH'),
    ('in-jk', 'JK'),
    ('in-ka', 'KA'),
    ('in-kl', 'KL'),
    ('in-la', 'LA'),
    ('in-ld', 'LD'),
    ('in-mh', 'MH'),
    ('in-ml', 'ML'),
    ('in-mn', 'MN'),
    ('in-mp', 'MP'),
    ('in-mz', 'MZ'),
    ('in-nl', 'NL'),
    ('in-od', 'OD'),
    ('in-or', 'OD'),
    ('in-pb', 'PB'),
    ('in-py', 'PY'),
    ('in-rj', 'RJ'),
    ('in-sk', 'SK'),
    ('in-tg', 'TS'),
    ('in-tn', 'TN'),
    ('in-tr', 'TR'),
    ('in-ts', 'TS'),
    ('in-uk', 'UK'),
    ('in-up', 'UP'),
    ('in-ut', 'UK'),
    ('in-wb', 'WB'),
    ('j and k', 'JK'),
    ('jammu and kashmir', 'JK'),
    ('jh', 'JH'),
    ('jharkhand', 'JH'),
    ('jk', 'JK'),
    ('ka', 'KA'),
    ('karnataka', 'KA'),
    ('kerala', 'KL'),
    ('kl', 'KL'),
    ('la', 'LA'),
    ('ladakh', 'LA'),
    ('lakshadweep', 'LD'),
    ('ld', 'LD'),
    ('madhya pradesh', 'MP'),
    ('maharashtra', 'MH'),
    ('manipur', 'MN'),
    ('meghalaya', 'ML'),
    ('mh', 'MH'),
    ('mizoram', 'MZ'),
    ('ml', 'ML'),
    ('mn', 'MN'),
    ('mp', 'MP'),
    ('mz', 'MZ'),
    ('nagaland', 'NL'),
    ('national capital territory of delhi', 'DL'),
    ('nct of delhi', 'DL'),
    ('new delhi', 'DL'),
    ('nl', 'NL'),
    ('od', 'OD'),
    ('odisha', 'OD'),
    ('or', 'OD'),
    ('orissa', 'OD'),
    ('pb', 'PB'),
    ('pondicherry', 'PY'),
    ('puducherry', 'PY'),
    ('punjab', 'PB'),
    ('py', 'PY'),
    ('rajasthan', 'RJ'),
    ('rj', 'RJ'),
    ('sikkim', 'SK'),
    ('sk', 'SK'),
    ('tamil nadu', 'TN'),
    ('telangana', 'TS'),
    ('tg', 'TS'),
    ('tn', 'TN'),
    ('tr', 'TR'),
    ('tripura', 'TR'),
    ('ts', 'TS'),
    ('uk', 'UK'),
    ('up', 'UP'),
    ('ut', 'UK'),
    ('uttar pradesh', 'UP'),
    ('uttarakhand', 'UK'),
    ('uttaranchal', 'UK'),
    ('wb', 'WB'),
    ('west bengal', 'WB')
) AS state_alias (alias, code)
  ON state_alias.alias = lower(regexp_replace(
    replace(btrim(profile."state"), '&', ' and '), '[[:space:]]+', ' ', 'g'
  ))
WHERE btrim(profile."recipient_name") <> ''
  AND char_length(btrim(profile."recipient_name")) <= 160
  AND btrim(profile."address_line_1") <> ''
  AND char_length(btrim(profile."address_line_1")) <= 240
  AND profile."address_line_2" IS NOT NULL
  AND btrim(profile."address_line_2") <> ''
  AND char_length(btrim(profile."address_line_2")) <= 240
  AND btrim(profile."city") <> ''
  AND char_length(btrim(profile."city")) <= 120
  AND NOT EXISTS (
    SELECT 1
    FROM "storefront_customer_addresses" AS existing
    WHERE existing."user_id" = profile."user_id"
  );
