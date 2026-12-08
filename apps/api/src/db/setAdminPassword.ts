import { and, eq, isNull } from 'drizzle-orm';
import { loadEnv } from '../config/env.js';
import { createDbClient } from './client.js';
import { adminSessions, adminUsers } from './schema/index.js';
import { hashAdminPassword } from '../modules/admin/lib/password.js';

// One-off operational script for rotating an existing admin's password
// outside of `db:seed` — which refuses to run at all once admin_users has
// any row (the project's design notes §8 Phase 4/6), so it can never be used to change a
// password after the fact. Needed the moment an admin's password is
// compromised (leaked, shoulder-surfed, etc.) and there's no in-app
// password-change flow yet (see TESTING.md's note on this).
//
// Deliberately narrow, mirroring seedOwnerAdmin's posture in db/seed.ts:
//  - ADMIN_RESET_EMAIL and ADMIN_RESET_PASSWORD must both come from the
//    environment — no interactive prompt, no default.
//  - In production, the new password may not be `.env.example`'s
//    documented `change-me` placeholder — refusing to (re-)introduce the
//    exact class of problem this script exists to fix.
//  - Only ever UPDATEs an existing admin_users row matched by email; an
//    unknown email is a hard failure, never an upsert/insert.
//  - Revokes every active session for that admin, so a leaked password
//    can't be used to keep riding an already-issued session cookie that
//    predates the change.
const PLACEHOLDER_ADMIN_PASSWORD = 'change-me'; // matches db/seed.ts's own placeholder constant

async function main() {
  const email = process.env.ADMIN_RESET_EMAIL;
  const newPassword = process.env.ADMIN_RESET_PASSWORD;

  if (!email || !newPassword) {
    throw new Error(
      'ADMIN_RESET_EMAIL and ADMIN_RESET_PASSWORD must both be set in the environment to run ' +
        'this script. Refusing to fall back to a default or prompt interactively. Example: ' +
        '`ADMIN_RESET_EMAIL=owner@fokak.com ADMIN_RESET_PASSWORD=... npm run admin:set-password`.',
    );
  }

  const env = loadEnv();

  if (env.NODE_ENV === 'production' && newPassword === PLACEHOLDER_ADMIN_PASSWORD) {
    throw new Error(
      'ADMIN_RESET_PASSWORD is still set to the .env.example placeholder value. Refusing to ' +
        'set a production admin password to a publicly-documented value. Use a real, unique ' +
        'password and re-run.',
    );
  }

  // Same normalization login() applies before looking an admin up by email
  // (modules/admin/service.ts) — so this matches regardless of the casing
  // the email is typed in here.
  const normalizedEmail = email.trim().toLowerCase();

  const { db, close } = createDbClient(env.DATABASE_URL);

  try {
    const [admin] = await db.select().from(adminUsers).where(eq(adminUsers.email, normalizedEmail)).limit(1);

    if (!admin) {
      throw new Error(
        `No admin_users row found for email "${normalizedEmail}". This script only updates an ` +
          'existing admin — it never creates one. Double-check the email, or use `npm run ' +
          'db:seed` if admin_users is genuinely empty and you need to seed the first owner instead.',
      );
    }

    // The one admin password hasher (modules/admin/lib/password.ts), shared
    // with the seed and Admin → Users, so none of them can drift apart.
    const passwordHash = await hashAdminPassword(newPassword);

    await db.update(adminUsers).set({ passwordHash, updatedAt: new Date() }).where(eq(adminUsers.id, admin.id));

    const revoked = await db
      .update(adminSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(adminSessions.adminUserId, admin.id), isNull(adminSessions.revokedAt)))
      .returning({ id: adminSessions.id });

    console.log(
      `Password updated for ${normalizedEmail} (role: ${admin.role}). ` +
        `Revoked ${revoked.length} active session(s) — they'll need to log in again.`,
    );
  } finally {
    await close();
  }
}

main().catch((error: unknown) => {
  console.error('admin:set-password failed:', error);
  process.exit(1);
});
