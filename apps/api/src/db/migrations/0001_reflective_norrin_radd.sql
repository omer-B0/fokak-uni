CREATE TYPE "public"."locale" AS ENUM('en', 'ar');--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "placed_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
-- Backfill: the DEFAULT above gives existing rows the migration's run time,
-- not when they were actually placed. Overwrite with the row's own
-- created_at, which has always been immutable in this codebase (no UPDATE
-- on orders has ever existed before this migration).
UPDATE "orders" SET "placed_at" = "created_at";--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "locale" "locale" DEFAULT 'ar' NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "shipping_zone_name_en" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "shipping_zone_name_ar" text;--> statement-breakpoint
-- Backfill the shipping zone name snapshot from the currently-linked zone.
-- Orders with no shipping_zone_id are left NULL, matching that column.
UPDATE "orders" o SET "shipping_zone_name_en" = sz."name_en", "shipping_zone_name_ar" = sz."name_ar"
FROM "shipping_zones" sz WHERE o."shipping_zone_id" = sz."id";--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "currency" text DEFAULT 'EGP' NOT NULL;
