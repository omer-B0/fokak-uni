CREATE TYPE "public"."team" AS ENUM('COOKIE', 'BROWNIE', 'BOTH');--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "team" "team";--> statement-breakpoint
ALTER TABLE "flavor_variants" ADD COLUMN "included_sauce_cups" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "team" "team";--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "default_sauce_rank" integer;