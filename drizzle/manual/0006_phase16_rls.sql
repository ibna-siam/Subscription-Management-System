-- Phase 16 Companion RLS Policies (Apply ONLY after drizzle/0006_clean_green_goblin.sql is approved)
-- Strict tenant isolation for historical_subscription_imports and renewal_date_adjustments.

ALTER TABLE "historical_subscription_imports" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "historical_subscription_imports" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hist_sub_imports_tenant_isolation ON "historical_subscription_imports";
CREATE POLICY hist_sub_imports_tenant_isolation ON "historical_subscription_imports"
  USING ("organization_id" = NULLIF(current_setting('app.current_org_id', true), ''))
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_org_id', true), ''));

ALTER TABLE "renewal_date_adjustments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "renewal_date_adjustments" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ren_date_adj_tenant_isolation ON "renewal_date_adjustments";
CREATE POLICY ren_date_adj_tenant_isolation ON "renewal_date_adjustments"
  USING ("organization_id" = NULLIF(current_setting('app.current_org_id', true), ''))
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_org_id', true), ''));

GRANT SELECT, INSERT, UPDATE, DELETE ON "historical_subscription_imports", "renewal_date_adjustments" TO app_tenant_user;
