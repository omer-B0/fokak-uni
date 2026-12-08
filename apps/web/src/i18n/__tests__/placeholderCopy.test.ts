import { describe, expect, it } from 'vitest';
import ar from '../ar.json';
import en from '../en.json';
import { PLACEHOLDER_COPY_KEYS } from '../placeholderCopy';

// The account pages ship with stand-in wording until the owner supplies the real strings
// (docs/accounts-foundation-plan.md §6). These tests keep that honest in both directions: the list
// cannot drift from the files, and a new account string cannot be added without being declared.
describe('placeholder copy is declared, present, and bilingual', () => {
  const english = en as Record<string, string>;
  const arabic = ar as Record<string, string>;

  it('every declared key exists in BOTH languages and is non-empty', () => {
    for (const key of PLACEHOLDER_COPY_KEYS) {
      expect(english[key], `en is missing ${key}`).toBeTruthy();
      expect(arabic[key], `ar is missing ${key}`).toBeTruthy();
    }
  });

  it('the Arabic is not a copy of the English — a stand-in is still translated', () => {
    for (const key of PLACEHOLDER_COPY_KEYS) {
      expect(arabic[key], `${key} was left in English`).not.toBe(english[key]);
    }
  });

  // The direction that actually catches drift: somebody adds account.something to the pages and
  // forgets the list, and the placeholder quietly becomes the copy.
  it('every account.* string in the app is declared as a placeholder', () => {
    const declared = new Set<string>(PLACEHOLDER_COPY_KEYS);
    const undeclared = Object.keys(english).filter((key) => key.startsWith('account.') && !declared.has(key));
    expect(undeclared, 'add these to PLACEHOLDER_COPY_KEYS, or give them real approved copy').toEqual([]);
  });

});
