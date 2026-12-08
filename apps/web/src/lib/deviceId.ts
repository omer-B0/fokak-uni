import { randomUuid } from './randomUuid';

// An opaque, per-browser string sent with a one-time-code request.
//
// IT IS NOT AN IDENTITY AND IT AUTHORISES NOTHING. Its only job is to make abuse of the code
// endpoint more expensive: that endpoint's per-IP budget is nearly useless on Egyptian mobile,
// where a whole carrier NAT shares one address, so a per-device budget is what actually bites
// (docs/accounts-foundation-plan.md §3.3). A caller who clears it simply gets a fresh budget —
// which is why it is one limit of four, not the limit.
//
// Kept in localStorage deliberately: it is not a credential, so nothing is lost if it leaks, and it
// must survive a reload to be worth anything. No session token ever goes here.
const KEY = 'fokak.deviceId';

export function deviceId(): string | undefined {
  try {
    const existing = localStorage.getItem(KEY);
    if (existing && existing.length >= 8) return existing;
    const generated = randomUuid();
    localStorage.setItem(KEY, generated);
    return generated;
  } catch {
    // Private mode, blocked site data, or no crypto. The request simply goes without one and the
    // other three budgets still apply — never a reason to block a sign-in.
    return undefined;
  }
}
