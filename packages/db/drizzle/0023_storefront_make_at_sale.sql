-- Storefront checkout sells the way the shop makes bottles, and a refund can be
-- completed in parts.
--
-- 1. Stock. 0017 needed every bottle to be finished already and held oil at a
--    fixed 50% share, even for finished bottles. A checkout now takes finished
--    bottles first and holds the series' own oil share, base mixture, bottle
--    and optional box for the ones still to make. Settlement makes and sells
--    them with the same ledger rows as an Ops sale. The split and recipe are
--    fixed on stock_reservations when reserved, so a later series change cannot
--    alter a paid order. product_variants.qty_reserved now counts only held
--    finished bottles.
-- 2. Refunds. The payment-state guard let `paid` reach `refunded`, but not
--    `partially_refunded`, so the second part of a split refund failed.
--
-- Holds made by the 0017 rules cannot be settled by these routines, so the
-- migration refuses to run while any checkout holds stock or oil. Checkout has
-- never been open in production, so none is expected.
--
-- Apply by hand, then reapply the three grant scripts (docs/OPERATIONS.md): they
-- grant the new availability routine and keep supply_reservations closed.
DO $$
BEGIN
  LOCK TABLE public.checkout_sessions, public.stock_reservations, public.oil_reservations
    IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS (SELECT 1 FROM public.stock_reservations WHERE status = 'active')
    OR EXISTS (SELECT 1 FROM public.oil_reservations WHERE status = 'active') THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'Settle or release every active checkout reservation before applying 0023';
  END IF;
END;
$$;
--> statement-breakpoint
CREATE TABLE "supply_reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"checkout_session_id" uuid NOT NULL,
	"supply_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"status" "stock_reservation_status" DEFAULT 'active' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"released_at" timestamp with time zone,
	"release_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supply_reservations_quantity_check" CHECK ("supply_reservations"."quantity" > 0)
);
--> statement-breakpoint
ALTER TABLE "supply_items" ADD COLUMN "reserved_quantity" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_reservations" ADD COLUMN "make_quantity" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_reservations" ADD COLUMN "make_oil_ml" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_reservations" ADD COLUMN "make_base_ml" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "supply_reservations" ADD CONSTRAINT "supply_reservations_checkout_session_id_checkout_sessions_id_fk" FOREIGN KEY ("checkout_session_id") REFERENCES "public"."checkout_sessions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supply_reservations" ADD CONSTRAINT "supply_reservations_supply_id_supply_items_id_fk" FOREIGN KEY ("supply_id") REFERENCES "public"."supply_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "supply_reservations_checkout_supply_unique" ON "supply_reservations" USING btree ("checkout_session_id","supply_id");--> statement-breakpoint
CREATE INDEX "supply_reservations_supply_status_idx" ON "supply_reservations" USING btree ("supply_id","status");--> statement-breakpoint
ALTER TABLE "supply_items" ADD CONSTRAINT "supply_items_reserved_quantity_check" CHECK ("supply_items"."reserved_quantity" BETWEEN 0 AND "supply_items"."quantity_on_hand");--> statement-breakpoint
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_make_check" CHECK ("stock_reservations"."make_quantity" BETWEEN 0 AND "stock_reservations"."quantity"
    AND "stock_reservations"."make_base_ml" >= 0
    AND (("stock_reservations"."make_quantity" = 0 AND "stock_reservations"."make_oil_ml" = 0 AND "stock_reservations"."make_base_ml" = 0)
      OR ("stock_reservations"."make_quantity" > 0 AND "stock_reservations"."make_oil_ml" > 0)));
--> statement-breakpoint

-- True when a checkout's material holds are all active and are exactly what its
-- stock reservations recorded for the bottles still to make: oil per product,
-- one bottle each, the base total, and at most one box each. Finished bottles
-- hold no materials.
CREATE FUNCTION public.storefront_checkout_holds_match(p_checkout_session_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  WITH reservation AS (
    SELECT stock_reservation.status, stock_reservation.make_quantity,
           stock_reservation.make_oil_ml, stock_reservation.make_base_ml,
           product_variant.product_id
    FROM public.stock_reservations AS stock_reservation
    INNER JOIN public.product_variants AS product_variant
      ON product_variant.id = stock_reservation.variant_id
    WHERE stock_reservation.checkout_session_id = p_checkout_session_id
  ), oil_hold AS (
    SELECT oil_reservation.status, oil_reservation.product_id, oil_reservation.quantity_ml
    FROM public.oil_reservations AS oil_reservation
    WHERE oil_reservation.checkout_session_id = p_checkout_session_id
  ), supply_hold AS (
    SELECT supply_reservation.status, supply_reservation.quantity, supply.kind
    FROM public.supply_reservations AS supply_reservation
    INNER JOIN public.supply_items AS supply
      ON supply.id = supply_reservation.supply_id
    WHERE supply_reservation.checkout_session_id = p_checkout_session_id
  ), expected AS (
    SELECT coalesce(sum(reservation.make_quantity), 0) AS bottles,
           coalesce(sum(reservation.make_base_ml), 0) AS base_ml
    FROM reservation
  ), held AS (
    SELECT coalesce(sum(supply_hold.quantity) FILTER (WHERE supply_hold.kind = 'bottle'), 0) AS bottles,
           coalesce(sum(supply_hold.quantity) FILTER (WHERE supply_hold.kind = 'box'), 0) AS boxes,
           coalesce(sum(supply_hold.quantity) FILTER (WHERE supply_hold.kind = 'base'), 0) AS base_ml
    FROM supply_hold
  )
  SELECT NOT EXISTS (SELECT 1 FROM reservation WHERE reservation.status <> 'active')
    AND NOT EXISTS (SELECT 1 FROM oil_hold WHERE oil_hold.status <> 'active')
    AND NOT EXISTS (SELECT 1 FROM supply_hold WHERE supply_hold.status <> 'active')
    AND NOT EXISTS (
      SELECT 1
      FROM (
        SELECT reservation.product_id, sum(reservation.make_oil_ml) AS quantity_ml
        FROM reservation
        WHERE reservation.make_quantity > 0
        GROUP BY reservation.product_id
      ) AS expected_oil
      FULL OUTER JOIN (
        SELECT oil_hold.product_id, sum(oil_hold.quantity_ml) AS quantity_ml
        FROM oil_hold
        GROUP BY oil_hold.product_id
      ) AS held_oil ON held_oil.product_id = expected_oil.product_id
      WHERE expected_oil.quantity_ml IS DISTINCT FROM held_oil.quantity_ml
    )
    AND (
      SELECT held.bottles = expected.bottles
        AND held.base_ml = expected.base_ml
        AND held.boxes <= expected.bottles
      FROM expected CROSS JOIN held
    );
$$;
--> statement-breakpoint

-- How many bottles of one variant a shopper can order now: unreserved finished
-- bottles plus what unreserved materials can make, by the same recipe the
-- reservation uses. Capped at the 10 a cart line allows, so the storefront never
-- learns stock levels. Lines that share materials can still compete; the
-- reservation is the final check. Same arithmetic as bottlesCanMake in
-- packages/db/src/production-math.ts.
CREATE FUNCTION public.storefront_available_quantity(p_variant_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT coalesce((
    SELECT LEAST(
      10,
      product_variant.quantity_on_hand - product_variant.qty_reserved
        + coalesce(material.can_make, 0)
    )::integer
    FROM public.product_variants AS product_variant
    INNER JOIN public.products AS product
      ON product.id = product_variant.product_id
    LEFT JOIN LATERAL (
      SELECT LEAST(
        -- Oil: size * n * share must not exceed 100 * oil.
        (
          SELECT 100 * coalesce(sum(oil_lot.remaining_quantity_ml - oil_lot.reserved_quantity_ml), 0)
            / (product_variant.size_ml::bigint * series.oil_concentration_percent)
          FROM public.oil_lots AS oil_lot
          WHERE oil_lot.product_id = product.id
        ),
        -- Base: size * n * (100 - share) must be below 100 * (base + 1).
        CASE WHEN series.oil_concentration_percent = 100 THEN 10 ELSE coalesce((
          SELECT (
            100 * (base.quantity_on_hand - base.reserved_quantity + 1)::bigint
              + product_variant.size_ml * (100 - series.oil_concentration_percent) - 1
          ) / (product_variant.size_ml * (100 - series.oil_concentration_percent)) - 1
          FROM public.supply_items AS base
          WHERE base.kind = 'base'
            AND base.status = 'active'
        ), 0) END,
        bottle.quantity_on_hand - bottle.reserved_quantity,
        CASE WHEN series_size.box_supply_id IS NULL THEN 10 ELSE coalesce((
          SELECT box.quantity_on_hand - box.reserved_quantity
          FROM public.supply_items AS box
          WHERE box.id = series_size.box_supply_id
            AND box.status = 'active'
        ), 0) END
      ) AS can_make
      FROM public.product_series AS series
      INNER JOIN public.series_sizes AS series_size
        ON series_size.series_id = series.id
        AND series_size.size_ml = product_variant.size_ml
        AND series_size.is_active
      INNER JOIN public.supply_items AS bottle
        ON bottle.id = series_size.bottle_supply_id
        AND bottle.status = 'active'
      WHERE series.id = product.series_id
        AND series.status = 'active'
    ) AS material ON true
    WHERE product_variant.id = p_variant_id
      AND product_variant.status = 'active'
      AND product.status = 'active'
  ), 0);
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.reserve_storefront_checkout_stock(
  p_checkout_session_id uuid,
  p_variant_ids uuid[],
  p_quantities integer[],
  p_expires_at timestamptz
)
RETURNS TABLE(
  reservation_id uuid,
  variant_id uuid,
  quantity integer,
  expires_at timestamptz,
  idempotent boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_checkout_status public.checkout_status;
  v_checkout_expires_at timestamptz;
  v_reservation record;
  v_product record;
  v_variant record;
  v_oil_demand record;
  v_oil_lot record;
  v_reservation_count integer := 0;
  v_active_reservation_count integer := 0;
  v_matching_reservation_count integer := 0;
  v_variant_count integer := 0;
  v_expected_count integer;
  v_available_oil_ml integer;
  v_remaining_oil_need_ml integer;
  v_take_oil_ml integer;
  v_sellable boolean;
  v_recipe record;
  v_supply record;
  v_base_supply_id uuid;
  v_finished_quantity integer;
  v_make_quantity integer;
  v_make_oil_ml integer;
  v_make_base_ml integer;
  v_supply_ids uuid[] := '{}';
  v_supply_quantities integer[] := '{}';
BEGIN
  IF p_checkout_session_id IS NULL
    OR p_variant_ids IS NULL
    OR p_quantities IS NULL
    OR p_expires_at IS NULL
    OR array_ndims(p_variant_ids) <> 1
    OR array_ndims(p_quantities) <> 1 THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'Storefront reservation requires one-dimensional checkout items and an expiry';
  END IF;

  v_expected_count := cardinality(p_variant_ids);
  IF v_expected_count = 0
    OR cardinality(p_quantities) <> v_expected_count
    OR array_position(p_variant_ids, NULL) IS NOT NULL
    OR array_position(p_quantities, NULL) IS NOT NULL
    OR EXISTS (
      SELECT 1
      FROM unnest(p_variant_ids, p_quantities) AS requested(variant_id, quantity)
      WHERE requested.quantity <= 0
    )
    OR EXISTS (
      SELECT 1
      FROM unnest(p_variant_ids) AS requested(variant_id)
      GROUP BY requested.variant_id
      HAVING count(*) > 1
    ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'Storefront reservation items must be unique positive variant quantities';
  END IF;

  SELECT checkout_session.status, checkout_session.expires_at
  INTO v_checkout_status, v_checkout_expires_at
  FROM public.checkout_sessions AS checkout_session
  WHERE checkout_session.id = p_checkout_session_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0002',
      MESSAGE = 'Checkout session was not found';
  END IF;

  FOR v_reservation IN
    SELECT reservation.id, reservation.variant_id, reservation.quantity,
           reservation.status, reservation.expires_at
    FROM public.stock_reservations AS reservation
    WHERE reservation.checkout_session_id = p_checkout_session_id
    ORDER BY reservation.variant_id
    FOR UPDATE
  LOOP
    v_reservation_count := v_reservation_count + 1;
    IF v_reservation.status = 'active' THEN
      v_active_reservation_count := v_active_reservation_count + 1;
    END IF;
  END LOOP;

  IF v_reservation_count > 0 THEN
    SELECT count(*)
    INTO v_matching_reservation_count
    FROM public.stock_reservations AS reservation
    INNER JOIN unnest(p_variant_ids, p_quantities) AS requested(variant_id, quantity)
      ON requested.variant_id = reservation.variant_id
      AND requested.quantity = reservation.quantity
    WHERE reservation.checkout_session_id = p_checkout_session_id
      AND reservation.status = 'active';

    IF v_active_reservation_count <> v_reservation_count
      OR v_matching_reservation_count <> v_expected_count
      OR v_reservation_count <> v_expected_count THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = 'Checkout already owns a different reservation set';
    END IF;

    IF NOT public.storefront_checkout_holds_match(p_checkout_session_id) THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = 'Checkout already owns a different material reservation set';
    END IF;

    RETURN QUERY
    SELECT reservation.id, reservation.variant_id, reservation.quantity,
           reservation.expires_at, true
    FROM public.stock_reservations AS reservation
    WHERE reservation.checkout_session_id = p_checkout_session_id
    ORDER BY reservation.variant_id;
    RETURN;
  END IF;

  IF v_checkout_status <> 'open'
    OR v_checkout_expires_at <= clock_timestamp()
    OR p_expires_at <= clock_timestamp()
    OR p_expires_at > v_checkout_expires_at THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'Checkout must be open and unexpired before stock can be reserved';
  END IF;

  -- Every inventory path locks products, variants, supplies, then oil lots,
  -- each in a stable order.
  FOR v_product IN
    SELECT product.id, product.status
    FROM public.products AS product
    INNER JOIN (
      SELECT DISTINCT product_variant.product_id
      FROM public.product_variants AS product_variant
      WHERE product_variant.id = ANY(p_variant_ids)
    ) AS candidate ON candidate.product_id = product.id
    ORDER BY product.id
    FOR UPDATE OF product
  LOOP
    IF v_product.status <> 'active' THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = 'All reserved products must be active';
    END IF;
  END LOOP;

  FOR v_variant IN
    SELECT product_variant.id, product_variant.product_id, product_variant.size_ml,
           product_variant.status, product_variant.quantity_on_hand,
           product_variant.qty_reserved, requested.quantity
    FROM public.product_variants AS product_variant
    INNER JOIN unnest(p_variant_ids, p_quantities) AS requested(variant_id, quantity)
      ON requested.variant_id = product_variant.id
    ORDER BY product_variant.id
    FOR UPDATE OF product_variant
  LOOP
    v_variant_count := v_variant_count + 1;

    SELECT EXISTS (
      SELECT 1
      FROM public.product_publications AS publication
      INNER JOIN public.variant_prices AS price
        ON price.variant_id = v_variant.id
      WHERE publication.product_id = v_variant.product_id
        AND publication.status = 'published'
        AND publication.legal_approved_at IS NOT NULL
        AND publication.legal_approval_reference IS NOT NULL
        AND publication.content_approved_at IS NOT NULL
        AND publication.content_approval_reference IS NOT NULL
        AND publication.media_approved_at IS NOT NULL
        AND publication.media_approval_reference IS NOT NULL
        AND price.active
        AND price.approved_at IS NOT NULL
        AND price.approval_reference IS NOT NULL
        AND price.currency = 'INR'
        AND price.amount_minor > 0
    )
    INTO v_sellable;

    IF v_variant.status <> 'active' OR NOT v_sellable THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = 'Every reserved variant must be active, published, and price-approved';
    END IF;

    -- Finished bottles go first, as in Ops. The rest is made at settlement, so
    -- its oil, base and packaging are held now at the series' own share.
    v_finished_quantity := LEAST(
      v_variant.quantity,
      v_variant.quantity_on_hand - v_variant.qty_reserved
    );
    v_make_quantity := v_variant.quantity - v_finished_quantity;
    v_make_oil_ml := 0;
    v_make_base_ml := 0;

    IF v_make_quantity > 0 THEN
      SELECT series.oil_concentration_percent,
             series_size.bottle_supply_id,
             series_size.box_supply_id
      INTO v_recipe
      FROM public.products AS product
      INNER JOIN public.product_series AS series
        ON series.id = product.series_id
      INNER JOIN public.series_sizes AS series_size
        ON series_size.series_id = series.id
      WHERE product.id = v_variant.product_id
        AND series.status = 'active'
        AND series_size.size_ml = v_variant.size_ml
        AND series_size.is_active
        AND series_size.bottle_supply_id IS NOT NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION USING
          ERRCODE = 'P1001',
          MESSAGE = 'Insufficient available stock for a reserved variant';
      END IF;

      v_make_oil_ml := (
        (v_variant.size_ml::bigint * v_make_quantity * v_recipe.oil_concentration_percent + 99) / 100
      )::integer;
      v_make_base_ml := v_variant.size_ml * v_make_quantity - v_make_oil_ml;

      v_supply_ids := v_supply_ids || v_recipe.bottle_supply_id;
      v_supply_quantities := v_supply_quantities || v_make_quantity;
      IF v_recipe.box_supply_id IS NOT NULL THEN
        v_supply_ids := v_supply_ids || v_recipe.box_supply_id;
        v_supply_quantities := v_supply_quantities || v_make_quantity;
      END IF;
      IF v_make_base_ml > 0 THEN
        IF v_base_supply_id IS NULL THEN
          SELECT supply.id
          INTO v_base_supply_id
          FROM public.supply_items AS supply
          WHERE supply.kind = 'base'
            AND supply.status = 'active';
          IF NOT FOUND THEN
            RAISE EXCEPTION USING
              ERRCODE = 'P1003',
              MESSAGE = 'Insufficient supplies for the checkout reservation';
          END IF;
        END IF;
        v_supply_ids := v_supply_ids || v_base_supply_id;
        v_supply_quantities := v_supply_quantities || v_make_base_ml;
      END IF;
    END IF;

    INSERT INTO public.stock_reservations (
      checkout_session_id,
      variant_id,
      quantity,
      make_quantity,
      make_oil_ml,
      make_base_ml,
      expires_at
    )
    VALUES (
      p_checkout_session_id,
      v_variant.id,
      v_variant.quantity,
      v_make_quantity,
      v_make_oil_ml,
      v_make_base_ml,
      p_expires_at
    );

    IF v_finished_quantity > 0 THEN
      UPDATE public.product_variants AS product_variant
      SET
        qty_reserved = product_variant.qty_reserved + v_finished_quantity,
        version = product_variant.version + 1,
        updated_at = clock_timestamp()
      WHERE product_variant.id = v_variant.id;
    END IF;
  END LOOP;

  IF v_variant_count <> v_expected_count THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0002',
      MESSAGE = 'One or more product variants were not found';
  END IF;

  FOR v_supply IN
    SELECT supply.id, supply.status, supply.quantity_on_hand, supply.reserved_quantity,
           demand.quantity
    FROM public.supply_items AS supply
    INNER JOIN (
      SELECT needed.supply_id, sum(needed.quantity)::integer AS quantity
      FROM unnest(v_supply_ids, v_supply_quantities) AS needed(supply_id, quantity)
      GROUP BY needed.supply_id
    ) AS demand ON demand.supply_id = supply.id
    ORDER BY supply.id
    FOR UPDATE OF supply
  LOOP
    IF v_supply.status <> 'active'
      OR v_supply.quantity_on_hand - v_supply.reserved_quantity < v_supply.quantity THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P1003',
        MESSAGE = 'Insufficient supplies for the checkout reservation';
    END IF;

    UPDATE public.supply_items AS supply
    SET
      reserved_quantity = supply.reserved_quantity + v_supply.quantity,
      version = supply.version + 1,
      updated_at = clock_timestamp()
    WHERE supply.id = v_supply.id;

    INSERT INTO public.supply_reservations (checkout_session_id, supply_id, quantity, expires_at)
    VALUES (p_checkout_session_id, v_supply.id, v_supply.quantity, p_expires_at);
  END LOOP;

  -- Reserve exact FIFO concentrate allocations before any provider payment
  -- session exists. Every owner-side oil consumer subtracts this held quantity
  -- from availability, so a later verified payment cannot be valid but
  -- unfulfillable for lack of raw oil.
  FOR v_oil_demand IN
    SELECT product_variant.product_id,
           sum(reservation.make_oil_ml)::integer AS required_ml
    FROM public.stock_reservations AS reservation
    INNER JOIN public.product_variants AS product_variant
      ON product_variant.id = reservation.variant_id
    WHERE reservation.checkout_session_id = p_checkout_session_id
      AND reservation.make_quantity > 0
    GROUP BY product_variant.product_id
    ORDER BY product_variant.product_id
  LOOP
    v_available_oil_ml := 0;
    FOR v_oil_lot IN
      SELECT oil_lot.id,
             oil_lot.product_id,
             oil_lot.remaining_quantity_ml,
             oil_lot.reserved_quantity_ml,
             oil_lot.created_at
      FROM public.oil_lots AS oil_lot
      WHERE oil_lot.product_id = v_oil_demand.product_id
        AND oil_lot.remaining_quantity_ml > oil_lot.reserved_quantity_ml
      ORDER BY oil_lot.created_at, oil_lot.id
      FOR UPDATE
    LOOP
      v_available_oil_ml := v_available_oil_ml
        + v_oil_lot.remaining_quantity_ml
        - v_oil_lot.reserved_quantity_ml;
    END LOOP;

    IF v_available_oil_ml < v_oil_demand.required_ml THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P1002',
        MESSAGE = 'Insufficient oil for the checkout reservation';
    END IF;

    v_remaining_oil_need_ml := v_oil_demand.required_ml;
    FOR v_oil_lot IN
      SELECT oil_lot.id,
             oil_lot.product_id,
             oil_lot.remaining_quantity_ml,
             oil_lot.reserved_quantity_ml,
             oil_lot.created_at
      FROM public.oil_lots AS oil_lot
      WHERE oil_lot.product_id = v_oil_demand.product_id
        AND oil_lot.remaining_quantity_ml > oil_lot.reserved_quantity_ml
      ORDER BY oil_lot.created_at, oil_lot.id
      FOR UPDATE
    LOOP
      EXIT WHEN v_remaining_oil_need_ml = 0;
      v_take_oil_ml := LEAST(
        v_oil_lot.remaining_quantity_ml - v_oil_lot.reserved_quantity_ml,
        v_remaining_oil_need_ml
      );

      UPDATE public.oil_lots AS oil_lot
      SET
        reserved_quantity_ml = oil_lot.reserved_quantity_ml + v_take_oil_ml,
        version = oil_lot.version + 1,
        updated_at = clock_timestamp()
      WHERE oil_lot.id = v_oil_lot.id
        AND oil_lot.remaining_quantity_ml - oil_lot.reserved_quantity_ml >= v_take_oil_ml;
      IF NOT FOUND THEN
        RAISE EXCEPTION USING
          ERRCODE = '40001',
          MESSAGE = 'Concurrent oil reservation update';
      END IF;

      INSERT INTO public.oil_reservations (
        checkout_session_id,
        lot_id,
        product_id,
        quantity_ml,
        expires_at
      )
      VALUES (
        p_checkout_session_id,
        v_oil_lot.id,
        v_oil_demand.product_id,
        v_take_oil_ml,
        p_expires_at
      );

      v_remaining_oil_need_ml := v_remaining_oil_need_ml - v_take_oil_ml;
    END LOOP;
  END LOOP;

  RETURN QUERY
  SELECT reservation.id, reservation.variant_id, reservation.quantity,
         reservation.expires_at, false
  FROM public.stock_reservations AS reservation
  WHERE reservation.checkout_session_id = p_checkout_session_id
  ORDER BY reservation.variant_id;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.release_storefront_checkout_reservations(
  p_checkout_session_id uuid,
  p_reason text,
  p_released_at timestamptz
)
RETURNS TABLE(
  released_count integer,
  idempotent boolean,
  has_consumed boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_checkout record;
  v_capability text;
  v_reservation record;
  v_product record;
  v_variant record;
  v_oil_reservation record;
  v_supply record;
  v_reservation_count integer := 0;
  v_active_count integer := 0;
  v_consumed_count integer := 0;
  v_oil_reservation_count integer := 0;
  v_active_oil_count integer := 0;
  v_consumed_oil_count integer := 0;
  v_supply_reservation_count integer := 0;
  v_active_supply_count integer := 0;
BEGIN
  IF p_checkout_session_id IS NULL
    OR p_released_at IS NULL
    OR p_reason IS NULL
    OR p_reason NOT IN ('cancelled', 'payment_failed', 'abandoned', 'expired') THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'Storefront reservation release requires a valid reason and timestamp';
  END IF;

  SELECT checkout_session.id, checkout_session.status
  INTO v_checkout
  FROM public.checkout_sessions AS checkout_session
  WHERE checkout_session.id = p_checkout_session_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0002',
      MESSAGE = 'Checkout session was not found';
  END IF;

  -- The regular storefront principal may release a still-open local intent,
  -- but only the separately credentialed finalizer can cancel a provider-bound
  -- payment_pending checkout. That prevents a stale error path from releasing
  -- inventory while a valid Cashfree payment is being finalized.
  IF v_checkout.status = 'payment_pending' THEN
    SELECT capability
    INTO v_capability
    FROM public.runtime_capability_roles
    WHERE role_name = session_user;

    IF v_capability = 'storefront' THEN
      RAISE EXCEPTION USING
        ERRCODE = '42501',
        MESSAGE = 'Storefront runtime cannot release payment-pending reservations';
    END IF;
  END IF;

  FOR v_reservation IN
    SELECT reservation.id, reservation.variant_id, reservation.quantity, reservation.status
    FROM public.stock_reservations AS reservation
    WHERE reservation.checkout_session_id = p_checkout_session_id
    ORDER BY reservation.variant_id
    FOR UPDATE
  LOOP
    v_reservation_count := v_reservation_count + 1;
    IF v_reservation.status = 'active' THEN
      v_active_count := v_active_count + 1;
    ELSIF v_reservation.status = 'consumed' THEN
      v_consumed_count := v_consumed_count + 1;
    END IF;
  END LOOP;

  FOR v_oil_reservation IN
    SELECT oil_reservation.id, oil_reservation.status
    FROM public.oil_reservations AS oil_reservation
    WHERE oil_reservation.checkout_session_id = p_checkout_session_id
    ORDER BY oil_reservation.product_id, oil_reservation.lot_id
    FOR UPDATE
  LOOP
    v_oil_reservation_count := v_oil_reservation_count + 1;
    IF v_oil_reservation.status = 'active' THEN
      v_active_oil_count := v_active_oil_count + 1;
    ELSIF v_oil_reservation.status = 'consumed' THEN
      v_consumed_oil_count := v_consumed_oil_count + 1;
    END IF;
  END LOOP;

  -- The checkout lock above serializes every writer of these rows.
  SELECT count(*)::integer,
         count(*) FILTER (WHERE supply_reservation.status = 'active')::integer
  INTO v_supply_reservation_count, v_active_supply_count
  FROM public.supply_reservations AS supply_reservation
  WHERE supply_reservation.checkout_session_id = p_checkout_session_id;

  IF v_active_count = 0 THEN
    IF v_active_oil_count <> 0 OR v_active_supply_count <> 0 THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = 'Checkout material reservations are inconsistent with stock reservations';
    END IF;
    RETURN QUERY SELECT 0, true, v_consumed_count > 0 OR v_consumed_oil_count > 0;
    RETURN;
  END IF;

  IF v_active_count <> v_reservation_count THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'Checkout reservations are not wholly active';
  END IF;

  -- A checkout covered by finished bottles holds no materials, but one with a
  -- partial/mixed set of holds may not mutate stock.
  IF v_active_oil_count <> v_oil_reservation_count
    OR v_active_supply_count <> v_supply_reservation_count THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'Checkout material reservations are not wholly active';
  END IF;

  FOR v_product IN
    SELECT product.id
    FROM public.products AS product
    INNER JOIN (
      SELECT DISTINCT product_variant.product_id
      FROM public.product_variants AS product_variant
      INNER JOIN public.stock_reservations AS reservation
        ON reservation.variant_id = product_variant.id
      WHERE reservation.checkout_session_id = p_checkout_session_id
        AND reservation.status = 'active'
    ) AS candidate ON candidate.product_id = product.id
    ORDER BY product.id
    FOR UPDATE OF product
  LOOP
    NULL;
  END LOOP;

  FOR v_variant IN
    SELECT product_variant.id, product_variant.qty_reserved,
           reservation.quantity - reservation.make_quantity AS quantity
    FROM public.stock_reservations AS reservation
    INNER JOIN public.product_variants AS product_variant
      ON product_variant.id = reservation.variant_id
    WHERE reservation.checkout_session_id = p_checkout_session_id
      AND reservation.status = 'active'
      AND reservation.quantity > reservation.make_quantity
    ORDER BY product_variant.id
    FOR UPDATE OF product_variant
  LOOP
    IF v_variant.qty_reserved < v_variant.quantity THEN
      RAISE EXCEPTION USING
        ERRCODE = '55000',
        MESSAGE = 'Reserved inventory balance is inconsistent';
    END IF;

    UPDATE public.product_variants AS product_variant
    SET
      qty_reserved = product_variant.qty_reserved - v_variant.quantity,
      version = product_variant.version + 1,
      updated_at = p_released_at
    WHERE product_variant.id = v_variant.id
      AND product_variant.qty_reserved >= v_variant.quantity;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING
        ERRCODE = '55000',
        MESSAGE = 'Reserved inventory balance is inconsistent';
    END IF;
  END LOOP;

  UPDATE public.stock_reservations AS reservation
  SET
    status = CASE WHEN p_reason = 'expired' THEN 'expired'::public.stock_reservation_status
                  ELSE 'released'::public.stock_reservation_status END,
    released_at = p_released_at,
    release_reason = p_reason
  WHERE reservation.checkout_session_id = p_checkout_session_id
    AND reservation.status = 'active';

  FOR v_supply IN
    SELECT supply.id, supply.reserved_quantity, supply_reservation.quantity
    FROM public.supply_reservations AS supply_reservation
    INNER JOIN public.supply_items AS supply
      ON supply.id = supply_reservation.supply_id
    WHERE supply_reservation.checkout_session_id = p_checkout_session_id
      AND supply_reservation.status = 'active'
    ORDER BY supply.id
    FOR UPDATE OF supply_reservation, supply
  LOOP
    IF v_supply.reserved_quantity < v_supply.quantity THEN
      RAISE EXCEPTION USING
        ERRCODE = '55000',
        MESSAGE = 'Reserved supply balance is inconsistent';
    END IF;

    UPDATE public.supply_items AS supply
    SET
      reserved_quantity = supply.reserved_quantity - v_supply.quantity,
      version = supply.version + 1,
      updated_at = p_released_at
    WHERE supply.id = v_supply.id;
  END LOOP;

  UPDATE public.supply_reservations AS supply_reservation
  SET
    status = CASE WHEN p_reason = 'expired' THEN 'expired'::public.stock_reservation_status
                  ELSE 'released'::public.stock_reservation_status END,
    released_at = p_released_at,
    release_reason = p_reason
  WHERE supply_reservation.checkout_session_id = p_checkout_session_id
    AND supply_reservation.status = 'active';

  FOR v_oil_reservation IN
    SELECT oil_reservation.id,
           oil_reservation.lot_id,
           oil_reservation.quantity_ml,
           oil_lot.reserved_quantity_ml,
           oil_lot.remaining_quantity_ml
    FROM public.oil_reservations AS oil_reservation
    INNER JOIN public.oil_lots AS oil_lot
      ON oil_lot.id = oil_reservation.lot_id
    WHERE oil_reservation.checkout_session_id = p_checkout_session_id
      AND oil_reservation.status = 'active'
    ORDER BY oil_reservation.product_id, oil_lot.created_at, oil_lot.id
    FOR UPDATE OF oil_reservation, oil_lot
  LOOP
    IF v_oil_reservation.reserved_quantity_ml < v_oil_reservation.quantity_ml
      OR v_oil_reservation.remaining_quantity_ml < v_oil_reservation.quantity_ml THEN
      RAISE EXCEPTION USING
        ERRCODE = '55000',
        MESSAGE = 'Reserved oil balance is inconsistent';
    END IF;

    UPDATE public.oil_lots AS oil_lot
    SET
      reserved_quantity_ml = oil_lot.reserved_quantity_ml - v_oil_reservation.quantity_ml,
      version = oil_lot.version + 1,
      updated_at = p_released_at
    WHERE oil_lot.id = v_oil_reservation.lot_id
      AND oil_lot.reserved_quantity_ml >= v_oil_reservation.quantity_ml;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING
        ERRCODE = '55000',
        MESSAGE = 'Reserved oil balance is inconsistent';
    END IF;
  END LOOP;

  UPDATE public.oil_reservations AS oil_reservation
  SET
    status = CASE WHEN p_reason = 'expired' THEN 'expired'::public.stock_reservation_status
                  ELSE 'released'::public.stock_reservation_status END,
    released_at = p_released_at,
    release_reason = p_reason
  WHERE oil_reservation.checkout_session_id = p_checkout_session_id
    AND oil_reservation.status = 'active';

  RETURN QUERY SELECT v_active_count, false, false;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.settle_storefront_checkout_reservations(
  p_checkout_session_id uuid,
  p_order_id uuid,
  p_settled_at timestamptz
)
RETURNS TABLE(
  consumed_count integer,
  idempotent boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_order record;
  v_reservation record;
  v_product record;
  v_variant record;
  v_oil_reservation record;
  v_supply record;
  v_location_id uuid;
  v_reservation_count integer := 0;
  v_active_count integer := 0;
  v_consumed_count integer := 0;
  v_oil_reservation_count integer := 0;
  v_consumed_oil_count integer := 0;
  v_supply_reservation_count integer := 0;
  v_consumed_supply_count integer := 0;
  v_quantity_on_hand integer;
  v_order_quantity integer;
  v_idempotency_key text;
  v_after_ml integer;
BEGIN
  IF p_checkout_session_id IS NULL OR p_order_id IS NULL OR p_settled_at IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'Storefront sale settlement requires a checkout, order, and timestamp';
  END IF;

  PERFORM 1
  FROM public.checkout_sessions AS checkout_session
  WHERE checkout_session.id = p_checkout_session_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0002',
      MESSAGE = 'Checkout session was not found';
  END IF;

  SELECT commerce_order.checkout_session_id,
         commerce_order.status,
         commerce_order.payment_state
  INTO v_order
  FROM public.commerce_orders AS commerce_order
  WHERE commerce_order.id = p_order_id
  FOR UPDATE;
  IF NOT FOUND OR v_order.checkout_session_id <> p_checkout_session_id THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'Order does not belong to the checkout reservation';
  END IF;

  IF v_order.status IN ('cancelled', 'returned')
    OR v_order.payment_state NOT IN ('prepaid_pending', 'paid', 'cod_collected') THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'Order is not eligible for inventory settlement';
  END IF;

  FOR v_reservation IN
    SELECT reservation.id, reservation.variant_id, reservation.quantity, reservation.status
    FROM public.stock_reservations AS reservation
    WHERE reservation.checkout_session_id = p_checkout_session_id
    ORDER BY reservation.variant_id
    FOR UPDATE
  LOOP
    v_reservation_count := v_reservation_count + 1;
    IF v_reservation.status = 'active' THEN
      v_active_count := v_active_count + 1;
    ELSIF v_reservation.status = 'consumed' THEN
      v_consumed_count := v_consumed_count + 1;
    END IF;
  END LOOP;

  SELECT count(*)::integer,
         count(*) FILTER (WHERE oil_reservation.status = 'consumed')::integer
  INTO v_oil_reservation_count, v_consumed_oil_count
  FROM public.oil_reservations AS oil_reservation
  WHERE oil_reservation.checkout_session_id = p_checkout_session_id;

  SELECT count(*)::integer,
         count(*) FILTER (WHERE supply_reservation.status = 'consumed')::integer
  INTO v_supply_reservation_count, v_consumed_supply_count
  FROM public.supply_reservations AS supply_reservation
  WHERE supply_reservation.checkout_session_id = p_checkout_session_id;

  IF v_reservation_count = 0 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0002',
      MESSAGE = 'Checkout reservation was not found';
  END IF;

  IF v_consumed_count = v_reservation_count THEN
    IF v_consumed_oil_count <> v_oil_reservation_count
      OR v_consumed_supply_count <> v_supply_reservation_count THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = 'Consumed stock reservations have an inconsistent material settlement';
    END IF;
    RETURN QUERY SELECT 0, true;
    RETURN;
  END IF;

  IF v_active_count <> v_reservation_count THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'Checkout reservations are not wholly active';
  END IF;

  FOR v_reservation IN
    SELECT reservation.variant_id, reservation.quantity
    FROM public.stock_reservations AS reservation
    WHERE reservation.checkout_session_id = p_checkout_session_id
      AND reservation.status = 'active'
    ORDER BY reservation.variant_id
  LOOP
    SELECT COALESCE(sum(order_item.quantity), 0)
    INTO v_order_quantity
    FROM public.commerce_order_items AS order_item
    WHERE order_item.order_id = p_order_id
      AND order_item.variant_id = v_reservation.variant_id;
    IF v_order_quantity <> v_reservation.quantity THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = 'Order items do not exactly match the checkout reservation';
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM public.commerce_order_items AS order_item
    WHERE order_item.order_id = p_order_id
      AND (
        order_item.variant_id IS NULL
        OR NOT EXISTS (
          SELECT 1
          FROM public.stock_reservations AS reservation
          WHERE reservation.checkout_session_id = p_checkout_session_id
            AND reservation.status = 'active'
            AND reservation.variant_id = order_item.variant_id
        )
      )
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'Order items do not exactly match the checkout reservation';
  END IF;

  -- Settlement consumes the exact material holds made before the provider
  -- session was issued. Never recalculate from the series' current recipe or
  -- whichever stock happens to be available now: either would let a later
  -- change alter a paid checkout.
  IF NOT public.storefront_checkout_holds_match(p_checkout_session_id) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'Checkout does not own the exact active material reservation set';
  END IF;

  SELECT location.id
  INTO v_location_id
  FROM public.locations AS location
  WHERE location.code = 'MAIN'
  FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0002',
      MESSAGE = 'Inventory location MAIN is not configured';
  END IF;

  -- Maintain the same product-then-variant lock order as reservation release.
  FOR v_product IN
    SELECT product.id
    FROM public.products AS product
    INNER JOIN (
      SELECT DISTINCT product_variant.product_id
      FROM public.product_variants AS product_variant
      INNER JOIN public.stock_reservations AS reservation
        ON reservation.variant_id = product_variant.id
      WHERE reservation.checkout_session_id = p_checkout_session_id
        AND reservation.status = 'active'
    ) AS candidate ON candidate.product_id = product.id
    ORDER BY product.id
    FOR UPDATE OF product
  LOOP
    NULL;
  END LOOP;

  PERFORM 1
  FROM public.oil_movements AS oil_movement
  WHERE oil_movement.ref_type = 'commerce_order'
    AND oil_movement.ref_id = p_order_id::text
    AND oil_movement.type = 'sale';
  IF FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'Active checkout reservations already have oil settlement movements';
  END IF;

  FOR v_variant IN
    SELECT product_variant.id, product_variant.product_id, product_variant.size_ml,
           product_variant.cost_cents, product_variant.quantity_on_hand,
           product_variant.qty_reserved, reservation.quantity,
           reservation.make_quantity,
           reservation.quantity - reservation.make_quantity AS finished_quantity
    FROM public.stock_reservations AS reservation
    INNER JOIN public.product_variants AS product_variant
      ON product_variant.id = reservation.variant_id
    WHERE reservation.checkout_session_id = p_checkout_session_id
      AND reservation.status = 'active'
    ORDER BY product_variant.id
    FOR UPDATE OF product_variant
  LOOP
    IF v_variant.quantity_on_hand < v_variant.finished_quantity
      OR v_variant.qty_reserved < v_variant.finished_quantity THEN
      RAISE EXCEPTION USING
        ERRCODE = '55000',
        MESSAGE = 'Reserved inventory balance is inconsistent';
    END IF;

    v_idempotency_key := 'commerce-order:' || p_order_id::text || ':' || v_variant.id::text;
    PERFORM 1
    FROM public.stock_movements AS stock_movement
    WHERE stock_movement.idempotency_key = v_idempotency_key;
    IF FOUND THEN
      RAISE EXCEPTION USING
        ERRCODE = '55000',
        MESSAGE = 'Active checkout reservations already have stock settlement movements';
    END IF;

    -- Bottles made for this order enter finished stock first, exactly as in an
    -- Ops sale, so the sale movement stays the one record of what left.
    v_quantity_on_hand := v_variant.quantity_on_hand + v_variant.make_quantity;
    IF v_variant.make_quantity > 0 THEN
      INSERT INTO public.stock_movements (
        variant_id,
        location_id,
        type,
        quantity_delta,
        quantity_after,
        ref_type,
        ref_id,
        note,
        idempotency_key
      )
      VALUES (
        v_variant.id,
        v_location_id,
        'receive',
        v_variant.make_quantity,
        v_quantity_on_hand,
        'fill',
        p_order_id::text,
        'Made at sale',
        'fill:commerce-order:' || p_order_id::text || ':' || v_variant.id::text
      );
    END IF;

    INSERT INTO public.stock_movements (
      variant_id,
      location_id,
      type,
      quantity_delta,
      quantity_after,
      ref_type,
      ref_id,
      note,
      idempotency_key,
      unit_cost_cents,
      cost_basis
    )
    VALUES (
      v_variant.id,
      v_location_id,
      'sale',
      -v_variant.quantity,
      v_quantity_on_hand - v_variant.quantity,
      'commerce_order',
      p_order_id::text,
      'Storefront order inventory settlement',
      v_idempotency_key,
      v_variant.cost_cents,
      'snapshot'
    );

    UPDATE public.product_variants AS product_variant
    SET
      quantity_on_hand = product_variant.quantity_on_hand - v_variant.finished_quantity,
      qty_reserved = product_variant.qty_reserved - v_variant.finished_quantity,
      version = product_variant.version + 1,
      updated_at = p_settled_at
    WHERE product_variant.id = v_variant.id
      AND product_variant.quantity_on_hand >= v_variant.finished_quantity
      AND product_variant.qty_reserved >= v_variant.finished_quantity;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING
        ERRCODE = '55000',
        MESSAGE = 'Reserved inventory balance is inconsistent';
    END IF;
  END LOOP;

  FOR v_supply IN
    SELECT supply.id, supply.quantity_on_hand, supply.reserved_quantity,
           supply_reservation.quantity
    FROM public.supply_reservations AS supply_reservation
    INNER JOIN public.supply_items AS supply
      ON supply.id = supply_reservation.supply_id
    WHERE supply_reservation.checkout_session_id = p_checkout_session_id
      AND supply_reservation.status = 'active'
    ORDER BY supply.id
    FOR UPDATE OF supply_reservation, supply
  LOOP
    IF v_supply.reserved_quantity < v_supply.quantity
      OR v_supply.quantity_on_hand < v_supply.quantity THEN
      RAISE EXCEPTION USING
        ERRCODE = '55000',
        MESSAGE = 'Reserved supply balance is inconsistent';
    END IF;

    INSERT INTO public.supply_movements (
      supply_id,
      type,
      quantity_delta,
      quantity_after,
      ref_type,
      ref_id,
      note,
      idempotency_key
    )
    VALUES (
      v_supply.id,
      'sale',
      -v_supply.quantity,
      v_supply.quantity_on_hand - v_supply.quantity,
      'commerce_order',
      p_order_id::text,
      'Made for a storefront order',
      'supply:commerce-order:' || p_order_id::text || ':' || v_supply.id::text
    );

    UPDATE public.supply_items AS supply
    SET
      quantity_on_hand = supply.quantity_on_hand - v_supply.quantity,
      reserved_quantity = supply.reserved_quantity - v_supply.quantity,
      version = supply.version + 1,
      updated_at = p_settled_at
    WHERE supply.id = v_supply.id;
  END LOOP;

  FOR v_oil_reservation IN
    SELECT oil_reservation.id,
           oil_reservation.lot_id,
           oil_reservation.product_id,
           oil_reservation.quantity_ml,
           oil_lot.remaining_quantity_ml,
           oil_lot.reserved_quantity_ml
    FROM public.oil_reservations AS oil_reservation
    INNER JOIN public.oil_lots AS oil_lot
      ON oil_lot.id = oil_reservation.lot_id
    WHERE oil_reservation.checkout_session_id = p_checkout_session_id
      AND oil_reservation.status = 'active'
    ORDER BY oil_reservation.product_id, oil_lot.created_at, oil_lot.id
    FOR UPDATE OF oil_reservation, oil_lot
  LOOP
    IF v_oil_reservation.remaining_quantity_ml < v_oil_reservation.quantity_ml
      OR v_oil_reservation.reserved_quantity_ml < v_oil_reservation.quantity_ml THEN
      RAISE EXCEPTION USING
        ERRCODE = '55000',
        MESSAGE = 'Reserved oil balance is inconsistent';
    END IF;

    v_idempotency_key := 'oil:commerce-order:' || p_order_id::text || ':' || v_oil_reservation.lot_id::text;
    PERFORM 1
    FROM public.oil_movements AS oil_movement
    WHERE oil_movement.idempotency_key = v_idempotency_key;
    IF FOUND THEN
      RAISE EXCEPTION USING
        ERRCODE = '55000',
        MESSAGE = 'Active checkout reservations already have oil settlement movements';
    END IF;

    v_after_ml := v_oil_reservation.remaining_quantity_ml - v_oil_reservation.quantity_ml;
    INSERT INTO public.oil_movements (
      lot_id,
      product_id,
      type,
      quantity_delta_ml,
      quantity_after_ml,
      ref_type,
      ref_id,
      note,
      idempotency_key
    )
    VALUES (
      v_oil_reservation.lot_id,
      v_oil_reservation.product_id,
      'sale',
      -v_oil_reservation.quantity_ml,
      v_after_ml,
      'commerce_order',
      p_order_id::text,
      'Storefront order oil settlement',
      v_idempotency_key
    );

    UPDATE public.oil_lots AS oil_lot
    SET
      remaining_quantity_ml = oil_lot.remaining_quantity_ml - v_oil_reservation.quantity_ml,
      reserved_quantity_ml = oil_lot.reserved_quantity_ml - v_oil_reservation.quantity_ml,
      version = oil_lot.version + 1,
      updated_at = p_settled_at
    WHERE oil_lot.id = v_oil_reservation.lot_id
      AND oil_lot.remaining_quantity_ml >= v_oil_reservation.quantity_ml
      AND oil_lot.reserved_quantity_ml >= v_oil_reservation.quantity_ml;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING
        ERRCODE = '55000',
        MESSAGE = 'Reserved oil balance is inconsistent';
    END IF;
  END LOOP;

  UPDATE public.stock_reservations AS reservation
  SET
    status = 'consumed'::public.stock_reservation_status,
    released_at = p_settled_at,
    release_reason = 'order_settled'
  WHERE reservation.checkout_session_id = p_checkout_session_id
    AND reservation.status = 'active';

  UPDATE public.supply_reservations AS supply_reservation
  SET
    status = 'consumed'::public.stock_reservation_status,
    released_at = p_settled_at,
    release_reason = 'order_settled'
  WHERE supply_reservation.checkout_session_id = p_checkout_session_id
    AND supply_reservation.status = 'active';

  UPDATE public.oil_reservations AS oil_reservation
  SET
    status = 'consumed'::public.stock_reservation_status,
    released_at = p_settled_at,
    release_reason = 'order_settled'
  WHERE oil_reservation.checkout_session_id = p_checkout_session_id
    AND oil_reservation.status = 'active';

  RETURN QUERY SELECT v_active_count, false;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.bind_storefront_cashfree_payment_attempt(
  p_payment_attempt_id uuid,
  p_provider_order_id text,
  p_provider_session_id text,
  p_bound_at timestamptz
)
RETURNS TABLE(
  order_id uuid,
  checkout_session_id uuid,
  idempotent boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_initial_order_id uuid;
  v_checkout record;
  v_order record;
  v_attempt record;
  v_settings record;
  v_order_item_count integer;
  v_invalid_item_count integer;
  v_reservation_mismatch_count integer;
  v_subtotal_amount_minor bigint;
  v_expected_shipping_amount_minor integer;
BEGIN
  IF p_payment_attempt_id IS NULL
    OR p_provider_order_id IS NULL
    OR btrim(p_provider_order_id) = ''
    OR p_provider_session_id IS NULL
    OR btrim(p_provider_session_id) = ''
    OR p_bound_at IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'Cashfree payment binding requires the attempt, provider order, payment session, and timestamp';
  END IF;

  -- The normal runtime has no UPDATE grant on order_id. Read the immutable
  -- relationship first, then use the checkout -> order -> attempt lock order
  -- shared with finalization to serialize all payment transitions.
  SELECT payment_attempt.order_id
  INTO v_initial_order_id
  FROM public.payment_attempts AS payment_attempt
  WHERE payment_attempt.id = p_payment_attempt_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0002',
      MESSAGE = 'Cashfree payment attempt was not found';
  END IF;

  SELECT checkout_session.id, checkout_session.status, checkout_session.expires_at
  INTO v_checkout
  FROM public.commerce_orders AS commerce_order
  INNER JOIN public.checkout_sessions AS checkout_session
    ON checkout_session.id = commerce_order.checkout_session_id
  WHERE commerce_order.id = v_initial_order_id
  FOR UPDATE OF checkout_session;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0002',
      MESSAGE = 'Cashfree payment checkout was not found';
  END IF;

  SELECT commerce_order.id,
         commerce_order.status,
         commerce_order.payment_state,
         commerce_order.currency,
         commerce_order.subtotal_amount_minor,
         commerce_order.shipping_amount_minor,
         commerce_order.tax_amount_minor,
         commerce_order.discount_amount_minor,
         commerce_order.total_amount_minor
  INTO v_order
  FROM public.commerce_orders AS commerce_order
  WHERE commerce_order.id = v_initial_order_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0002',
      MESSAGE = 'Cashfree payment order was not found';
  END IF;

  SELECT payment_attempt.id,
         payment_attempt.order_id,
         payment_attempt.provider,
         payment_attempt.status,
         payment_attempt.provider_order_id,
         payment_attempt.provider_session_id,
         payment_attempt.amount_minor,
         payment_attempt.currency
  INTO v_attempt
  FROM public.payment_attempts AS payment_attempt
  WHERE payment_attempt.id = p_payment_attempt_id
  FOR UPDATE;
  IF NOT FOUND
    OR v_attempt.order_id <> v_order.id
    OR v_attempt.provider <> 'cashfree'
    OR v_attempt.amount_minor <> v_order.total_amount_minor
    OR v_attempt.currency <> v_order.currency
    OR v_order.currency <> 'INR' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'Cashfree payment attempt does not match its immutable order total';
  END IF;

  IF v_checkout.expires_at <= p_bound_at
    OR v_checkout.expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'Cashfree payment checkout expired before its provider session could be bound';
  END IF;

  IF v_attempt.status = 'pending' THEN
    IF v_attempt.provider_order_id IS NOT DISTINCT FROM p_provider_order_id
      AND v_attempt.provider_session_id IS NOT DISTINCT FROM p_provider_session_id
      AND v_order.status = 'pending'
      AND v_order.payment_state = 'prepaid_pending'
      AND v_checkout.status = 'payment_pending' THEN
      RETURN QUERY SELECT v_order.id, v_checkout.id, true;
      RETURN;
    END IF;
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'Cashfree payment attempt is already bound to another provider session';
  END IF;

  IF v_attempt.status <> 'created'
    OR v_attempt.provider_order_id IS NOT NULL
    OR v_attempt.provider_session_id IS NOT NULL
    OR v_order.status <> 'pending'
    OR v_order.payment_state <> 'unpaid'
    OR v_checkout.status <> 'open' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'Cashfree payment attempt is not eligible for provider binding';
  END IF;

  -- The normal role can only create a shell. Before a provider identity is
  -- bound, derive the payable amount from the currently approved catalog and
  -- require it to exactly match both the immutable order lines and the active
  -- stock reservation set. A forged normal-role INSERT therefore cannot turn
  -- an arbitrary order total into a payable/finalizable sale.
  SELECT count(*)::integer,
         coalesce(sum(order_item.line_total_amount_minor), 0)
  INTO v_order_item_count, v_subtotal_amount_minor
  FROM public.commerce_order_items AS order_item
  WHERE order_item.order_id = v_order.id;

  SELECT count(*)::integer
  INTO v_invalid_item_count
  FROM public.commerce_order_items AS order_item
  LEFT JOIN public.product_variants AS product_variant
    ON product_variant.id = order_item.variant_id
  LEFT JOIN public.products AS product
    ON product.id = product_variant.product_id
  LEFT JOIN public.product_publications AS publication
    ON publication.product_id = product.id
  LEFT JOIN public.variant_prices AS price
    ON price.variant_id = product_variant.id
  WHERE order_item.order_id = v_order.id
    AND (
      order_item.variant_id IS NULL
      OR product_variant.id IS NULL
      OR product.status <> 'active'
      OR product_variant.status <> 'active'
      OR publication.status <> 'published'
      OR publication.legal_approved_at IS NULL
      OR publication.legal_approval_reference IS NULL
      OR publication.content_approved_at IS NULL
      OR publication.content_approval_reference IS NULL
      OR publication.media_approved_at IS NULL
      OR publication.media_approval_reference IS NULL
      OR price.variant_id IS NULL
      OR price.active IS DISTINCT FROM true
      OR price.approved_at IS NULL
      OR price.approval_reference IS NULL
      OR price.currency <> 'INR'
      OR price.amount_minor <= 0
      OR order_item.sku_snapshot <> product_variant.sku
      OR order_item.size_ml_snapshot <> product_variant.size_ml
      OR order_item.product_name_snapshot IS DISTINCT FROM publication.public_name
      OR order_item.unit_price_amount_minor <> price.amount_minor
      OR order_item.line_total_amount_minor <> price.amount_minor * order_item.quantity
    );

  WITH order_quantities AS (
    SELECT order_item.variant_id,
           sum(order_item.quantity)::integer AS quantity,
           count(*)::integer AS line_count
    FROM public.commerce_order_items AS order_item
    WHERE order_item.order_id = v_order.id
    GROUP BY order_item.variant_id
  ), reservation_quantities AS (
    SELECT reservation.variant_id, reservation.quantity
    FROM public.stock_reservations AS reservation
    WHERE reservation.checkout_session_id = v_checkout.id
      AND reservation.status = 'active'
    FOR UPDATE
  )
  SELECT count(*)::integer
  INTO v_reservation_mismatch_count
  FROM order_quantities
  FULL OUTER JOIN reservation_quantities
    ON reservation_quantities.variant_id = order_quantities.variant_id
  WHERE order_quantities.variant_id IS NULL
    OR reservation_quantities.variant_id IS NULL
    OR order_quantities.quantity IS DISTINCT FROM reservation_quantities.quantity
    OR order_quantities.line_count <> 1;

  SELECT commerce_settings.checkout_enabled,
         commerce_settings.currency,
         commerce_settings.flat_shipping_amount_minor,
         commerce_settings.free_shipping_threshold_minor,
         commerce_settings.tax_treatment,
         commerce_settings.tax_policy_approved,
         commerce_settings.tax_approval_reference,
         commerce_settings.catalog_legal_approved,
         commerce_settings.legal_approval_reference,
         commerce_settings.support_channel,
         commerce_settings.support_operations_approved,
         commerce_settings.shipping_policy_approved,
         commerce_settings.returns_policy_approved,
         commerce_settings.cancellation_policy_approved
  INTO v_settings
  FROM public.commerce_settings AS commerce_settings
  WHERE commerce_settings.id = 'primary'
  FOR SHARE;
  IF NOT FOUND
    OR v_settings.checkout_enabled IS DISTINCT FROM true
    OR v_settings.currency <> 'INR'
    OR v_settings.flat_shipping_amount_minor IS NULL
    OR v_settings.free_shipping_threshold_minor IS NULL
    OR v_settings.tax_treatment <> 'prices_include_approved_tax'
    OR v_settings.tax_policy_approved IS DISTINCT FROM true
    OR v_settings.tax_approval_reference IS NULL
    OR v_settings.catalog_legal_approved IS DISTINCT FROM true
    OR v_settings.legal_approval_reference IS NULL
    OR v_settings.support_channel IS NULL
    OR v_settings.support_operations_approved IS DISTINCT FROM true
    OR v_settings.shipping_policy_approved IS DISTINCT FROM true
    OR v_settings.returns_policy_approved IS DISTINCT FROM true
    OR v_settings.cancellation_policy_approved IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'Cashfree payment binding requires the approved checkout policy';
  END IF;

  v_expected_shipping_amount_minor := CASE
    WHEN v_subtotal_amount_minor >= v_settings.free_shipping_threshold_minor THEN 0
    ELSE v_settings.flat_shipping_amount_minor
  END;
  IF v_order_item_count = 0
    OR v_invalid_item_count <> 0
    OR v_reservation_mismatch_count <> 0
    OR NOT public.storefront_checkout_holds_match(v_checkout.id)
    OR v_subtotal_amount_minor <> v_order.subtotal_amount_minor
    OR v_order.shipping_amount_minor <> v_expected_shipping_amount_minor
    OR v_order.tax_amount_minor <> 0
    OR v_order.discount_amount_minor <> 0
    OR v_order.total_amount_minor <> v_subtotal_amount_minor + v_expected_shipping_amount_minor THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'Cashfree payment intent does not match approved catalog prices, shipping, stock, and oil reservations';
  END IF;

  UPDATE public.payment_attempts AS payment_attempt
  SET
    status = 'pending'::public.payment_attempt_status,
    provider_order_id = p_provider_order_id,
    provider_session_id = p_provider_session_id,
    updated_at = p_bound_at
  WHERE payment_attempt.id = p_payment_attempt_id;

  UPDATE public.commerce_orders AS commerce_order
  SET
    payment_state = 'prepaid_pending'::public.order_payment_state,
    updated_at = p_bound_at
  WHERE commerce_order.id = v_order.id;

  UPDATE public.checkout_sessions AS checkout_session
  SET
    status = 'payment_pending'::public.checkout_status,
    updated_at = p_bound_at
  WHERE checkout_session.id = v_checkout.id;

  RETURN QUERY SELECT v_order.id, v_checkout.id, false;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.enforce_storefront_payment_state_transition()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_table_owner name;
  v_capability text;
BEGIN
  SELECT pg_get_userbyid(table_class.relowner)
  INTO v_table_owner
  FROM pg_catalog.pg_class AS table_class
  WHERE table_class.oid = TG_RELID;

  IF session_user = v_table_owner THEN
    RETURN NEW;
  END IF;

  SELECT capability
  INTO v_capability
  FROM public.runtime_capability_roles
  WHERE role_name = session_user;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'Runtime principal is not registered for payment state changes';
  END IF;

  IF v_capability = 'payment_finalizer' THEN
    RETURN NEW;
  END IF;

  IF v_capability NOT IN ('storefront', 'ops') THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'Runtime principal has no payment-state transition capability';
  END IF;

  IF TG_TABLE_NAME = 'checkout_sessions' THEN
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION USING
        ERRCODE = '42501',
        MESSAGE = 'Storefront runtime cannot transition a checkout payment state';
    END IF;
    IF NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
      RAISE EXCEPTION USING
        ERRCODE = '42501',
        MESSAGE = 'Storefront runtime cannot set checkout completion time';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'commerce_orders' THEN
    IF NEW.status IS DISTINCT FROM OLD.status
      AND NOT (
        v_capability = 'ops'
        AND (
          (OLD.status = 'confirmed' AND NEW.status IN ('processing', 'shipped'))
          OR (OLD.status = 'processing' AND NEW.status = 'shipped')
          OR (OLD.status = 'shipped' AND NEW.status IN ('delivered', 'returned'))
          OR (OLD.status = 'delivered' AND NEW.status = 'returned')
        )
      ) THEN
      RAISE EXCEPTION USING
        ERRCODE = '42501',
        MESSAGE = 'Runtime principal cannot transition this order state';
    END IF;
    IF NEW.payment_state IS DISTINCT FROM OLD.payment_state
      AND NOT (
        (OLD.payment_state = 'paid'
          AND NEW.payment_state IN ('partially_refunded', 'refunded'))
        -- A later refund may complete the total of an earlier partial one.
        OR (OLD.payment_state = 'partially_refunded' AND NEW.payment_state = 'refunded')
      ) THEN
      RAISE EXCEPTION USING
        ERRCODE = '42501',
        MESSAGE = 'Storefront runtime cannot change unpaid or prepaid order payment state';
    END IF;
    IF NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at THEN
      RAISE EXCEPTION USING
        ERRCODE = '42501',
        MESSAGE = 'Storefront runtime cannot record an order cancellation';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'payment_attempts' THEN
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION USING
        ERRCODE = '42501',
        MESSAGE = 'Storefront runtime cannot transition a payment attempt';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION USING
    ERRCODE = 'P0001',
    MESSAGE = 'Unexpected payment state transition trigger target';
END;
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION public.storefront_checkout_holds_match(uuid) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.storefront_available_quantity(uuid) FROM PUBLIC;
