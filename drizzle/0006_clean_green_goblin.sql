CREATE TABLE "historical_subscription_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"subscription_id" uuid NOT NULL,
	"sale_id" uuid NOT NULL,
	"original_sale_date" timestamp with time zone NOT NULL,
	"selling_price_minor" bigint NOT NULL,
	"currency" varchar(3) NOT NULL,
	"payment_status" text NOT NULL,
	"initial_paid_minor" bigint DEFAULT 0 NOT NULL,
	"payment_method" text,
	"idempotency_key" text,
	"notes" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hist_sub_imports_pay_status_chk" CHECK ("historical_subscription_imports"."payment_status" IN ('paid', 'partially_paid', 'due')),
	CONSTRAINT "hist_sub_imports_amounts_chk" CHECK ("historical_subscription_imports"."selling_price_minor" >= 0 AND "historical_subscription_imports"."initial_paid_minor" >= 0 AND "historical_subscription_imports"."initial_paid_minor" <= "historical_subscription_imports"."selling_price_minor")
);
--> statement-breakpoint
CREATE TABLE "renewal_date_adjustments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"subscription_id" uuid NOT NULL,
	"period_number" integer NOT NULL,
	"previous_period_end" timestamp with time zone NOT NULL,
	"new_period_end" timestamp with time zone NOT NULL,
	"reason" text NOT NULL,
	"changed_by" text,
	"idempotency_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sales" DROP CONSTRAINT "sales_type_valid_chk";--> statement-breakpoint
ALTER TABLE "historical_subscription_imports" ADD CONSTRAINT "historical_subscription_imports_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "historical_subscription_imports" ADD CONSTRAINT "historical_subscription_imports_subscription_id_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscriptions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "historical_subscription_imports" ADD CONSTRAINT "historical_subscription_imports_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "historical_subscription_imports" ADD CONSTRAINT "historical_subscription_imports_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "renewal_date_adjustments" ADD CONSTRAINT "renewal_date_adjustments_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "renewal_date_adjustments" ADD CONSTRAINT "renewal_date_adjustments_subscription_id_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscriptions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "renewal_date_adjustments" ADD CONSTRAINT "renewal_date_adjustments_changed_by_user_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "hist_sub_imports_sub_uq" ON "historical_subscription_imports" USING btree ("subscription_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hist_sub_imports_org_idem_uq" ON "historical_subscription_imports" USING btree ("organization_id","idempotency_key") WHERE "historical_subscription_imports"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "hist_sub_imports_org_created_idx" ON "historical_subscription_imports" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ren_date_adj_org_idem_uq" ON "renewal_date_adjustments" USING btree ("organization_id","idempotency_key") WHERE "renewal_date_adjustments"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "ren_date_adj_org_sub_idx" ON "renewal_date_adjustments" USING btree ("organization_id","subscription_id","created_at");--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_type_valid_chk" CHECK ("sales"."sale_type" IN ('initial', 'renewal', 'historical_opening'));