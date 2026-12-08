import type { ReactNode } from 'react';
import { ACCENT_CLASS, HEADING_CLASS, TONE_STYLE, type Tone } from '../../lib/bands';
import Band from './Band';
import WobblyUnderline from './WobblyUnderline';

// A page's title as a short colour band that meets the cream body through a wave. The heading
// is the only thing on the band: it is large display type, which is what a bold background
// is allowed to carry (lib/bands.ts). Everything under it stays on cream.
export default function PageTitle({
  tone,
  inner = 'max-w-2xl',
  children,
}: {
  tone: Tone;
  /** Match the page body's own column width, so the title lines up with the content below. */
  inner?: string;
  children: ReactNode;
}) {
  const style = TONE_STYLE[tone];
  return (
    <Band tone={tone} next="cream" size="title" inner={inner}>
      <h1
        className={`font-brand text-4xl font-extrabold leading-[0.95] tracking-tight sm:text-5xl ${HEADING_CLASS[style.headingOn]}`}
      >
        <WobblyUnderline color={ACCENT_CLASS[style.accent]}>{children}</WobblyUnderline>
      </h1>
    </Band>
  );
}
