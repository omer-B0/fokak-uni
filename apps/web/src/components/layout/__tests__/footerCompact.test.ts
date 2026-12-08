import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The compact footer (owner, 2026-09-29): 124px at 1280, 178px at 390 — measured in a real browser, not here.
// What this pins is the ROOM FOR THE MASCOT BUDDY: it is fixed bottom-LEFT at every width and does not mirror in
// Arabic, so the footer's content is padded clear of it with a PHYSICAL left padding. An inline-start padding would
// move to the right in Arabic and the score bubble would sit on the copyright line again.
const source = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../Layout.tsx'), 'utf-8');
const footer = source.slice(source.indexOf('<footer'), source.indexOf('</footer>'));

describe('the compact footer', () => {
  it('pads its content clear of the buddy on the LEFT (physical), and only while the buddy is on', () => {
    expect(footer).toMatch(/score \? 'pl-\[9rem\] pr-4 text-start sm:px-\[9rem\] sm:text-center' : 'px-4 text-center'/);
    expect(footer).not.toMatch(/\bps-\[|\bpe-\[/);
  });

  it('is one row from sm and a short stack on a phone, with no tall bottom padding', () => {
    expect(footer).toContain('sm:flex-row sm:flex-wrap sm:items-center sm:justify-center');
    expect(footer).not.toMatch(/\bpb-(24|20|16|10)\b/);
    expect(footer).toContain('bg-fokak-navy'); // the floor is NAVY (2026-11-30)
  });
});
