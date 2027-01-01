CREATE TABLE "purchase_order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"purchase_order_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"item_type" text DEFAULT 'physical_stock' NOT NULL,
	"description" text NOT NULL,
	"quantity_ordered" integer NOT NULL,
	"quantity_received" integer DEFAULT 0 NOT NULL,
	"seat_capacity_per_unit" integer DEFAULT 1 NOT NULL,
	"unit_cost_minor" bigint NOT NULL,
	"line_total_minor" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "po_items_type_valid_chk" CHECK ("purchase_order_items"."item_type" IN ('physical_stock', 'digital_account', 'service')),
	CONSTRAINT "po_items_qty_valid_chk" CHECK ("purchase_order_items"."quantity_ordered" >= 1 AND "purchase_order_items"."quantity_received" >= 0 AND "purchase_order_items"."quantity_received" <= "purchase_order_items"."quantity_ordered" AND "purchase_order_items"."seat_capacity_per_unit" >= 1),
	CONSTRAINT "po_items_cost_nonneg_chk" CHECK ("purchase_order_items"."unit_cost_minor" >= 0 AND "purchase_order_items"."line_total_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "purchase_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"supplier_id" uuid NOT NULL,
	"po_number" text NOT NULL,
	"status" text DEFAULT 'ordered' NOT NULL,
	"currency" varchar(3) NOT NULL,
	"base_currency_snapshot" varchar(3) NOT NULL,
	"exchange_rate_to_base" numeric(18, 8) NOT NULL,
	"total_minor" bigint NOT NULL,
	"total_base_minor" bigint NOT NULL,
	"paid_minor" bigint DEFAULT 0 NOT NULL,
	"ordered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expected_at" timestamp with time zone,
	"notes" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_orders_status_valid_chk" CHECK ("purchase_orders"."status" IN ('draft', 'ordered', 'partially_received', 'received', 'canceled')),
	CONSTRAINT "purchase_orders_amounts_valid_chk" CHECK ("purchase_orders"."total_minor" >= 0 AND "purchase_orders"."total_base_minor" >= 0 AND "purchase_orders"."paid_minor" >= 0 AND "purchase_orders"."paid_minor" <= "purchase_orders"."total_minor"),
	CONSTRAINT "purchase_orders_rate_pos_chk" CHECK ("purchase_orders"."exchange_rate_to_base" > 0)
);
--> statement-breakpoint
CREATE TABLE "supplier_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"supplier_id" uuid NOT NULL,
	"purchase_order_id" uuid NOT NULL,
	"payment_reference" text,
	"idempotency_key" text,
	"payment_method" text NOT NULL,
	"currency" varchar(3) NOT NULL,
	"amount_minor" bigint NOT NULL,
	"base_currency_snapshot" varchar(3) NOT NULL,
	"exchange_rate_to_base" numeric(18, 8) NOT NULL,
	"amount_base_minor" bigint NOT NULL,
	"paid_at" timestamp with time zone NOT NULL,
	"notes" text,
	"recorded_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_payments_method_valid_chk" CHECK ("supplier_payments"."payment_method" IN ('cash', 'bank_transfer', 'mfs', 'card', 'other')),
	CONSTRAINT "supplier_payments_amount_pos_chk" CHECK ("supplier_payments"."amount_minor" > 0 AND "supplier_payments"."amount_base_minor" >= 0),
	CONSTRAINT "supplier_payments_rate_pos_chk" CHECK ("supplier_payments"."exchange_rate_to_base" > 0)
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"supplier_code" text NOT NULL,
	"name" text NOT NULL,
	"supplier_type" text DEFAULT 'digital_provider' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"contact_name" text,
	"email" text,
	"phone" text,
	"address" text,
	"default_currency" varchar(3),
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "suppliers_type_valid_chk" CHECK ("suppliers"."supplier_type" IN ('digital_provider', 'physical_supplier', 'service_provider', 'other')),
	CONSTRAINT "suppliers_status_valid_chk" CHECK ("suppliers"."status" IN ('active', 'inactive', 'archived'))
);
--> statement-breakpoint
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_purchase_order_id_purchase_orders_id_fk" FOREIGN KEY ("purchase_order_id") REFERENCES "public"."purchase_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_purchase_order_id_purchase_orders_id_fk" FOREIGN KEY ("purchase_order_id") REFERENCES "public"."purchase_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_recorded_by_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "purchase_order_items_org_po_idx" ON "purchase_order_items" USING btree ("organization_id","purchase_order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_orders_org_number_uq" ON "purchase_orders" USING btree ("organization_id","po_number");--> statement-breakpoint
CREATE INDEX "purchase_orders_org_supplier_idx" ON "purchase_orders" USING btree ("organization_id","supplier_id");--> statement-breakpoint
CREATE INDEX "purchase_orders_org_status_idx" ON "purchase_orders" USING btree ("organization_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_payments_org_idem_uq" ON "supplier_payments" USING btree ("organization_id","idempotency_key") WHERE "supplier_payments"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "supplier_payments_org_po_idx" ON "supplier_payments" USING btree ("organization_id","purchase_order_id");--> statement-breakpoint
CREATE INDEX "supplier_payments_org_supplier_idx" ON "supplier_payments" USING btree ("organization_id","supplier_id");--> statement-breakpoint
CREATE UNIQUE INDEX "suppliers_org_code_uq" ON "suppliers" USING btree ("organization_id","supplier_code");--> statement-breakpoint
CREATE INDEX "suppliers_org_status_idx" ON "suppliers" USING btree ("organization_id","status");