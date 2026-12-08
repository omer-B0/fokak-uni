import { describe, expect, it } from 'vitest';
import { loadEnv } from '../env.js';

// The database pool (2026-09-28): 20 by default, configurable, and bounded — see config/env.ts for the reasoning
// against Railway's (unread) max_connections.
const base = { DATABASE_URL: 'postgres://x', SESSION_SECRET: 'a-test-secret-that-is-long-enough' };

describe('DB_POOL_MAX', () => {
  it('defaults to 20 connections', () => {
    expect(loadEnv({ ...base } as NodeJS.ProcessEnv).DB_POOL_MAX).toBe(20);
  });

  it('can be set, and refuses a value that could exhaust the server or is not a pool size', () => {
    expect(loadEnv({ ...base, DB_POOL_MAX: '30' } as NodeJS.ProcessEnv).DB_POOL_MAX).toBe(30);
    expect(() => loadEnv({ ...base, DB_POOL_MAX: '500' } as NodeJS.ProcessEnv)).toThrow();
    expect(() => loadEnv({ ...base, DB_POOL_MAX: '0' } as NodeJS.ProcessEnv)).toThrow();
  });
});
