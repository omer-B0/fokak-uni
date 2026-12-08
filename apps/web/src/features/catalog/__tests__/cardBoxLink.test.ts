import { describe, expect, it } from 'vitest';
import { PILL_ACTION_CLASS, SECOND_ACTION_CLASS } from '../ProductCard';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// THE CARD'S ACTIONS ARE STICKERS (owner, 2026-11-29: soft pills "read as weak"): `.sticker` — a black outline and a hard
// offset shadow, squarer and heavier — the Build a Box rows' own treatment. Add to cart is primary (purple, coral on
// hover); Build your box is secondary (cream, yellow on hover), always visible; each carries its icon.
const card = readFileSync(resolve(process.cwd(), 'src/features/catalog/CatalogCard.tsx'), 'utf8');
const css = readFileSync(resolve(process.cwd(), 'src/styles/index.css'), 'utf8');

describe('the card actions', () => {
  it('both are stickers: outline, hard shadow, squarer corners, a lift on hover and a press', () => {
    expect(PILL_ACTION_CLASS.split(' ')).toContain('sticker');
    expect(SECOND_ACTION_CLASS.split(' ')).toContain('sticker');
    // Ink is out (2026-11-30): the sticker's outline and hard shadow are purple. Its hover lift is the shared one.
    expect(css).toMatch(/\.sticker \{\s*border: 2\.5px solid #471e87;\s*border-radius: 10px;\s*box-shadow: 3px 3px 0 #241F3A;/);
    expect(css).toMatch(/\.sticker:not\(:disabled\):hover \{\s*translate: -2px -2px;\s*box-shadow: 5px 5px 0 #241F3A;/);
    expect(css).toMatch(/\.sticker:not\(:disabled\):active \{\s*translate: 2px 2px;/);
  });

  it('Add to cart is primary, Build your box secondary — each with a real hover colour', () => {
    // Their colours per state come from the card (lib/cardTone.ts CART_BUTTON / BOX_BUTTON, tested there).
    expect(PILL_ACTION_CLASS.split(' ')).toContain('cta-cart');
    expect(SECOND_ACTION_CLASS.split(' ')).toContain('cta-box');
  });

  it('are full 44px tap targets, never hidden behind a hover, with no underline', () => {
    for (const cls of [PILL_ACTION_CLASS, SECOND_ACTION_CLASS]) {
      expect(cls).toMatch(/min-h-\[2\.75rem\]/);
      expect(cls).not.toMatch(/opacity-0|invisible|group-hover|underline/);
    }
  });

  it('carry their icons in the text’s weight', () => {
    expect(card).toMatch(/<IconCart className="h-4 w-4 shrink-0" strokeWidth=\{2\.5\} \/>/);
    expect(card).toMatch(/data-card-box className=\{SECOND_ACTION_CLASS\}>\s*<IconBox className="h-4 w-4 shrink-0" strokeWidth=\{2\.5\} \/>/);
  });

  it('use no 600 on the body face', () => {
    for (const cls of [PILL_ACTION_CLASS, SECOND_ACTION_CLASS]) expect(cls).not.toMatch(/font-semibold/);
  });
});
