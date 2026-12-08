ALTER TABLE "products" ADD COLUMN "label_en" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "label_ar" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "image_is_cutout" boolean DEFAULT false NOT NULL;