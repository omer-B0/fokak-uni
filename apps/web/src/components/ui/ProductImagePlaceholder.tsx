import PatternBlob from './PatternBlob';
import { CATEGORY_TONE, TONE_STYLE } from '../../lib/bands';

// THE BRANDED STAND-IN for a product that has no photo yet (decision #5 means "no image yet" is a real,
// ongoing state). It used to be a pale grey field with one faint dot cluster, which in a row of photos read
// as a broken image (Zay Ma Teegy, 2026-09-28). Now it is a deliberate card:
//   · the product's SECTION COLOUR (the same map its product page uses), so it belongs to its row;
//   · the FOKAK PATTERN through a brand-shaped window (the coin), a fragment chosen from the name, so two
//     placeholders side by side do not show the same piece;
//   · the PRODUCT NAME on a cream plate (small text never sits on a colour).
// Nothing is per-product or hardcoded: every piece comes from the product's own name and category.
// Decorative (aria-hidden): the image slot's owner always names the product in text already.
export default function ProductImagePlaceholder({
  name,
  categorySlug,
  compact = false,
  className = '',
}: {
  name?: string;
  categorySlug?: string | null;
  /** A thumbnail: the colour and the coin only, no name. */
  compact?: boolean;
  className?: string;
}) {
  const tone = (categorySlug && CATEGORY_TONE[categorySlug]) || 'yellow';
  return (
    <div
      aria-hidden="true"
      data-product-placeholder
      // An inset ink frame: a section's colour is also its band's, and without it the stand-in merged into the
      // band around the card and read as a hole in it. The bottom padding keeps the name clear of the tile's
      // team marker, which sits on the image's bottom corner.
      className={`relative flex h-full w-full flex-col items-center justify-center gap-[7%] overflow-hidden shadow-[inset_0_0_0_3px_#241F3A] ${compact ? '' : 'pb-[16%]'} ${TONE_STYLE[tone].bg} ${className}`}
    >
      <PatternBlob
        shape="coin"
        crop={cropFor(name ?? categorySlug ?? '')}
        zoom={220}
        className={compact ? 'h-[64%] w-[64%]' : 'h-[44%] w-[44%]'}
      />
      {!compact && name && (
        <span className="line-clamp-2 max-w-[86%] break-words rounded-lg border-2 border-fokak-purple bg-fokak-cream px-2 py-0.5 text-center font-display text-xs font-extrabold leading-tight text-fokak-purple shadow-[3px_3px_0_#241F3A] sm:px-2.5 sm:py-1 sm:text-base">
          {name}
        </span>
      )}
    </div>
  );
}

/** A deterministic background-position from a string: the same product always shows the same fragment. */
function cropFor(key: string): string {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  const x = (hash >>> 0) % 101;
  const y = (hash >>> 8) % 101;
  return `${x}% ${y}%`;
}
