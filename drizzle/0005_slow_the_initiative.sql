CREATE TABLE "account_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"financial_account_id" uuid NOT NULL,
	"direction" text NOT NULL,
	"transaction_type" text NOT NULL,
	"currency" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"balance_after_minor" bigint NOT NULL,
	"reference_type" text,
	"reference_id" text,
	"transfer_group_id" uuid,
	"description" text NOT NULL,
	"idempotency_key" text,
	"occurred_at" timestamp with time zone NOT NULL,
	"recorded_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_tx_direction_chk" CHECK ("account_transactions"."direction" IN ('inflow', 'outflow')),
	CONSTRAINT "account_tx_amount_pos_chk" CHECK ("account_transactions"."amount_minor" > 0)
);
--> statement-breakpoint
CREATE TABLE "expense_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"category_id" uuid NOT NULL,
	"supplier_id" uuid,
	"financial_account_id" uuid,
	"expense_number" text NOT NULL,
	"description" text NOT NULL,
	"status" text DEFAULT 'unpaid' NOT NULL,
	"payment_method" text,
	"currency" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"paid_minor" bigint DEFAULT 0 NOT NULL,
	"base_currency_snapshot" text NOT NULL,
	"exchange_rate_to_base" numeric(18, 8) NOT NULL,
	"amount_base_minor" bigint NOT NULL,
	"expense_date" timestamp with time zone NOT NULL,
	"paid_at" timestamp with time zone,
	"reference_code" text,
	"notes" text,
	"void_reason" text,
	"voided_at" timestamp with time zone,
	"recorded_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expenses_status_valid_chk" CHECK ("expenses"."status" IN ('unpaid', 'partially_paid', 'paid', 'voided')),
	CONSTRAINT "expenses_amounts_valid_chk" CHECK ("expenses"."amount_minor" > 0 AND "expenses"."paid_minor" >= 0 AND "expenses"."paid_minor" <= "expenses"."amount_minor")
);
--> statement-breakpoint
CREATE TABLE "financial_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"name" text NOT NULL,
	"account_type" text NOT NULL,
	"institution_name" text,
	"account_number_masked" text,
	"currency" text NOT NULL,
	"opening_balance_minor" bigint DEFAULT 0 NOT NULL,
	"current_balance_minor" bigint DEFAULT 0 NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"notes" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fin_accounts_type_valid_chk" CHECK ("financial_accounts"."account_type" IN ('cash', 'bank', 'mfs', 'other')),
	CONSTRAINT "fin_accounts_status_valid_chk" CHECK ("financial_accounts"."status" IN ('active', 'archived'))
);
--> statement-breakpoint
ALTER TABLE "account_transactions" ADD CONSTRAINT "account_transactions_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_transactions" ADD CONSTRAINT "account_transactions_financial_account_id_financial_accounts_id_fk" FOREIGN KEY ("financial_account_id") REFERENCES "public"."financial_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_transactions" ADD CONSTRAINT "account_transactions_recorded_by_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_category_id_expense_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."expense_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_financial_account_id_financial_accounts_id_fk" FOREIGN KEY ("financial_account_id") REFERENCES "public"."financial_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_recorded_by_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_accounts" ADD CONSTRAINT "financial_accounts_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_accounts" ADD CONSTRAINT "financial_accounts_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "account_tx_org_idem_uq" ON "account_transactions" USING btree ("organization_id","idempotency_key") WHERE "account_transactions"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "account_tx_org_account_idx" ON "account_transactions" USING btree ("organization_id","financial_account_id","occurred_at");--> statement-breakpoint
CREATE INDEX "account_tx_transfer_group_idx" ON "account_transactions" USING btree ("transfer_group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "exp_categories_org_slug_uq" ON "expense_categories" USING btree ("organization_id","slug");--> statement-breakpoint
CREATE UNIQUE INDEX "expenses_org_number_uq" ON "expenses" USING btree ("organization_id","expense_number");--> statement-breakpoint
CREATE INDEX "expenses_org_date_idx" ON "expenses" USING btree ("organization_id","expense_date");--> statement-breakpoint
CREATE INDEX "expenses_org_status_idx" ON "expenses" USING btree ("organization_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "fin_accounts_org_name_uq" ON "financial_accounts" USING btree ("organization_id","name");--> statement-breakpoint
CREATE INDEX "fin_accounts_org_status_idx" ON "financial_accounts" USING btree ("organization_id","status");