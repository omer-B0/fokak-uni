ALTER TABLE "orders" ADD COLUMN "payment_instructions" jsonb;--> statement-breakpoint
ALTER TABLE "payment_attempts" ADD COLUMN "rejection_reason" text;