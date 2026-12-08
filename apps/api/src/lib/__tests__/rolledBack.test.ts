import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { classifyBusy, wasRolledBack, wrapTransaction } from '../dbErrors.js';

// Review #5 (2026-10-07): "nothing was saved" must only be claimed when it is CERTAIN. A connection lost around
// COMMIT — the commit may have gone through — is not certain. A fake transaction plays each case exactly.
type Tx = { name: string };
const fakeTransaction =
  (atCommit?: unknown) =>
  async (callback: (tx: Tx) => Promise<unknown>) => {
    const result = await callback({ name: 'tx' }); // BEGIN; the work
    if (atCommit) throw atCommit; // COMMIT failed
    return result;
  };
const caught = async (promise: Promise<unknown>) => promise.then(() => null, (error: unknown) => error);

describe('when an error out of a transaction means nothing was saved', () => {
  it('the work itself failed: COMMIT was never sent — certain', async () => {
    const run = wrapTransaction(fakeTransaction());
    const error = await caught(run(async () => {
      throw new Error('failed inside');
    }));
    expect(wasRolledBack(error)).toBe(true);
  });

  it('Postgres ANSWERED the COMMIT with an error (a SQLSTATE) — certain', async () => {
    const refused = Object.assign(new Error('could not serialize access'), { code: '40001' });
    const error = await caught(wrapTransaction(fakeTransaction(refused))(async () => 'done'));
    expect(wasRolledBack(error)).toBe(true);
  });

  it('the connection dropped at COMMIT, no answer — NOT claimed (it may have committed)', async () => {
    const dropped = Object.assign(new Error('write CONNECTION_CLOSED api:5432'), { code: 'CONNECTION_CLOSED' });
    const error = await caught(wrapTransaction(fakeTransaction(dropped))(async () => 'done'));
    expect(wasRolledBack(error)).toBe(false);
    // And a deadlock-shaped failure with no certain rollback gets "check first", never "nothing was saved".
    const deadlockAtCommit = Object.assign(new Error('lost'), { cause: { code: 'ECONNRESET' } });
    expect(wasRolledBack(await caught(wrapTransaction(fakeTransaction(deadlockAtCommit))(async () => 'done')))).toBe(false);
  });

  it('a busy error inside the work is "nothing saved"; the same outside a certain rollback is "check first"', () => {
    const inside = Object.assign(new Error('lock'), { code: '55P03' });
    return caught(wrapTransaction(fakeTransaction())(async () => {
      throw inside;
    })).then((error) => {
      expect(classifyBusy(error)?.code).toBe('BUSY_NOTHING_SAVED');
      expect(classifyBusy(Object.assign(new Error('lock'), { code: '55P03' }))?.code).toBe('BUSY_CHECK_FIRST');
    });
  });

  it('the real database client wraps every transaction with this rule', () => {
    const client = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../db/client.ts'), 'utf-8');
    expect(client).toMatch(/db\.transaction = wrapTransaction\(db\.transaction\.bind\(db\)\)/);
    expect(client).not.toMatch(/markRolledBack/);
  });
});
