import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The focus ring is deliberately TWO-TONE. It used to be a single purple outline, which was
// invisible on the purple sticky header — a pre-existing accessibility defect, found while
// planning colour bands, not a side effect of the palette change. A single colour cannot
// contrast with both a cream page and a purple/ink/teal band, so this test fails if someone
// "simplifies" it back. See docs/brand.md ("Focus ring").
// WRITING A FOCUS TEST? Read this first.
//
// This file only reads the stylesheet, so it can prove the RULE says the right thing but not that the
// ring actually shows on a page. To test that in a browser, focus with REAL key events (press Tab).
// A scripted `element.focus()` does NOT match `:focus-visible`, so the element falls back to the
// browser's own default ring and a test written that way PASSES AGAINST A BROKEN RING — it once
// showed a perfectly fine ring on the very header link whose custom ring was invisible. Also assert
// `element.matches(':focus-visible')` in the test itself, so a test that never reached keyboard focus
// fails instead of passing vacuously. The real-Tab check lives in scripts/browser-audit.mjs
// (`npm run audit:browser`). See TESTING.md, "Testing keyboard focus".
describe('global focus ring', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/styles/index.css'), 'utf-8');
  const rule = css.match(/\*:focus-visible\s*\{([^}]*)\}/)?.[1] ?? '';

  it('has a cream outline and a navy halo, not a single colour', () => {
    expect(rule).toMatch(/outline:\s*2px solid var\(--color-fokak-cream\)/);
    expect(rule).toMatch(/box-shadow:\s*0 0 0 4px var\(--color-fokak-navy\)/);
  });

  it('is never the brand purple (the colour of the header it must show up on)', () => {
    expect(rule).not.toMatch(/fokak-purple/);
  });
});
