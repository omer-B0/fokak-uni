import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The yellow header (owner, 2026-11-26). Measured in a real browser too; what this pins is the two decisions that
// would be easy to undo by accident.
const source = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../Layout.tsx'), 'utf-8');
const header = source.slice(source.indexOf('<header'), source.indexOf('</header>'));
const drawer = source.slice(source.indexOf('id="mobile-nav"'), source.indexOf('</nav>', source.indexOf('id="mobile-nav"')));

describe('the header', () => {
  // PER PAGE, YELLOW OR PURPLE (owner, 2026-11-28; was yellow on every page): the bar takes the colour that contrasts
  // with the page's top section — purple where the page opens on yellow — always with a 2px rule in the other colour.
  // Decided by ONE rule from what the page paints (lib/navTone.ts), never by naming routes and never on scroll.
  it('takes its colour from the per-page rule, with a 2px rule in the other colour', () => {
    expect(header).toMatch(/<header ref=\{headerRef\} data-nav-tone=\{navTone\} className=\{`sticky top-0 z-40 border-b-2 \$\{tone\.bar\}`\}>/);
    expect(source).toMatch(/bar: 'border-fokak-purple bg-fokak-yellow'/);
    expect(source).toMatch(/bar: 'border-fokak-yellow bg-fokak-purple'/);
    expect(source).toMatch(/useNavTone\(mainRef, location\.pathname\)/);
    expect(source).not.toMatch(/addEventListener\('scroll'/);
  });

  // THE SAME LOCKUP IN BOTH LANGUAGES (owner, 2026-11-28): one coin, nothing beside it — in the bar (inverted with the
  // bar by the per-page rule) AND in the purple phone drawer. No wordmark, no old coin, no language branch.
  it('uses one coin in both languages, in the bar and the drawer, with no wordmark beside it', () => {
    expect(header).toMatch(/<BrandCoin language=\{language\} tone=\{navTone\}/);
    expect(drawer).toMatch(/<BrandCoin language=\{language\} tone="purple"/);
    for (const block of [header, drawer]) {
      // The home link itself: exactly one coin inside it, no language branch, no wordmark.
      const home = block.slice(block.indexOf('<Link'), block.indexOf('</Link>', block.indexOf('<Link')));
      expect(home).toMatch(/<BrandCoin /);
      expect(home).not.toMatch(/CoinLogo|BrandBadge|language === 'ar'|app\.name'\)\}\s*</);
    }
    expect(source).not.toMatch(/CoinLogo|BrandBadge/);
  });
});
