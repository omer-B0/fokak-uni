// Where the PRODUCT sits in each of our product photographs, so a square card frame can crop to it.
//
// The photographs are not square: the bites and fries shots are 16:9, the cookie and brownie shots
// 1:1. They used to be drawn `object-contain` with padding, which left a 16:9 photo as a small
// letterboxed rectangle floating on cream with its own coloured backdrop around it — the "wider than
// the frame, fighting the card" the owner reported. They now FILL the frame (`object-cover`), backdrop
// and all (the owner: "keep the photo backgrounds — those work"), and this says where to aim the crop.
//
// Presentation, not business data: it is a property of an image file, not of a product, so it is keyed
// on the file's path, and a photo not listed here is cropped around its centre. Values are CSS
// `object-position`, read off the files themselves (2026-09-27).
const FOCUS: Record<string, string> = {
  '/products/cookie_bites.webp': '37% 60%', // the pile sits left of centre
  '/products/brownie_bites.webp': '58% 60%', // the stack sits right of centre
  '/products/fries.webp': '52% 55%', // the box, centred (never mirrored: it carries FOKAK branding)
  '/products/cookie.webp': '58% 60%',
  '/products/brownies.webp': '62% 58%',
};

export const DEFAULT_FOCUS = '50% 55%';

export function photoFocus(url: string | null | undefined): string {
  if (!url) return DEFAULT_FOCUS;
  // Match on the path so an absolute URL to the same file (https://fokak.net/products/…) still hits.
  const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]!;
  return FOCUS[path] ?? DEFAULT_FOCUS;
}
