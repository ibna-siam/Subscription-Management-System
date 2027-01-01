-- Phase 3 Defense-in-Depth: Transaction-Scoped PostgreSQL Row-Level Security (RLS)
--
-- IMPORTANT:
-- 1. Stored under drizzle/manual/ so Drizzle's generated journal stays intact
--    and this script is applied ONLY with explicit approval after 0000 and 0001.
-- 2. Uses transaction-scoped `current_setting(..., true)` paired with
--    `SELECT set_config('app.current_org_id', $1, true)` inside transactions
--    (never session-scoped SET) so Neon pooled connections cannot leak context.
-- 3. Superusers / table owners bypass RLS unless FORCE ROW LEVEL SECURITY is set.
--    For runtime defense-in-depth, execute app queries under a NOBYPASSRLS role
--    (`app_tenant_user`) or grant/assume that role inside transactions.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_tenant_user') THEN
    CREATE ROLE app_tenant_user NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
  -- Required on managed Postgres (e.g. Neon) where the owner role is non-superuser
  -- so `SET LOCAL ROLE app_tenant_user` succeeds inside tenant transactions.
  EXECUTE format('GRANT app_tenant_user TO %I', current_user);
END
$$;

GRANT USAGE ON SCHEMA public TO app_tenant_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_tenant_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_tenant_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_tenant_user;

-- Helper expression notes:
-- Current tenant: NULLIF(current_setting('app.current_org_id', true), '')
-- System job scope: NULLIF(current_setting('app.system_job_scope', true), '')

-- ============================================================================
-- STRICT TENANT-SCOPED TABLES (no system job bypass)
-- ============================================================================

ALTER TABLE "exchange_rates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "exchange_rates" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS exchange_rates_tenant_isolation ON "exchange_rates";
CREATE POLICY exchange_rates_tenant_isolation ON "exchange_rates"
  USING ("organization_id" = NULLIF(current_setting('app.current_org_id', true), ''))
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_org_id', true), ''));

ALTER TABLE "sales" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sales" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sales_tenant_isolation ON "sales";
CREATE POLICY sales_tenant_isolation ON "sales"
  USING ("organization_id" = NULLIF(current_setting('app.current_org_id', true), ''))
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_org_id', true), ''));

ALTER TABLE "sale_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sale_items" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sale_items_tenant_isolation ON "sale_items";
CREATE POLICY sale_items_tenant_isolation ON "sale_items"
  USING ("organization_id" = NULLIF(current_setting('app.current_org_id', true), ''))
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_org_id', true), ''));

ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payments" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS payments_tenant_isolation ON "payments";
CREATE POLICY payments_tenant_isolation ON "payments"
  USING ("organization_id" = NULLIF(current_setting('app.current_org_id', true), ''))
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_org_id', true), ''));

ALTER TABLE "refunds" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "refunds" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS refunds_tenant_isolation ON "refunds";
CREATE POLICY refunds_tenant_isolation ON "refunds"
  USING ("organization_id" = NULLIF(current_setting('app.current_org_id', true), ''))
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_org_id', true), ''));

-- ============================================================================
-- TENANT-SCOPED TABLES WITH NARROW AUTHORIZED SYSTEM-JOB / AUDIT SCOPES
-- ============================================================================

ALTER TABLE "activity_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "activity_logs" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS activity_logs_tenant_isolation ON "activity_logs";
CREATE POLICY activity_logs_tenant_isolation ON "activity_logs"
  USING (
    "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')
    OR (
      "organization_id" IS NULL
      AND NULLIF(current_setting('app.system_job_scope', true), '') = 'auth_audit'
    )
    OR NULLIF(current_setting('app.system_job_scope', true), '') IN ('expiry_monitor', 'notification_dispatcher', 'webhook_delivery')
  )
  WITH CHECK (
    "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')
    OR (
      "organization_id" IS NULL
      AND NULLIF(current_setting('app.system_job_scope', true), '') = 'auth_audit'
    )
    OR NULLIF(current_setting('app.system_job_scope', true), '') IN ('expiry_monitor', 'notification_dispatcher', 'webhook_delivery')
  );

ALTER TABLE "customers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "customers" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS customers_tenant_isolation ON "customers";
CREATE POLICY customers_tenant_isolation ON "customers"
  USING (
    "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')
    OR NULLIF(current_setting('app.system_job_scope', true), '') IN ('expiry_monitor', 'webhook_delivery')
  )
  WITH CHECK (
    "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')
    OR NULLIF(current_setting('app.system_job_scope', true), '') IN ('webhook_delivery')
  );

ALTER TABLE "products" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "products" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS products_tenant_isolation ON "products";
CREATE POLICY products_tenant_isolation ON "products"
  USING (
    "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')
    OR NULLIF(current_setting('app.system_job_scope', true), '') = 'expiry_monitor'
  )
  WITH CHECK (
    "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')
  );

ALTER TABLE "plans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "plans" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS plans_tenant_isolation ON "plans";
CREATE POLICY plans_tenant_isolation ON "plans"
  USING (
    "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')
    OR NULLIF(current_setting('app.system_job_scope', true), '') = 'expiry_monitor'
  )
  WITH CHECK (
    "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')
  );

ALTER TABLE "subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscriptions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS subscriptions_tenant_isolation ON "subscriptions";
CREATE POLICY subscriptions_tenant_isolation ON "subscriptions"
  USING (
    "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')
    OR NULLIF(current_setting('app.system_job_scope', true), '') = 'expiry_monitor'
  )
  WITH CHECK (
    "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')
    OR NULLIF(current_setting('app.system_job_scope', true), '') = 'expiry_monitor'
  );

ALTER TABLE "subscription_periods" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscription_periods" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS subscription_periods_tenant_isolation ON "subscription_periods";
CREATE POLICY subscription_periods_tenant_isolation ON "subscription_periods"
  USING (
    "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')
    OR NULLIF(current_setting('app.system_job_scope', true), '') = 'expiry_monitor'
  )
  WITH CHECK (
    "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')
  );

ALTER TABLE "renewal_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "renewal_events" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS renewal_events_tenant_isolation ON "renewal_events";
CREATE POLICY renewal_events_tenant_isolation ON "renewal_events"
  USING (
    "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')
    OR NULLIF(current_setting('app.system_job_scope', true), '') = 'expiry_monitor'
  )
  WITH CHECK (
    "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')
    OR NULLIF(current_setting('app.system_job_scope', true), '') = 'expiry_monitor'
  );

ALTER TABLE "notification_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notification_settings" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS notification_settings_tenant_isolation ON "notification_settings";
CREATE POLICY notification_settings_tenant_isolation ON "notification_settings"
  USING (
    "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')
    OR NULLIF(current_setting('app.system_job_scope', true), '') = 'expiry_monitor'
  )
  WITH CHECK (
    "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')
  );

ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notifications" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS notifications_tenant_isolation ON "notifications";
CREATE POLICY notifications_tenant_isolation ON "notifications"
  USING (
    "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')
    OR NULLIF(current_setting('app.system_job_scope', true), '') IN ('expiry_monitor', 'notification_dispatcher', 'webhook_delivery')
  )
  WITH CHECK (
    "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')
    OR NULLIF(current_setting('app.system_job_scope', true), '') IN ('expiry_monitor', 'notification_dispatcher', 'webhook_delivery')
  );
