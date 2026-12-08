import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { boxPriceMinor, minimumBoxSavingMinor, sellableBoxSizes, type BoxSizeSummary, type ValidateBoxResponse } from '@fokak/shared';
import Badge from '../../components/ui/Badge';
import Band from '../../components/ui/Band';
import HoverFill, { HOVER_FILL } from '../../components/ui/HoverFill';
import PatternWindows from '../../components/ui/PatternWindows';
import ProductImagePlaceholder from '../../components/ui/ProductImagePlaceholder';
import { WINDOW_PRESETS } from '../../lib/patternWindows';
import { photoFocus } from '../../lib/productPhotos';
import Button, { ButtonLink } from '../../components/ui/Button';
import { StickerPanel } from '../../components/ui/PageHero';
import Card from '../../components/ui/Card';
import EdgeShapes from '../../components/ui/EdgeShapes';
import ErrorState from '../../components/ui/ErrorState';
import LoadingBlock from '../../components/ui/LoadingBlock';
import TeamMascot from '../../components/mascots/TeamMascot';
import SectionWave, { WAVE_HEIGHT } from '../../components/ui/SectionWave';
import Smiley from '../../components/ui/Smiley';
import Sparkle from '../../components/ui/Sparkle';
import WobblyUnderline from '../../components/ui/WobblyUnderline';
import { IconCheckCircle, IconChevronStart, IconMinus, IconPlus } from '../../components/ui/icons';
import { useLanguage, type TranslationKey } from '../../i18n/provider';
import { apiPost } from '../../lib/apiClient';
import { boxErrorMessage } from '../../lib/boxErrorMessages';
import { formatMoney } from '../../lib/formatMoney';
import { useCatalog } from '../../lib/useCatalog';
import { type CartBoxLine, useCart } from '../../stores/cart';
import { useTeam } from '../../stores/team';
import { BOX_SEED_PARAM, SEEDED_START_CAPACITY } from '../../lib/boxSeed';
import { BOX_FROM_CART_PARAM, BOX_FROM_CART_VALUE, cartBoxUpsell, cartSingles } from '../../lib/cartBoxUpsell';
import { cardTilt } from '../../lib/cardTilt';
import { MENU_ORDER } from '../../lib/menuCategories';
import { usePopIn } from '../../lib/usePopIn';
import { useKeepUnderPointer } from '../../lib/keepUnderPointer';

// The stepper's buttons, pressed (2026-09-28). `:active` is the one state a touch screen has, so the press
// is the feedback: the button fills purple (it no longer sinks — 2026-12-02, below). 40px targets below `sm` (a thumb), the compact size
// from there. Reduced motion keeps the colour and drops the sink. No grey tap flash — this IS the flash.
//
// Driven by POINTER events (`data-pressed`), not only `:active`: iOS Safari applies `:active` on touch only
// when the element has a touch listener, and headless Chromium not at all — so a pure-CSS press was
// untestable and unreliable on the phones it is for. `:active` stays as well, for a mouse and a keyboard.
// THE BUTTON NEVER MOVES (owner, 2026-12-02: "the card may move; the button may not"): it is pressed again and again,
// so the press is COLOUR only — no sink, no hover lift (`data-repeat-press`, styles/index.css). The sink used to shrink it
// to 0.86, and a pointer near its edge was then off it for the next press.
const STEP_BUTTON =
  'rounded-full border-2 border-fokak-purple/25 p-2.5 text-fokak-purple transition-colors duration-100 [-webkit-tap-highlight-color:transparent] ' +
  'active:border-fokak-purple active:bg-fokak-purple active:text-fokak-cream ' +
  'data-[pressed]:border-fokak-purple data-[pressed]:bg-fokak-purple data-[pressed]:text-fokak-cream ' +
  'motion-reduce:transition-none disabled:opacity-30 sm:p-1.5';

function StepButton({ disabled, onClick, label, children }: { disabled?: boolean; onClick: () => void; label: string; children: ReactNode }) {
  const [pressed, setPressed] = useState(false);
  const release = () => setPressed(false);
  // Whatever the press changes above it, the button stays where the pointer is (lib/keepUnderPointer.ts).
  const keep = useKeepUnderPointer<HTMLButtonElement>();
  return (
    <button
      ref={keep.ref}
      type="button"
      disabled={disabled}
      onClick={() => {
        keep.mark();
        onClick();
      }}
      onPointerDown={() => !disabled && setPressed(true)}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerLeave={release}
      data-pressed={pressed || undefined}
      data-repeat-press
      className={STEP_BUTTON}
      aria-label={label}
    >
      {children}
    </button>
  );
}

function Stepper({
  value,
  onDecrease,
  onIncrease,
  disableDecrease,
  disableIncrease,
  decreaseLabel,
  increaseLabel,
}: {
  value: number;
  onDecrease: () => void;
  onIncrease: () => void;
  disableDecrease?: boolean;
  disableIncrease?: boolean;
  decreaseLabel: string;
  increaseLabel: string;
}) {
  // Tracks the previous value in a ref updated *after* render (an effect,
  // not a render-time mutation) so this stays correct under StrictMode's
  // double-render in dev — comparing against it during render gives a
  // reliable "did this just go up or down" without extra state or timers.
  // Re-keying the count span on every value change remounts it, which is
  // what actually replays the CSS animation each time.
  const prevValueRef = useRef(value);
  const direction = value > prevValueRef.current ? 'up' : value < prevValueRef.current ? 'down' : null;
  useEffect(() => {
    prevValueRef.current = value;
  }, [value]);

  return (
    <span className="flex items-center gap-1.5">
      <StepButton disabled={disableDecrease} onClick={onDecrease} label={decreaseLabel}>
        <IconMinus className="h-3.5 w-3.5" />
      </StepButton>
      <span
        key={value}
        className={`inline-block w-6 text-center text-base font-extrabold tabular-nums text-fokak-purple ${
          direction === 'up' ? 'animate-fokak-bump' : direction === 'down' ? 'animate-fokak-shrink' : ''
        }`}
        aria-live="polite"
      >
        {value}
      </span>
      <StepButton disabled={disableIncrease} onClick={onIncrease} label={increaseLabel}>
        <IconPlus className="h-3.5 w-3.5" />
      </StepButton>
    </span>
  );
}

// One pip per box slot — a literal, at-a-glance capacity readout (never
// more than 12 slots per the seeded box sizes) rather than an abstract
// percentage bar. The newest filled pip pops in; a pip losing "filled"
// status shrinks back down — both under 300ms, both a no-op under
// prefers-reduced-motion (see styles/index.css).
function SlotPips({ capacity, filled, compact = false }: { capacity: number; filled: number; compact?: boolean }) {
  return (
    <div className={`flex flex-wrap ${compact ? 'gap-1' : 'gap-2'}`} aria-hidden="true">
      {Array.from({ length: capacity }, (_, i) => {
        const isFilled = i < filled;
        const isNewest = i === filled - 1;
        return (
          <span
            key={i}
            className={`rounded-full transition-colors duration-200 ${compact ? 'h-2.5 w-2.5' : 'h-4 w-4'} ${
              isFilled ? 'bg-gradient-to-br from-fokak-orange to-fokak-purple' : 'bg-fokak-purple/10'
            } ${isFilled && isNewest ? 'animate-fokak-pip-pop' : ''}`}
          />
        );
      })}
    </div>
  );
}

/** One draft box's contents: flavor variant id -> how many of it. */
type BoxDraft = Record<string, number>;

const draftTotal = (draft: BoxDraft) => Object.values(draft).reduce((sum, qty) => sum + qty, 0);

const draftItems = (draft: BoxDraft) =>
  Object.entries(draft)
    .filter(([, quantity]) => quantity > 0)
    .map(([flavorVariantId, quantity]) => ({ flavorVariantId, quantity }));

// One card per box being filled, in a strip you switch between.
//
// The strip scrolls horizontally rather than wrapping: a card is `flex-1`
// so a handful of boxes spread across the full width on a laptop, and
// `min-w` so they never squeeze down to unreadable slivers — past that
// point the strip scrolls instead, which is what makes twelve boxes work on
// a phone where three is already all that fits.
function BoxDraftCard({
  index,
  total,
  draft,
  capacity,
  active,
  arrived = 0,
  copyFrom,
  onSelect,
  onCopy,
  t,
}: {
  index: number;
  total: number;
  draft: BoxDraft;
  capacity: number;
  active: boolean;
  /** Bumps when filling MOVED to this box on its own (the box before it filled): the card pops once to say so. */
  arrived?: number;
  /** Which box "Copy Box N" would copy from, or null when there is nothing worth copying yet. */
  copyFrom: number | null;
  onSelect: () => void;
  onCopy: () => void;
  t: (key: TranslationKey) => string;
}) {
  const filled = draftTotal(draft);
  const isFull = capacity > 0 && filled === capacity;
  const label = t('boxBuilder.boxN').replace('{n}', String(index + 1));
  const state = isFull
    ? t('boxBuilder.boxFull')
    : filled === 0
      ? t('boxBuilder.boxEmpty')
      : (active ? t('boxBuilder.boxFilling') : t('boxBuilder.boxPartial'))
          .replace('{used}', String(filled))
          .replace('{capacity}', String(capacity));

  return (
    // The card is a button and the copy link is a button INSIDE it, which
    // nesting rules forbid — so the card is a plain div carrying the click
    // and the keyboard handling of a tab, and the two live side by side.
    <div
      role="tab"
      tabIndex={active ? 0 : -1}
      aria-selected={active}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect();
        }
      }}
      // THE BOX BEING FILLED IS UNMISSABLE (owner, 2026-11-30: filling has to flow from box to box visibly): the active
      // card is YELLOW with a thick purple edge; the others cream with a light edge. When filling moves here on its own,
      // the card pops once (`data-arrived`, keyed so each move replays it).
      key={active && arrived ? `arrived-${arrived}` : undefined}
      data-arrived={active && arrived ? '' : undefined}
      className={`min-w-[9.5rem] flex-1 cursor-pointer snap-start rounded-md px-3 py-2.5 text-start transition-colors ${
        active
          ? 'border-[4px] border-fokak-purple bg-fokak-yellow shadow-[4px_4px_0_theme(colors.fokak.purple)] rtl:shadow-[-4px_4px_0_theme(colors.fokak.purple)]'
          : 'border-[3px] border-fokak-purple/35 bg-fokak-cream'
      } ${active && arrived ? 'motion-safe:animate-fokak-bump' : ''}`}
    >
      <span className="flex items-center gap-1 font-display text-base font-extrabold text-fokak-purple">
        {label}
        {isFull && <IconCheckCircle className="h-4 w-4 text-fokak-teal" />}
        <span className="sr-only">
          {/* The visible label is just "Box 2"; a screen-reader user gets the
              position too, which is the only thing that says where they are
              in a strip they cannot see at a glance. Position only — which
              box is being FILLED is what aria-selected already carries, and
              saying "filling" on all three would be wrong on two of them. */}
          {` — ${t('boxBuilder.boxOf').replace('{n}', String(index + 1)).replace('{total}', String(total))}`}
        </span>
      </span>
      <div className="my-1.5">
        <SlotPips compact capacity={capacity} filled={filled} />
      </div>
      <span className={`block text-xs font-bold ${active ? 'text-fokak-purple' : 'text-fokak-purple/60'}`}>
        {state}
      </span>
      {copyFrom !== null && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onCopy();
          }}
          className="link-pop mt-1 text-xs font-extrabold text-fokak-purple underline [--link-hover:#471E87]"
        >
          {t('boxBuilder.copyBox').replace('{n}', String(copyFrom + 1))}
        </button>
      )}
      {/* THE LINE IS ALWAYS THERE (2026-12-02): "Copy box 1" used to APPEAR under box 2 with the first piece in box 1,
          the strip grew 22px, and every row below — the + being pressed included — moved down under the pointer. Every
          card after the first (the first can never copy) holds the line, invisible until it applies. */}
      {copyFrom === null && index > 0 && (
        <span aria-hidden="true" data-copy-placeholder className="invisible mt-1 inline-block text-xs font-extrabold">
          {t('boxBuilder.copyBox').replace('{n}', String(index))}
        </span>
      )}
    </div>
  );
}

function BoxSizeCard({
  box,
  selected,
  onSelect,
  language,
  tilt,
  savingMinor,
  savingLabel,
}: {
  box: BoxSizeSummary;
  selected: boolean;
  onSelect: () => void;
  language: 'en' | 'ar';
  tilt: number;
  // How much this size saves against buying the same count individually, at least — or null for none.
  savingMinor: number | null;
  savingLabel: string;
}) {
  // A sticker, like the category chips: ink outline, hard shadow, a small fixed tilt by position,
  // and the signature pattern-reveal hover. Selected is the ink surface; the rest are cream. Both are
  // measured HoverFill surfaces, so the label stays legible while the pattern shows through.
  // The picked size is PURPLE (cream words 10.03:1; it was ink until 2026-11-29 — owner: ink is a text colour, not a surface).
  const surface = selected ? 'purple' : 'cream';
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      style={{ backgroundColor: HOVER_FILL[surface].hex, transform: `rotate(calc(${tilt}deg * var(--flip, 1)))` }}
      className="group relative isolate min-w-[8.5rem] flex-1 snap-start rounded-xl border-[3px] border-fokak-purple px-4 py-3.5 text-start shadow-[4px_4px_0_#241F3A] transition-transform duration-150 motion-reduce:transition-none"
    >
      <HoverFill surface={surface} rounded="rounded-[0.55rem]" />
      <span className="relative z-10 block font-display text-lg font-extrabold" style={{ color: HOVER_FILL[surface].label }}>
        {language === 'ar' ? box.nameAr : box.nameEn}
      </span>
      <span className="relative z-10 block text-sm font-bold latin:font-extrabold" style={{ color: HOVER_FILL[surface].label }}>
        {formatMoney(box.basePriceMinor, language)}
      </span>
      {savingMinor !== null && (
        <span className="relative z-10 mt-1 block text-xs font-extrabold" style={{ color: HOVER_FILL[surface].label }}>
          {savingLabel.replace('{amount}', formatMoney(savingMinor, language))}
        </span>
      )}
    </button>
  );
}

// THE CHOICES, ORGANIZED RANDOMNESS (owner, 2026-11-28; was a sub-degree tilt by POSITION): the same rule as the menu
// grid — each row tilts −2°…+2° by its own id (lib/cardTilt.ts), so a new product never re-tilts its neighbours, and
// the second column drops 32px (styles/index.css "THE STAGGERED GRID", `.stagger-grid-2`). Mirrored in Arabic (--flip).

/** Build a Box's rows by category, in menu order (lib/menuCategories.ts), then any other category, then uncategorised;
 *  the catalogue's own order inside each. */
type GroupableVariant = { productCategorySlug: string | null; productCategoryNameEn: string | null; productCategoryNameAr: string | null };
export function groupByCategory<V extends GroupableVariant>(variants: readonly V[]) {
  const groups = new Map<string | null, { slug: string | null; nameEn: string; nameAr: string; variants: V[] }>();
  for (const variant of variants) {
    const slug = variant.productCategorySlug;
    if (!groups.has(slug)) groups.set(slug, { slug, nameEn: variant.productCategoryNameEn ?? '', nameAr: variant.productCategoryNameAr ?? '', variants: [] });
    groups.get(slug)!.variants.push(variant);
  }
  const rank = (slug: string | null) => (slug === null ? 1000 : (MENU_ORDER as readonly string[]).indexOf(slug) === -1 ? 500 : (MENU_ORDER as readonly string[]).indexOf(slug));
  return [...groups.values()].sort((a, b) => rank(a.slug) - rank(b.slug));
}

export default function BoxBuilderPage() {
  const { language, t } = useLanguage();
  const { team } = useTeam();
  const { lines: cartLines, addBoxLine, updateBoxLine, decreaseProductLine } = useCart();
  const catalog = useCatalog();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const editLocalId = searchParams.get('edit');

  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null);
  // Several boxes are filled SEPARATELY, side by side, and each one becomes
  // its own cart line. The builder used to hold a single composition and a
  // multiplier, so "3 boxes" meant three identical boxes — which is not what
  // anyone buying a mixed box wants, and there was no way to say so.
  const [boxes, setBoxes] = useState<BoxDraft[]>([{}]);
  const [activeIndex, setActiveIndex] = useState(0);
  // Bumps each time filling moves on by itself (adjustQuantity): the new box pops once.
  const [arrived, setArrived] = useState(0);
  // Only ever used when editing an existing cart line. A line created before
  // this change can carry quantity > 1 (the old multiplier), and editing it
  // must not silently reset someone's order to one box — so edit mode keeps
  // the old stepper, meaning "how many of this identical box", while create
  // mode's stepper means "how many boxes am I filling".
  const [editQuantity, setEditQuantity] = useState(1);
  // One validation result per box, by index. Every box's contents can only
  // change while that box is the active one (copying makes its target
  // active), so validating the active box on change keeps all of them
  // current without validating boxes nobody is touching.
  const [validations, setValidations] = useState<Array<ValidateBoxResponse | null>>([null]);
  // How many boxes were just added, for the standalone "added!" reaction —
  // submitting clears the drafts, so without it the completed state simply
  // vanishes with no confirmation that anything happened.
  const [justAdded, setJustAdded] = useState<number | null>(null);
  // The step headings pop in once as they arrive (lib/usePopIn.ts).
  const popStep1 = usePopIn<HTMLHeadingElement>();
  const popStep2 = usePopIn<HTMLHeadingElement>();
  // NEVER BOTH COUNTS ON SCREEN AT ONCE (owner, 2026-11-28). Both are wanted — the one beside the box, and the sticky
  // one that stays while the page scrolls — but only one at a time: the sticky one shows only while the count up top is
  // out of view (under the sticky header counts as out of view). No IntersectionObserver (an old browser, the tests):
  // the sticky one simply stays, as before.
  const [topCountInView, setTopCountInView] = useState(false);
  const topCountObserver = useRef<IntersectionObserver | null>(null);
  // A callback ref: the count exists only while a box is selected, so it is observed when it mounts, not on every render.
  const topCountRef = useCallback((node: HTMLDivElement | null) => {
    topCountObserver.current?.disconnect();
    topCountObserver.current = null;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setTopCountInView(false);
      return;
    }
    const header = document.querySelector('header')?.getBoundingClientRect().height ?? 0;
    const observer = new IntersectionObserver(([entry]) => setTopCountInView(Boolean(entry?.isIntersecting)), {
      rootMargin: `-${Math.round(header)}px 0px 0px 0px`,
    });
    observer.observe(node);
    topCountObserver.current = observer;
  }, []);
  useEffect(() => () => topCountObserver.current?.disconnect(), []);
  const stripRef = useRef<HTMLDivElement>(null);

  // Only PRICED sizes are offered (the one shared rule, packages/shared/src/lib/boxes.ts). The API
  // refuses a box at price 0 with BOX_NOT_PRICED, so offering one here would only lead to a refusal.
  const sizes = catalog.status === 'ready' ? sellableBoxSizes(catalog.boxSizes) : [];

  const editingLine = editLocalId
    ? cartLines.find((line): line is CartBoxLine => line.kind === 'BOX' && line.localId === editLocalId)
    : undefined;

  // Pre-fill from the cart line being edited exactly once, when the catalog
  // first becomes available — not on every render, and not re-triggered by
  // the box-size-change reset below (that's handled explicitly in the size
  // picker's onSelect instead of a reactive effect, precisely so it can't
  // race with this initialization).
  const initializedRef = useRef(false);
  // The pieces that came from the cart's box offer, by size id — null unless the builder was opened from it.
  const fromCart = useRef<Record<string, number> | null>(null);
  useEffect(() => {
    if (initializedRef.current || catalog.status !== 'ready') return;
    initializedRef.current = true;

    if (editingLine) {
      setSelectedBoxId(editingLine.boxSizeId);
      setBoxes([Object.fromEntries(editingLine.items.map((item) => [item.flavorVariantId, item.quantity]))]);
      setEditQuantity(editingLine.quantity);
      return;
    }
    const onSale = sellableBoxSizes(catalog.boxSizes);
    // FROM THE CART'S BOX OFFER (lib/cartBoxUpsell.ts, owner 2026-12-02): the cart's single pieces, in the box with one
    // slot more — only while the offer itself stands (the same rule the cart used); otherwise the builder starts as usual.
    if (searchParams.get(BOX_FROM_CART_PARAM) === BOX_FROM_CART_VALUE) {
      const offer = cartBoxUpsell(cartLines, catalog.products, catalog.boxSizes);
      if (offer) {
        const seeded: Record<string, number> = {};
        for (const single of cartSingles(cartLines, catalog.products)) seeded[single.flavorVariantId] = (seeded[single.flavorVariantId] ?? 0) + single.quantity;
        fromCart.current = seeded;
        setSelectedBoxId(offer.box.id);
        setBoxes([{ ...seeded }]);
        return;
      }
    }
    // SEEDED FROM A PRODUCT CARD (lib/boxSeed.ts): one of that piece in the box, on the 4-piece size — but only a size
    // of a box-eligible product that is available now; anything else in the URL is ignored and the builder starts empty.
    const seedId = searchParams.get(BOX_SEED_PARAM);
    const seed = seedId
      ? catalog.products.find((product) => product.isBoxEligible && product.variants.some((v) => v.id === seedId && v.status === 'AVAILABLE'))
      : undefined;
    const start = (seed && onSale.find((box) => box.capacity === SEEDED_START_CAPACITY)) || onSale[0];
    setSelectedBoxId(start?.id ?? null);
    if (seed && seedId) setBoxes([{ [seedId]: 1 }]);
  }, [catalog, editingLine, searchParams]);

  const selectedBox =
    sizes.find((box) => box.id === selectedBoxId);

  const boxEligibleVariants = useMemo(() => {
    if (catalog.status !== 'ready') return [];
    return catalog.products
      .filter((product) => product.isBoxEligible)
      .flatMap((product) =>
        product.variants.map((variant) => ({
          ...variant,
          productNameEn: product.nameEn,
          productNameAr: product.nameAr,
          // For the item card and its hover preview: the product's photo and its FLAVOUR line — the
          // existing subtitle fields, shown only where they exist. No copy is written here.
          productImageUrl: product.imageUrl,
          productIsCutout: product.imageIsCutout,
          productSubtitleEn: product.subtitleEn,
          productSubtitleAr: product.subtitleAr,
          // What one piece adds to the box's price (the product's box surcharge; 0 = nothing).
          boxSurchargeMinor: product.boxSurchargeMinor,
          productCategorySlug: product.category?.slug ?? null,
          productCategoryNameEn: product.category?.nameEn ?? null,
          productCategoryNameAr: product.category?.nameAr ?? null,
        })),
      );
  }, [catalog]);

  const capacity = selectedBox?.capacity ?? 0;
  const activeDraft = boxes[activeIndex] ?? {};
  const totalQuantity = draftTotal(activeDraft);
  const isFull = capacity > 0 && totalQuantity === capacity;
  // Editing one existing line is always a single box, whatever the strip
  // would otherwise allow.
  const multiBox = !editingLine && boxes.length > 1;
  const fullCount = capacity > 0 ? boxes.filter((box) => draftTotal(box) === capacity).length : 0;
  const allValid = boxes.every((_, index) => validations[index]?.valid === true);
  // THE RUNNING TOTAL, live as pieces are picked (owner, 2026-09-28): every box in the strip at its
  // size's price plus each piece's surcharge — the same `boxPriceMinor` the API prices with, so the figure
  // here is the figure the cart and the order will show. It counts every box being filled, empty ones
  // included, because "3 boxes" is three boxes bought.
  const surchargeByVariant = new Map(boxEligibleVariants.map((variant) => [variant.id, variant.boxSurchargeMinor]));
  const boxMinor = (draft: BoxDraft) =>
    selectedBox
      ? boxPriceMinor(
          selectedBox.basePriceMinor,
          Object.entries(draft).map(([id, quantity]) => ({ quantity, surchargeMinor: surchargeByVariant.get(id) ?? 0 })),
        )
      : 0;
  const totalMinor = boxes.reduce((sum, box) => sum + boxMinor(box), 0);
  const anyPicked = boxes.some((box) => draftTotal(box) > 0);
  // The saving shown on each size tile, against buying the same count one by one (a floor: see
  // minimumBoxSavingMinor). Only pieces a customer could actually buy right now count.
  const savingPieces = boxEligibleVariants
    .filter((variant) => variant.status === 'AVAILABLE')
    .map((variant) => ({ priceMinor: variant.priceMinor, surchargeMinor: variant.boxSurchargeMinor }));
  const activeValidation = validations[activeIndex] ?? null;

  // EVERY box whose contents changed is validated — not only the active one (2026-11-30: filling now moves on to the
  // next box on the same tap that fills the last one, so "the active box" has already changed by the time this runs; a
  // box validated only while active kept its 3-of-4 result and the batch could never be added). Each box remembers what
  // it was last validated as, and a newer request for the same box wins over an older one still in flight.
  const validatedAs = useRef<(string | null)[]>([]);
  const requestFor = useRef<number[]>([]);
  useEffect(() => {
    boxes.forEach((draft, index) => {
      const signature = selectedBoxId && draftTotal(draft) > 0 ? `${selectedBoxId}:${JSON.stringify(draftItems(draft))}` : null;
      if (validatedAs.current[index] === signature) return;
      validatedAs.current[index] = signature;
      const ticket = (requestFor.current[index] ?? 0) + 1;
      requestFor.current[index] = ticket;
      const put = (result: ValidateBoxResponse | null) => {
        if (requestFor.current[index] !== ticket) return; // a newer request for this box has been sent since
        setValidations((prev) => {
          const next = [...prev];
          next[index] = result;
          return next;
        });
      };
      if (!signature) return put(null);
      apiPost<ValidateBoxResponse>('/boxes/validate', { boxSizeId: selectedBoxId, items: draftItems(draft) })
        .then(put)
        .catch(() => put(null));
    });
    validatedAs.current.length = boxes.length;
  }, [selectedBoxId, boxes]);

  // Removing boxes off the end can strand the active index past the end.
  // Done as an effect on the length rather than inside each resize, so it
  // holds for every path that shortens the strip (the stepper, switching
  // box size, submitting) without each one having to remember.
  useEffect(() => {
    setActiveIndex((index) => Math.min(index, boxes.length - 1));
  }, [boxes.length]);

  // Keep the box you are filling visible in a strip that scrolls — SIDEWAYS ONLY (2026-12-02). It was
  // `scrollIntoView({ block: 'nearest' })`, which also scrolled the PAGE when the strip was above the screen: the 4th
  // piece filled box 1, filling moved to box 2, the page scrolled up 75px and the + being pressed left the pointer
  // ("the card may move; the button may not"). Now only the strip scrolls. Optional calls: jsdom has no scrollBy.
  useEffect(() => {
    const strip = stripRef.current;
    const card = strip?.children[activeIndex] as HTMLElement | undefined;
    if (!strip || !card) return;
    const outer = strip.getBoundingClientRect();
    const inner = card.getBoundingClientRect();
    const by = inner.left < outer.left ? inner.left - outer.left : inner.right > outer.right ? inner.right - outer.right : 0;
    if (by === 0) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    strip.scrollBy?.({ left: by, behavior: reduced ? 'auto' : 'smooth' });
  }, [activeIndex]);

  // Takes a delta and reads the previous value from the functional-update
  // callback, not from a render-time closure — so rapid clicks (or, in a
  // test, clicks fired faster than React re-renders between them) can't
  // drop increments by all computing "current + 1" from the same stale
  // base value.
  //
  // A BOX NEVER EXCEEDS ITS CAPACITY (owner, 2026-11-30 — it accepted 8 pieces in a box of 4): an increase on a full box
  // is refused inside the updater, so even two taps in one render cannot overfill it. (The server refuses one too —
  // CAPACITY_EXCEEDED → 409 STALE_CART — but the builder must never build one.)
  //
  // AND FILLING FLOWS ON: the piece that fills the active box moves filling to the next box with room (after it, then
  // from the start), which turns yellow and pops — so box 1 flows into box 2 without the customer working out how. The
  // live region says "Filling Box 2 of 2".
  function adjustQuantity(variantId: string, delta: number) {
    setBoxes((prev) =>
      prev.map((box, index) => {
        if (index !== activeIndex) return box;
        if (delta > 0 && capacity > 0 && draftTotal(box) + delta > capacity) return box;
        const next = { ...box, [variantId]: Math.max(0, (box[variantId] ?? 0) + delta) };
        if (next[variantId] === 0) delete next[variantId];
        return next;
      }),
    );
    if (delta > 0 && capacity > 0 && boxes.length > 1 && draftTotal(activeDraft) + delta >= capacity) {
      const order = [...boxes.keys()].map((k) => (activeIndex + 1 + k) % boxes.length).filter((k) => k !== activeIndex);
      const nextBox = order.find((k) => draftTotal(boxes[k]!) < capacity);
      if (nextBox !== undefined) {
        setActiveIndex(nextBox);
        setArrived((n) => n + 1);
      }
    }
  }

  // Takes a DELTA and resizes from each updater's own `prev`, never from a
  // render-time `boxes.length` — two "+" taps inside one render would both
  // compute the same "current + 1" and add a single box. (Same hazard, and
  // the same fix, as adjustQuantity above.) `validations` is resized by the
  // same delta in the same batch, so the two arrays stay index-for-index.
  function changeBoxCount(delta: number) {
    const resize = <T,>(prev: T[], fill: () => T): T[] => {
      const next = Math.max(1, prev.length + delta);
      return next > prev.length
        ? [...prev, ...Array.from({ length: next - prev.length }, fill)]
        : prev.slice(0, next);
    };
    setBoxes((prev) => resize(prev, () => ({}) as BoxDraft));
    setValidations((prev) => resize(prev, () => null));
  }

  // Which box "Copy Box N" on box `index` would copy FROM: the nearest full
  // box before it, else the nearest box before it with anything in it at
  // all. Deliberately only ever backwards, so box 1 never offers to copy
  // and the link always names a box you have already finished with.
  function copySourceFor(index: number): number | null {
    for (let j = index - 1; j >= 0; j -= 1) {
      if (capacity > 0 && draftTotal(boxes[j]!) === capacity) return j;
    }
    for (let j = index - 1; j >= 0; j -= 1) {
      if (draftTotal(boxes[j]!) > 0) return j;
    }
    return null;
  }

  function copyInto(target: number, source: number) {
    setBoxes((prev) => prev.map((box, index) => (index === target ? { ...prev[source]! } : box)));
    // Copying makes the target active: you asked for those contents in this
    // box, so this box is now the one you are working on — and it is what
    // keeps "only the active box's contents change" true, which is what the
    // per-box validation above relies on.
    setActiveIndex(target);
  }

  function handleBoxSizeChange(boxSizeId: string) {
    setSelectedBoxId(boxSizeId);
    // A box's contents CARRY OVER when they still fit the new size (owner, 2026-11-28: the piece a product card put in
    // the box must survive a size change), and reset only when they do not — 7 pieces cannot go into a 4. HOW MANY
    // boxes you said you wanted survives either way: that was a separate decision.
    const newCapacity = sizes.find((box) => box.id === boxSizeId)?.capacity ?? 0;
    setBoxes((prev) => prev.map((box) => (draftTotal(box) <= newCapacity ? box : {})));
    setValidations((prev) => prev.map(() => null));
    setActiveIndex(0);
    setEditQuantity(1);
  }

  function handleSubmit() {
    if (!selectedBoxId) return;

    if (editingLine) {
      updateBoxLine(editingLine.localId, selectedBoxId, editQuantity, draftItems(boxes[0] ?? {}));
      navigate('/cart');
      return;
    }

    // One cart line per box, each with quantity 1 — they have different
    // contents, so they are different things to make and pack, and merging
    // them into a single line with a multiplier would throw that away.
    const added = boxes.length;
    for (const draft of boxes) addBoxLine(selectedBoxId, 1, draftItems(draft));
    // THE BOX TAKES THE SINGLES' PLACE (from the cart's offer): each piece that came from the cart AND is still in the
    // boxes comes off its single line — the saving was promised for the box INSTEAD of them, never as well. A piece the
    // customer took out of the box stays a single. Then back to the cart, where the box now is.
    if (fromCart.current) {
      const inBoxes: Record<string, number> = {};
      for (const draft of boxes) for (const [id, quantity] of Object.entries(draft)) inBoxes[id] = (inBoxes[id] ?? 0) + quantity;
      const left = { ...fromCart.current };
      for (const single of cartSingles(cartLines, catalog.status === 'ready' ? catalog.products : [])) {
        const id = single.flavorVariantId;
        const take = Math.min(single.quantity, left[id] ?? 0, inBoxes[id] ?? 0);
        for (let n = 0; n < take; n += 1) decreaseProductLine(single.localId);
        left[id] = (left[id] ?? 0) - take;
        inBoxes[id] = (inBoxes[id] ?? 0) - take;
      }
      fromCart.current = null;
      navigate('/cart');
      return;
    }
    setBoxes([{}]);
    setValidations([null]);
    setActiveIndex(0);
    setJustAdded(added);
    window.setTimeout(() => setJustAdded(null), 1800);
  }
  return (
    <div>
      {/* The signature feature gets the full "event" treatment — full-bleed colour block, the
          pattern through brand-shaped windows, a pattern blob, the smiley motif. */}
      <section className="relative overflow-hidden bg-fokak-purple pb-20 pt-12 sm:pb-24 sm:pt-16">
        {/* Purple-dominant (the project's design notes §1's ~80/15/5) — one yellow blob as the single accent. */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <PatternWindows windows={WINDOW_PRESETS.hero} host="purple" />
        </div>
        {/* (The yellow accent blob in this corner is gone, 2026-09-29: it lay over the hero's window.) */}
        <div className="relative mx-auto max-w-3xl px-4">
          {/* Option B (2026-09-28): a warm heading on the dark band — yellow on purple, 5.27:1. */}
          <h1 className="font-brand text-5xl font-extrabold leading-[0.95] tracking-tight text-fokak-yellow sm:text-6xl">
            <WobblyUnderline color="text-fokak-cream">{t('boxBuilder.title')}</WobblyUnderline>
          </h1>
          {/* Bold, not the 500 a supporting line takes (2026-11-28): it sits straight on the purple band, where only LARGE text
              may sit — at 20px that needs bold (the browser audit's band rule). */}
          <p className="mt-5 max-w-md text-xl font-bold text-white">{t('boxBuilder.subtitle')}</p>
        </div>
        <SectionWave className={`pointer-events-none absolute inset-x-0 bottom-0 w-full text-fokak-yellow ${WAVE_HEIGHT}`} />
      </section>

      {catalog.status !== 'ready' && (
        <div className="mx-auto max-w-3xl px-4 py-8">
          {catalog.status === 'loading' && (
            <LoadingBlock
              message={t('catalog.loading')}
              icon={team ? <TeamMascot team={team} pose="shrugging" title={t(`team.${team}`)} className="h-12 w-12" /> : undefined}
            />
          )}
          {catalog.status === 'error' && (
            <ErrorState message={t('catalog.error')} onRetry={catalog.retry} retryLabel={t('common.retry')} />
          )}
        </div>
      )}

      {/* Reached by an old link or a typed URL while no box is priced: every entry point is hidden
          then, so this says so plainly instead of offering "Box of 4 — EGP 0.00". */}
      {catalog.status === 'ready' && sizes.length === 0 && (
        <Band tone="yellow" next="cream" inner="max-w-3xl">
          <StickerPanel className="text-center">
            {/* data-box-unavailable: the browser audit tells this real state from a page that loaded nothing. */}
            <p data-box-unavailable className="text-lg font-bold text-fokak-purple">{t('boxBuilder.unavailable')}</p>
            <ButtonLink to="/" variant="primary" className="mt-5">
              {t('notFound.cta')}
            </ButtonLink>
          </StickerPanel>
        </Band>
      )}

      {catalog.status === 'ready' && sizes.length > 0 && (
        <>
          {/* STEP 1 on a yellow band: sizes as stickers, the count, the strip, the slots. The big
              step heading sits on the band (large text); everything small is on a cream plate. */}
          <Band
            tone="yellow"
            next="cream"
            inner="max-w-3xl"
          >
            {/* The logo is the only other way back to the catalog otherwise — an explicit link here
                matches ProductDetailPage's back link. On a plate: it is small text on a band. */}
            <Link
              to="/"
              className="hover-pop group relative isolate mb-5 inline-flex items-center gap-1 rounded-full border-2 border-fokak-purple bg-fokak-cream px-3 py-1 text-sm font-bold text-fokak-purple"
            >
              <HoverFill surface="cream" />
              <IconChevronStart className="relative z-10 h-4 w-4 rtl:rotate-180" />
              <span className="relative z-10">{t('product.back')}</span>
            </Link>
            <h2 ref={popStep1} className="mb-4 font-display text-3xl font-extrabold text-fokak-purple sm:text-4xl">{t('boxBuilder.step1')}</h2>
            {editingLine && (
              <p className="mb-4 rounded-xl bg-fokak-purple/10 px-3 py-2 text-sm font-bold text-fokak-purple">
                {t('boxBuilder.editing')}
              </p>
            )}

            {/* Scrolls rather than wraps, exactly like the draft strip
                below: three sizes squeezed into a phone width broke
                "Box of 12" across two lines and left the prices cramped. */}
            <div className="mb-6 flex snap-x gap-3 overflow-x-auto overflow-y-hidden px-1 pb-3 pt-2 [-ms-overflow-style:none] [scrollbar-width:none]">
              {sizes.map((box, index) => (
                <BoxSizeCard
                  key={box.id}
                  box={box}
                  selected={box.id === selectedBoxId}
                  onSelect={() => handleBoxSizeChange(box.id)}
                  language={language}
                  savingMinor={minimumBoxSavingMinor(box, savingPieces)}
                  savingLabel={t('boxBuilder.saving')}
                  tilt={[-1.5, 1.2, -0.8][index % 3]!}
                />
              ))}
            </div>

            {/* Two different questions sharing one control, so they get
                two different labels. Creating: "How many boxes?" adds or
                removes DRAFTS, each filled separately below. Editing one
                existing cart line: "Number of boxes" is that line's own
                quantity, kept because a line created before the strip
                existed can carry a multiplier greater than one and
                editing it must not quietly reset someone's order. */}
            <div className="mb-5 flex items-center justify-between rounded-xl border-[3px] border-fokak-purple bg-fokak-cream px-3 py-2.5 shadow-[4px_4px_0_#241F3A]">
              <span className="text-sm font-bold text-fokak-purple">
                {editingLine ? t('boxBuilder.quantity') : t('boxBuilder.howMany')}
              </span>
              <Stepper
                value={editingLine ? editQuantity : boxes.length}
                onDecrease={() =>
                  editingLine ? setEditQuantity((q) => Math.max(1, q - 1)) : changeBoxCount(-1)
                }
                onIncrease={() =>
                  editingLine ? setEditQuantity((q) => q + 1) : changeBoxCount(1)
                }
                disableDecrease={(editingLine ? editQuantity : boxes.length) <= 1}
                decreaseLabel={`${t('common.decrease')} ${editingLine ? t('boxBuilder.quantity') : t('boxBuilder.howMany')}`}
                increaseLabel={`${t('common.increase')} ${editingLine ? t('boxBuilder.quantity') : t('boxBuilder.howMany')}`}
              />
            </div>

            {/* The strip of boxes, one card each: how full it is, which
                one is being filled right now, and a way to duplicate a box
                you already finished instead of re-picking it by hand.
                Only once there is more than one box — with a single box
                there is nothing to switch between and nothing to copy. */}
            {/* Says it when filling moves on by itself: "Filling Box 2 of 2" (the existing string). */}
            <p aria-live="polite" data-filling-moved className="sr-only">
              {arrived > 0 && multiBox
                ? t('boxBuilder.fillingBox').replace('{n}', String(activeIndex + 1)).replace('{total}', String(boxes.length))
                : ''}
            </p>
            {multiBox && selectedBox && (
              <div
                ref={stripRef}
                role="tablist"
                aria-label={t('boxBuilder.howMany')}
                className="mb-6 flex snap-x gap-3 overflow-x-auto pb-1"
              >
                {boxes.map((draft, index) => (
                  <BoxDraftCard
                    key={index}
                    index={index}
                    total={boxes.length}
                    draft={draft}
                    capacity={selectedBox.capacity}
                    active={index === activeIndex}
                    arrived={arrived}
                    copyFrom={copySourceFor(index)}
                    onSelect={() => setActiveIndex(index)}
                    onCopy={() => {
                      const source = copySourceFor(index);
                      if (source !== null) copyInto(index, source);
                    }}
                    t={t}
                  />
                ))}
              </div>
            )}

            {selectedBox && (
              <div ref={topCountRef} data-top-count className="mb-2 rounded-xl border-[3px] border-fokak-purple bg-fokak-cream px-3 py-2.5 shadow-[4px_4px_0_#241F3A]">
                {/* min-h-6: the line is ALWAYS as tall as the "Full" chip (24px in a 20px line). Without it the line grew
                    4px the moment the box filled and pushed every row down — the + moved under the pointer (2026-12-02). */}
                <p className="mb-2 flex min-h-6 items-center justify-between text-sm font-extrabold latin:font-bold text-fokak-purple" aria-live="polite">
                  <span>
                    {/* <bdi>, not <span>: this pill ends in a digit and the
                        text right after it starts with one. In Arabic the
                        two numbers joined into a single bidi run and the
                        next line's "1" was drawn INSIDE the pill, reading
                        "... 3 من 31". <bdi> isolates the pill's own
                        direction so neither can absorb the other. */}
                    {multiBox && (
                      <bdi className="me-2 rounded-full bg-fokak-purple px-2 py-0.5 text-xs font-extrabold text-white">
                        {t('boxBuilder.fillingBox')
                          .replace('{n}', String(activeIndex + 1))
                          .replace('{total}', String(boxes.length))}
                      </bdi>
                    )}
                    {/* ONE WORDING FOR BOTH COUNTS (owner, 2026-11-28): this one and the sticky one at the bottom read the
                        same, "of" / "من" — never the slash, which a right-to-left line can draw backwards. */}
                    {t('boxBuilder.slotsUsedOf')
                      .replace('{used}', String(totalQuantity))
                      .replace('{capacity}', String(selectedBox.capacity))}
                  </span>
                  {isFull && (
                    <span className="animate-fokak-celebrate flex items-center gap-1 rounded-full bg-fokak-yellow px-2.5 py-1 text-xs font-extrabold text-fokak-purple">
                      <Sparkle className="h-3.5 w-3.5" />
                      {t('boxBuilder.full')}
                    </span>
                  )}
                </p>
                <SlotPips capacity={selectedBox.capacity} filled={totalQuantity} />
              </div>
            )}

          </Band>

          {/* STEP 2 on cream — the calm band, because this is where people make choices. */}
          <section className="relative overflow-x-clip bg-fokak-cream pb-16 pt-6">
            {/* THE SAME SHAPES AS THE LANDING PAGE (owner, 2026-11-29: "Build a Box is plain cream"): large brand shapes
                bleeding from the side edges BEHIND the rows (components/ui/EdgeShapes.tsx). They replaced the two pattern
                windows in the gutters — whose star was cut off by this section's bottom edge (F). */}
            <EdgeShapes preset="builder" />
            <div className="relative z-10 mx-auto max-w-4xl px-4">
            <h2 ref={popStep2} className="mb-8 font-display text-3xl font-extrabold text-fokak-purple sm:text-4xl">{t('boxBuilder.step2')}</h2>
            {fromCart.current && (
              <p data-from-cart className="-mt-5 mb-8 max-w-prose text-sm font-semibold latin:font-medium text-fokak-purple">
                {t('boxBuilder.fromCart').replace('{count}', String(Object.values(fromCart.current).reduce((sum, n) => sum + n, 0)))}
              </p>
            )}
            {/* ROOMIER AT REST (owner, 2026-11-28): wider gaps, bigger rows, photos and type — comfortable without a hover. */}
            {/* GROUPED BY CATEGORY (owner, 2026-11-30: "Lakhbata / Salted Caramel" (a brownie) and "7elwa W Mal7a / Salted
                Caramel" (a cookie) read as a duplicate in one undifferentiated list). ONE scrollable list, visibly organised: each
                category under its own heading, in menu order — never tabs or separate screens. The heading is the category's
                own name from the catalogue. */}
            <div data-box-groups className="space-y-12 pb-8">
              {groupByCategory(boxEligibleVariants).map((group) => (
                <section key={group.slug ?? 'more'} data-box-group={group.slug ?? 'more'} aria-labelledby={`box-group-${group.slug ?? 'more'}`}>
                  <h3 id={`box-group-${group.slug ?? 'more'}`} className="mb-5 flex items-center gap-3 font-display text-xl font-extrabold uppercase text-fokak-purple sm:text-2xl">
                    <span>{group.slug ? (language === 'ar' ? group.nameAr : group.nameEn) : t('catalog.more')}</span>
                    <span aria-hidden="true" className="h-[3px] flex-1 rounded-full bg-fokak-purple/15" />
                  </h3>
                  <ul data-stagger-grid className="stagger-grid-2 grid grid-cols-1 gap-x-10 gap-y-9 sm:grid-cols-2">
                    {group.variants.map((variant) => {
                const isSoldOut = variant.status === 'SOLD_OUT';
                const quantity = activeDraft[variant.id] ?? 0;
                const variantLabel = language === 'ar' ? variant.nameAr : variant.nameEn;
                const productName = language === 'ar' ? variant.productNameAr : variant.productNameEn;
                const flavour = language === 'ar' ? variant.productSubtitleAr : variant.productSubtitleEn;
                return (
                  <li
                    key={variant.id}
                    className="group relative"
                    style={{ ['--tilt' as string]: `${cardTilt(variant.id)}deg` }}
                  >
                    {/* THE HOVER PREVIEW: the product's photo, bigger, with its flavour underneath —
                        no click needed (owner, 2026-09-27). Pointer-only (a touch screen has no hover,
                        and the card itself already shows a thumbnail and the flavour), above the card
                        so it never covers the card's own stepper, and it takes no clicks. */}
                    {variant.productImageUrl && (
                      <div
                        aria-hidden="true"
                        data-box-preview
                        className="pointer-events-none absolute bottom-full start-4 z-30 mb-2 hidden w-56 origin-bottom scale-95 rounded-2xl border-[3px] border-fokak-purple bg-fokak-cream p-2 opacity-0 shadow-[5px_5px_0_#241F3A] transition duration-150 motion-reduce:transition-none [@media(hover:hover)]:block group-hover:scale-100 group-hover:opacity-100"
                      >
                        <span className="relative block aspect-[4/3] overflow-hidden rounded-lg bg-fokak-cream">
                          <img
                            src={variant.productImageUrl}
                            alt=""
                            loading="lazy"
                            className={`absolute inset-0 h-full w-full ${variant.productIsCutout ? 'object-contain p-2' : 'object-cover'}`}
                            style={variant.productIsCutout ? undefined : { objectPosition: photoFocus(variant.productImageUrl) }}
                          />
                        </span>
                        <span className="mt-2 block px-1 font-display text-sm font-extrabold text-fokak-purple">{productName}</span>
                        {flavour && <span className="block px-1 pb-0.5 text-xs font-semibold latin:font-medium text-fokak-purple">{flavour}</span>}
                      </div>
                    )}
                    <div
                      // Carries its OWN background: HoverFill paints an absolute layer, and without
                      // this the words would be measured against the page, not the card.
                      //
                      // SELECTED IS OBVIOUS WITHOUT A HOVER (2026-09-28): a picked piece turns yellow (ink on
                      // yellow 9.25:1, a measured HoverFill surface), sits in a thicker ink outline, and
                      // carries its count on the photo. A purple border was the only sign before, and on a
                      // phone that was easy to miss.
                      data-selected={quantity > 0 || undefined}
                      // FIGURE AND GROUND (owner, 2026-11-30, superseding "depth, not hue"): the rows and the page were the
                      // SAME cream (#FDEBDB) — 73% of the screen one flat field, the rows visible only by their black
                      // outline. An unpicked row is WHITE on the cream page, lifted by a SOFT PURPLE-TINTED shadow
                      // (.lift-soft), no black outline; a PICKED row is YELLOW with a purple edge.
                      style={{ backgroundColor: quantity > 0 && !isSoldOut ? HOVER_FILL.yellow.hex : '#FFFFFF' }}
                      className={`lift-soft relative isolate flex items-center gap-4 rounded-2xl p-3.5 transition-colors ${
                        isSoldOut ? 'opacity-60' : quantity > 0 ? 'ring-[3px] ring-fokak-purple' : ''
                      }`}
                    >
                      {/* A PICKED piece shifts yellow → deep yellow on hover. An unpicked one does NOT shift colour: its
                          hover colour would be yellow, which is what "picked" looks like — and a row is not clickable (its stepper is), so it does not move either (2026-11-30). */}
                      {!isSoldOut && quantity > 0 && <HoverFill surface="yellow" rounded="rounded-[0.55rem]" />}
                      {quantity > 0 && (
                        <span
                          key={quantity}
                          aria-hidden="true"
                          data-press-ring
                          className="animate-fokak-press-ring pointer-events-none absolute -inset-1 rounded-[0.9rem] border-[3px] border-fokak-purple opacity-0"
                        />
                      )}
                      <span className="relative z-10 block h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 border-fokak-purple bg-fokak-cream sm:h-20 sm:w-20">
                        {variant.productImageUrl ? (
                          <img
                            src={variant.productImageUrl}
                            alt=""
                            loading="lazy"
                            className={`absolute inset-0 h-full w-full ${variant.productIsCutout ? 'object-contain p-0.5' : 'object-cover'}`}
                            style={variant.productIsCutout ? undefined : { objectPosition: photoFocus(variant.productImageUrl) }}
                          />
                        ) : (
                          <ProductImagePlaceholder compact categorySlug={variant.productCategorySlug} />
                        )}
                        {quantity > 0 && (
                          // The count, on the photo, readable at a glance. aria-hidden: the stepper
                          // beside it already says the number.
                          <span
                            aria-hidden="true"
                            className="absolute end-0 top-0 z-10 min-w-6 rounded-es-lg bg-fokak-purple px-1 text-center text-xs font-extrabold leading-5 text-fokak-cream"
                          >
                            ×{quantity}
                          </span>
                        )}
                      </span>
                      <span className="relative z-10 min-w-0 flex-1">
                        <span className={`line-clamp-2 block break-words font-display text-lg font-extrabold leading-tight ${isSoldOut ? 'text-fokak-purple/60' : 'text-fokak-purple'}`}>
                          {productName}
                        </span>
                        {flavour && <span className="line-clamp-2 block text-sm font-semibold latin:font-medium leading-snug text-fokak-purple">{flavour}</span>}
                        <span className="mt-1.5 inline-flex items-center gap-1.5">
                          <span className="rounded-full bg-fokak-purple px-2.5 py-0.5 text-xs font-extrabold latin:font-bold text-fokak-cream">{variantLabel}</span>
                          {variant.boxSurchargeMinor > 0 && (
                            // "+10 EGP": what one of these adds to the box. A <bdi> so the "+" stays in front of
                            // the amount in Arabic too; the visually hidden words say it for a screen reader.
                            <span className="rounded-full border-2 border-fokak-purple bg-fokak-yellow px-1.5 text-[11px] font-extrabold text-fokak-purple">
                              <bdi aria-hidden="true">+{formatMoney(variant.boxSurchargeMinor, language)}</bdi>
                              <span className="sr-only">
                                {t('boxBuilder.surchargeLabel').replace('{amount}', formatMoney(variant.boxSurchargeMinor, language))}
                              </span>
                            </span>
                          )}
                          {isSoldOut && <Badge tone="neutral">{t('product.soldOut')}</Badge>}
                        </span>
                      </span>
                      <span className="relative z-10">
                        <Stepper
                          value={quantity}
                          onDecrease={() => adjustQuantity(variant.id, -1)}
                          onIncrease={() => adjustQuantity(variant.id, 1)}
                          disableDecrease={isSoldOut || quantity === 0}
                          disableIncrease={isSoldOut || isFull}
                          decreaseLabel={`${t('common.decrease')} ${productName} ${variantLabel}`}
                          increaseLabel={`${t('common.increase')} ${productName} ${variantLabel}`}
                        />
                      </span>
                    </div>
                  </li>
                );
                    })}
                  </ul>
                </section>
              ))}
            </div>

              {/* The sticky footer. Errors are always the ACTIVE box's —
                  the only box whose contents you can be changing. The bar
                  under them reports the whole batch, and only offers to add
                  it once every box in the strip validates: a half-filled
                  box 3 is not something to discover in the cart. */}
              {/* `bottom-[4.5rem]` below `lg`, not `bottom-4`: the mascot buddy is fixed at the
                  bottom left of every storefront page (MascotBuddy) and at `bottom-4` it landed on
                  this bar's button. From `lg` up this column is centred well clear of the corner. */}
              <div className="sticky bottom-[4.5rem] z-20 mt-8 space-y-2 lg:bottom-4">
                {/* HOW MANY ARE CHOSEN, IN THE WINDOW THAT STAYS (owner, 2026-10-27). On a phone the count up with the
                    box itself is off-screen exactly while someone scrolls down picking, so it rides here too, the
                    whole time a box is selected. "of" / "من", not the slash the count up top uses: in a right-to-left
                    line "3 / 6" can be drawn "6 / 3", while "3 من 6" cannot be misread. Western digits (String), as
                    everywhere in the builder (formatMoney pins `latn` too). Not aria-live: the count up top already
                    announces every change, and two live regions would say it twice. */}
                {selectedBox && (
                  <div
                    data-sticky-count
                    data-hidden-by-top-count={topCountInView || undefined}
                    aria-hidden={topCountInView || undefined}
                    className={`${topCountInView ? 'invisible opacity-0' : 'opacity-100'} transition-opacity duration-150 motion-reduce:transition-none flex items-center justify-between gap-3 rounded-md border-2 border-fokak-purple bg-fokak-cream px-3 py-2 text-sm font-extrabold latin:font-bold text-fokak-purple shadow-[3px_3px_0_#241F3A]`}
                  >
                    <span>
                      {multiBox && (
                        <bdi className="me-2 rounded-full bg-fokak-purple px-2 py-0.5 text-xs font-extrabold text-white">
                          {t('boxBuilder.fillingBox')
                            .replace('{n}', String(activeIndex + 1))
                            .replace('{total}', String(boxes.length))}
                        </bdi>
                      )}
                      {t('boxBuilder.slotsUsedOf')
                        .replace('{used}', String(totalQuantity))
                        .replace('{capacity}', String(selectedBox.capacity))}
                    </span>
                    <SlotPips compact capacity={selectedBox.capacity} filled={totalQuantity} />
                  </div>
                )}
                {activeValidation && !activeValidation.valid && (
                  <Card sharp className="border-2 border-red-200 bg-red-50">
                    <ul className="space-y-1 text-sm font-semibold latin:font-bold text-red-700">
                      {activeValidation.errors.map((error, index) => (
                        <li key={index}>{boxErrorMessage(error, t)}</li>
                      ))}
                    </ul>
                  </Card>
                )}

                {justAdded !== null ? (
                  <div className="animate-fokak-celebrate flex items-center gap-2 rounded-md bg-fokak-purple px-5 py-4 text-white shadow-xl">
                    <Smiley face="#FFD400" features="#471E87" className="h-8 w-8" blink />
                    <p className="flex items-center gap-2 font-display text-lg font-extrabold">
                      <IconCheckCircle className="h-6 w-6 text-fokak-yellow" />
                      {justAdded > 1
                        ? t('boxBuilder.addedBoxes').replace('{count}', String(justAdded))
                        : t('cart.added')}
                    </p>
                  </div>
                ) : (
                  (multiBox || allValid || anyPicked) && (
                    <div
                      className={`relative overflow-hidden rounded-md bg-fokak-purple px-5 py-4 shadow-xl ${
                        allValid ? 'animate-fokak-celebrate' : ''
                      }`}
                    >
                      {allValid && (
                        <Sparkle className="pointer-events-none absolute -end-3 -top-3 h-14 w-14 rotate-12 text-fokak-yellow opacity-90" />
                      )}
                      <div className="relative flex flex-wrap items-center justify-between gap-3">
                        <p className="flex items-center gap-2 font-display text-lg font-extrabold text-white" aria-live="polite">
                          {allValid && <IconCheckCircle className="h-6 w-6 text-fokak-yellow" />}
                          {multiBox ? (
                            <>
                              {t('boxBuilder.boxesFull')
                                .replace('{full}', String(fullCount))
                                .replace('{total}', String(boxes.length))}
                              <span className="text-fokak-yellow">{formatMoney(totalMinor, language)}</span>
                            </>
                          ) : (
                            <>
                              {allValid ? t('boxBuilder.valid') : t('boxBuilder.runningTotal')}{' '}
                              <span className="text-fokak-yellow">
                                {formatMoney(
                                  editingLine ? totalMinor * editQuantity : totalMinor,
                                  language,
                                )}
                              </span>
                            </>
                          )}
                        </p>
                        <Button variant="highlight" type="button" onClick={handleSubmit} disabled={!allValid}>
                          {editingLine
                            ? t('boxBuilder.update')
                            : multiBox
                              ? t('boxBuilder.addBoxes').replace('{count}', String(boxes.length))
                              : t('cart.add')}
                        </Button>
                      </div>
                    </div>
                  )
                )}
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
