import { act, render } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LanguageProvider, useLanguage } from '../../i18n/provider';
import { isProductPath, langFromSearch, productHref, searchWithLang } from '../langParam';
import { useLangInProductUrl } from '../useLangInProductUrl';

// THE LANGUAGE TRAVELS WITH A PRODUCT'S ADDRESS (owner, 2026-12-06).
describe('langParam', () => {
  it('reads only exactly en or ar', () => {
    expect(langFromSearch('?lang=ar')).toBe('ar');
    expect(langFromSearch('?x=1&lang=en')).toBe('en');
    expect(langFromSearch('?lang=AR')).toBeNull();
    expect(langFromSearch('?lang=fr')).toBeNull();
    expect(langFromSearch('')).toBeNull();
  });
  it('sets lang keeping every other parameter', () => {
    expect(searchWithLang('?category=cookies', 'ar')).toBe('?category=cookies&lang=ar');
    expect(searchWithLang('?lang=en&x=1', 'ar')).toBe('?lang=ar&x=1');
    expect(productHref('7etta', 'en')).toBe('/products/7etta?lang=en');
  });
  it('a product address, never a photo under /products/', () => {
    expect(isProductPath('/products/7etta')).toBe(true);
    expect(isProductPath('/products/brownies.webp')).toBe(false);
    expect(isProductPath('/products')).toBe(false);
  });
});

let seen: { pathname: string; search: string; state: unknown; action: string } | null = null;
let switchTo: ((language: 'en' | 'ar') => void) | null = null;
let go: ((delta: number) => void) | null = null;
function Probe() {
  useLangInProductUrl();
  const location = useLocation();
  const action = useNavigationType();
  const navigate = useNavigate();
  const { setLanguage } = useLanguage();
  seen = { pathname: location.pathname, search: location.search, state: location.state, action };
  switchTo = setLanguage;
  go = (delta) => navigate(delta);
  return null;
}
const mount = (entries: Array<string | { pathname: string; search?: string; state?: unknown }>) =>
  render(
    <LanguageProvider>
      <MemoryRouter initialEntries={entries as never} initialIndex={entries.length - 1}>
        <Probe />
      </MemoryRouter>
    </LanguageProvider>,
  );

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  seen = null;
  switchTo = null;
});

describe('useLangInProductUrl', () => {
  it('adds the language on screen to a product address that has none, replacing the entry (no new history step)', () => {
    window.localStorage.setItem('fokak.language', 'ar');
    mount(['/', '/products/7etta']);
    expect(seen!.search).toBe('?lang=ar');
    expect(seen!.action).toBe('REPLACE');
    act(() => go!(-1));
    expect(seen!.pathname).toBe('/'); // back still goes where it went before
  });

  it('follows a language switch, keeping the quick view state and other parameters', () => {
    const state = { quickView: true, fromSearch: '', fromHash: '' };
    mount([{ pathname: '/products/7etta', search: '?x=1&lang=en', state }]);
    act(() => switchTo!('ar'));
    expect(seen!.search).toBe('?x=1&lang=ar');
    expect(seen!.state).toEqual(state);
  });

  it('leaves every other address alone', () => {
    mount(['/about', '/?category=cookies']);
    expect(seen!.search).toBe('?category=cookies');
  });
});

// THE TOGGLE SETS THE PREFERENCE; A LINK SETS THE VISIT (owner, 2026-12-06).
describe('the language provider', () => {
  const at = (url: string) => window.history.replaceState(null, '', url);
  afterEach(() => {
    at('/');
    window.sessionStorage.clear();
  });

  it('no saved choice: a link\'s language is saved, as if chosen', () => {
    at('/products/7etta?lang=ar');
    mount(['/products/7etta?lang=ar']);
    expect(document.documentElement.lang).toBe('ar');
    expect(window.localStorage.getItem('fokak.language')).toBe('ar');
  });

  it('a saved choice: the link\'s language holds for THIS VISIT only — the choice is untouched', () => {
    window.localStorage.setItem('fokak.language', 'en');
    at('/products/7etta?lang=ar');
    const first = mount(['/products/7etta?lang=ar']);
    expect(document.documentElement.lang).toBe('ar');
    expect(window.localStorage.getItem('fokak.language')).toBe('en');
    first.unmount();
    at('/about'); // later in the same visit, no ?lang=: still Arabic
    const later = mount(['/about']);
    expect(document.documentElement.lang).toBe('ar');
    later.unmount();
    window.sessionStorage.clear(); // a new visit: their own choice again
    mount(['/about']);
    expect(document.documentElement.lang).toBe('en');
  });

  it('the toggle saves the preference and ends the link-set visit language', () => {
    window.localStorage.setItem('fokak.language', 'ar');
    at('/products/7etta?lang=en');
    mount(['/products/7etta?lang=en']);
    expect(window.sessionStorage.getItem('fokak.languageThisVisit')).toBe('en');
    act(() => switchTo!('en'));
    expect(window.localStorage.getItem('fokak.language')).toBe('en');
    expect(window.sessionStorage.getItem('fokak.languageThisVisit')).toBeNull();
  });

  it('a first visit with no link saves nothing (the default English is not a choice)', () => {
    mount(['/']);
    expect(document.documentElement.lang).toBe('en');
    expect(window.localStorage.getItem('fokak.language')).toBeNull();
  });
});
