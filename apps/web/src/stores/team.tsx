import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

export type Team = 'cookie' | 'brownie';

const STORAGE_KEY = 'fokak.team';

type TeamContextValue = {
  team: Team | null;
  setTeam: (team: Team) => void;
  clearTeam: () => void;
};

const TeamContext = createContext<TeamContextValue | null>(null);

function readStoredTeam(): Team | null {
  if (typeof window === 'undefined') return null;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === 'cookie' || stored === 'brownie' ? stored : null;
  } catch {
    return null;
  }
}

// "Team Cookie or Team Brownie" — a light, playful, purely cosmetic pick.
// No account, no server call, no points/loyalty mechanism: this is
// nothing more than a localStorage flag that a few customer-facing UI
// spots (TeamPicker, Mascot) read to show the matching mascot/accent
// colour. Mounted at the app root (App.tsx) alongside LanguageProvider so
// it's always available, but only ever consumed by customer-facing
// components — admin and POS never call useTeam().
export function TeamProvider({ children }: { children: ReactNode }) {
  const [team, setTeamState] = useState<Team | null>(readStoredTeam);

  useEffect(() => {
    try {
      if (team) window.localStorage.setItem(STORAGE_KEY, team);
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Non-fatal — the pick just won't survive a reload.
    }
  }, [team]);

  const setTeam = useCallback((next: Team) => setTeamState(next), []);
  const clearTeam = useCallback(() => setTeamState(null), []);

  return <TeamContext.Provider value={{ team, setTeam, clearTeam }}>{children}</TeamContext.Provider>;
}

export function useTeam(): TeamContextValue {
  const context = useContext(TeamContext);
  if (!context) {
    throw new Error('useTeam must be used within a TeamProvider');
  }
  return context;
}

// Yellow for Cookie, purple for Brownie — the two colours this pick is
// allowed to touch (a small, contained accent, not a site-wide re-theme).
export const TEAM_ACCENT: Record<Team, { bg: string; text: string; ring: string }> = {
  cookie: { bg: 'bg-fokak-yellow', text: 'text-fokak-purple', ring: 'ring-fokak-yellow' },
  brownie: { bg: 'bg-fokak-purple', text: 'text-fokak-cream', ring: 'ring-fokak-purple' },
};
