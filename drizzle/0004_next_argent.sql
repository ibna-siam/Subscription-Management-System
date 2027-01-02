CREATE TABLE "organization_integrations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"provider" text NOT NULL,
	"status" text DEFAULT 'not_connected' NOT NULL,
	"is_enabled" boolean DEFAULT false NOT NULL,
	"is_demo_simulated" boolean DEFAULT false NOT NULL,
	"encrypted_secret" text,
	"encrypted_webhook_secret" text,
	"masked_secret" text,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_tested_at" timestamp with time zone,
	"last_test_status" text,
	"last_test_error" text,
	"last_delivered_at" timestamp with time zone,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "org_integrations_provider_valid_chk" CHECK ("organization_integrations"."provider" IN ('resend', 'telegram')),
	CONSTRAINT "org_integrations_status_valid_chk" CHECK ("organization_integrations"."status" IN ('connected', 'not_connected', 'configuration_required', 'connection_failed', 'disabled', 'demo'))
);
--> statement-breakpoint
ALTER TABLE "organization_integrations" ADD CONSTRAINT "organization_integrations_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_integrations" ADD CONSTRAINT "organization_integrations_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_integrations" ADD CONSTRAINT "organization_integrations_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "org_integrations_org_provider_uq" ON "organization_integrations" USING btree ("organization_id","provider");--> statement-breakpoint
CREATE INDEX "org_integrations_org_status_idx" ON "organization_integrations" USING btree ("organization_id","status");