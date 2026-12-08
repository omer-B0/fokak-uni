import { useEffect, useState } from 'react';

// CartPage's shipping-estimate select and CheckoutPage's governorate field
// ask the exact same question ("where are we shipping to?") — persisting
// the value here means picking it once in the cart carries forward to
// checkout instead of asking twice. Backed by localStorage (not React
// Router navigation state) so it also survives a direct visit to
// /checkout, a page reload, or the customer going back and forth between
// the two pages.
const STORAGE_KEY = 'fokak-shipping-governorate';

function readStored(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function writeStored(value: string) {
  try {
    if (value) {
      window.localStorage.setItem(STORAGE_KEY, value);
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Storage unavailable (private browsing, disabled) — the field simply
    // won't carry forward this time; not worth surfacing an error for.
  }
}

const norm = (value: string) => value.trim().toLowerCase();

/** The delivered governorate this value names, in the list's own spelling — or null when it names none. */
export function deliveredGovernorate(value: string, options: readonly string[]): string | null {
  if (!value.trim()) return null;
  return options.find((option) => norm(option) === norm(value)) ?? null;
}

/**
 * THE REMEMBERED VALUE MUST BE ONE WE DELIVER TO (owner, 2026-12-08). Pass the governorate list once it has loaded
 * (`null` while loading or failed). A remembered value that is not in it — a zone switched off, renamed or deleted
 * since — used to stay in the form while the <select> showed "Select your governorate": the form looked empty, passed
 * validation, and the order went to the server to be refused. Now such a value is cleared (and an exact match in another
 * case takes the list's spelling), so what the dropdown shows is always what the form holds.
 */
export function useSharedGovernorate(options: readonly string[] | null = null): [string, (value: string) => void] {
  const [value, setValue] = useState(readStored);

  function update(next: string) {
    setValue(next);
    writeStored(next);
  }

  const optionsKey = options ? options.join('\u0000') : null;
  useEffect(() => {
    if (!options || !value) return;
    const delivered = deliveredGovernorate(value, options);
    if (delivered !== value) update(delivered ?? '');
    // Keyed on the list's contents (optionsKey), not the array's identity, which is new on every render.
  }, [optionsKey, value]);

  return [value, update];
}
