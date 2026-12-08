import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import StorefrontBackdrop from '../StorefrontBackdrop';

// The cart's backdrop ran behind and across its small text (2026-09-28): two blobs under the governorate hint and
// the minimum-order notice, and a squiggle through the notice's words. The cart's QUIET backdrop drops both kinds,
// keeping only the small point marks.
describe('the storefront backdrop', () => {
  it('keeps its two blobs and two squiggles by default', () => {
    const { container } = render(<StorefrontBackdrop />);
    expect(container.querySelectorAll('.h-72, .h-64')).toHaveLength(2);
    expect(container.querySelectorAll('.w-16, .w-14')).toHaveLength(2);
  });

  it('quiet: no blobs, no squiggles, every small mark kept', () => {
    const full = render(<StorefrontBackdrop />).container.querySelectorAll('svg').length;
    const { container } = render(<StorefrontBackdrop quiet />);
    expect(container.querySelectorAll('.h-72, .h-64')).toHaveLength(0);
    expect(container.querySelectorAll('.w-16, .w-14')).toHaveLength(0);
    expect(container.querySelectorAll('svg').length).toBe(full - 4);
  });
});
