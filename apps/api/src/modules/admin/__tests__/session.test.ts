import { describe, expect, it } from 'vitest';
import { generateSessionToken, hashSessionToken, sessionExpiryFromNow } from '../lib/session.js';

const SECRET = 'test-session-secret-value';

describe('session token helpers', () => {
  it('generates a unique token each time', () => {
    const a = generateSessionToken();
    const b = generateSessionToken();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThan(20);
  });

  it('hashes the same token to the same value deterministically', () => {
    const token = generateSessionToken();
    expect(hashSessionToken(token, SECRET)).toBe(hashSessionToken(token, SECRET));
  });

  it('hashes different tokens to different values', () => {
    const a = generateSessionToken();
    const b = generateSessionToken();
    expect(hashSessionToken(a, SECRET)).not.toBe(hashSessionToken(b, SECRET));
  });

  it('never returns the raw token as its own hash', () => {
    const token = generateSessionToken();
    expect(hashSessionToken(token, SECRET)).not.toBe(token);
  });

  it('hashes the same token to different values under different secrets', () => {
    const token = generateSessionToken();
    expect(hashSessionToken(token, SECRET)).not.toBe(hashSessionToken(token, 'a-different-secret'));
  });

  it('expires 7 days from now', () => {
    const before = Date.now();
    const expiry = sessionExpiryFromNow();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    expect(expiry.getTime()).toBeGreaterThanOrEqual(before + sevenDaysMs - 1000);
    expect(expiry.getTime()).toBeLessThanOrEqual(before + sevenDaysMs + 1000);
  });
});
