import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Burst from '../Burst';
import { STICKER_COPY } from '../../../lib/stickerCopy';

describe('Burst (a sticker)', () => {
  it('is decorative: hidden from assistive technology', () => {
    const { container } = render(<Burst word="YALLA!" fill="yellow" />);
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('is marked as a sticker, so the browser audit can skip its SVG-filled lettering', () => {
    const { container } = render(<Burst word="YALLA!" fill="yellow" />);
    expect(container.querySelector('[data-sticker="burst"]')).not.toBeNull();
  });

  it('keeps its Latin word left-to-right, so an RTL page cannot move the "!" to the front', () => {
    const { container } = render(<Burst word="YALLA!" fill="yellow" />);
    expect(container.querySelector('text')?.getAttribute('style')).toMatch(/direction:\s*ltr/);
  });
});

describe('sticker copy', () => {
  it('is approved, and no longer carries a placeholder marker', () => {
    expect(STICKER_COPY.approved).toBe(true);
    const { container } = render(<Burst word={STICKER_COPY.words.yalla} fill="yellow" />);
    expect(container.querySelector('[data-sticker="placeholder"]')).toBeNull();
  });
});
