import { Link, useLocation, useNavigate } from 'react-router-dom';
import { fly } from '../../lib/flight';
import type { QuickViewState } from '../../lib/quickView';
import type { ProductSummary } from '@fokak/shared';
import ProductImagePlaceholder from '../../components/ui/ProductImagePlaceholder';
import SauceCup from '../../components/ui/SauceCup';
import { IconBox, IconCart } from '../../components/ui/icons';
import { useLanguage } from '../../i18n/provider';
import { formatMoney } from '../../lib/formatMoney';
import { cartActionFor } from '../../lib/productActions';
import { saucePotFor } from '../../lib/sauceArt';
import { useBoxesSellable } from '../../lib/useBoxEntry';
import { useCart, type CartProductLine } from '../../stores/cart';
import { MAX_LINE_QUANTITY } from '@fokak/shared';
import ProductCard, { PILL_ACTION_CLASS, SECOND_ACTION_CLASS } from './ProductCard';
import { boxSeedHref } from '../../lib/boxSeed';
import type { CardTone } from '../../lib/cardTone';
import { productHref } from '../../lib/langParam';

// ONE PRODUCT, AS A CARD (owner, 2026-11-27) — used by the carousel and the grid alike, so a product behaves the same
// wherever it is shown.
//
// THE CART BUTTON follows lib/productActions.ts: "Add to cart" ADDS — through the EXISTING path, `addProductLine`, the
// call the product page makes — only when there is exactly one available size and no sauce choice. Otherwise it is
// "Choose size" (several sizes) or "Choose sauce" (one size, a free-sauce choice), and it OPENS THE QUICK VIEW — the same
// flight and URL as clicking the card — where SizeChooser finishes the purchase (2026-12-01). Never one label doing two
// things. No other cart call is made here, and nothing about the cart is computed here (a test pins both).
//
// THE BOX BUTTON (`withBox`, the grid only): products the catalogue marks box-eligible (`isBoxEligible` — the flag
// Build a Box itself filters on; in production exactly the cookies and the brownies), and only while a box is priced.
// It OPENS BUILD A BOX — it cannot put this product in a box: a box in progress lives only inside the builder's own
// page state (it does not survive navigation), and the builder cannot be seeded with a product (owner, 2026-11-27: do
// not invent that). So it is labelled for what it does — "Build your box" — and there is no box-progress indicator.
export default function CatalogCard({
  product,
  withBox = false,
  width,
  tone,
}: {
  product: ProductSummary;
  withBox?: boolean;
  width?: string;
  /** The card's colour, from its id (lib/cardTone.ts — ProductGrid works it out for the whole grid). */
  tone?: CardTone;
}) {
  const { language, t } = useLanguage();
  const boxesSellable = useBoxesSellable();
  const navigate = useNavigate();
  const location = useLocation();
  const name = language === 'ar' ? product.nameAr : product.nameEn;
  const sizes = product.variants.map((variant) => (language === 'ar' ? variant.nameAr : variant.nameEn));
  const weight = sizes.length === 0 ? null : sizes.length === 1 ? sizes[0]! : `${sizes[0]} – ${sizes[sizes.length - 1]}`;
  const first = product.variants[0];
  return (
    <ProductCard
      href={productHref(product.slug, language)}
      name={name}
      subtitle={language === 'ar' ? product.subtitleAr : product.subtitleEn}
      thirdLine={language === 'ar' ? product.descriptionAr : product.descriptionEn}
      media={<ProductMedia product={product} name={name} />}
      weight={weight}
      price={first ? formatMoney(first.priceMinor, language) : null}
      action={<CartAction product={product} name={name} onChoose={openQuickView} />}
      secondAction={
        withBox && product.isBoxEligible && boxesSellable ? (
          <Link to={boxSeedHref(product)} data-card-box className={SECOND_ACTION_CLASS}>
            <IconBox className="h-4 w-4 shrink-0" strokeWidth={2.5} />
            {t('catalog.boxCta.button')}
          </Link>
        ) : undefined
      }
      // The badge marks a product the owner has given a label to (the corner tag of the old menu tiles).
      badge={Boolean(language === 'ar' ? product.labelAr : product.labelEn)}
      width={width}
      tone={tone}
      productId={product.id}
      // THE QUICK VIEW (2026-11-29): the card grows to the centre and becomes the product (ProductQuickView), at the
      // product's own URL — the same flight as the category zoom (lib/flight.ts).
      onOpen={openQuickView}
    />
  );

  // ONE way into the quick view, for a click on the card AND for "Choose size" / "Choose sauce".
  function openQuickView(card: HTMLElement) {
    const state: QuickViewState = { quickView: true, fromSearch: location.search, fromHash: location.hash };
    void fly({
      name: 'fokak-card',
      from: card,
      update: () => navigate(productHref(product.slug, language), { state, preventScrollReset: true }),
      findTarget: () => document.querySelector<HTMLElement>('[data-quick-view-panel]'),
      mode: 'scale',
      // Focus moves to the ✕ once it has landed (a panel still hidden mid-flight cannot take focus).
    }).then(() => document.querySelector<HTMLElement>('[data-quick-view-panel] button')?.focus({ preventScroll: true }));
  }
}

/** The picture: the photo (a cutout centred with padding, a photo filling the panel), else the product drawn. */
/**
 * THE SECOND PHOTO (owner, 2026-11-29): the cut-open or stacked view that shows a cookie's filled centre. NO PRODUCT HAS
 * ONE TODAY, and nothing can supply one: `products` has a single `image_url`, the API sends only `imageUrl`, and the
 * admin has one Image URL field (checked 2026-11-29, production's public list included). Adding it is a migration (a
 * nullable `second_image_url`), the API field, and an admin input — the owner's decision, not done here. This reads an
 * OPTIONAL `secondImageUrl` so that, the day the API sends one, the card crossfades to it with no other change; until
 * then it is always null and the card draws exactly one photo (no second element, nothing to flicker or shift).
 */
export function secondImageFor(product: ProductSummary): string | null {
  const second = (product as ProductSummary & { secondImageUrl?: string | null }).secondImageUrl;
  return typeof second === 'string' && second.length > 0 && second !== product.imageUrl ? second : null;
}

export function ProductMedia({ product, name }: { product: ProductSummary; name: string }) {
  if (product.imageUrl) {
    const photoClass = product.imageIsCutout ? 'h-full w-full object-contain p-5' : 'h-full w-full object-cover';
    const second = secondImageFor(product);
    return (
      <>
        <img
          src={product.imageUrl}
          alt=""
          loading="lazy"
          decoding="async"
          data-cutout={product.imageIsCutout || undefined}
          className={photoClass}
        />
        {/* Stacked exactly over the first, invisible until the CARD is hovered (styles/index.css "THE CARD"): a quick
            crossfade, never a cut. Not yet loaded = transparent, so the first photo simply stays — no flicker, no
            empty frame, no shift. A touch screen never shows it (hover-only), and nothing cycles on its own. */}
        {second && <img src={second} alt="" loading="lazy" decoding="async" data-second-photo className={`absolute inset-0 ${photoClass}`} />}
      </>
    );
  }
  // No photograph (sauces and drinks have none): a sauce is drawn as its own pot, in its own colour (lib/sauceArt.ts);
  // anything else gets the site's branded stand-in.
  if (product.category?.slug === 'sauces') {
    const pot = saucePotFor(product);
    return (
      <span aria-hidden="true" data-card-art="sauce" className="absolute inset-[14%]">
        <SauceCup colour={pot.colour} swirl={pot.swirl} flakes={pot.flakes} className="h-full w-full" />
      </span>
    );
  }
  return <ProductImagePlaceholder name={name} categorySlug={product.category?.slug} className="h-full w-full" />;
}

// The stepper is the sticker's look WITHOUT its movement (no lift, no sink) — it is pressed again and again, and a
// control that moves under the pointer is missed (item 8). Its buttons change colour only.
const STEPPER_CLASS = 'stepper relative !p-0';
const STEPPER_BUTTON_CLASS =
  'cta-cart flex h-full items-center justify-center outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

export function CartAction({
  product,
  name,
  onChoose,
}: {
  product: ProductSummary;
  name: string;
  /** Opens the quick view from this card (CatalogCard's openQuickView). */
  onChoose: (card: HTMLElement) => void;
}) {
  const { t, language } = useLanguage();
  const { addProductLine, decreaseProductLine, lines } = useCart();
  const action = cartActionFor(product);
  if (action.kind === 'soldOut') {
    return (
      <button type="button" disabled data-card-cta="sold-out" className={PILL_ACTION_CLASS}>
        {t('product.soldOut')}
      </button>
    );
  }
  if (action.kind === 'chooseSize' || action.kind === 'chooseSauce') {
    const label = t(action.kind === 'chooseSize' ? 'catalog.chooseSize' : 'catalog.chooseSauce');
    // A REAL LINK to the product's own URL (a new tab, a middle click or no script gets the full product page); a plain
    // click opens the quick view instead, exactly as clicking the card does.
    return (
      <Link
        to={productHref(product.slug, language)}
        data-card-cta={action.kind === 'chooseSize' ? 'choose-size' : 'choose-sauce'}
        aria-label={`${label}: ${name}`}
        className={PILL_ACTION_CLASS}
        onClick={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          const card = event.currentTarget.closest<HTMLElement>('[data-product-card]');
          if (!card) return;
          event.preventDefault();
          onChoose(card);
        }}
      >
        {label}
      </Link>
    );
  }
  // THE QUANTITY ON THE CARD (owner, 2026-12-02: "Add to cart must not lock out"). Once this size is in the cart the
  // button becomes − count +, IN THE BUTTON'S OWN BOX: an invisible copy of "Add to cart" keeps the box exactly the size
  // it was (both languages), and the + takes the END half plus a little, so the CENTRE of the old button — where the
  // pointer is after the first press — is on the +. A second press therefore adds another, at once. Nothing in the stepper
  // moves on press (it is pressed repeatedly): only colours change. The count pops on each change (keyed). Counts come
  // from the cart (ids and quantities); + is the same addProductLine, − is decreaseProductLine. No price here.
  const line = lines.find(
    (entry): entry is CartProductLine =>
      entry.kind === 'PRODUCT' && entry.flavorVariantId === action.variantId && !entry.sauceFlavorVariantIds?.length,
  );
  const addLabel = (
    <>
      <IconCart className="h-4 w-4 shrink-0" strokeWidth={2.5} />
      <span>{t('cart.add')}</span>
    </>
  );
  if (!line) {
    return (
      <button
        type="button"
        data-card-cta="add"
        aria-label={`${t('cart.add')}: ${name}`}
        onClick={() => addProductLine(action.variantId)}
        className={PILL_ACTION_CLASS}
      >
        {addLabel}
      </button>
    );
  }
  const inCart = t('cart.inCart').replace('{count}', String(line.quantity));
  return (
    <span data-card-stepper role="group" aria-label={`${name}: ${inCart}`} className={`${PILL_ACTION_CLASS} ${STEPPER_CLASS}`}>
      {/* The box's size: the Add button's own content, invisible. */}
      <span aria-hidden="true" className="invisible inline-flex items-center gap-1 px-2.5 sm:gap-1.5 sm:px-3.5">
        {addLabel}
      </span>
      <span className="absolute inset-0 flex">
        <span className="flex basis-[calc(50%-6px)] items-center">
          <button
            type="button"
            data-card-cta="decrease"
            data-repeat-press
            aria-label={`${t('cart.decrease')}: ${name}`}
            onClick={() => decreaseProductLine(line.localId)}
            className={`${STEPPER_BUTTON_CLASS} w-9 shrink-0 rounded-s-[7px]`}
          >
            <span aria-hidden="true">−</span>
          </button>
          <span key={line.quantity} data-card-count className="flex-1 animate-fokak-pop text-center tabular-nums motion-reduce:animate-none">
            {line.quantity}
          </span>
        </span>
        <button
          type="button"
          data-card-cta="increase"
          data-repeat-press
          aria-label={`${t('cart.increase')}: ${name}`}
          disabled={line.quantity >= MAX_LINE_QUANTITY}
          onClick={() => addProductLine(action.variantId)}
          className={`${STEPPER_BUTTON_CLASS} basis-[calc(50%+6px)] rounded-e-[7px] border-s-2 border-current`}
        >
          <span aria-hidden="true" className="text-lg leading-none">+</span>
        </button>
      </span>
      <span aria-live="polite" className="sr-only">
        {inCart}
      </span>
    </span>
  );
}
