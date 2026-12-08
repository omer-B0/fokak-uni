import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ButtonLink } from '../../components/ui/Button';
import Sparkle from '../../components/ui/Sparkle';
import TeamMascot from '../../components/mascots/TeamMascot';
import { useLanguage } from '../../i18n/provider';
import { buddyCast, type Cast } from '../../lib/mascotCast';
import { useCustomerAuth } from '../../stores/customerAuth';
import { useAccountsAvailable } from '../../lib/useAccountsAvailable';

// THE GREETING: the corner buddy comes to life for a first-time visitor (owner, 2026-09-27: "a
// character greeting a first-time visitor, with personality and a small interaction, inviting them to
// sign in without blocking anything").
//
// The character that lives in the bottom-left corner (MascotBuddy) springs up out of the bottom edge,
// bigger and waving, with a speech bubble: the greeting, the one line about accounts, "Make an
// account" and "Maybe later". THE INTERACTION: poke the character and it hops and swaps to the OTHER
// team's mascot, with a burst of sparkles — so a first visit meets both characters. Dismissed, it
// shrinks back into its corner and is the buddy again. While it is up the buddy steps aside
// (the `fokak-greeting` event), so there are never two of it on screen.
//
// THE RULES THIS HAS TO OBEY, because they are the whole reason it is allowed to exist:
//   · NEVER A WALL. It does not block the page, dim it, trap focus, or stop a scroll or click behind
//     it — the wrapper is pointer-events-none; only the character and the bubble take clicks. Decision
//     #7 (revised): an account is never required and never the faster path.
//   · ONCE PER VISITOR. One localStorage key, written the moment it is SHOWN.
//   · NOT FOR SOMEONE ALREADY SIGNED IN.
//   · SKIPPABLE: a close button, "Maybe later", and Escape.
//   · REDUCED MOTION: it appears and disappears without moving; the poke still swaps the character,
//     instantly, because the swap is the interaction, not the animation.
//   · ITS WORDS ARE PLACEHOLDERS (i18n/placeholderCopy.ts) until the owner replaces them.
const SEEN_KEY = 'fokak.welcomed';
export const GREETING_EVENT = 'fokak-greeting';

function alreadyWelcomed(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    // Private mode, blocked site data. Treat it as already welcomed: a greeting that cannot
    // remember being dismissed would reappear on every page, which is worse than never appearing.
    return true;
  }
}

function markWelcomed(): void {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    /* nothing to do — see above */
  }
}

function announce(active: boolean) {
  window.dispatchEvent(new CustomEvent(GREETING_EVENT, { detail: active }));
}

export default function WelcomeMascot() {
  const { t } = useLanguage();
  const { pathname } = useLocation();
  const { state } = useCustomerAuth();
  // THE GREETING EXISTS TO OFFER AN ACCOUNT — its one action is "sign in". While the API has no way
  // to deliver a one-time code, that offer is a dead end, so the greeting does not come up at all
  // (lib/useAccountsAvailable.ts). Checked BEFORE the timer below, because showing it is what marks
  // this visitor as welcomed: a greeting spent on an offer that cannot be taken is spent for good.
  const accountsAvailable = useAccountsAvailable();
  // 'hidden' → 'in' (up and greeting) → 'out' (shrinking back into the corner) → gone.
  const [phase, setPhase] = useState<'hidden' | 'in' | 'out'>('hidden');
  const [team, setTeam] = useState<Cast>(() => buddyCast(pathname));
  const [pokes, setPokes] = useState(0);

  useEffect(() => {
    // Wait for the session answer before deciding.
    if (state.status !== 'signed-out') return undefined;
    if (accountsAvailable !== 'available') return undefined;
    if (alreadyWelcomed()) return undefined;
    const timer = window.setTimeout(() => {
      setTeam(buddyCast(window.location.pathname));
      setPhase('in');
      markWelcomed();
      announce(true);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [state.status, accountsAvailable]);

  function dismiss() {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (reduced) {
      setPhase('hidden');
      announce(false);
      return;
    }
    setPhase('out');
    window.setTimeout(() => {
      setPhase('hidden');
      announce(false);
    }, 380);
  }

  useEffect(() => {
    if (phase !== 'in') return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase]);

  // If it unmounts mid-greeting (a navigation to /checkout, say), hand the corner back to the buddy.
  useEffect(() => () => announce(false), []);

  if (phase === 'hidden') return null;

  const other: Cast = team === 'cookie' ? 'brownie' : 'cookie';

  return (
    // Fixed to the bottom-LEFT, where the buddy lives, in both languages. NOT a dialog: no role, no
    // backdrop, no focus trap, and pointer-events-none on the wrapper.
    <div
      data-welcome
      className={`pointer-events-none fixed bottom-0 left-0 z-40 flex max-w-full items-end gap-1 ps-2 ${
        phase === 'out' ? 'animate-fokak-greet-out' : ''
      }`}
      style={{ transformOrigin: '12% 100%' }}
    >
      {/* THE CHARACTER: springs up from the bottom edge, waving. Poke it and it swaps teams. */}
      <button
        type="button"
        onClick={() => {
          setTeam(other);
          setPokes((n) => n + 1);
        }}
        aria-label={t(`team.${other}`)}
        className="hover-grow pointer-events-auto relative shrink-0 rounded-full focus-visible:outline focus-visible:outline-4 focus-visible:outline-fokak-yellow motion-safe:animate-fokak-greet-in"
      >
        <span key={pokes} className={`block ${pokes > 0 ? 'motion-safe:animate-fokak-hop' : ''}`}>
          <TeamMascot team={team} title="" className="h-20 w-20 sm:h-24 sm:w-24" />
        </span>
        {pokes > 0 && (
          // The poke's burst: three sparkles thrown out and faded (styles/index.css). Keyed on the
          // poke count, so every poke gets a fresh burst.
          <span key={`burst-${pokes}`} aria-hidden="true" className="pointer-events-none absolute inset-0">
            <Sparkle className="greet-spark absolute -top-2 left-1/2 h-6 w-6 text-fokak-yellow" style={{ ['--sx' as string]: '-26px', ['--sy' as string]: '-22px' }} />
            <Sparkle className="greet-spark absolute top-2 left-1/2 h-5 w-5 text-fokak-orange" style={{ ['--sx' as string]: '30px', ['--sy' as string]: '-26px' }} />
            <Sparkle className="greet-spark absolute top-6 left-1/2 h-4 w-4 text-fokak-teal" style={{ ['--sx' as string]: '4px', ['--sy' as string]: '-40px' }} />
          </span>
        )}
      </button>

      {/* THE SPEECH BUBBLE — `role="status"` so a screen reader hears it once, politely. */}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-auto relative mb-16 w-[min(20rem,calc(100vw-8.5rem))] rounded-2xl border-[3px] border-fokak-purple bg-fokak-cream p-3.5 pe-9 shadow-[5px_5px_0_#241F3A] motion-safe:animate-fokak-welcome sm:mb-20"
      >
        {/* The tail points back at the character. */}
        <span aria-hidden="true" className="absolute -left-[11px] bottom-5 h-5 w-5 rotate-45 border-b-[3px] border-l-[3px] border-fokak-purple bg-fokak-cream" />
        <button
          type="button"
          onClick={dismiss}
          aria-label={t('common.close')}
          className="absolute end-1.5 top-1.5 rounded-full p-1.5 text-fokak-purple/80 hover:bg-fokak-purple/10 hover:text-fokak-purple"
        >
          <svg viewBox="0 0 20 20" className="h-4 w-4" aria-hidden="true">
            <path d="M5 5 L15 15 M15 5 L5 15" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" fill="none" />
          </svg>
        </button>
        <p className="font-display text-lg font-extrabold leading-tight text-fokak-purple">{t('onboarding.greeting')}</p>
        <p className="mt-1 text-sm font-semibold latin:font-medium text-fokak-purple/80">{t('onboarding.body')}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <ButtonLink to="/account/sign-in" size="sm" sharp onClick={dismiss}>
            {t('onboarding.cta')}
          </ButtonLink>
          <button
            type="button"
            onClick={dismiss}
            className="link-pop rounded-md px-2 py-1 text-sm font-bold text-fokak-purple/80 underline [--link-hover:#471E87]"
          >
            {t('onboarding.dismiss')}
          </button>
        </div>
      </div>
    </div>
  );
}
