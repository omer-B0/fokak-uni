import type { FastifyBaseLogger } from 'fastify';

// How a one-time code reaches the customer.
//
// An interface with adapters, the same shape PaymentProvider and
// ShippingProvider already use (decision #10), because the delivery provider was the owner's
// choice (WhatsApp, 2026-10-05)
// (docs/accounts-foundation-plan.md §8.1). Until it is, CONSOLE is the only
// adapter and NOTHING is sent to a real phone — which is deliberate: this
// endpoint is the first one in the system that costs real money per call,
// and it is not going to start spending before someone chose the provider.
//
// A new adapter implements this and registers below. No other file changes.
// WhatsApp is the one real channel (owner, 2026-10-05). The SMS Misr adapter was deleted that day — a second,
// credential-configured way to send codes that could be switched on by accident. The database enum still has an
// 'SMS' value (removing an enum value is a migration); nothing writes it.
export type OtpChannel = 'WHATSAPP' | 'CONSOLE';

export type OtpDeliveryAdapter = {
  readonly channel: OtpChannel;
  /** `locale` picks the message's language (the customer's, from the sign-in page). */
  send(input: { phone: string; code: string; locale: 'en' | 'ar'; logger: FastifyBaseLogger }): Promise<void>;
};

// Development and test only. Logs the code so the whole sign-in flow is
// exercisable end to end without spending anything.
//
// It is the one place the code appears in the clear, and it must stay the
// one place: the code is never logged by a route, a service, or an error.
// Guarded so that turning it on in production takes a deliberate act — an
// operator who sets OTP_CHANNEL=CONSOLE on a live server would otherwise be
// printing live sign-in credentials into a log aggregator.
export const consoleOtpAdapter: OtpDeliveryAdapter = {
  channel: 'CONSOLE',
  async send({ phone, code, logger }) {
    logger.warn({ phone, code }, 'OTP (CONSOLE adapter — development only; no message was sent)');
  },
};

const adapters = new Map<OtpChannel, OtpDeliveryAdapter>([[consoleOtpAdapter.channel, consoleOtpAdapter]]);

// The extension point. A real provider ships as an adapter and
// registers here; nothing else in the system changes. Registering an
// existing channel replaces it, which is also how the test suite installs a
// recording adapter in place of CONSOLE — the only way a test can know the
// code, since it is never returned, never logged outside the adapter, and
// stored only as a keyed hash.
export function registerOtpDeliveryAdapter(adapter: OtpDeliveryAdapter): OtpDeliveryAdapter | null {
  const previous = adapters.get(adapter.channel) ?? null;
  adapters.set(adapter.channel, adapter);
  return previous;
}

export function getOtpDeliveryAdapter(channel: OtpChannel): OtpDeliveryAdapter {
  const adapter = adapters.get(channel);
  // Not an AppError: an unregistered channel is a deployment mistake, not
  // something a customer did, and the customer-facing failure is handled by
  // the caller.
  if (!adapter) throw new Error(`No OTP delivery adapter registered for channel ${channel}`);
  return adapter;
}

export function listOtpDeliveryChannels(): OtpChannel[] {
  return [...adapters.keys()];
}

// Which channel a real sign-in should use. A REAL one if one is registered, CONSOLE only as the
// last resort — and CONSOLE never sends anything, it logs.
//
// The route must not name a channel itself. It used to hardcode 'CONSOLE', which was correct while
// that was the only adapter and would have silently kept logging codes forever after a real
// provider was configured: the credentials would be set, the adapter registered, and every customer
// would still be waiting for a message nobody sent.
const PREFERENCE: OtpChannel[] = ['WHATSAPP', 'CONSOLE'];

export function activeOtpChannel(): OtpChannel {
  return PREFERENCE.find((channel) => adapters.has(channel)) ?? 'CONSOLE';
}

/** Test-only: removes an adapter so a case can restore the registry it found. */
export function unregisterOtpDeliveryAdapter(channel: OtpChannel): void {
  adapters.delete(channel);
}

/** True when codes are only being logged — the storefront says so rather than pretending. */
export function otpIsConsoleOnly(): boolean {
  return activeOtpChannel() === 'CONSOLE';
}

// WHETHER SIGN-IN CAN ACTUALLY DELIVER A CODE TO A CUSTOMER'S PHONE.
//
// This is ONE rule with two call sites — GET /settings/public (so the storefront can hide sign-in)
// and POST /account/otp/request (so a direct call cannot reach the same dead end). They must never
// be able to disagree: a storefront that offers sign-in while the API cannot send is exactly the
// failure this exists to end.
//
// CONSOLE does not send anything; it logs. In PRODUCTION that is not delivery — a customer types a
// phone number, the API answers 202, and nothing ever arrives. On a DEVELOPMENT server the log is
// the developer's own terminal, so the sign-in loop genuinely works end to end and the pages stay
// testable. Hence the `isProduction` argument rather than a bare constant.
//
// THE SWITCH (2026-10-05): OTP_SIGN_IN_ENABLED, off by default. Real adapters are registered only
// when it is on, and a server with it on and no WhatsApp configuration refuses to START
// (config/env.ts) — so "on" always means a real channel. Off: production offers no sign-in at all;
// development keeps CONSOLE (the code in the developer's own log). Guest checkout never reads any of
// this.
export function otpDeliveryWorks(isProduction: boolean, signInEnabled: boolean): boolean {
  if (signInEnabled) return !otpIsConsoleOnly();
  return !isProduction;
}

// A delivery adapter failed to hand the code over. Raised by the service so the route can report it
// to the error channel AND tell the customer, instead of either a 202 (the old silent failure) or a
// generic 500. `cause` is the adapter's own error — it never contains the code.
export class OtpSendError extends Error {
  readonly channel: OtpChannel;
  /** Why — decides what the customer is told. An adapter that does not classify its failures is UNREACHABLE. */
  readonly kind: 'MISCONFIGURED' | 'REFUSED' | 'UNREACHABLE';

  constructor(channel: OtpChannel, cause: unknown) {
    super(`One-time code could not be sent by ${channel}: ${cause instanceof Error ? cause.message : String(cause)}`, {
      cause,
    });
    this.name = 'OtpSendError';
    this.channel = channel;
    const kind = (cause as { kind?: unknown } | null)?.kind;
    this.kind = kind === 'MISCONFIGURED' || kind === 'REFUSED' || kind === 'UNREACHABLE' ? kind : 'UNREACHABLE';
  }
}
