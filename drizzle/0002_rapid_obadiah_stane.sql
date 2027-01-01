CREATE TABLE "digital_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"product_id" uuid NOT NULL,
	"plan_id" uuid,
	"account_identifier" text NOT NULL,
	"label" text NOT NULL,
	"provider_name" text,
	"status" text DEFAULT 'available' NOT NULL,
	"seat_capacity" integer DEFAULT 1 NOT NULL,
	"occupied_seats" integer DEFAULT 0 NOT NULL,
	"encrypted_credentials" text,
	"purchase_cost_minor" bigint,
	"purchase_currency" varchar(3),
	"purchased_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"notes" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "digital_accounts_status_valid_chk" CHECK ("digital_accounts"."status" IN ('available', 'partially_allocated', 'fully_allocated', 'suspended', 'expired', 'archived')),
	CONSTRAINT "digital_accounts_capacity_valid_chk" CHECK ("digital_accounts"."seat_capacity" >= 1 AND "digital_accounts"."occupied_seats" >= 0 AND "digital_accounts"."occupied_seats" <= "digital_accounts"."seat_capacity"),
	CONSTRAINT "digital_accounts_cost_nonneg_chk" CHECK ("digital_accounts"."purchase_cost_minor" IS NULL OR "digital_accounts"."purchase_cost_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "inventory_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"product_id" uuid NOT NULL,
	"sku" text NOT NULL,
	"name" text NOT NULL,
	"unit" text DEFAULT 'pcs' NOT NULL,
	"quantity_on_hand" integer DEFAULT 0 NOT NULL,
	"low_stock_threshold" integer DEFAULT 5 NOT NULL,
	"status" text DEFAULT 'out_of_stock' NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_items_status_valid_chk" CHECK ("inventory_items"."status" IN ('in_stock', 'low_stock', 'out_of_stock', 'archived')),
	CONSTRAINT "inventory_items_qty_valid_chk" CHECK ("inventory_items"."quantity_on_hand" >= 0 AND "inventory_items"."low_stock_threshold" >= 0)
);
--> statement-breakpoint
CREATE TABLE "resource_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"digital_account_id" uuid NOT NULL,
	"subscription_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"seat_label" text,
	"starts_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ends_at" timestamp with time zone,
	"released_at" timestamp with time zone,
	"release_reason" text,
	"notes" text,
	"allocated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resource_allocations_status_valid_chk" CHECK ("resource_allocations"."status" IN ('active', 'released', 'reassigned', 'expired'))
);
--> statement-breakpoint
CREATE TABLE "stock_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"inventory_item_id" uuid NOT NULL,
	"movement_type" text NOT NULL,
	"quantity_delta" integer NOT NULL,
	"balance_after" integer NOT NULL,
	"reference_type" text,
	"reference_id" text,
	"reason" text NOT NULL,
	"recorded_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_movements_type_valid_chk" CHECK ("stock_movements"."movement_type" IN ('receive', 'issue', 'adjust', 'return')),
	CONSTRAINT "stock_movements_balance_nonneg_chk" CHECK ("stock_movements"."balance_after" >= 0),
	CONSTRAINT "stock_movements_delta_nonzero_chk" CHECK ("stock_movements"."quantity_delta" <> 0)
);
--> statement-breakpoint
ALTER TABLE "digital_accounts" ADD CONSTRAINT "digital_accounts_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "digital_accounts" ADD CONSTRAINT "digital_accounts_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "digital_accounts" ADD CONSTRAINT "digital_accounts_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "digital_accounts" ADD CONSTRAINT "digital_accounts_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_allocations" ADD CONSTRAINT "resource_allocations_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_allocations" ADD CONSTRAINT "resource_allocations_digital_account_id_digital_accounts_id_fk" FOREIGN KEY ("digital_account_id") REFERENCES "public"."digital_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_allocations" ADD CONSTRAINT "resource_allocations_subscription_id_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscriptions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_allocations" ADD CONSTRAINT "resource_allocations_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_allocations" ADD CONSTRAINT "resource_allocations_allocated_by_user_id_fk" FOREIGN KEY ("allocated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_inventory_item_id_inventory_items_id_fk" FOREIGN KEY ("inventory_item_id") REFERENCES "public"."inventory_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_recorded_by_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "digital_accounts_org_identifier_uq" ON "digital_accounts" USING btree ("organization_id","account_identifier");--> statement-breakpoint
CREATE INDEX "digital_accounts_org_status_idx" ON "digital_accounts" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "digital_accounts_org_product_idx" ON "digital_accounts" USING btree ("organization_id","product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_items_org_sku_uq" ON "inventory_items" USING btree ("organization_id","sku");--> statement-breakpoint
CREATE INDEX "inventory_items_org_status_idx" ON "inventory_items" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "inventory_items_org_product_idx" ON "inventory_items" USING btree ("organization_id","product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "resource_allocations_active_sub_acct_uq" ON "resource_allocations" USING btree ("organization_id","subscription_id","digital_account_id") WHERE "resource_allocations"."status" = 'active';--> statement-breakpoint
CREATE INDEX "resource_allocations_org_account_idx" ON "resource_allocations" USING btree ("organization_id","digital_account_id","status");--> statement-breakpoint
CREATE INDEX "resource_allocations_org_sub_idx" ON "resource_allocations" USING btree ("organization_id","subscription_id");--> statement-breakpoint
CREATE INDEX "stock_movements_org_item_created_idx" ON "stock_movements" USING btree ("organization_id","inventory_item_id","created_at");