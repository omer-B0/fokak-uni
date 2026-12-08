-- DATA REPAIR (2026-09-22), and the values for the explicit rule fields added in 0010.
--
-- Why: product and variant slugs and variant names were edited to random letters through the admin while testing. The
-- free-sauce rule keyed on variant slugs, so the Bites sauce picker disappeared, and customers saw sizes like "gf". The
-- owner confirmed every current variant name and price is test data, and asked for every variant to be restored to the
-- seed definition (apps/api/src/db/seed.ts): names, slugs and the number of variants per product.
--
-- Rules, per product (matched by PRODUCT slug, which was not changed):
--   * a variant that already has a seed slug keeps it (names and order reset to the seed);
--   * the remaining variants, oldest first, take the seed's remaining slugs in order, KEEPING THEIR PRICE;
--   * variants beyond the seed's count are deleted (past order lines keep their own snapshot copies);
--   * seed sizes still missing are created at a deliberately absurd TEST PRICE, 999.99 EGP, for the owner to set,
--     but ONLY on a product that already has at least one variant (a damaged product). A database without these
--     products (a fresh one, where migrations run before the seed), or with a product that has no variants at all,
--     gets no rows created: this repairs damage, it does not seed.
--   * existing variants' names are set only where they differ, and their order is left alone, so a correctly
--     seeded database gets no writes at all, and a second run is a no-op.
-- Every change is RAISE NOTICEd, and migrate.ts prints notices to the deploy log.
--
-- Then the explicit fields take today's rules: Bites 250g/500g/1kg = 1/2/3 free sauce cups, Cookie Fries 1;
-- default sauces Ghara2ha, Ghamma2ha, Nawarha in that order; categories cookies/brownies = COOKIE/BROWNIE;
-- Zay Ma Teegy = BOTH. Idempotent: on an already-correct database (a fresh seed, the test database) it changes nothing.
DO $$
DECLARE
  seed jsonb := '{
    "ya-sater": [["60g","60g","60 جم"]],
    "7elwa-w-mal7a": [["60g","60g","60 جم"]],
    "leh-la2": [["60g","60g","60 جم"]],
    "fokak-men-el-dark": [["60g","60g","60 جم"]],
    "3ady": [["60g","60g","60 جم"]],
    "lakhbata": [["6x6cm","6x6cm","6×6 سم"]],
    "ta2eela": [["6x6cm","6x6cm","6×6 سم"]],
    "bel-wa7da": [["250g","250g","250 جم"],["500g","500g","500 جم"],["1kg","1kg","1 كجم"]],
    "7etta": [["250g","250g","250 جم"],["500g","500g","500 جم"],["1kg","1kg","1 كجم"]],
    "zay-ma-teegy": [["250g","250g","250 جم"],["500g","500g","500 جم"],["1kg","1kg","1 كجم"]],
    "hat-wa7da": [["portion","Portion (TBD)","حصة (لسه هيتحدد)"]],
    "bayadha": [["portion","Portion (TBD)","حصة (لسه هيتحدد)"]],
    "dallamha": [["portion","Portion (TBD)","حصة (لسه هيتحدد)"]],
    "ghamma2ha": [["cup","Cup (TBD)","كوب (لسه هيتحدد)"]],
    "ghara2ha": [["cup","Cup (TBD)","كوب (لسه هيتحدد)"]],
    "3ala-hady": [["cup","Cup (TBD)","كوب (لسه هيتحدد)"]],
    "nawarha": [["cup","Cup (TBD)","كوب (لسه هيتحدد)"]],
    "bottled-water": [["regular","Regular","عادي"]],
    "canned-soft-drink": [["regular","Regular","عادي"]]
  }';
  test_price constant integer := 99999;
  prod record;
  sizes jsonb;
  wanted text[];
  i integer;
  v record;
  target jsonb;
  unmatched uuid[];
  free_slugs text[];
  k integer;
  had_variants boolean;
BEGIN
  FOR prod IN SELECT p.id, p.slug FROM products p WHERE p.slug IN (SELECT jsonb_object_keys(seed)) ORDER BY p.slug LOOP
    sizes := seed -> prod.slug;
    had_variants := EXISTS (SELECT 1 FROM flavor_variants fv WHERE fv.product_id = prod.id);
    wanted := ARRAY(SELECT jsonb_array_elements(sizes) ->> 0);

    -- variants that do not already carry a wanted slug, oldest first
    unmatched := ARRAY(SELECT fv.id FROM flavor_variants fv WHERE fv.product_id = prod.id AND NOT (fv.slug = ANY (wanted)) ORDER BY fv.created_at, fv.id);
    free_slugs := ARRAY(SELECT w FROM unnest(wanted) WITH ORDINALITY AS t(w, n) WHERE NOT EXISTS (SELECT 1 FROM flavor_variants fv WHERE fv.product_id = prod.id AND fv.slug = t.w) ORDER BY n);

    -- delete the variants there is no seed slug left for
    k := coalesce(array_length(unmatched, 1), 0) - coalesce(array_length(free_slugs, 1), 0);
    IF k > 0 THEN
      FOR v IN SELECT fv.id, fv.slug, fv.name_en FROM flavor_variants fv WHERE fv.id = ANY (unmatched[array_length(unmatched, 1) - k + 1 : array_length(unmatched, 1)]) LOOP
        RAISE NOTICE 'restore %: DELETE extra variant slug "%" (name "%")', prod.slug, v.slug, v.name_en;
        DELETE FROM flavor_variants WHERE id = v.id;
      END LOOP;
      unmatched := unmatched[1 : array_length(unmatched, 1) - k];
    END IF;

    -- give the remaining unmatched variants the free seed slugs, in order, keeping their price
    FOR i IN 1 .. coalesce(array_length(unmatched, 1), 0) LOOP
      SELECT fv.slug, fv.name_en, fv.price_minor INTO v FROM flavor_variants fv WHERE fv.id = unmatched[i];
      RAISE NOTICE 'restore %: RENAME variant slug "%" (name "%", price %) -> "%"', prod.slug, v.slug, v.name_en, v.price_minor, free_slugs[i];
      UPDATE flavor_variants SET slug = free_slugs[i], updated_at = now() WHERE id = unmatched[i];
    END LOOP;

    -- create the seed sizes still missing, only on a product that had variants (a damaged product, not an empty one)
    IF had_variants THEN
      FOR i IN coalesce(array_length(unmatched, 1), 0) + 1 .. coalesce(array_length(free_slugs, 1), 0) LOOP
        RAISE NOTICE 'restore %: CREATE variant "%" at test price %', prod.slug, free_slugs[i], test_price;
        INSERT INTO flavor_variants (product_id, slug, name_en, name_ar, price_minor, status, sort_order)
        VALUES (prod.id, free_slugs[i], free_slugs[i], free_slugs[i], test_price, 'AVAILABLE',
                array_position(wanted, free_slugs[i]) - 1);
      END LOOP;
    END IF;

    -- names from the seed, only where they differ
    FOR i IN 1 .. jsonb_array_length(sizes) LOOP
      target := sizes -> (i - 1);
      UPDATE flavor_variants
        SET name_en = target ->> 1, name_ar = target ->> 2, updated_at = now()
        WHERE product_id = prod.id AND slug = target ->> 0
          AND (name_en IS DISTINCT FROM target ->> 1 OR name_ar IS DISTINCT FROM target ->> 2);
      IF FOUND THEN
        RAISE NOTICE 'restore %: NAME variant "%" -> "%" / "%"', prod.slug, target ->> 0, target ->> 1, target ->> 2;
      END IF;
    END LOOP;
  END LOOP;

  -- products the seed names but this database does not have (not an error: the test database has none)
  FOR prod IN SELECT key AS slug FROM jsonb_object_keys(seed) AS key WHERE key NOT IN (SELECT slug FROM products) LOOP
    RAISE NOTICE 'restore: product "%" not found, skipped', prod.slug;
  END LOOP;
END $$;
--> statement-breakpoint
UPDATE flavor_variants fv SET included_sauce_cups = CASE fv.slug WHEN '250g' THEN 1 WHEN '500g' THEN 2 WHEN '1kg' THEN 3 ELSE 0 END
  FROM products p JOIN categories c ON c.id = p.category_id
  WHERE fv.product_id = p.id AND c.slug = 'bites'
    AND fv.included_sauce_cups <> CASE fv.slug WHEN '250g' THEN 1 WHEN '500g' THEN 2 WHEN '1kg' THEN 3 ELSE 0 END;
--> statement-breakpoint
UPDATE flavor_variants fv SET included_sauce_cups = 1
  FROM products p JOIN categories c ON c.id = p.category_id
  WHERE fv.product_id = p.id AND c.slug = 'cookie-fries' AND fv.included_sauce_cups <> 1;
--> statement-breakpoint
UPDATE products SET default_sauce_rank = CASE slug WHEN 'ghara2ha' THEN 1 WHEN 'ghamma2ha' THEN 2 WHEN 'nawarha' THEN 3 END
  WHERE slug IN ('ghara2ha', 'ghamma2ha', 'nawarha') AND default_sauce_rank IS NULL;
--> statement-breakpoint
UPDATE categories SET team = 'COOKIE' WHERE slug = 'cookies' AND team IS NULL;
--> statement-breakpoint
UPDATE categories SET team = 'BROWNIE' WHERE slug = 'brownies' AND team IS NULL;
--> statement-breakpoint
UPDATE products SET team = 'BOTH' WHERE slug = 'zay-ma-teegy' AND team IS NULL;
