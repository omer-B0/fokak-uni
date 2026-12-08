import argon2 from 'argon2';

// THE ONE WAY an admin password is hashed: login verifies with argon2.verify, which reads the algorithm and its
// parameters from the stored hash, so every writer must produce exactly this. Used by the seed's first owner,
// `npm run admin:set-password` and Admin → Users (owner, 2026-11-06).
export function hashAdminPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id });
}

// The app had no password rule before Admin → Users; the owner set the minimum (2026-11-06). The maximum is the one
// the login form has always accepted, so any password this allows can be typed at login.
export const ADMIN_PASSWORD_MIN_LENGTH = 12;
export const ADMIN_PASSWORD_MAX_LENGTH = 200;
