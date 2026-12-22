-- Checkout may also open with the approved no-GST treatment. Only the tax line of
-- this routine changes: the tax approval and its reference stay required, an
-- unset treatment is now refused, and orders still carry no tax amount.
-- Compatible with the release already running.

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
    OR (v_settings.tax_treatment IN ('prices_include_approved_tax', 'no_tax_collected_owner_approved')) IS NOT TRUE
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
