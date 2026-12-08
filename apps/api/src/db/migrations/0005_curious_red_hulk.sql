CREATE TYPE "public"."ap_invoice_status" AS ENUM('OPEN', 'PARTIALLY_PAID', 'PAID', 'VOID');--> statement-breakpoint
CREATE TYPE "public"."product_lifecycle_stage" AS ENUM('TESTING', 'PRE_LAUNCH', 'ACTIVE', 'PAUSED', 'DISCONTINUED');--> statement-breakpoint
CREATE TYPE "public"."supply_item_type" AS ENUM('INGREDIENT', 'PACKAGING', 'CONSUMABLE');--> statement-breakpoint
CREATE TYPE "public"."unit" AS ENUM('G', 'ML', 'PCS');--> statement-breakpoint
CREATE TABLE "supplier_invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"supplier_id" uuid NOT NULL,
	"invoice_number" text,
	"amount_minor" integer NOT NULL,
	"due_date" timestamp with time zone,
	"status" "ap_invoice_status" DEFAULT 'OPEN' NOT NULL,
	"related_expense_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supplier_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"supplier_id" uuid NOT NULL,
	"supply_item_id" uuid NOT NULL,
	"supplier_item_code" text,
	"is_preferred" boolean DEFAULT false NOT NULL,
	"lead_time_days" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_items_supplier_item_unique" UNIQUE("supplier_id","supply_item_id")
);
--> statement-breakpoint
CREATE TABLE "supplier_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"supplier_invoice_id" uuid NOT NULL,
	"date" timestamp with time zone NOT NULL,
	"amount_minor" integer NOT NULL,
	"method" "payment_method" NOT NULL,
	"reference" text,
	"recorded_by_admin_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"contact_name" text,
	"phone" text,
	"email" text,
	"payment_terms_days" integer,
	"is_active" boolean DEFAULT true NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supply_item_price_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"supply_item_id" uuid NOT NULL,
	"supplier_id" uuid,
	"pack_quantity" numeric(12, 4) NOT NULL,
	"pack_unit" "unit" NOT NULL,
	"pack_price_minor" integer NOT NULL,
	"effective_from" timestamp with time zone DEFAULT now() NOT NULL,
	"recorded_by_admin_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supply_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_code" text,
	"name" text NOT NULL,
	"brand" text,
	"item_type" "supply_item_type" NOT NULL,
	"base_unit" "unit" NOT NULL,
	"density_g_per_ml" numeric(10, 4),
	"is_active" boolean DEFAULT true NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supply_items_item_code_unique" UNIQUE("item_code")
);
--> statement-breakpoint
CREATE TABLE "product_packaging_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"flavor_variant_id" uuid NOT NULL,
	"supply_item_id" uuid NOT NULL,
	"quantity" numeric(12, 4) NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_price_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"flavor_variant_id" uuid NOT NULL,
	"price_minor" integer NOT NULL,
	"effective_from" timestamp with time zone DEFAULT now() NOT NULL,
	"is_promotional" boolean DEFAULT false NOT NULL,
	"recorded_by_admin_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recipe_ingredients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipe_version_id" uuid NOT NULL,
	"supply_item_id" uuid NOT NULL,
	"quantity" numeric(12, 4) NOT NULL,
	"unit" "unit" NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recipe_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipe_id" uuid NOT NULL,
	"version_number" integer NOT NULL,
	"batch_name" text,
	"batch_yield" numeric(12, 4) NOT NULL,
	"yield_unit" "unit" NOT NULL,
	"notes" text,
	"is_current" boolean DEFAULT false NOT NULL,
	"created_by_admin_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recipe_versions_recipe_version_unique" UNIQUE("recipe_id","version_number")
);
--> statement-breakpoint
CREATE TABLE "recipes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"flavor_variant_id" uuid,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "flavor_variants" ADD COLUMN "sku" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "lifecycle_stage" "product_lifecycle_stage";--> statement-breakpoint
ALTER TABLE "order_item_components" ADD COLUMN "cost_snapshot_minor" integer;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "cost_snapshot_minor" integer;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "supplier_id" uuid;--> statement-breakpoint
ALTER TABLE "supplier_invoices" ADD CONSTRAINT "supplier_invoices_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_invoices" ADD CONSTRAINT "supplier_invoices_related_expense_id_expenses_id_fk" FOREIGN KEY ("related_expense_id") REFERENCES "public"."expenses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_items" ADD CONSTRAINT "supplier_items_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_items" ADD CONSTRAINT "supplier_items_supply_item_id_supply_items_id_fk" FOREIGN KEY ("supply_item_id") REFERENCES "public"."supply_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_supplier_invoice_id_supplier_invoices_id_fk" FOREIGN KEY ("supplier_invoice_id") REFERENCES "public"."supplier_invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_recorded_by_admin_id_admin_users_id_fk" FOREIGN KEY ("recorded_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supply_item_price_history" ADD CONSTRAINT "supply_item_price_history_supply_item_id_supply_items_id_fk" FOREIGN KEY ("supply_item_id") REFERENCES "public"."supply_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supply_item_price_history" ADD CONSTRAINT "supply_item_price_history_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supply_item_price_history" ADD CONSTRAINT "supply_item_price_history_recorded_by_admin_id_admin_users_id_fk" FOREIGN KEY ("recorded_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_packaging_items" ADD CONSTRAINT "product_packaging_items_flavor_variant_id_flavor_variants_id_fk" FOREIGN KEY ("flavor_variant_id") REFERENCES "public"."flavor_variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_packaging_items" ADD CONSTRAINT "product_packaging_items_supply_item_id_supply_items_id_fk" FOREIGN KEY ("supply_item_id") REFERENCES "public"."supply_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_price_history" ADD CONSTRAINT "product_price_history_flavor_variant_id_flavor_variants_id_fk" FOREIGN KEY ("flavor_variant_id") REFERENCES "public"."flavor_variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_price_history" ADD CONSTRAINT "product_price_history_recorded_by_admin_id_admin_users_id_fk" FOREIGN KEY ("recorded_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_recipe_version_id_recipe_versions_id_fk" FOREIGN KEY ("recipe_version_id") REFERENCES "public"."recipe_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_supply_item_id_supply_items_id_fk" FOREIGN KEY ("supply_item_id") REFERENCES "public"."supply_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_versions" ADD CONSTRAINT "recipe_versions_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_versions" ADD CONSTRAINT "recipe_versions_created_by_admin_id_admin_users_id_fk" FOREIGN KEY ("created_by_admin_id") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_flavor_variant_id_flavor_variants_id_fk" FOREIGN KEY ("flavor_variant_id") REFERENCES "public"."flavor_variants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "recipe_versions_one_current_per_recipe" ON "recipe_versions" USING btree ("recipe_id") WHERE "recipe_versions"."is_current" = true;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flavor_variants" ADD CONSTRAINT "flavor_variants_sku_unique" UNIQUE("sku");