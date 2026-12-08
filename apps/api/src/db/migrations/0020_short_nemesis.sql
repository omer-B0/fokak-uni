ALTER TABLE "customer_addresses" ADD COLUMN "latitude" numeric(7, 5);--> statement-breakpoint
ALTER TABLE "customer_addresses" ADD COLUMN "longitude" numeric(8, 5);--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "shipping_latitude" numeric(7, 5);--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "shipping_longitude" numeric(8, 5);--> statement-breakpoint
ALTER TABLE "customer_addresses" ADD CONSTRAINT "customer_addresses_pin_both_or_neither" CHECK (("customer_addresses"."latitude" IS NULL) = ("customer_addresses"."longitude" IS NULL));--> statement-breakpoint
ALTER TABLE "customer_addresses" ADD CONSTRAINT "customer_addresses_pin_in_range" CHECK ("customer_addresses"."latitude" IS NULL OR ("customer_addresses"."latitude" BETWEEN -90 AND 90 AND "customer_addresses"."longitude" BETWEEN -180 AND 180));--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_shipping_pin_both_or_neither" CHECK (("orders"."shipping_latitude" IS NULL) = ("orders"."shipping_longitude" IS NULL));--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_shipping_pin_in_range" CHECK ("orders"."shipping_latitude" IS NULL OR ("orders"."shipping_latitude" BETWEEN -90 AND 90 AND "orders"."shipping_longitude" BETWEEN -180 AND 180));