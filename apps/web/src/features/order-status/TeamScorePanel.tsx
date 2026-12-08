import { useEffect, useState } from 'react';
import type { OrderTeam, TeamScoreResponse } from '@fokak/shared';
import Card from '../../components/ui/Card';
import Cross from '../../components/ui/Cross';
import DotCluster from '../../components/ui/DotCluster';
import Sparkle from '../../components/ui/Sparkle';
import { useLanguage } from '../../i18n/provider';
import { apiGet } from '../../lib/apiClient';

const TEAM_BACKED_ICON: Record<OrderTeam, typeof Sparkle> = {
  cookie: Sparkle,
  brownie: Cross,
  both: DotCluster,
};

// Team Cookie vs Team Brownie (the project's design notes §1) — tells the customer which
// side their own order backed, and shows the real site-wide running score
// underneath it. The score half is fetched fresh from GET
// /orders/team-score every time this mounts (order confirmation, order
// lookup) — never cached, never estimated. When the backend says there
// isn't enough real data yet, this says so in plain language instead of
// rendering a fabricated leaderboard.
export default function TeamScorePanel({ teamBacked, className = 'mt-4' }: { teamBacked: OrderTeam | null; className?: string }) {
  const { t } = useLanguage();
  const [score, setScore] = useState<TeamScoreResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiGet<TeamScoreResponse>('/orders/team-score')
      .then((data) => {
        if (!cancelled) setScore(data);
      })
      .catch(() => {
        // A failed score fetch just means the panel stays quiet — it's
        // supplementary context, never worth an ErrorState on an order
        // confirmation page.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!teamBacked && !score) return null;

  const Icon = teamBacked ? TEAM_BACKED_ICON[teamBacked] : Sparkle;

  return (
    <Card sharp tone="neutral" className={`space-y-3 ${className}`}>
      {/* Which side this order backed. "You stayed out of it" ONLY for an order that backed neither side (no
          cookie or brownie in it, or exactly as much of each) — a mixed "both" product has its own line. */}
      {(teamBacked || score) && (
        <p className="flex items-center gap-2 font-display text-base font-extrabold text-fokak-purple">
          <Icon className="h-5 w-5 text-fokak-purple" />
          {t(teamBacked ? `orderStatus.teamBacked.${teamBacked}` : 'orderStatus.teamBacked.none')}
        </p>
      )}
      {score && (
        <div>
          <p className="text-xs font-extrabold uppercase tracking-wide text-fokak-purple/50">
            {t('orderStatus.teamScore.title')}
          </p>
          {score.hasEnoughData ? (
            <>
              <div className="mt-1 flex items-center justify-between text-sm font-bold text-fokak-purple">
                <span>
                  {t('team.cookie')}: {t('orderStatus.teamScore.units').replace('{count}', String(score.cookieUnits))}
                </span>
                <span>
                  {t('team.brownie')}: {t('orderStatus.teamScore.units').replace('{count}', String(score.brownieUnits))}
                </span>
              </div>
              <p className="mt-1 text-sm font-semibold latin:font-medium text-fokak-purple/60">
                {score.leadingTeam
                  ? t('orderStatus.teamScore.leading').replace('{team}', t(`team.${score.leadingTeam}`))
                  : t('orderStatus.teamScore.tied')}
              </p>
            </>
          ) : (
            <p className="mt-1 text-sm font-semibold latin:font-medium text-fokak-purple/60">{t('orderStatus.teamScore.notEnoughData')}</p>
          )}
        </div>
      )}
    </Card>
  );
}
