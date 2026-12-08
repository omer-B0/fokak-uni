import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { LanguageProvider } from '../../../i18n/provider';
import { PATTERN_SRC } from '../../../lib/pattern';
import { WINDOW_PRESETS } from '../../../lib/patternWindows';
import PatternWindows from '../PatternWindows';

function renderWindows(from?: 'md' | 'lg' | 'xl', host: 'teal' | 'purple' | 'cream' = 'teal') {
  const { container } = render(
    <MemoryRouter>
      <LanguageProvider>
        <PatternWindows windows={WINDOW_PRESETS.cut[0]!} host={host} from={from} />
      </LanguageProvider>
    </MemoryRouter>,
  );
  return container.firstElementChild as HTMLElement;
}

beforeEach(() => window.localStorage.clear());

describe('PatternWindows is decoration only', () => {
  it('is hidden from assistive technology and swallows no clicks', () => {
    const el = renderWindows();
    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(el.className).toContain('pointer-events-none');
    expect(el.tabIndex).toBe(-1);
    expect(el.querySelector('a, button, input, [tabindex]')).toBeNull();
  });

  it('takes no layout space: absolutely positioned, filling its parent', () => {
    const el = renderWindows();
    expect(el.className).toContain('absolute');
    expect(el.className).toContain('inset-0');
  });

  it('is hidden below its breakpoint by a CLASS, never inline display (which beats a class)', () => {
    expect(renderWindows('lg').className).toContain('hidden lg:block');
    expect(renderWindows('xl').className).toContain('hidden xl:block');
    for (const from of ['md', 'lg', 'xl'] as const) expect(renderWindows(from).style.display).toBe('');
  });

  it('paints one picture per window, each its own chosen crop of the pattern, inside a sticker outline', () => {
    const el = renderWindows();
    const windows = el.querySelectorAll('[data-window-shape]');
    expect(windows).toHaveLength(WINDOW_PRESETS.cut[0]!.length);
    windows.forEach((w) => {
      expect((w.querySelector('div') as HTMLElement).style.backgroundImage).toContain(PATTERN_SRC);
      expect(w.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    });
    expect(el.getAttribute('data-pattern-windows')?.split(';')).toHaveLength(WINDOW_PRESETS.cut[0]!.length);
  });

  it('draws a cream ring on purple (ink would vanish there) and an ink ring elsewhere', () => {
    expect(renderWindows('lg', 'purple').innerHTML).toContain('#FDEBDB');
    expect(renderWindows('lg', 'teal').innerHTML).toContain('#241F3A');
  });

  it('mirrors its arrangement in Arabic so windows never land behind a right-aligned heading', () => {
    const english = renderWindows().getAttribute('data-pattern-windows');
    window.localStorage.setItem('fokak.language', 'ar');
    const arabic = renderWindows().getAttribute('data-pattern-windows');
    expect(english?.split(';')[0]).toBe('coin:100:0:14');
    expect(arabic?.split(';')[0]).toBe('coin:0:0:14');
  });
});
