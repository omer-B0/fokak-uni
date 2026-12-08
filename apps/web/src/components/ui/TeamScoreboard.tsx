import { useEffect, useState } from 'react';
import type { TeamScoreResponse } from '@fokak/shared';
import TeamMascot from '../mascots/TeamMascot';
import { useLanguage } from '../../i18n/provider';
import { apiGet } from '../../lib/apiClient';
import { useTeam } from '../../stores/team';

// Team Cookie vs Team Brownie, demoted from the catalog page's primary
// structure to a secondary widget (the project's design notes §1's structural-redesign
// follow-up), but rebuilt as a real comparison bar — a character at each
// end, a track that fills toward whichever side is actually winning —
// instead of the original version's small floated card whose "bar" was
// just a line of text reading the two scores side by side. It has no
// section chrome of its own: it renders inside the mascot buddy's menu (MascotBuddy), which
// supplies the surface (a popover on desktop, a half-height bottom sheet
// on a phone — never a band on the catalog page).
//
// Combines the pick (still purely cosmetic — no accounts, no points,
// the project's design notes §1) with the real, live, honest score in one place. The score
// is fetched fresh every mount, same as TeamScorePanel on the
// order-status pages — never cached, never estimated.
export default function TeamScoreboard({
  // Smaller type and characters, for the popover/bottom sheet this renders
  // inside now (the mascot buddy's menu (MascotBuddy)). The full size is what the page-width
  // panel on a personal-score surface wants (the phone-number page that used it is gone, 2026-10-25).
  compact = false,
  // A score already fetched by the caller. the mascot buddy's menu (MascotBuddy) shows the live
  // numbers on its own trigger, so it has the response in hand before the
  // panel ever opens — passing it down means one request, not two, for the
  // same numbers on the same screen. Left out entirely (NOT passed as
  // null), the scoreboard fetches for itself exactly as it always did.
  score: providedScore,
}: {
  compact?: boolean;
  score?: TeamScoreResponse | null;
} = {}) {
  const { t } = useLanguage();
  const { team, setTeam } = useTeam();
  const controlled = providedScore !== undefined;
  const [fetchedScore, setFetchedScore] = useState<TeamScoreResponse | null>(null);
  const score = controlled ? (providedScore ?? null) : fetchedScore;

  useEffect(() => {
    if (controlled) return;
    let cancelled = false;
    apiGet<TeamScoreResponse>('/orders/team-score')
      .then((data) => {
        if (!cancelled) setFetchedScore(data);
      })
      .catch(() => {
        // Supplementary — a failed fetch just means the bar stays at its
        // neutral 50/50 resting position, never worth an ErrorState here.
      });
    return () => {
      cancelled = true;
    };
  }, [controlled]);

  const total = score ? score.cookieUnits + score.brownieUnits : 0;
  // A real ratio once there's at least one real sale to show; otherwise a
  // neutral, uncoloured half-and-half bar — "nothing shown is fabricated"
  // (the project's design notes §1) applies to a comparison bar exactly like it applies to a
  // number: no real sales yet means no real ratio to draw.
  const hasRealBar = total > 0;
  const cookiePercent = hasRealBar ? (score!.cookieUnits / total) * 100 : 50;

  return (
    // No section chrome any more (it used to carry `border-y`, a cream
    // background and a page-section's worth of padding). It renders inside
    // the mascot buddy's menu (MascotBuddy), which supplies its own surface.
    <div className={compact ? 'px-4 py-4' : 'px-4 py-6'}>
      <div className="mx-auto max-w-2xl">
        {/* The score as two big numbers first, bar second. The previous
            version led with a thin track and put the counts underneath in
            11px grey, which buried the only genuinely interesting thing on
            the panel. A scoreboard should read as a scoreboard. */}
        <div className="flex items-end justify-between gap-2">
          {/* The score sits OUTSIDE the pick button, not inside it.
              Nesting it made the button's accessible name "Team Cookie 5" —
              a control announced as a team plus a bare number, which says
              neither what the number is nor what pressing it does. Split
              apart, the button is named for the team it picks and the score
              is read as its own text. */}
          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={() => setTeam('cookie')}
              aria-pressed={team === 'cookie'}
              className={`rounded-2xl px-2 py-1 transition-transform motion-reduce:transition-none ${
                team === 'cookie' ? 'ring-4 ring-fokak-yellow ring-offset-2 ring-offset-fokak-cream' : ''
              }`}
            >
              {/* The leading side is drawn bigger. It's the one piece of
                  score-dependent staging here — the poses themselves stay
                  fixed, because this widget reports who's ahead, not who
                  won. */}
              <TeamMascot
                team="cookie"
                title={t('team.cookie')}
                className={
                  hasRealBar && score!.leadingTeam === 'cookie'
                    ? (compact ? 'h-16 w-16' : 'h-24 w-24')
                    : (compact ? 'h-14 w-14' : 'h-20 w-20')
                }
              />
            </button>
            <span className={`font-display font-extrabold leading-none text-fokak-purple ${compact ? 'text-base' : 'text-xl'}`}>
              {score ? t('orderStatus.teamScore.units').replace('{count}', String(score.cookieUnits)) : '—'}
            </span>
          </div>

          <span className={`font-display font-extrabold text-fokak-purple/30 ${compact ? 'mb-8 text-base' : 'mb-10 text-xl'}`}>VS</span>

          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={() => setTeam('brownie')}
              aria-pressed={team === 'brownie'}
              className={`rounded-2xl px-2 py-1 transition-transform motion-reduce:transition-none ${
                team === 'brownie' ? 'ring-4 ring-fokak-purple ring-offset-2 ring-offset-fokak-cream' : ''
              }`}
            >
              <TeamMascot
                team="brownie"
                title={t('team.brownie')}
                className={
                  hasRealBar && score!.leadingTeam === 'brownie'
                    ? (compact ? 'h-16 w-16' : 'h-24 w-24')
                    : (compact ? 'h-14 w-14' : 'h-20 w-20')
                }
              />
            </button>
            <span className={`font-display font-extrabold leading-none text-fokak-purple ${compact ? 'text-base' : 'text-xl'}`}>
              {score ? t('orderStatus.teamScore.units').replace('{count}', String(score.brownieUnits)) : '—'}
            </span>
          </div>
        </div>

        {/* The bar: thick, with the brand's own heavy ink outline, and
            crawling stripes over the fill so it reads as a live contest
            rather than a progress indicator that stalled. */}
        <div
          className={`mt-4 overflow-hidden rounded-full border-[3px] border-fokak-purple bg-fokak-purple ${compact ? 'h-5' : 'h-7'}`}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={hasRealBar ? Math.round(cookiePercent) : undefined}
          aria-valuetext={
            hasRealBar
              ? `${t('team.cookie')} ${Math.round(cookiePercent)}% · ${t('team.brownie')} ${Math.round(100 - cookiePercent)}%`
              : t('orderStatus.teamScore.notEnoughData')
          }
        >
          <div
            className={`h-full transition-[width] duration-700 ease-out motion-reduce:transition-none ${
              hasRealBar
                ? 'animate-fokak-score-stripes motion-reduce:animate-none'
                : 'bg-fokak-purple/15'
            }`}
            style={
              hasRealBar
                ? {
                    width: `${cookiePercent}%`,
                    // The stripes are part of the fill, so they stop
                    // exactly where the score does — no separate overlay to
                    // keep in sync with the width.
                    backgroundImage:
                      'repeating-linear-gradient(115deg, var(--color-fokak-yellow) 0 14px, var(--color-fokak-yellow-deep) 14px 28px)',
                    backgroundSize: '28px 100%',
                  }
                : { width: '50%' }
            }
          />
        </div>

        {score && (
          <p className={`mt-4 text-center font-display font-extrabold text-fokak-purple ${compact ? 'text-base' : 'text-lg'}`}>
            {score.hasEnoughData
              ? score.leadingTeam
                ? t('orderStatus.teamScore.leading').replace('{team}', t(`team.${score.leadingTeam}`))
                : t('orderStatus.teamScore.tied')
              : t('orderStatus.teamScore.notEnoughData')}
          </p>
        )}

        {/* (The "My Cookie vs Brownie Score" link went with that page, 2026-10-25: it told anyone a stranger's purchase
            history from their phone number. The personal tally returns behind sign-in when accounts launch.) */}
      </div>
    </div>
  );
}
