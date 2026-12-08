import { describe, expect, it } from 'vitest';
import { navToneForSurface, topSurfaceColour } from '../navTone';

// THE NAV'S PER-PAGE COLOUR (owner, 2026-11-28): purple where the page opens on yellow, yellow everywhere else.
describe('the nav tone rule', () => {
  it('goes purple only on the brand yellow (and its deep shade); orange, cream, purple, teal, coral keep it yellow', () => {
    expect(navToneForSurface('rgb(255, 212, 0)')).toBe('purple'); // yellow
    expect(navToneForSurface('rgb(235, 195, 0)')).toBe('purple'); // yellow-deep
    for (const other of ['rgb(250, 149, 1)', 'rgb(253, 235, 219)', 'rgb(71, 30, 135)', 'rgb(0, 157, 146)', 'rgb(255, 95, 64)', 'rgb(8, 7, 12)']) {
      expect(navToneForSurface(other), other).toBe('yellow');
    }
  });

  it('a transparent or missing surface (the body cream shows through) keeps the yellow nav', () => {
    expect(navToneForSurface(null)).toBe('yellow');
    expect(navToneForSurface('rgba(0, 0, 0, 0)')).toBe('yellow');
    expect(navToneForSurface('rgba(255, 212, 0, 0.2)')).toBe('yellow');
  });

  it('reads the first full-width painted element at the top of main — skipping unpainted wrappers', () => {
    const main = document.createElement('main');
    main.innerHTML = '<div><section style="background-color: rgb(255, 212, 0)">x</section></div>';
    document.body.appendChild(main);
    // jsdom has no layout: give every element the same full-width box at the top.
    const box = { top: 0, left: 0, width: 1000, height: 100, right: 1000, bottom: 100, x: 0, y: 0, toJSON() {} };
    for (const el of [main, ...main.querySelectorAll('*')]) el.getBoundingClientRect = () => box as DOMRect;
    expect(navToneForSurface(topSurfaceColour(main))).toBe('purple');
    main.remove();
  });
});
