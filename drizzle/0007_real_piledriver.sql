ALTER TABLE "payments" ADD COLUMN "financial_account_id" uuid;--> statement-breakpoint
ALTER TABLE "refunds" ADD COLUMN "financial_account_id" uuid;--> statement-breakpoint
ALTER TABLE "digital_accounts" ADD COLUMN "financial_account_id" uuid;--> statement-breakpoint
ALTER TABLE "digital_accounts" ADD COLUMN "supplier_id" uuid;--> statement-breakpoint
ALTER TABLE "supplier_payments" ADD COLUMN "financial_account_id" uuid;