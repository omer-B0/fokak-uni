import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { LanguageProvider } from '../../../i18n/provider';
import { PLACEHOLDER_COPY_KEYS } from '../../../i18n/placeholderCopy';
import LinksPage, { LINKS, externalButtons, type LinksConfig } from '../LinksPage';

// /links is the address in the QR code printed on the boxes (2026-10-19). What this pins: the route exists and the
// host serves it on a fresh load; every filled slot is a working button; an empty or placeholder slot draws nothing.
const here = dirname(fileURLToPath(import.meta.url));

function renderPage(config?: LinksConfig) {
  return render(
    <MemoryRouter>
      <LanguageProvider>
        <LinksPage config={config} />
      </LanguageProvider>
    </MemoryRouter>,
  );
}

const ONLY_INSTAGRAM_AND_TIKTOK: LinksConfig = {
  ...LINKS,
  menu: false,
  whatsapp: '',
  facebook: '',
  threads: 'THREADS_URL_HERE',
  x: '',
  youtube: '',
  extra: { url: '', labelEn: '', labelAr: '' },
};

beforeEach(() => window.localStorage.clear());

describe('/links', () => {
  it('is a route, and the Pages host serves every path the app (fresh loads, not only client navigation)', () => {
    const router = readFileSync(resolve(here, '../../../router.tsx'), 'utf-8');
    expect(router).toMatch(/path: '\/links',\s*element: \(\s*<Layout score=\{false\}>\s*<LinksPage \/>/);
    const redirects = readFileSync(resolve(here, '../../../../public/_redirects'), 'utf-8');
    expect(redirects).toMatch(/^\/\*\s+\/index\.html\s+200\s*$/m);
  });

  it('draws every filled slot, in config order, each opening in a new tab', () => {
    renderPage();
    const list = screen.getByRole('list');
    const names = within(list).getAllByRole('link').map((a) => a.textContent);
    expect(names).toEqual(['See the menu', 'Instagram', 'TikTok', 'WhatsApp', 'Facebook', 'Threads', 'X', 'YouTube']);
    for (const name of names.slice(1)) {
      const a = screen.getByRole('link', { name: name! });
      expect(a.getAttribute('target')).toBe('_blank');
      expect(a.getAttribute('rel')).toBe('noopener noreferrer');
    }
    expect(screen.getByRole('link', { name: 'Instagram' }).getAttribute('href')).toBe('https://instagram.com/eatfokak');
  });

  it('builds WhatsApp from the one raw number: no plus, no spaces', () => {
    renderPage();
    expect(screen.getByRole('link', { name: 'WhatsApp' }).getAttribute('href')).toBe('https://wa.me/201011010197');
  });

  it('sends the menu button through the router to the menu page, landing on the products, in the same tab', () => {
    renderPage();
    const menu = screen.getByRole('link', { name: 'See the menu' });
    expect(menu.getAttribute('href')).toBe('/#menu');
    expect(menu.getAttribute('target')).toBeNull();
  });

  it('draws nothing for an empty or placeholder slot, and the rest close up', () => {
    renderPage(ONLY_INSTAGRAM_AND_TIKTOK);
    const names = within(screen.getByRole('list')).getAllByRole('link').map((a) => a.textContent);
    expect(names).toEqual(['Instagram', 'TikTok']);
    expect(screen.getByRole('list').querySelectorAll('li')).toHaveLength(2);
  });

  it('never draws a broken button: a non-https address, a dummy number, or an extra with no label', () => {
    const config: LinksConfig = {
      ...LINKS,
      instagram: 'instagram.com/eatfokak',
      tiktok: 'http://tiktok.com/@eatfokak',
      whatsapp: '+201000000000',
      extra: { url: 'https://example.com', labelEn: '', labelAr: '' },
    };
    expect(externalButtons(config, 'en').map((b) => b.id)).toEqual(['facebook', 'threads', 'x', 'youtube']);
  });

  it('draws the extra slot once it has an address and a label', () => {
    const config: LinksConfig = { ...LINKS, extra: { url: 'https://example.com/x', labelEn: 'Extra', labelAr: 'زيادة' } };
    expect(externalButtons(config, 'ar').at(-1)).toEqual({ id: 'extra', label: 'زيادة', href: 'https://example.com/x', icon: 'link' });
  });

  it('speaks Arabic when the site does', () => {
    window.localStorage.setItem('fokak.language', 'ar');
    renderPage();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('فكَّك');
    expect(screen.getByRole('link', { name: 'شوف المنيو' })).toBeTruthy();
  });

  it('depends on no hover: no Tailwind hover class, and every :hover rule for its buttons sits inside @media (hover: hover)', () => {
    for (const file of ['../LinksPage.tsx', '../linkParts.tsx']) {
      // A Tailwind hover class (`hover:` straight into a class name), not the words `(hover: hover)` in a comment.
      expect(readFileSync(resolve(here, file), 'utf-8'), file).not.toMatch(/\bhover:[\w[-]/);
    }
    const css = readFileSync(resolve(here, '../../../styles/index.css'), 'utf-8');
    const block = css.slice(css.indexOf('THE /links BUTTONS'));
    const hoverRules = [...block.matchAll(/\.links-btn:hover/g)].map((m) => m.index!);
    const media = block.indexOf('@media (hover: hover) {');
    const mediaEnd = block.indexOf('\n}\n', media);
    expect(hoverRules.length).toBeGreaterThan(0);
    // Outside the hover media query, :hover may appear only in the reduced-motion reset, which removes movement.
    const reset = block.indexOf('@media (prefers-reduced-motion: reduce)');
    for (const at of hoverRules) expect(at > media && at < mediaEnd || at > reset, `.links-btn:hover at ${at}`).toBe(true);
  });

  it('has a press state of its own: pressing a button marks it, lifting the finger clears it', () => {
    renderPage();
    const button = screen.getByRole('link', { name: 'Instagram' });
    fireEvent.pointerDown(button);
    expect(button.hasAttribute('data-pressed')).toBe(true);
    fireEvent.pointerUp(button);
    expect(button.hasAttribute('data-pressed')).toBe(false);
    fireEvent.pointerDown(button);
    fireEvent.pointerCancel(button);
    expect(button.hasAttribute('data-pressed')).toBe(false);
  });

  it('shows no mascot', () => {
    const { container } = renderPage();
    expect(container.querySelector('[data-decor="mascot"]')).toBeNull();
  });

  it('says what the page is, without assuming how the visitor arrived, as placeholder copy', () => {
    renderPage();
    expect(screen.getByText('Our menu, and every place to find FOKAK — all on one page.')).toBeTruthy();
    expect(PLACEHOLDER_COPY_KEYS).toContain('links.intro');
  });

  it('is one layout: the design-options switch is gone', () => {
    const source = readFileSync(resolve(here, '../LinksPage.tsx'), 'utf-8');
    expect(source).not.toMatch(/option=|useSearchParams|options\//);
  });
});
