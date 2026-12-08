import type { Config } from 'tailwindcss';
import plugin from 'tailwindcss/plugin';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Brand palette — the project's design notes §1. Every brand-colored class in the
        // app goes through `fokak-*`, never a raw hex value.
        fokak: {
          yellow: '#FFD400',
          purple: '#471E87',
          // Derived shades, not palette colours — purple x0.85 / x0.74 (Button hover /
          // active) and yellow x0.92 (the scoreboard stripe). Tokens rather than
          // literals so they can't drift when the palette moves again.
          'purple-hover': '#3C1A73',
          'purple-active': '#351664',
          'yellow-deep': '#EBC300',
          // Every value in this palette is a fill in the original vector of the
          // pattern artwork (public/patterns/fokak-pattern.svg) — see docs/brand.md.
          // Teal, coral and orange are ink-text backgrounds: ink on them is
          // 4.6 / 4.9 / 7.1:1, while white on them is only 3.4 / 3.3 / 2.2:1
          // (large text at best), so they are never white-text buttons.
          teal: '#009D92',
          // CORAL IS GONE (Helmy, 2026-11-30): the hero's second half went teal, every other use orange. No coral token,
          // so nothing can paint it again. (Coral survives only in artwork: the pattern file and the product photos.)
          // "Warm Cream" — updated from #FFF5E6 to #FDEBDB to match the
          // expanded 7-colour palette record. A ~2-unit RGB shift; every
          // contrast ratio already computed against cream in the Phase 8
          // audit (the project's design notes §8) keeps comfortable margin above its
          // threshold at this new value, not recomputed line-by-line.
          cream: '#FDEBDB',
          // NAVY (2026-11-30): the palette's dark colour (the pattern sheet's 1E1E2F, shifted toward violet).
          navy: '#241F3A',
          // ORANGE #FF851A (2026-11-30; was #EF893F, too muddy): never with cream text (2.10).
          orange: '#FF851A',
        },
      },
      // NO BLACK ANYWHERE (owner, 2026-11-30, round 8): Tailwind's built-in shadows are black at low opacity; the same
      // shadows here are NAVY #241F3A (rgb 36 31 58) at the same opacities.
      boxShadow: {
        sm: '0 1px 2px 0 rgb(36 31 58 / 0.05)',
        DEFAULT: '0 1px 3px 0 rgb(36 31 58 / 0.1), 0 1px 2px -1px rgb(36 31 58 / 0.1)',
        md: '0 4px 6px -1px rgb(36 31 58 / 0.1), 0 2px 4px -2px rgb(36 31 58 / 0.1)',
        lg: '0 10px 15px -3px rgb(36 31 58 / 0.1), 0 4px 6px -4px rgb(36 31 58 / 0.1)',
        xl: '0 20px 25px -5px rgb(36 31 58 / 0.1), 0 8px 10px -6px rgb(36 31 58 / 0.1)',
        '2xl': '0 25px 50px -12px rgb(36 31 58 / 0.25)',
        inner: 'inset 0 2px 4px 0 rgb(36 31 58 / 0.05)',
      },
      dropShadow: {
        sm: '0 1px 1px rgb(36 31 58 / 0.05)',
        DEFAULT: ['0 1px 2px rgb(36 31 58 / 0.1)', '0 1px 1px rgb(36 31 58 / 0.06)'],
        md: ['0 4px 3px rgb(36 31 58 / 0.07)', '0 2px 2px rgb(36 31 58 / 0.06)'],
        lg: ['0 10px 8px rgb(36 31 58 / 0.04)', '0 4px 3px rgb(36 31 58 / 0.1)'],
        xl: ['0 20px 13px rgb(36 31 58 / 0.03)', '0 8px 5px rgb(36 31 58 / 0.08)'],
        '2xl': '0 25px 25px rgb(36 31 58 / 0.15)',
      },
      fontFamily: {
        // Swapped via the --font-sans variable on <html> based on active
        // language (Montserrat/en, Cairo/ar) — see the project's design notes §1. Never
        // per-component font classes.
        sans: ['var(--font-sans)', 'sans-serif'],
        // Bold rounded display stand-in (Baloo 2 / Baloo Bhaijaan 2),
        // swapped the same way — see styles/index.css for the one-line
        // swap point once the real "FOKAK Bold" file is supplied.
        display: ['var(--font-display)', 'sans-serif'],
        // THE BRAND MOMENT (2026-11-29): Baloo 2 in English for the hero headline and page H1s ONLY — `display` is the
        // body face in English now. Arabic: both are Baloo Bhaijaan 2, unchanged.
        brand: ['var(--font-brand)', 'sans-serif'],
      },
    },
  },
  plugins: [
    // `latin:` — applies only while the page is in English (html[lang="en"]), i.e. while the body face is MONTSERRAT.
    // The 2026-11-26 typography pass retuned body-face weights and spacing for Montserrat; Arabic is set in Cairo and
    // must render exactly as before, so every one of those changes is written `latin:…` beside the original class.
    plugin(({ addVariant }) => {
      addVariant('latin', 'html[lang="en"] &');
    }),
  ],
} satisfies Config;
