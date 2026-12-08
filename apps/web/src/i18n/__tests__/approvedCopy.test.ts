import { describe, expect, it } from 'vitest';
import ar from '../ar.json';
import en from '../en.json';
import { STICKER_COPY } from '../../lib/stickerCopy';

// Verbatim, approved brand-handoff copy. Some of it is deliberately NOT
// single-script — the brand voice mixes Arabizi and Arabic — so a tidy-up that
// "fixes" the mixed script is a regression, not a cleanup. See docs/brand.md
// ("Approved copy that must not be normalised"). To change a line here, get the
// new wording approved first, then update this test in the same commit.
describe('approved brand copy is verbatim', () => {
  it('keeps the mixed Latin/Arabic script in the brownies intro', () => {
    expect((en as Record<string, string>)['catalog.intro.brownies']).toBe('Fudgy, ta2eela, w mesh محتاجة فلسفة.');
  });

  // The Build-a-Box entry ("option B"), approved with حتة and Arabic-Indic digits. `{sizes}` is
  // filled from the real box list at render time (lib/boxSizes.ts), so the numbers are not here.
  it('keeps the approved Build-a-Box copy verbatim', () => {
    const e = en as Record<string, string>;
    const a = ar as Record<string, string>;
    expect(e['catalog.boxCta.title']).toBe('Your box. Your rules.');
    expect(e['catalog.boxCta.body']).toBe('Pick {sizes} pieces from the cookies and brownies. Mix any flavours, one box.');
    expect(e['catalog.boxCta.button']).toBe('Build your box');
    expect(a['catalog.boxCta.title']).toBe('علبتك... على مزاجك.');
    expect(a['catalog.boxCta.body']).toBe('اختار {sizes} حتة من الكوكيز والبراوني، وامزج أي نكهات — في علبة واحدة.');
    expect(a['catalog.boxCta.button']).toBe('كوّن علبتك');
  });

  // The words on the catalog's sticker bursts: approved as final copy 2026-09-22, Latin in both languages.
  it('keeps the approved sticker words verbatim', () => {
    expect(STICKER_COPY.words).toEqual({ yalla: 'YALLA!', fokak: 'FOKAK!', mmm: 'MMM!' });
  });

  // The hero headline: copy option 1, chosen by the owner on 2026-09-25 from three options. The
  // supporting line is the pre-existing catalog.subtitle, deliberately unchanged.
  //
  // JUDGEMENT CALL, noted: the ENGLISH is the owner's chosen wording verbatim. The ARABIC is my
  // rendering of it, which the owner saw in the approved phone screenshots but has not separately
  // signed off as a line of copy. If they want it reworded, this test is the place it changes.
  it('keeps the approved hero headline verbatim', () => {
    const e = en as Record<string, string>;
    const a = ar as Record<string, string>;
    expect(e['catalog.hero.line1']).toBe('Big mood.');
    expect(e['catalog.hero.line2']).toBe('Small bites.');
    expect(a['catalog.hero.line1']).toBe('مزاج حلو.');
    expect(a['catalog.hero.line2']).toBe('لقمة صغيرة.');
    // Unchanged by the hero work — the supporting line was already approved.
    expect(e['catalog.subtitle']).toBe(
      'Cookies, brownies, bites and cookie fries made for cravings that do not need a long explanation.',
    );
  });

  // The product-page heading over the fuller description ("details"), approved as proposed.
  it('keeps the approved "What is it?" heading verbatim', () => {
    expect((en as Record<string, string>)['product.detailsHeading']).toBe('What is it?');
    expect((ar as Record<string, string>)['product.detailsHeading']).toBe('إيه ده؟');
  });
});

