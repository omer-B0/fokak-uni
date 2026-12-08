import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { LanguageProvider } from '../../../i18n/provider';
import BoxEntryBand from '../BoxEntryBand';

function renderBand(sizes: number[]) {
  return render(
    <MemoryRouter>
      <LanguageProvider>
        <BoxEntryBand sizes={sizes} band={{ tone: 'ink', next: 'orange' }} />
      </LanguageProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => window.localStorage.clear());

describe('BoxEntryBand', () => {
  it('says what a box is, in the approved English copy, with sizes from data', () => {
    renderBand([4, 8, 12]);
    expect(screen.getByRole('heading', { name: 'Your box. Your rules.' })).toBeTruthy();
    expect(screen.getByText('Pick 4, 8 or 12 pieces from the cookies and brownies. Mix any flavours, one box.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Build your box' }).getAttribute('href')).toBe('/build-a-box');
  });

  it('follows the real sizes, not fixed copy', () => {
    renderBand([6, 10]);
    expect(screen.getByText(/Pick 6 or 10 pieces/)).toBeTruthy();
  });

  it('says it in the approved Arabic copy with Arabic-Indic digits and حتة', () => {
    window.localStorage.setItem('fokak.language', 'ar');
    renderBand([4, 8, 12]);
    expect(screen.getByRole('heading', { name: 'علبتك... على مزاجك.' })).toBeTruthy();
    expect(screen.getByText('اختار ٤ أو ٨ أو ١٢ حتة من الكوكيز والبراوني، وامزج أي نكهات — في علبة واحدة.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'كوّن علبتك' })).toBeTruthy();
  });

  it('keeps the size chips out of the accessibility tree (the sentence already states them)', () => {
    const { container } = renderBand([4, 8, 12]);
    const chips = container.querySelector('ul[aria-hidden="true"]');
    expect(chips?.children.length).toBe(3);
  });
});
