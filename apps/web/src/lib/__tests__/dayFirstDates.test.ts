import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatDateTimeSeconds, formatMonth } from '../formatDate';

// DATES READ DAY FIRST (owner, 2026-10-27): 27/10/2026, and 27/10/2026 14:30. The admin printed every date with
// toLocale…String('en-EG'), which ICU renders in US order (10/27/2026, 2:30:00 PM). This fails if a formatter that can
// produce month-first comes back anywhere in the web app or the shared package, and if the admin formats a date any
// way but lib/formatDate.ts.

const here = dirname(fileURLToPath(import.meta.url));
const webSrc = resolve(here, '../..');
const sharedSrc = resolve(here, '../../../../../packages/shared/src');

function sources(root: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(root)) {
    const path = join(root, name);
    if (statSync(path).isDirectory()) {
      if (name !== '__tests__' && name !== 'node_modules') out.push(...sources(path));
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

// A date formatter whose locale is month-first, or missing (then the runtime picks, and en-US is the common default).
const US_ORDER = /\b(?:toLocale(?:Date|Time)?String|DateTimeFormat)\(\s*(?:\)|undefined\b|(['"`])(?:en-US|en-EG|en)\1)/;
const ANY_FORMATTER = /\b(?:toLocale(?:Date|Time)?String|DateTimeFormat)\(/;

const files = [...sources(webSrc), ...sources(sharedSrc)];

describe('dates read day first', () => {

  it('reads real files (so it cannot pass against nothing)', () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files.some((file) => file.endsWith('OrdersListPage.tsx'))).toBe(true);
  });

  it('no date formatter anywhere uses a month-first or missing locale', () => {
    const offenders = files.flatMap((file) =>
      readFileSync(file, 'utf-8')
        .split('\n')
        .map((line, i) => ({ line: line.trim(), at: `${relative(webSrc, file)}:${i + 1}` }))
        .filter(({ line }) => !line.startsWith('//') && US_ORDER.test(line))
        .map(({ at, line }) => `${at}  ${line.slice(0, 120)}`),
    );
    expect(offenders).toEqual([]);
  });

  it('the admin formats every date through lib/formatDate.ts, never a locale formatter of its own', () => {
    const admin = files.filter((file) => file.includes(`${join('features', 'admin')}`));
    expect(admin.length).toBeGreaterThan(20);
    const offenders = admin.flatMap((file) =>
      readFileSync(file, 'utf-8')
        .split('\n')
        .map((line, i) => ({ line: line.trim(), at: `${relative(webSrc, file)}:${i + 1}` }))
        .filter(({ line }) => !line.startsWith('//') && ANY_FORMATTER.test(line))
        .map(({ at, line }) => `${at}  ${line.slice(0, 120)}`),
    );
    expect(offenders).toEqual([]);
  });
});

describe('lib/formatDate — day first, on Cairo\'s clock', () => {
  // THE ZONE IS PINNED (owner, 2026-10-27): the admin shows the shop's day and hour wherever it is opened. Each case
  // runs with the process zone forced elsewhere (New York, then UTC), so a formatter reading the browser's zone fails.
  const zones = ['America/New_York', 'UTC'];
  const inZone = (zone: string, fn: () => void) => {
    const was = process.env.TZ;
    process.env.TZ = zone;
    try {
      fn();
    } finally {
      if (was === undefined) delete process.env.TZ;
      else process.env.TZ = was;
    }
  };

  it('is day first, zero-padded, four-digit year, on the Cairo date', () => {
    for (const zone of zones)
      inZone(zone, () => {
        // 22:30 UTC on the 26th is 01:30 on the 27th in Cairo (summer time, UTC+3, until the last Thursday of October).
        expect(formatDate('2026-10-26T22:30:05Z')).toBe('27/10/2026');
        expect(formatDate('2026-01-05T10:00:00Z')).toBe('05/01/2026');
      });
  });

  it('adds a 24-hour time with no seconds and no comma, in Cairo time (summer +3, winter +2)', () => {
    for (const zone of zones)
      inZone(zone, () => {
        expect(formatDateTime('2026-10-26T22:30:05Z')).toBe('27/10/2026 01:30');
        expect(formatDateTime('2026-12-31T22:30:00Z')).toBe('01/01/2027 00:30');
        expect(formatDateTime(new Date('2026-07-01T11:07:00Z'))).toBe('01/07/2026 14:07');
      });
  });

  it('shows seconds only through formatDateTimeSeconds', () => {
    for (const zone of zones) inZone(zone, () => expect(formatDateTimeSeconds('2026-10-26T22:30:05Z')).toBe('27/10/2026 01:30:05'));
  });

  it('seconds appear only where the sequence is the point: the order event timeline and reconciliation', () => {
    const users = files
      .filter((file) => !file.endsWith('formatDate.ts') && /formatDateTimeSeconds\(/.test(readFileSync(file, 'utf-8')))
      .map((file) => relative(webSrc, file))
      .sort();
    expect(users).toEqual(['features/admin/OrderDetailPage.tsx', 'features/admin/ReconciliationPage.tsx']);
    const detail = readFileSync(resolve(webSrc, 'features/admin/OrderDetailPage.tsx'), 'utf-8');
    expect(detail.match(/formatDateTimeSeconds\(/g)).toHaveLength(1);
    expect(detail).toContain('formatDateTimeSeconds(event.createdAt)');
  });

  it('shows a report month as MM/YYYY', () => {
    expect(formatMonth('2026-10')).toBe('10/2026');
    expect(formatMonth('not a month')).toBe('not a month');
  });
});
