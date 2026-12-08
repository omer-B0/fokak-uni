import { readFileSync } from 'node:fs';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import ar from '../../../i18n/ar.json';
import en from '../../../i18n/en.json';
import { LanguageProvider } from '../../../i18n/provider';
import LandingHero from '../LandingHero';

// THE HERO BRAND LINE AND THE LANGUAGE TOGGLE, word for word (owner, 2026-11-28). A screenshot showed the brand line as
// "…BITES AND COOKIES MADE FOR CRAVINGS THAT DO NOT NEED A LONG EXPLOSION." and the toggle as "Arbia". Neither string
// exists in the code, its history or the deployed preview's bundle (checked), and the page renders correctly — so the
// copy is pinned here both as data and as what the hero actually PAINTS, in both languages, and the toggle is marked
// `translate="no"` + `lang` so a browser translating the page cannot rewrite the other language's name.
const EN_LINE = 'Cookies, brownies, bites and cookie fries made for cravings that do not need a long explanation.';
const AR_LINE = 'كوكيز، براوني، بايتس وكوكي فرايز — لأي وحشة ماتحتاجش كلام كتير.';

function hero(language: 'en' | 'ar') {
  window.localStorage.setItem('fokak.language', language);
  return render(
    <MemoryRouter>
      <LanguageProvider>
        <LandingHero />
      </LanguageProvider>
    </MemoryRouter>,
  );
}

afterEach(() => window.localStorage.clear());

describe('the hero brand line is the approved copy, in both languages', () => {
  it('holds the approved strings', () => {
    expect((en as Record<string, string>)['catalog.subtitle']).toBe(EN_LINE);
    expect((ar as Record<string, string>)['catalog.subtitle']).toBe(AR_LINE);
  });

  it('paints them, exactly, in the hero', () => {
    expect(hero('en').container.querySelector('[data-brand-line]')!.textContent).toBe(EN_LINE);
  });

  it('paints the Arabic one, exactly, on the Arabic site', () => {
    expect(hero('ar').container.querySelector('[data-brand-line]')!.textContent).toBe(AR_LINE);
  });
});

describe('the language toggle names the other language in its own script', () => {
  it('reads العربية on the English site and English on the Arabic site', () => {
    expect((en as Record<string, string>)['language.toggle']).toBe('العربية');
    expect((ar as Record<string, string>)['language.toggle']).toBe('English');
  });

  it('is marked as that language and never machine-translated, everywhere it is drawn', () => {
    for (const file of ['../../../components/layout/Layout.tsx', '../../pos/PosLayout.tsx']) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      const toggles = source.split("{t('language.toggle')}").length - 1;
      expect(toggles).toBeGreaterThan(0);
      expect(source.split('translate="no"').length - 1).toBeGreaterThanOrEqual(toggles);
      expect(source.split("lang={language === 'ar' ? 'en' : 'ar'}").length - 1).toBe(toggles);
    }
  });
});
