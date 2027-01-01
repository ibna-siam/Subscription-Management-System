CREATE TABLE "customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"customer_code" text NOT NULL,
	"display_name" text NOT NULL,
	"company_name" text,
	"email" text,
	"phone" text,
	"address" text,
	"billing_currency" varchar(3),
	"timezone" text,
	"status" text DEFAULT 'active' NOT NULL,
	"telegram_username" text,
	"telegram_chat_id" text,
	"telegram_link_token_hash" text,
	"telegram_token_expires_at" timestamp with time zone,
	"telegram_linked_at" timestamp with time zone,
	"telegram_opt_in" boolean DEFAULT true NOT NULL,
	"email_opt_in" boolean DEFAULT true NOT NULL,
	"notes" text,
	"is_archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customers_status_valid_chk" CHECK ("customers"."status" IN ('active', 'inactive', 'archived')),
	CONSTRAINT "customers_billing_currency_len_chk" CHECK ("customers"."billing_currency" IS NULL OR char_length("customers"."billing_currency") = 3)
);
--> statement-breakpoint
CREATE TABLE "plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"product_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"billing_interval" text DEFAULT 'month' NOT NULL,
	"interval_count" integer DEFAULT 1 NOT NULL,
	"currency" varchar(3) NOT NULL,
	"price_minor" bigint NOT NULL,
	"default_grace_period_days" integer DEFAULT 0 NOT NULL,
	"default_renewal_mode" text DEFAULT 'automated_workflow' NOT NULL,
	"notes" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plans_interval_valid_chk" CHECK ("plans"."billing_interval" IN ('day', 'week', 'month', 'year')),
	CONSTRAINT "plans_interval_count_pos_chk" CHECK ("plans"."interval_count" >= 1),
	CONSTRAINT "plans_price_nonneg_chk" CHECK ("plans"."price_minor" >= 0),
	CONSTRAINT "plans_grace_nonneg_chk" CHECK ("plans"."default_grace_period_days" >= 0),
	CONSTRAINT "plans_currency_len_chk" CHECK (char_length("plans"."currency") = 3),
	CONSTRAINT "plans_renewal_mode_valid_chk" CHECK ("plans"."default_renewal_mode" IN ('manual', 'automated_workflow'))
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"sku" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"product_type" text DEFAULT 'digital_reseller' NOT NULL,
	"fulfillment_mode" text DEFAULT 'manual_provision' NOT NULL,
	"upstream_provider_name" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "products_type_valid_chk" CHECK ("products"."product_type" IN ('digital_reseller', 'ai_tool', 'entertainment', 'software_license', 'physical_membership', 'service', 'other')),
	CONSTRAINT "products_fulfillment_valid_chk" CHECK ("products"."fulfillment_mode" IN ('manual_provision', 'seat_assignment', 'license_key', 'physical_access', 'none'))
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"sale_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"subscription_id" uuid,
	"renewal_event_id" uuid,
	"payment_reference" text,
	"idempotency_key" text,
	"payment_method" text NOT NULL,
	"status" text DEFAULT 'recorded' NOT NULL,
	"currency" varchar(3) NOT NULL,
	"amount_minor" bigint NOT NULL,
	"settled_sale_currency_minor" bigint NOT NULL,
	"base_currency_snapshot" varchar(3) NOT NULL,
	"exchange_rate_to_base" numeric(18, 8) NOT NULL,
	"amount_base_minor" bigint NOT NULL,
	"refunded_minor" bigint DEFAULT 0 NOT NULL,
	"paid_at" timestamp with time zone NOT NULL,
	"notes" text,
	"recorded_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_method_valid_chk" CHECK ("payments"."payment_method" IN ('cash', 'bank_transfer', 'mfs', 'card', 'other')),
	CONSTRAINT "payments_status_valid_chk" CHECK ("payments"."status" IN ('recorded', 'partially_refunded', 'refunded')),
	CONSTRAINT "payments_amounts_pos_chk" CHECK ("payments"."amount_minor" > 0 AND "payments"."settled_sale_currency_minor" > 0 AND "payments"."amount_base_minor" >= 0 AND "payments"."refunded_minor" >= 0 AND "payments"."refunded_minor" <= "payments"."amount_minor"),
	CONSTRAINT "payments_rate_pos_chk" CHECK ("payments"."exchange_rate_to_base" > 0)
);
--> statement-breakpoint
CREATE TABLE "refunds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"payment_id" uuid NOT NULL,
	"sale_id" uuid NOT NULL,
	"refund_reference" text,
	"idempotency_key" text,
	"status" text DEFAULT 'recorded' NOT NULL,
	"currency" varchar(3) NOT NULL,
	"amount_minor" bigint NOT NULL,
	"base_currency_snapshot" varchar(3) NOT NULL,
	"exchange_rate_to_base" numeric(18, 8) NOT NULL,
	"amount_base_minor" bigint NOT NULL,
	"reason" text NOT NULL,
	"refunded_at" timestamp with time zone NOT NULL,
	"recorded_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "refunds_status_valid_chk" CHECK ("refunds"."status" IN ('recorded', 'voided')),
	CONSTRAINT "refunds_amount_pos_chk" CHECK ("refunds"."amount_minor" > 0 AND "refunds"."amount_base_minor" >= 0),
	CONSTRAINT "refunds_rate_pos_chk" CHECK ("refunds"."exchange_rate_to_base" > 0)
);
--> statement-breakpoint
CREATE TABLE "sale_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"sale_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"product_name_snapshot" text NOT NULL,
	"plan_name_snapshot" text NOT NULL,
	"billing_interval_snapshot" text NOT NULL,
	"interval_count_snapshot" integer NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"currency" varchar(3) NOT NULL,
	"unit_price_minor" bigint NOT NULL,
	"discount_minor" bigint DEFAULT 0 NOT NULL,
	"line_total_minor" bigint NOT NULL,
	"exchange_rate_to_base" numeric(18, 8) NOT NULL,
	"line_total_base_minor" bigint NOT NULL,
	"create_subscription" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sale_items_qty_pos_chk" CHECK ("sale_items"."quantity" >= 1),
	CONSTRAINT "sale_items_amounts_nonneg_chk" CHECK ("sale_items"."unit_price_minor" >= 0 AND "sale_items"."discount_minor" >= 0 AND "sale_items"."line_total_minor" >= 0 AND "sale_items"."line_total_base_minor" >= 0),
	CONSTRAINT "sale_items_rate_pos_chk" CHECK ("sale_items"."exchange_rate_to_base" > 0)
);
--> statement-breakpoint
CREATE TABLE "sales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"customer_id" uuid NOT NULL,
	"sale_number" text NOT NULL,
	"sale_type" text DEFAULT 'initial' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"currency" varchar(3) NOT NULL,
	"base_currency_snapshot" varchar(3) NOT NULL,
	"exchange_rate_to_base" numeric(18, 8) NOT NULL,
	"subtotal_minor" bigint NOT NULL,
	"discount_minor" bigint DEFAULT 0 NOT NULL,
	"tax_minor" bigint DEFAULT 0 NOT NULL,
	"total_minor" bigint NOT NULL,
	"total_base_minor" bigint NOT NULL,
	"paid_minor" bigint DEFAULT 0 NOT NULL,
	"refunded_minor" bigint DEFAULT 0 NOT NULL,
	"notes" text,
	"created_by" text,
	"posted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_type_valid_chk" CHECK ("sales"."sale_type" IN ('initial', 'renewal')),
	CONSTRAINT "sales_status_valid_chk" CHECK ("sales"."status" IN ('draft', 'open', 'partially_paid', 'paid', 'partially_refunded', 'refunded', 'voided')),
	CONSTRAINT "sales_rate_pos_chk" CHECK ("sales"."exchange_rate_to_base" > 0),
	CONSTRAINT "sales_amounts_nonneg_chk" CHECK ("sales"."subtotal_minor" >= 0 AND "sales"."discount_minor" >= 0 AND "sales"."tax_minor" >= 0 AND "sales"."total_minor" >= 0 AND "sales"."total_base_minor" >= 0 AND "sales"."paid_minor" >= 0 AND "sales"."refunded_minor" >= 0),
	CONSTRAINT "sales_currency_len_chk" CHECK (char_length("sales"."currency") = 3 AND char_length("sales"."base_currency_snapshot") = 3)
);
--> statement-breakpoint
CREATE TABLE "renewal_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"subscription_id" uuid NOT NULL,
	"target_period_number" integer NOT NULL,
	"renewal_sale_id" uuid,
	"trigger_source" text DEFAULT 'manual' NOT NULL,
	"status" text DEFAULT 'pending_confirmation' NOT NULL,
	"expected_amount_minor" bigint NOT NULL,
	"currency" varchar(3) NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"upstream_action_required" boolean DEFAULT false NOT NULL,
	"follow_up_note" text,
	"next_follow_up_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "renewal_events_trigger_valid_chk" CHECK ("renewal_events"."trigger_source" IN ('manual', 'automated_workflow')),
	CONSTRAINT "renewal_events_status_valid_chk" CHECK ("renewal_events"."status" IN ('pending_confirmation', 'awaiting_payment', 'paid', 'completed', 'lapsed', 'canceled')),
	CONSTRAINT "renewal_events_target_pos_chk" CHECK ("renewal_events"."target_period_number" >= 1)
);
--> statement-breakpoint
CREATE TABLE "subscription_periods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"subscription_id" uuid NOT NULL,
	"sale_id" uuid,
	"payment_id" uuid,
	"period_number" integer NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"currency" varchar(3) NOT NULL,
	"price_minor" bigint NOT NULL,
	"base_currency_snapshot" varchar(3) NOT NULL,
	"exchange_rate_to_base" numeric(18, 8) NOT NULL,
	"price_base_minor" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_periods_status_valid_chk" CHECK ("subscription_periods"."status" IN ('active', 'completed', 'expired', 'canceled')),
	CONSTRAINT "subscription_periods_range_chk" CHECK ("subscription_periods"."ends_at" > "subscription_periods"."starts_at"),
	CONSTRAINT "subscription_periods_num_pos_chk" CHECK ("subscription_periods"."period_number" >= 1)
);
--> statement-breakpoint
CREATE TABLE "subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"customer_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"initial_sale_item_id" uuid,
	"status" text DEFAULT 'pending_payment' NOT NULL,
	"renewal_mode" text DEFAULT 'automated_workflow' NOT NULL,
	"currency" varchar(3) NOT NULL,
	"price_minor" bigint NOT NULL,
	"billing_interval" text DEFAULT 'month' NOT NULL,
	"interval_count" integer DEFAULT 1 NOT NULL,
	"grace_period_days" integer DEFAULT 0 NOT NULL,
	"current_period_number" integer DEFAULT 0 NOT NULL,
	"current_period_start" timestamp with time zone,
	"current_period_end" timestamp with time zone,
	"grace_ends_at" timestamp with time zone,
	"billing_anchor_day" integer,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"canceled_at" timestamp with time zone,
	"cancel_reason" text,
	"paused_at" timestamp with time zone,
	"fulfillment_status" text DEFAULT 'pending' NOT NULL,
	"upstream_action_required" boolean DEFAULT false NOT NULL,
	"upstream_action_note" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscriptions_status_valid_chk" CHECK ("subscriptions"."status" IN ('draft', 'pending_payment', 'active', 'past_due', 'expired', 'paused', 'canceled')),
	CONSTRAINT "subscriptions_renewal_mode_valid_chk" CHECK ("subscriptions"."renewal_mode" IN ('manual', 'automated_workflow')),
	CONSTRAINT "subscriptions_interval_valid_chk" CHECK ("subscriptions"."billing_interval" IN ('day', 'week', 'month', 'year')),
	CONSTRAINT "subscriptions_fulfillment_valid_chk" CHECK ("subscriptions"."fulfillment_status" IN ('not_required', 'pending', 'fulfilled')),
	CONSTRAINT "subscriptions_numbers_valid_chk" CHECK ("subscriptions"."interval_count" >= 1 AND "subscriptions"."grace_period_days" >= 0 AND "subscriptions"."price_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "notification_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"event_type" text NOT NULL,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"offset_days" integer,
	"email_enabled" boolean DEFAULT true NOT NULL,
	"telegram_enabled" boolean DEFAULT false NOT NULL,
	"staff_alert_email" text,
	"staff_telegram_chat_id" text,
	"subject_template" text,
	"body_template" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_settings_event_valid_chk" CHECK ("notification_settings"."event_type" IN ('expiry_7d', 'expiry_3d', 'expiry_1d', 'expiry_today', 'post_expiry', 'payment_received', 'renewal_confirmed', 'payment_due'))
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"customer_id" uuid,
	"subscription_id" uuid,
	"event_type" text NOT NULL,
	"channel" text NOT NULL,
	"recipient" text NOT NULL,
	"subject" text,
	"body_text" text NOT NULL,
	"body_html" text,
	"idempotency_key" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"worker_id" text,
	"locked_at" timestamp with time zone,
	"lease_expires_at" timestamp with time zone,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"provider_message_id" text,
	"provider_status_code" integer,
	"last_error" text,
	"sent_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notifications_event_valid_chk" CHECK ("notifications"."event_type" IN ('expiry_7d', 'expiry_3d', 'expiry_1d', 'expiry_today', 'post_expiry', 'payment_received', 'renewal_confirmed', 'payment_due')),
	CONSTRAINT "notifications_channel_valid_chk" CHECK ("notifications"."channel" IN ('email', 'telegram')),
	CONSTRAINT "notifications_status_valid_chk" CHECK ("notifications"."status" IN ('queued', 'processing', 'sent', 'delivered', 'delayed', 'bounced', 'complained', 'retry_scheduled', 'failed_permanent', 'dead_letter', 'skipped')),
	CONSTRAINT "notifications_attempts_valid_chk" CHECK ("notifications"."attempt_count" >= 0 AND "notifications"."max_attempts" >= 1)
);
--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plans" ADD CONSTRAINT "plans_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plans" ADD CONSTRAINT "plans_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_recorded_by_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_recorded_by_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "renewal_events" ADD CONSTRAINT "renewal_events_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "renewal_events" ADD CONSTRAINT "renewal_events_subscription_id_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscriptions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "renewal_events" ADD CONSTRAINT "renewal_events_renewal_sale_id_sales_id_fk" FOREIGN KEY ("renewal_sale_id") REFERENCES "public"."sales"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_periods" ADD CONSTRAINT "subscription_periods_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_periods" ADD CONSTRAINT "subscription_periods_subscription_id_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscriptions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_periods" ADD CONSTRAINT "subscription_periods_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_periods" ADD CONSTRAINT "subscription_periods_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_initial_sale_item_id_sale_items_id_fk" FOREIGN KEY ("initial_sale_item_id") REFERENCES "public"."sale_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_settings" ADD CONSTRAINT "notification_settings_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_subscription_id_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscriptions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "customers_org_code_uq" ON "customers" USING btree ("organization_id","customer_code");--> statement-breakpoint
CREATE UNIQUE INDEX "customers_org_tg_chat_uq" ON "customers" USING btree ("organization_id","telegram_chat_id") WHERE "customers"."telegram_chat_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "customers_org_email_idx" ON "customers" USING btree ("organization_id","email");--> statement-breakpoint
CREATE INDEX "customers_org_phone_idx" ON "customers" USING btree ("organization_id","phone");--> statement-breakpoint
CREATE INDEX "customers_org_status_idx" ON "customers" USING btree ("organization_id","status","is_archived");--> statement-breakpoint
CREATE INDEX "customers_org_created_idx" ON "customers" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "plans_org_product_active_idx" ON "plans" USING btree ("organization_id","product_id","is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "products_org_sku_uq" ON "products" USING btree ("organization_id","sku");--> statement-breakpoint
CREATE INDEX "products_org_active_idx" ON "products" USING btree ("organization_id","is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_org_ref_uq" ON "payments" USING btree ("organization_id","payment_reference") WHERE "payments"."payment_reference" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "payments_org_idem_uq" ON "payments" USING btree ("organization_id","idempotency_key") WHERE "payments"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "payments_org_sale_idx" ON "payments" USING btree ("organization_id","sale_id");--> statement-breakpoint
CREATE INDEX "payments_org_paid_at_idx" ON "payments" USING btree ("organization_id","paid_at");--> statement-breakpoint
CREATE INDEX "payments_org_customer_idx" ON "payments" USING btree ("organization_id","customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "refunds_org_ref_uq" ON "refunds" USING btree ("organization_id","refund_reference") WHERE "refunds"."refund_reference" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "refunds_org_idem_uq" ON "refunds" USING btree ("organization_id","idempotency_key") WHERE "refunds"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "refunds_org_payment_idx" ON "refunds" USING btree ("organization_id","payment_id");--> statement-breakpoint
CREATE INDEX "refunds_org_sale_idx" ON "refunds" USING btree ("organization_id","sale_id");--> statement-breakpoint
CREATE INDEX "refunds_org_refunded_at_idx" ON "refunds" USING btree ("organization_id","refunded_at");--> statement-breakpoint
CREATE INDEX "sale_items_org_sale_idx" ON "sale_items" USING btree ("organization_id","sale_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_org_number_uq" ON "sales" USING btree ("organization_id","sale_number");--> statement-breakpoint
CREATE INDEX "sales_org_status_created_idx" ON "sales" USING btree ("organization_id","status","created_at");--> statement-breakpoint
CREATE INDEX "sales_org_customer_idx" ON "sales" USING btree ("organization_id","customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "renewal_events_sub_target_uq" ON "renewal_events" USING btree ("subscription_id","target_period_number");--> statement-breakpoint
CREATE INDEX "renewal_events_org_status_due_idx" ON "renewal_events" USING btree ("organization_id","status","due_at");--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_periods_sub_num_uq" ON "subscription_periods" USING btree ("subscription_id","period_number");--> statement-breakpoint
CREATE INDEX "subscription_periods_org_ends_idx" ON "subscription_periods" USING btree ("organization_id","ends_at");--> statement-breakpoint
CREATE INDEX "subscriptions_org_status_end_idx" ON "subscriptions" USING btree ("organization_id","status","current_period_end");--> statement-breakpoint
CREATE INDEX "subscriptions_org_customer_idx" ON "subscriptions" USING btree ("organization_id","customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "notification_settings_org_event_uq" ON "notification_settings" USING btree ("organization_id","event_type");--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_idempotency_uq" ON "notifications" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "notifications_claim_idx" ON "notifications" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "notifications_org_created_idx" ON "notifications" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "notifications_provider_msg_idx" ON "notifications" USING btree ("provider_message_id");