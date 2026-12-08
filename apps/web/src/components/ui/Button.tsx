import { createContext, useContext, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import HoverFill, { type FillSurface } from './HoverFill';

// THE SIGNATURE HOVER ON EVERY BUTTON (owner, 2026-09-27: "extend the pattern-reveal hover to
// everything clickable"). Only on the variants whose colour is one of HoverFill's MEASURED
// surfaces — primary (purple, light label) and highlight (yellow, ink label) — because how far the
// solid may thin is a contrast measurement per surface, not a style. Secondary, ghost and danger are
// not measured surfaces and keep their ordinary hover.
//
// The booth POS turns it off (router.tsx wraps /pos in <ButtonRevealContext.Provider value={false}>):
// it is a till, used at speed, and was deliberately left looking exactly as it did.
export const ButtonRevealContext = createContext(true);
const REVEAL_SURFACE: Partial<Record<ButtonVariant, FillSurface>> = { primary: 'purple', highlight: 'yellow' };

function Revealed({ variant, sharp, children }: { variant: ButtonVariant; sharp: boolean; children: ReactNode }) {
  const enabled = useContext(ButtonRevealContext);
  const surface = REVEAL_SURFACE[variant];
  if (!enabled || !surface) return <>{children}</>;
  return (
    <>
      <HoverFill surface={surface} rounded={sharp ? 'rounded-md' : 'rounded-full'} />
      <span className="relative z-10 inline-flex items-center gap-2">{children}</span>
    </>
  );
}


export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'highlight' | 'teal';
export type ButtonSize = 'md' | 'sm';

const BASE =
  'inline-flex items-center justify-center gap-2 font-display font-bold tracking-wide transition-colors disabled:opacity-50 disabled:pointer-events-none';

const VARIANTS: Record<ButtonVariant, string> = {
  // A CONTROL'S STATES NEVER LOOK ALIKE (docs/brand.md rule 10, 2026-11-30): rest → hover → press each ΔE ≥ 20 from the
  // one before. The derived purple shades were ΔE 9 / 7 apart — a hover you could not see. Measured: purple → navy 48.5,
  // navy → teal 65.9, yellow → cream 77, teal → navy 65.9, navy → purple 48.5.
  primary: 'bg-fokak-purple text-white hover:bg-fokak-navy active:bg-fokak-teal active:text-fokak-navy',
  // Press resolves too (rule 10): cream → yellow → teal with navy words (ΔE 77 / 101; navy on teal 4.68).
  secondary: 'border-2 border-fokak-purple text-fokak-purple bg-fokak-cream hover:bg-fokak-yellow active:bg-fokak-teal active:text-fokak-navy',
  // For a navy or purple band, where the purple primary button barely separates from its
  // background (1.75:1 against navy). Ink text on yellow is 9.3:1.
  highlight: 'bg-fokak-yellow text-fokak-purple hover:bg-fokak-cream active:bg-fokak-teal active:text-fokak-navy',
  // TEAL with navy words (4.68:1; owner, 2026-11-30 — more teal, less purple).
  teal: 'bg-fokak-teal text-fokak-navy hover:bg-fokak-navy hover:text-fokak-yellow active:bg-fokak-purple active:text-fokak-cream',
  ghost: 'text-fokak-purple hover:bg-fokak-purple/5 font-sans font-medium tracking-normal',
  danger: 'text-red-700 hover:bg-red-50 font-sans font-medium tracking-normal',
};

const SIZES: Record<ButtonSize, string> = {
  md: 'px-6 py-3 text-sm',
  sm: 'px-3.5 py-1.5 text-xs',
};

// `sharp` is the opt-in "hard edge vs. soft" structural contrast from
// the project's design notes §1 — defaults to false (rounded-full, unchanged) so POS's
// existing Button usages render byte-for-byte the same as before. Only
// customer-facing pages pass sharp: true, getting rounded-md instead.
export function buttonClassName(
  variant: ButtonVariant = 'primary',
  size: ButtonSize = 'md',
  className = '',
  sharp = false,
): string {
  return [BASE, sharp ? 'rounded-md' : 'rounded-full', VARIANTS[variant], SIZES[size], className]
    .filter(Boolean)
    .join(' ');
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  sharp?: boolean;
};

export default function Button({ variant = 'primary', size = 'md', sharp = false, className = '', children, ...props }: ButtonProps) {
  const enabled = useContext(ButtonRevealContext);
  return (
    <button className={`${buttonClassName(variant, size, className, sharp)} ${revealHost(variant, enabled)}`} {...props}>
      <Revealed variant={variant} sharp={sharp}>
        {children}
      </Revealed>
    </button>
  );
}

// A host for the reveal needs `group` (the hover selector), a positioning context, and its own
// stacking context so the layer sits under the label. Harmless on the variants that do not reveal.
// Every storefront button also GROWS a little on hover (`.hover-pop`, styles/index.css) — on the element itself, never
// a :has(). Not in the booth POS (ButtonRevealContext false there: the till looks exactly as it did).
function revealHost(variant: ButtonVariant, enabled: boolean): string {
  if (!enabled) return REVEAL_SURFACE[variant] ? 'group relative isolate' : '';
  return REVEAL_SURFACE[variant] ? 'group relative isolate hover-pop' : 'hover-pop';
}

type ButtonLinkProps = LinkProps & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  sharp?: boolean;
};

export function ButtonLink({ variant = 'primary', size = 'md', sharp = false, className = '', children, ...props }: ButtonLinkProps) {
  const enabled = useContext(ButtonRevealContext);
  return (
    <Link className={`${buttonClassName(variant, size, className, sharp)} ${revealHost(variant, enabled)}`} {...props}>
      <Revealed variant={variant} sharp={sharp}>
        {children}
      </Revealed>
    </Link>
  );
}
