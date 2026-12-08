import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '../../../db/client.js';
import type { ErrorReporter } from '../../../lib/errorReporting.js';
import { countOtpChallengesOlderThan, deleteOtpChallengesOlderThan } from '../repository.js';

// HOW LONG A SIGN-IN CODE REQUEST IS KEPT (owner, 2026-10-09). Each row holds a phone number and the salted hash of the
// requesting IP. The longest window anything counts over is 24 hours (the daily caps); rows are deleted at 48.
//
// TWO MODES, because the FIRST run is a bulk delete of real production data (everything older than 48 hours, which is
// most of the table — nothing deleted these rows before):
//  - `report` (the default): count what WOULD be deleted, send that count to the error reporter, delete NOTHING;
//  - `delete`: delete, and send the first run's count to the error reporter.
// So: deploy (after a verified backup), read the count, then set OTP_RETENTION=delete. Both report the FIRST run only;
// later hourly runs just log — an hourly page would be noise. The timer never keeps the process alive.
export const OTP_RETENTION_MS = 48 * 60 * 60 * 1000;
const EVERY_MS = 60 * 60 * 1000;

export type RetentionMode = 'report' | 'delete';

export function scheduleOtpRetention(
  db: Db,
  logger: FastifyBaseLogger,
  { mode, report }: { mode: RetentionMode; report: ErrorReporter },
): { stop: () => void; firstRun: Promise<void> } {
  const cutoff = () => new Date(Date.now() - OTP_RETENTION_MS);
  const run = async (first: boolean) => {
    try {
      if (mode === 'report') {
        if (!first) return;
        const wouldDelete = await countOtpChallengesOlderThan(db, cutoff());
        const message = `OTP retention (REPORT ONLY — nothing deleted): ${wouldDelete} sign-in code request(s) are older than 48 hours and would be deleted. Set OTP_RETENTION=delete to delete them (after a verified backup).`;
        logger.warn({ wouldDelete }, message);
        report(new Error(message), { source: 'otp-retention', mode, wouldDelete });
        return;
      }
      const deleted = await deleteOtpChallengesOlderThan(db, cutoff());
      if (first) {
        const message = `OTP retention first run: deleted ${deleted} sign-in code request(s) older than 48 hours.`;
        logger.warn({ deleted }, message);
        report(new Error(message), { source: 'otp-retention', mode, deleted });
      } else if (deleted > 0) {
        logger.info({ deleted }, 'OTP retention: deleted code requests older than 48 hours');
      }
    } catch (error) {
      logger.error({ err: error }, 'OTP retention: could not process old code requests (will retry within the hour)');
    }
  };
  const firstRun = run(true);
  const timer = setInterval(() => void run(false), EVERY_MS);
  timer.unref?.();
  return { stop: () => clearInterval(timer), firstRun };
}
