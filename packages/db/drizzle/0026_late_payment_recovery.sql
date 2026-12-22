-- Money captured after its order was already closed can be recorded, so Ops
-- can refund it. The order stays cancelled: no stock, oil, checkout or cart
-- change, and no sale. A paid cancelled order is already a normal state (Ops
-- cancels one until its refund settles). This only adds a routine, so the
-- release already running is unaffected.

CREATE FUNCTION public.record_late_storefront_cashfree_payment(
  p_payment_attempt_id uuid,
  p_order_id uuid,
  p_provider_order_id text,
  p_expected_amount_minor integer,
  p_payment_id text,
  p_recorded_at timestamptz
)
RETURNS TABLE(
  newly_recorded boolean,
  order_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_checkout record;
  v_order record;
  v_attempt record;
  v_event_id uuid;
BEGIN
  IF p_payment_attempt_id IS NULL
    OR p_order_id IS NULL
    OR p_provider_order_id IS NULL
    OR btrim(p_provider_order_id) = ''
    OR p_expected_amount_minor IS NULL
    OR p_expected_amount_minor <= 0
    OR p_payment_id IS NULL
    OR btrim(p_payment_id) = ''
    OR p_recorded_at IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'A late Cashfree payment requires the verified attempt, order, provider order, amount, payment identifier, and timestamp';
  END IF;

  -- The checkout -> order -> attempt lock order shared with binding,
  -- finalization and cancellation.
  SELECT checkout_session.id, checkout_session.status
  INTO v_checkout
  FROM public.commerce_orders AS commerce_order
  INNER JOIN public.checkout_sessions AS checkout_session
    ON checkout_session.id = commerce_order.checkout_session_id
  WHERE commerce_order.id = p_order_id
  FOR UPDATE OF checkout_session;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0002',
      MESSAGE = 'Late Cashfree payment checkout was not found';
  END IF;

  SELECT commerce_order.id,
         commerce_order.status,
         commerce_order.payment_state
  INTO v_order
  FROM public.commerce_orders AS commerce_order
  WHERE commerce_order.id = p_order_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0002',
      MESSAGE = 'Late Cashfree payment order was not found';
  END IF;

  SELECT payment_attempt.id,
         payment_attempt.order_id,
         payment_attempt.provider,
         payment_attempt.status,
         payment_attempt.provider_order_id,
         payment_attempt.provider_payment_id,
         payment_attempt.amount_minor
  INTO v_attempt
  FROM public.payment_attempts AS payment_attempt
  WHERE payment_attempt.id = p_payment_attempt_id
  FOR UPDATE;
  IF NOT FOUND
    OR v_attempt.order_id <> v_order.id
    OR v_attempt.provider <> 'cashfree'
    OR v_attempt.provider_order_id IS DISTINCT FROM p_provider_order_id
    OR v_attempt.amount_minor <> p_expected_amount_minor THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'Late Cashfree payment does not match the verified order, provider order, or amount';
  END IF;

  IF v_attempt.status = 'succeeded' THEN
    IF v_attempt.provider_payment_id IS DISTINCT FROM p_payment_id THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = 'Cashfree payment attempt is already bound to another payment';
    END IF;
    RETURN QUERY SELECT false, v_order.id;
    RETURN;
  END IF;

  -- Only the exact state cancel_storefront_cashfree_payment_attempt leaves. An
  -- open order still settles through finalize_storefront_cashfree_payment.
  IF v_attempt.status NOT IN ('failed', 'cancelled')
    OR v_order.status <> 'cancelled'
    OR v_order.payment_state <> 'failed'
    OR v_checkout.status NOT IN ('cancelled', 'expired') THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'Cashfree payment attempt is not closed, so it cannot take a late payment';
  END IF;

  UPDATE public.payment_attempts AS payment_attempt
  SET
    status = 'succeeded'::public.payment_attempt_status,
    provider_payment_id = p_payment_id,
    verified_at = p_recorded_at,
    last_reconciled_at = p_recorded_at,
    reconciliation_attempt_count = 0,
    next_reconcile_at = NULL,
    last_reconciliation_error_code = NULL,
    updated_at = p_recorded_at
  WHERE payment_attempt.id = v_attempt.id;

  UPDATE public.commerce_orders AS commerce_order
  SET
    payment_state = 'paid'::public.order_payment_state,
    updated_at = p_recorded_at
  WHERE commerce_order.id = v_order.id;

  INSERT INTO public.commerce_order_events (
    order_id,
    event_type,
    from_status,
    to_status,
    idempotency_key
  )
  VALUES (
    v_order.id,
    'late_payment_received',
    'cancelled',
    'cancelled',
    'late-payment-received:' || v_attempt.id::text
  )
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING id INTO v_event_id;

  IF v_event_id IS NOT NULL THEN
    INSERT INTO public.notification_outbox (order_event_id, kind)
    VALUES
      (v_event_id, 'late_payment_received'),
      (v_event_id, 'staff_late_payment')
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN QUERY SELECT true, v_order.id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.record_late_storefront_cashfree_payment(uuid, uuid, text, integer, text, timestamptz) FROM PUBLIC;
