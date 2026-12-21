-- Ops can cancel a paid order before dispatch, and an order has one shipment.
-- Both changes are compatible with the release already running.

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
          -- Ops may cancel a paid order before it is handed to a courier. An
          -- unpaid order still closes only through the payment finalizer.
          OR (
            OLD.status IN ('confirmed', 'processing')
            AND NEW.status = 'cancelled'
            AND OLD.payment_state IN ('paid', 'partially_refunded', 'refunded')
            AND NEW.cancelled_at IS NOT NULL
          )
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
    -- The status rule above already limits this move to Ops and a paid order.
    IF NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at
      AND NOT (
        OLD.cancelled_at IS NULL
        AND OLD.status IS DISTINCT FROM NEW.status
        AND NEW.status = 'cancelled'
      ) THEN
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
REVOKE ALL ON FUNCTION public.enforce_storefront_payment_state_transition() FROM PUBLIC;
--> statement-breakpoint
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_order_id_unique" UNIQUE("order_id");
