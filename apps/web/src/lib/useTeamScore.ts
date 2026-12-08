import { useEffect, useState } from 'react';
import type { TeamScoreResponse } from '@fokak/shared';
import { apiGet } from './apiClient';

// ONE team-score request per page view, however many things show the score (the header chip, the
// mascot buddy, its menu). Each used to fetch its own copy; now they share one in-flight promise,
// refreshed only when it is more than a minute old.
//
// A failed fetch resolves to `null`: the score is supplementary, so callers show an em dash, never a
// guessed zero and never an error state for a piece of fun.
const FRESH_MS = 60_000;
let cached: { at: number; promise: Promise<TeamScoreResponse | null> } | null = null;

export function fetchTeamScore(): Promise<TeamScoreResponse | null> {
  if (!cached || Date.now() - cached.at > FRESH_MS) {
    cached = { at: Date.now(), promise: apiGet<TeamScoreResponse>('/orders/team-score').catch(() => null) };
  }
  return cached.promise;
}

/** For tests: forget the shared response. */
export function resetTeamScoreCache() {
  cached = null;
}

export function useTeamScore(): TeamScoreResponse | null {
  const [score, setScore] = useState<TeamScoreResponse | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetchTeamScore().then((data) => {
      if (!cancelled) setScore(data);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return score;
}
