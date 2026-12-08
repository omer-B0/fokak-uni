import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import * as logoArt from '../../../lib/logoArt';
import BrandCoin from '../BrandCoin';
import BrandSmiley from '../BrandSmiley';

// THE HEADER COIN (owner, 2026-11-28): the designer's badge in both languages, inverted with the bar, never Latin on
// the Arabic site. Drawn as inline SVG from traced path data — never a raster image, never a hex literal.
const faces = (container: HTMLElement) => [...container.querySelectorAll('[data-coin-face]')].map((f) => f.getAttribute('data-coin-face'));
const paths = (container: HTMLElement) => [...container.querySelectorAll('path')].map((p) => p.getAttribute('d'));

describe('BrandCoin', () => {
  it('English: flips between the Latin and Arabic badges, resting on Latin', () => {
    const { container } = render(<BrandCoin language="en" tone="yellow" />);
    expect(faces(container)).toEqual(['latin', 'arabic']);
    expect(paths(container)).toEqual([logoArt.BADGE_LATIN.d, logoArt.BADGE_ARABIC.d]);
    expect(container.querySelector('.animate-fokak-coin-flip')).not.toBeNull();
  });

  it('Arabic: the Arabic badge ONLY — no Latin lettering anywhere in it, and no flip to reveal one', () => {
    const { container } = render(<BrandCoin language="ar" tone="yellow" />);
    expect(faces(container)).toEqual(['arabic']);
    expect(paths(container)).not.toContain(logoArt.BADGE_LATIN.d);
    expect(container.querySelector('.animate-fokak-coin-flip')).toBeNull();
  });

  it('inverts with the bar: a purple coin with yellow lettering on yellow, a yellow coin with purple lettering on purple', () => {
    for (const language of ['en', 'ar'] as const) {
      const onYellow = render(<BrandCoin language={language} tone="yellow" />).container;
      expect(onYellow.querySelector('circle')!.getAttribute('class')).toContain('fill-fokak-purple');
      expect(onYellow.querySelector('path')!.getAttribute('class')).toContain('fill-fokak-yellow');
      const onPurple = render(<BrandCoin language={language} tone="purple" />).container;
      expect(onPurple.querySelector('circle')!.getAttribute('class')).toContain('fill-fokak-yellow');
      expect(onPurple.querySelector('path')!.getAttribute('class')).toContain('fill-fokak-purple');
    }
  });

  it('is decorative inline SVG painted with tokens: no <img>, no hex fill', () => {
    const { container } = render(<BrandCoin language="en" tone="purple" />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.innerHTML).not.toMatch(/fill="#/);
    expect(container.firstElementChild!.getAttribute('aria-hidden')).toBe('true');
  });

  // PROVISIONAL (owner, 2026-11-28): the Arabic badge spells فُكَك (the brand book and the designer's art) while the
  // site's text spells فكَّك, pending Helmy and the designer (docs/brand.md). Both badges are traced on the same disc.
  it('has the Arabic badge, on the same disc as the Latin one', () => {
    expect(Object.keys(logoArt).filter((name) => /^BADGE_/.test(name)).sort()).toEqual(['BADGE_ARABIC', 'BADGE_LATIN']);
    expect(logoArt.BADGE_ARABIC.disc).toEqual(logoArt.BADGE_LATIN.disc);
    expect(logoArt.BADGE_ARABIC.d).not.toBe(logoArt.BADGE_LATIN.d);
  });
});

describe('BrandSmiley', () => {
  it('is THE ONE SMILEY (round 7): the traced smile, oval eyes, an orange face — inline SVG, decorative', () => {
    const svg = render(<BrandSmiley />).container.querySelector('svg')!;
    expect(svg.hasAttribute('data-smiley')).toBe(true);
    expect(svg.querySelector('path')?.getAttribute('d')).toBe(logoArt.SMILEY_PARTS.smile);
    expect(svg.querySelectorAll('ellipse')).toHaveLength(2);
    expect(svg.querySelector('circle')?.getAttribute('fill')).toBe('#FF851A');
    expect(svg.getAttribute('aria-hidden')).toBe('true');
  });
});
