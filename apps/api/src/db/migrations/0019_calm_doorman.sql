CREATE TYPE "public"."expense_paid_from" AS ENUM('POT', 'PARTNER');--> statement-breakpoint
CREATE TABLE "partner_reimbursements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" uuid NOT NULL,
	"date" timestamp with time zone NOT NULL,
	"amount_minor" integer NOT NULL,
	"payment_method" "payment_method" NOT NULL,
	"notes" text,
	"recorded_by_admin_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by_admin_id" uuid,
	"void_reason" text
);
--> statement-breakpoint
CREATE TABLE "partners" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "paid_from" "expense_paid_from";--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "paid_by_partner_id" uuid;--> statement-breakpoint
ALTER TABLE "funding_entries" ADD COLUMN "partner_id" uuid;--> statement-breakpoint
ALTER TABLE "partner_reimbursements" ADD CONSTRAINT "partner_reimbursements_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_reimbursements" ADD CONSTRAINT "partner_reimbursements_recorded_by_admin_id_admin_users_id_fk" FOREIGN KEY ("recorded_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_reimbursements" ADD CONSTRAINT "partner_reimbursements_voided_by_admin_id_admin_users_id_fk" FOREIGN KEY ("voided_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "partner_reimbursements_partner_id_idx" ON "partner_reimbursements" USING btree ("partner_id");--> statement-breakpoint
CREATE UNIQUE INDEX "partners_name_lower_unique" ON "partners" USING btree (lower("name"));--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_paid_by_partner_id_partners_id_fk" FOREIGN KEY ("paid_by_partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funding_entries" ADD CONSTRAINT "funding_entries_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expenses_paid_by_partner_id_idx" ON "expenses" USING btree ("paid_by_partner_id") WHERE "expenses"."paid_by_partner_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "funding_entries_partner_id_idx" ON "funding_entries" USING btree ("partner_id") WHERE "funding_entries"."partner_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_partner_only_when_paid_by_partner" CHECK ("expenses"."paid_by_partner_id" IS NULL OR "expenses"."paid_from" = 'PARTNER');--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_paid_by_partner_names_partner" CHECK ("expenses"."paid_from" IS DISTINCT FROM 'PARTNER' OR "expenses"."paid_by_partner_id" IS NOT NULL);