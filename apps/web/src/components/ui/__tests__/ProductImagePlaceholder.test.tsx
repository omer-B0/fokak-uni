import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ProductImagePlaceholder from '../ProductImagePlaceholder';

// A product with no photo used to render a pale grey field with a faint dot cluster, which in a row of photos
// read as a broken image (2026-09-28). The stand-in is now branded, and built only from the product's data.
describe('the no-photo placeholder', () => {
  it('is the product\'s section colour, with the pattern through a coin and the name on a cream plate', () => {
    const { container } = render(<ProductImagePlaceholder name="Zay Ma Teegy" categorySlug="bites" />);
    const root = container.querySelector('[data-product-placeholder]')!;
    expect(root).toHaveClass('bg-fokak-purple'); // bites → purple (CATEGORY_TONE)
    expect(root).not.toHaveClass('bg-fokak-navy/5'); // the old grey
    expect(root.getAttribute('aria-hidden')).toBe('true');
    expect(root.querySelector('[data-decor="pattern-blob"]')).not.toBeNull();
    const plate = [...root.querySelectorAll('span')].find((s) => s.textContent === 'Zay Ma Teegy')!;
    expect(plate).toHaveClass('bg-fokak-cream');
  });

  it('follows the category, with a fallback, and picks the same pattern fragment for the same product', () => {
    const cookie = render(<ProductImagePlaceholder name="A" categorySlug="cookies" />).container;
    expect(cookie.querySelector('[data-product-placeholder]')).toHaveClass('bg-fokak-teal');
    const none = render(<ProductImagePlaceholder name="A" categorySlug={null} />).container;
    expect(none.querySelector('[data-product-placeholder]')).toHaveClass('bg-fokak-yellow');
    const crop = (c: HTMLElement) => c.querySelector('[data-decor="pattern-blob"]')!.innerHTML.replace(/pblob-[a-z0-9]+/gi, 'id');
    expect(crop(render(<ProductImagePlaceholder name="Same" categorySlug="bites" />).container)).toBe(
      crop(render(<ProductImagePlaceholder name="Same" categorySlug="bites" />).container),
    );
  });

  it('a thumbnail shows no name', () => {
    const { container } = render(<ProductImagePlaceholder name="Zay Ma Teegy" categorySlug="bites" compact />);
    expect(container.textContent).toBe('');
  });
});
