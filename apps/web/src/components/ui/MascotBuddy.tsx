import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import TeamMascot from '../mascots/TeamMascot';
import TeamScoreboard from './TeamScoreboard';
import Asterisk from './Asterisk';
import ProductOutline from './ProductOutline';
import Smiley from './Smiley';
import Sparkle from './Sparkle';
import { useLanguage } from '../../i18n/provider';
import { buddyCast } from '../../lib/mascotCast';
import { useAccountsAvailable } from '../../lib/useAccountsAvailable';
import { useDimWhileScrollingDown } from '../../lib/useDimWhileScrollingDown';
import { useTeamScore } from '../../lib/useTeamScore';
import { useBoxesSellable } from '../../lib/useBoxEntry';
import { useCustomerAuth } from '../../stores/customerAuth';

// THE BUDDY: a mascot who lives in the corner of every page and answers when you poke it (owner,
// 2026-09-27: "instead of a fixed score pill, put a mascot somewhere on the page that reacts when
// clicked — offering a small menu: see the score, sign in, and so on. Game-character feel").
//
// It replaces the phone's floating score pill, and keeps what that pill got right:
//   · the live score is visible WITHOUT opening anything — a small bubble beside the character;
//   · it is FIXED to the physical bottom-left, the same corner in both languages (page furniture,
//     not content), and FADES while you scroll down so it never sits at full strength over a price;
//   · it never covers the checkout (Layout does not mount it there).
//
// The game feel: it breathes at rest (its animated idle pose), hops when poked, and throws its arms
// up while its menu is open. Under reduced motion it stands still and simply opens the menu.
//
// Which character it is follows lib/mascotCast.ts: always the OTHER one from the page's own, so both
// Cookie and Brownie are on every page. The menu reuses the site's existing, translated labels — no
// new copy was written for it.
export default function MascotBuddy() {
  const { t } = useLanguage();
  const { pathname } = useLocation();
  const { state: account } = useCustomerAuth();
  const score = useTeamScore();
  const boxesSellable = useBoxesSellable();
  const dim = useDimWhileScrollingDown();
  const [open, setOpen] = useState(false);
  const [showScore, setShowScore] = useState(false);
  const [hop, setHop] = useState(0);
  // While the first-visit greeting is up, the greeting IS this character (WelcomeMascot springs it
  // up out of this corner), so the buddy steps aside rather than standing next to itself.
  const [greeting, setGreeting] = useState(false);
  useEffect(() => {
    const onGreeting = (event: Event) => setGreeting(Boolean((event as CustomEvent<boolean>).detail));
    window.addEventListener('fokak-greeting', onGreeting);
    return () => window.removeEventListener('fokak-greeting', onGreeting);
  }, []);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const team = buddyCast(pathname);

  // A new page closes the menu — it was about the page you left.
  useEffect(() => {
    setOpen(false);
    setShowScore(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus({ preventScroll: true });
      }
    }
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) setOpen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  useEffect(() => {
    if (open) menuRef.current?.querySelector<HTMLElement>('a, button')?.focus({ preventScroll: true });
  }, [open]);

  // NEVER OVER THE CATEGORY CHIPS (owner, 2026-11-30: on a phone the corner character covered the first chip). While its
  // corner overlaps the chip row, it steps aside — hidden and out of reach — and comes back once the row has scrolled on.
  const wrapper = useRef<HTMLDivElement>(null);
  const [overChips, setOverChips] = useState(false);
  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      const row = document.querySelector('[data-category-selector]');
      const me = wrapper.current;
      if (!row || !me) return setOverChips(false);
      const a = row.getBoundingClientRect();
      const b = me.getBoundingClientRect();
      setOverChips(a.height > 0 && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top);
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(check);
    };
    check();
    const late = window.setTimeout(check, 800); // the menu loads after the buddy mounts
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      window.clearTimeout(late);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [pathname]);

  const cookie = score ? String(score.cookieUnits) : '—';
  const brownie = score ? String(score.brownieUnits) : '—';
  const signedIn = account.status === 'signed-in';
  const accountsAvailable = useAccountsAvailable();
  const item =
    'flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-start font-display text-[0.95rem] font-extrabold text-fokak-purple hover:bg-fokak-yellow focus-visible:bg-fokak-yellow';
  const glyph = 'h-5 w-5 shrink-0 text-fokak-purple';
  const close = () => setOpen(false);

  return (
    <div
      className="fixed bottom-3 left-3 z-40 transition-opacity duration-200 motion-reduce:transition-none"
      ref={wrapper}
      style={greeting || (overChips && !open) ? { opacity: 0, visibility: 'hidden' } : { opacity: dim && !open ? 0.35 : 1 }}
      data-buddy={team}
      data-buddy-hidden={(overChips && !open) || undefined}
    >
      {open && (
        <div
          id={menuId}
          ref={menuRef}
          role="region"
          aria-label={t(`team.${team}`)}
          // A speech bubble: it grows out of the character, tail pointing down at it.
          className="buddy-bubble absolute bottom-full left-0 mb-3 w-[min(19rem,calc(100vw-1.5rem))] rounded-2xl border-[3px] border-fokak-purple bg-fokak-cream p-2 shadow-[5px_5px_0_#241F3A] motion-safe:animate-fokak-welcome"
        >
          <span aria-hidden="true" className="absolute -bottom-[11px] left-7 h-5 w-5 rotate-45 border-b-[3px] border-e-[3px] border-fokak-purple bg-fokak-cream" />
          <p className="px-3 pb-1 pt-1.5 font-display text-sm font-extrabold uppercase tracking-wide text-fokak-purple">
            {t(`team.${team}`)}
          </p>
          <ul className="space-y-0.5">
            <li>
              <button type="button" className={item} aria-expanded={showScore} onClick={() => setShowScore((v) => !v)}>
                <Sparkle aria-hidden="true" className={glyph} />
                {t('orderStatus.teamScore.title')}
                <span className="ms-auto text-sm latin:font-medium text-fokak-purple/80">
                  {cookie} · {brownie}
                </span>
              </button>
              {showScore && (
                <div className="mt-1 rounded-xl border-2 border-fokak-purple bg-fokak-cream shadow-[3px_3px_0_#241F3A]">
                  <TeamScoreboard compact score={score} />
                </div>
              )}
            </li>
            {/* Hidden while the API cannot deliver a one-time code — the same rule as the header
                (lib/useAccountsAvailable.ts). Someone already signed in keeps the link. */}
            {(accountsAvailable === 'available' || signedIn) && (
              <li>
                <Link to={signedIn ? '/account' : '/account/sign-in'} className={item} onClick={close}>
                  <Smiley aria-hidden="true" className={glyph} face="#471E87" features="#FDEBDB" />
                  {signedIn ? t('account.navLabel') : t('account.signIn.title')}
                </Link>
              </li>
            )}
            {boxesSellable && (
              <li>
                <Link to="/build-a-box" className={item} onClick={close}>
                  <ProductOutline name="brownie" className={glyph} />
                  {t('nav.boxBuilder')}
                </Link>
              </li>
            )}
            <li>
              <Link to="/orders/lookup" className={item} onClick={close}>
                <Asterisk aria-hidden="true" className={glyph} />
                {t('nav.orderLookup')}
              </Link>
            </li>
            <li>
              <Link to="/" className={item} onClick={close}>
                <ProductOutline name="cookie" className={glyph} />
                {t('nav.catalog')}
              </Link>
            </li>
          </ul>
        </div>
      )}

      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        // "Team Cookie — Open menu": two strings the site already has, so no new copy.
        aria-label={`${t(`team.${team}`)} — ${open ? t('nav.closeMenu') : t('nav.openMenu')}`}
        onClick={() => {
          setOpen((v) => !v);
          setHop((n) => n + 1);
        }}
        className="group flex items-end gap-1 rounded-full focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-fokak-yellow"
      >
        {/* `key` restarts the hop animation on every poke. */}
        <span key={hop} className={`block ${hop > 0 ? 'motion-safe:animate-fokak-hop' : ''}`}>
          <TeamMascot
            team={team}
            title=""
            className="h-11 w-11 transition-transform duration-200 motion-reduce:transition-none"
          />
        </span>
        {/* The score, visible without opening anything — what the old pill was for. */}
        <span className="mb-1.5 rounded-full border-2 border-fokak-purple bg-fokak-cream px-2 py-0.5 font-display text-xs font-extrabold leading-none text-fokak-purple shadow-[2px_2px_0_#241F3A]">
          {cookie} · {brownie}
        </span>
      </button>
    </div>
  );
}
