import { isPlaceholderSetting, whatsappLink } from '@fokak/shared';
import { useFooterSeam } from '../../components/layout/footerSeam';
import PatternCoin from '../../components/ui/PatternCoin';
import { useLanguage } from '../../i18n/provider';
import { PATTERN_SRC } from '../../lib/pattern';
import { GutterMarks, LinkButton, type LinkItem, type Placed } from './linkParts';

// /links — THE PAGE BEHIND THE QR CODE PRINTED ON THE BOXES (owner, 2026-10-19). The code encodes
// https://fokak.net/links, so this route is permanent: never rename it, never remove it.
//
// Every visitor arrives by pointing a phone at a box, so the page is built for one thumb: one column of
// full-width buttons, at least 64px tall, large type, and nothing that only works on hover.

// ══════════════════════════════════════════════════════════════════════════════════════════════
// THE LINKS — edit them here, and only here. Nothing below this block needs to change.
//
//   · To HIDE a button, set its value to '' (an empty string). A slot that is empty, or still says
//     ..._HERE, renders nothing at all — never a broken button — and the rest close up.
//   · Buttons appear in the order the slots are written below.
//   · `whatsapp` is the raw number, typed once; the wa.me link is built from it (whatsappLink, @fokak/shared).
//   · `extra` is a free-form button: its own address and its label in both languages.
// ══════════════════════════════════════════════════════════════════════════════════════════════
export const LINKS = {
  menu: true, // The storefront's menu, landing on the products (an internal link to "/#menu"). false hides it.
  instagram: 'https://instagram.com/eatfokak',
  tiktok: 'https://tiktok.com/@eatfokak',
  whatsapp: '+201011010197',
  facebook: 'https://facebook.com/eatfokak',
  threads: 'https://threads.net/@eatfokak',
  x: 'https://x.com/eatfokak',
  youtube: 'https://youtube.com/@eatfokak',
  extra: { url: 'EXTRA_URL_HERE', labelEn: 'EXTRA_LABEL_EN_HERE', labelAr: 'EXTRA_LABEL_AR_HERE' },
};

export type LinksConfig = typeof LINKS;

type Platform = 'instagram' | 'tiktok' | 'whatsapp' | 'facebook' | 'threads' | 'x' | 'youtube';

// The platforms' own names, which are the same in both languages.
const PLATFORM_NAME: Record<Platform, string> = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  whatsapp: 'WhatsApp',
  facebook: 'Facebook',
  threads: 'Threads',
  x: 'X',
  youtube: 'YouTube',
};

/** Unset: empty, an obvious ..._HERE stand-in, or the site's own placeholder markers. */
function isUnset(value: string): boolean {
  return value.trim() === '' || /_HERE\b/.test(value) || isPlaceholderSetting(value);
}

/** An external address is used only when it is a real https:// URL. */
function externalUrl(value: string): string | null {
  if (isUnset(value)) return null;
  return /^https:\/\/\S+$/.test(value.trim()) ? value.trim() : null;
}

export type ExternalButton = { id: string; label: string; href: string; icon: Platform | 'link' };

/** The external buttons to draw, in config order; every unusable slot is simply left out. */
export function externalButtons(config: LinksConfig, language: 'en' | 'ar'): ExternalButton[] {
  const buttons: ExternalButton[] = [];
  for (const key of Object.keys(config) as Array<keyof LinksConfig>) {
    if (key === 'menu') continue;
    if (key === 'extra') {
      const { url, labelEn, labelAr } = config.extra;
      const href = externalUrl(url);
      const label = language === 'ar' ? labelAr : labelEn;
      if (href && !isUnset(label)) buttons.push({ id: 'extra', label: label.trim(), href, icon: 'link' });
      continue;
    }
    if (key === 'whatsapp') {
      const number = config.whatsapp;
      if (!isUnset(number) && /\d{8,}/.test(number.replace(/\D/g, ''))) {
        buttons.push({ id: key, label: PLATFORM_NAME.whatsapp, href: whatsappLink(number), icon: 'whatsapp' });
      }
      continue;
    }
    const href = externalUrl(config[key]);
    if (href) buttons.push({ id: key, label: PLATFORM_NAME[key], href, icon: key });
  }
  return buttons;
}

// ── THE PAGE (owner's pick, 2026-10-19: option C, "the pattern frame") ─────────────────────────────────────────
// One object on a yellow page: a cream ticket inside a thick frame of the brand pattern, like a sticker on the box
// the visitor is holding. The pattern FRAMES the buttons and never runs behind them, so every word sits on cream
// (linksContrast.test.ts measures each surface against the artwork's own fills). The patterned coin heads the
// ticket; the links are straight ticket-stub buttons (linkParts.tsx). No mascot on this page (owner).
//
// THE FRAME IS THINNER ON A PHONE (owner: the buttons are what the page is for). Below `sm` the page gutter is 8px,
// the pattern 6px, and the card's padding moves onto its title block, so a 390px phone gets 338px buttons (was 290);
// from `sm` the desktop frame is unchanged. The yellow gutters carry the approved sticker words (YALLA! / MMM! /
// FOKAK!, lib/stickerCopy.ts) and doodles, desktop only — windows are ruled out on yellow
// (docs/storefront-rules.md), so the pattern shows only in the frame.
const MARKS: Placed[] = [
  { kind: 'burst', word: 'yalla', fill: 'orange', side: 'start', inset: 7, top: 9, size: 'h-32 w-32', rotate: -10 },
  { kind: 'sparkle', color: 'text-fokak-purple', side: 'end', inset: 14, top: 7, size: 'h-12 w-12', rotate: 12 },
  { kind: 'burst', word: 'mmm', fill: 'teal', side: 'end', inset: 6, top: 30, size: 'h-28 w-28', rotate: 8 },
  { kind: 'squiggle', color: 'text-fokak-orange', side: 'start', inset: 12, top: 44, size: 'w-28 h-4', rotate: 10 },
  { kind: 'dots', color: 'text-fokak-teal', side: 'end', inset: 16, top: 56, size: 'h-12 w-12' },
  { kind: 'smiley', face: '#471E87', features: '#FFD400', side: 'start', inset: 15, top: 62, size: 'h-14 w-14', rotate: -8 },
  { kind: 'burst', word: 'fokak', fill: 'cream', side: 'end', inset: 7, top: 74, size: 'h-32 w-32', rotate: -6 },
  { kind: 'cross', color: 'text-fokak-purple', side: 'start', inset: 8, top: 84, size: 'h-10 w-10', rotate: 14 },
];

export default function LinksPage({ config = LINKS }: { config?: LinksConfig }) {
  const { t, language } = useLanguage();
  // The page ends on its yellow, so the footer drips in yellow (no cream strip between).
  useFooterSeam('yellow');
  const title = language === 'ar' ? 'فكَّك' : 'FOKAK';
  const items: LinkItem[] = [
    ...(config.menu ? [{ id: 'menu', label: t('catalog.hero.cta'), href: '/#menu', icon: 'menu' as const, external: false }] : []),
    ...externalButtons(config, language).map((b) => ({ ...b, external: true })),
  ];
  return (
    <section data-links-page className="relative overflow-hidden bg-fokak-yellow">
      <GutterMarks marks={MARKS} />
      <div className="relative mx-auto max-w-md px-2 pb-16 pt-6 sm:px-4 sm:pb-24 sm:pt-12">
        <div
          data-links-frame
          className="rounded-[1.6rem] border-[3px] border-fokak-purple bg-cover p-1.5 shadow-[5px_5px_0_#241F3A] sm:rounded-[2rem] sm:p-5 sm:shadow-[8px_8px_0_#241F3A]"
          style={{ backgroundImage: `url("${PATTERN_SRC}")`, backgroundPosition: '60% 30%' }}
        >
          <div className="rounded-[1.25rem] border-[3px] border-fokak-purple bg-fokak-cream pb-5 pt-5 sm:rounded-[1.4rem] sm:px-6 sm:pb-6">
            <div className="px-3.5 sm:px-0">
              <div className="flex items-center gap-4">
                <PatternCoin language={language} label={title} className="w-20 shrink-0 sm:w-24" />
                <h1 className="font-brand text-5xl font-extrabold leading-none text-fokak-purple">{title}</h1>
              </div>
              <p className="mt-4 text-lg font-semibold latin:font-medium leading-snug text-fokak-purple/80">{t('links.intro')}</p>
            </div>
            <ul className="mt-6 space-y-4 px-1.5 sm:px-0" data-links>
              {items.map((item, i) => (
                <li key={item.id}>
                  <LinkButton item={item} index={i} primary={item.id === 'menu'} tab={item.id !== 'menu'} />
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
