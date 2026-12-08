import { describe, expect, it } from 'vitest';
import en from '../../i18n/en.json';
import ar from '../../i18n/ar.json';
import { AdminApiError } from '../adminApiError';
import { describeAdminError } from '../adminErrors';
import { ApiError } from '../apiClient';
import { busyKeyFromCode, busyMessageKey } from '../busyError';
import { AccountApiError } from '../accountApiClient';
import { sendFailureKey } from '../../features/account/SignInPage';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Owner, 2026-10-05: "An admin who sees 'Something went wrong' after clicking Verify payment doesn't know whether
// the money was recorded, and their next move is to click it again." The busy answer says which, in both languages.
const busy = (code: string, extra: Record<string, unknown> = {}) => ({ error: { code, message: 'x', ...extra } });

describe('the storefront says whether anything was saved', () => {
  it('maps the two busy codes to their own messages, and nothing else', () => {
    expect(busyMessageKey(new ApiError(503, 'x', busy('BUSY_NOTHING_SAVED')))).toBe('errors.busyNothingSaved');
    expect(busyMessageKey(new ApiError(503, 'x', busy('BUSY_CHECK_FIRST')))).toBe('errors.busyCheckFirst');
    expect(busyMessageKey(new ApiError(500, 'x', busy('INTERNAL_ERROR')))).toBeNull();
    expect(busyMessageKey(new Error('x'))).toBeNull();
  });

  // Cloud review #4 (2026-10-09): ONE mapping from busy code to message, used by the storefront AND the sign-in page.
  it('the sign-in page uses the same mapping as the storefront — no copy of it', () => {
    for (const code of ['BUSY_NOTHING_SAVED', 'BUSY_CHECK_FIRST']) {
      expect(sendFailureKey(new AccountApiError(503, 'x', busy(code)))).toBe(busyKeyFromCode(code));
      expect(busyMessageKey(new ApiError(503, 'x', busy(code)))).toBe(busyKeyFromCode(code));
    }
    const source = readFileSync(resolve(process.cwd(), 'src/features/account/SignInPage.tsx'), 'utf8');
    expect(source).not.toMatch(/BUSY_NOTHING_SAVED|BUSY_CHECK_FIRST/);
  });

  it('has both messages in English and Arabic, and only one of them promises nothing was saved', () => {
    const e = en as Record<string, string>;
    const a = ar as Record<string, string>;
    expect(e['errors.busyNothingSaved']).toMatch(/nothing was saved/i);
    expect(e['errors.busyCheckFirst']).not.toMatch(/nothing was saved/i);
    expect(e['errors.busyCheckFirst']).toMatch(/check/i);
    expect(a['errors.busyNothingSaved']).toMatch(/مفيش أي حاجة اتحفظت/);
    expect(a['errors.busyCheckFirst']).toMatch(/اتأكد/);
  });
});

describe('the admin says whether anything was saved', () => {
  const admin = (status: number, body: unknown) => describeAdminError(new AdminApiError(status, 'x', body), 'fallback');

  it('busy, rolled back: NOTHING WAS SAVED, try again', () => {
    expect(admin(503, busy('BUSY_NOTHING_SAVED'))).toMatch(/NOTHING WAS SAVED — try again/);
  });

  it('busy, not guaranteed: check before trying again, never "nothing was saved"', () => {
    const text = admin(503, busy('BUSY_CHECK_FIRST'));
    expect(text).toMatch(/check what was saved before trying again/);
    expect(text).not.toMatch(/nothing was saved/i);
  });

  it('a plain 500 claims "nothing was saved" only when the API says so', () => {
    expect(admin(500, busy('INTERNAL_ERROR', { details: { nothingSaved: true } }))).toMatch(/Nothing was saved/);
    expect(admin(500, busy('INTERNAL_ERROR', { details: { nothingSaved: false } }))).not.toMatch(/nothing was saved/i);
    expect(admin(500, busy('INTERNAL_ERROR'))).not.toMatch(/nothing was saved/i);
  });
});
