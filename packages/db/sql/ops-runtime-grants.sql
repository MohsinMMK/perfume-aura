\set ON_ERROR_STOP on

\if :{?runtime_role}
\else
  \echo 'ERROR: pass the reviewed runtime role with -v runtime_role=...'
  \quit
\endif

BEGIN;

REVOKE ALL PRIVILEGES ON TABLE
  "two_factor", "staff_invitation_events", "ops_audit_events",
  "inquiry_notification_outbox", "notification_outbox", "shipping_serviceability",
  "oil_lots", "oil_movements", "oil_reservations", "ops_sales", "runtime_capability_roles",
  "product_series", "series_sizes", "supply_items", "supply_movements", "supply_reservations",
  "storefront_customer_addresses", "shipment_events", "product_photo_files"
FROM :"runtime_role";

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  "two_factor"
TO :"runtime_role";

GRANT SELECT, INSERT, UPDATE ON TABLE
  "inquiry_notification_outbox", "notification_outbox"
TO :"runtime_role";

GRANT SELECT, INSERT, UPDATE ON TABLE
  "shipping_serviceability"
TO :"runtime_role";

-- Immutable event tables permit insertion and readback only. PostgreSQL
-- triggers independently reject updates/deletes even for a compromised path.
GRANT SELECT, INSERT, UPDATE ON TABLE
  "oil_lots"
TO :"runtime_role";

GRANT SELECT, INSERT, UPDATE ON TABLE
  "product_series", "series_sizes", "supply_items"
TO :"runtime_role";

GRANT SELECT, INSERT ON TABLE
  "staff_invitation_events", "ops_audit_events", "oil_movements", "ops_sales",
  "supply_movements", "shipment_events", "product_photo_files"
TO :"runtime_role";

-- Ops reads saved customer addresses for support; only the customer surface
-- creates, edits or erases them.
GRANT SELECT ON TABLE
  "storefront_customer_addresses"
TO :"runtime_role";

-- Publication and checkout readiness ask the same question the storefront does:
-- can a shopper order this size now, from the shelf or from materials?
GRANT EXECUTE ON FUNCTION public.storefront_available_quantity(uuid)
TO :"runtime_role";

COMMIT;

-- All returned rows are privilege drift.
WITH matrix(table_name, allowed) AS (
  VALUES
    ('two_factor', ARRAY['SELECT','INSERT','UPDATE','DELETE']),
    ('inquiry_notification_outbox', ARRAY['SELECT','INSERT','UPDATE']),
    ('notification_outbox', ARRAY['SELECT','INSERT','UPDATE']),
    ('shipping_serviceability', ARRAY['SELECT','INSERT','UPDATE']),
    ('staff_invitation_events', ARRAY['SELECT','INSERT']),
    ('ops_audit_events', ARRAY['SELECT','INSERT']),
    ('oil_lots', ARRAY['SELECT','INSERT','UPDATE']),
    ('oil_movements', ARRAY['SELECT','INSERT']),
    ('oil_reservations', ARRAY[]::text[]),
    ('ops_sales', ARRAY['SELECT','INSERT']),
    ('runtime_capability_roles', ARRAY[]::text[]),
    ('product_series', ARRAY['SELECT','INSERT','UPDATE']),
    ('series_sizes', ARRAY['SELECT','INSERT','UPDATE']),
    ('supply_items', ARRAY['SELECT','INSERT','UPDATE']),
    ('supply_movements', ARRAY['SELECT','INSERT']),
    ('supply_reservations', ARRAY[]::text[]),
    ('shipment_events', ARRAY['SELECT','INSERT']),
    ('product_photo_files', ARRAY['SELECT','INSERT']),
    ('storefront_customer_addresses', ARRAY['SELECT'])
), privileges(privilege) AS (
  VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'),
         ('REFERENCES'), ('TRIGGER')
)
SELECT matrix.table_name, privileges.privilege,
       has_table_privilege(
         :'runtime_role', format('public.%I', matrix.table_name), privileges.privilege
       ) AS observed,
       privileges.privilege = ANY(matrix.allowed) AS expected
FROM matrix CROSS JOIN privileges
WHERE has_table_privilege(
        :'runtime_role', format('public.%I', matrix.table_name), privileges.privilege
      ) <> (privileges.privilege = ANY(matrix.allowed));
