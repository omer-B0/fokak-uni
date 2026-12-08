ALTER TABLE "orders" ADD COLUMN "lookup_token" text;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_lookup_token_unique" UNIQUE("lookup_token");