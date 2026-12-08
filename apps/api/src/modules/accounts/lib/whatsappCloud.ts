import type { FastifyBaseLogger } from 'fastify';
import type { OtpDeliveryAdapter } from './delivery.js';

// Sends the one-time code as a WhatsApp AUTHENTICATION template through Meta's WhatsApp Cloud API,
// directly: plain REST, no BSP, no SDK (owner, 2026-10-05).
//
// The request (Meta, "Copy code authentication templates" → Sending):
//   POST https://graph.facebook.com/<version>/<phone-number-id>/messages
//   Authorization: Bearer <access token>
// with the code TWICE — the body's {{1}} parameter and the copy-code button's parameter
// (`sub_type: "url"`, `index: "0"`); Meta requires both for an authentication template.
//
// WHAT A SUCCESS MEANS, AND WHAT IT DOES NOT: a 200 carrying `messages[0].id` is Meta ACCEPTING the
// message. Whether it reached the phone (or failed later — e.g. the number has no WhatsApp) arrives
// afterwards on a webhook, which this system does not have. So this adapter can surface every
// failure Meta reports at send time; a later delivery failure is invisible here (docs/open-items.md).
//
// The credential and the phone-number id come from the environment only (config/env.ts). Neither,
// nor the code, is ever put in an error message or a log line.
export type WhatsAppCloudConfig = {
  accessToken: string;
  phoneNumberId: string;
  /** The approved authentication template, per language: its name and its language code at Meta (exactly as
   *  approved, e.g. `en` / `en_US`, `ar`). The two may share a name — that is how WhatsApp stores a translation. */
  templates: Record<'en' | 'ar', { name: string; language: string }>;
};

// THE GRAPH API VERSION, PINNED IN CODE (owner, 2026-10-05) — not an environment variable, so a change is a reviewed
// commit, never a Railway setting. v26.0: released 29 July 2026, the newest; Meta has not announced its retirement
// date yet (each version is retired about two years after its successor ships — v25.0 retires 29 July 2028). The
// version this first defaulted to, v23.0, retires 8 October 2027. Moving to a newer version: re-check the send
// payload and the error codes (classifyMetaFailure) against that version's changelog. docs/open-items.md has
// the dates.
export const GRAPH_API_VERSION = 'v26.0';

/** The canonical local form stored here is `01012345678`; Meta wants E.164 digits without the `+`. */
function toWhatsAppNumber(phone: string): string {
  return `20${phone.replace(/^0/, '')}`;
}

// WHY IT FAILED decides what the customer is told (owner, 2026-10-05: "never tell someone to check their
// connection when Meta refused"). From Meta's documented Cloud API error codes:
//  - MISCONFIGURED — our side: the token, a permission, the template, the sender number. The customer can do
//    nothing about it.
//  - REFUSED — Meta would not send THIS message: undeliverable to the number, or a rate limit.
//  - UNREACHABLE — Meta did not answer usefully: a network failure, a timeout, a 5xx, Meta's own "try later".
export type SendFailureKind = 'MISCONFIGURED' | 'REFUSED' | 'UNREACHABLE';

export class WhatsAppSendError extends Error {
  readonly kind: SendFailureKind;

  constructor(kind: SendFailureKind, message: string) {
    super(message);
    this.name = 'WhatsAppSendError';
    this.kind = kind;
  }
}

const MISCONFIGURED_CODES = new Set([
  0, 3, 10, 100, 190, 368, // auth, capability, permission, invalid parameter (e.g. phone-number id), token, policy block
  131030, // recipient not in the allowed list — the app is still in development mode
  // Our REQUEST was wrong, not the customer's number (review #8, 2026-10-07): a parameter missing (131008) or invalid
  // (131009) — typically after a template edit — or a message type the account cannot send (131051). Phone numbers
  // are validated before sending, so a bad parameter is always our formatting.
  131008, 131009, 131051,
  131031, 131042, 131037, // account locked, payment problem, display name not approved
  132000, 132001, 132005, 132007, 132012, 132015, 132016, // template: params, missing, too long, policy, format, paused, disabled
  133010, // sender number not registered
]);
const UNREACHABLE_CODES = new Set([1, 2, 131000, 131016]); // unknown, service, "something went wrong", unavailable

export function classifyMetaFailure(status: number, metaCode: number | null): SendFailureKind {
  if (status >= 500) return 'UNREACHABLE';
  if (metaCode !== null && UNREACHABLE_CODES.has(metaCode)) return 'UNREACHABLE';
  if (status === 401 || status === 403) return 'MISCONFIGURED';
  if (metaCode !== null && (MISCONFIGURED_CODES.has(metaCode) || (metaCode >= 200 && metaCode <= 299))) return 'MISCONFIGURED';
  return 'REFUSED';
}

export function createWhatsAppCloudAdapter(
  config: WhatsAppCloudConfig,
  fetchImpl: typeof fetch = fetch,
): OtpDeliveryAdapter {
  const url = `https://graph.facebook.com/${GRAPH_API_VERSION}/${encodeURIComponent(config.phoneNumberId)}/messages`;

  return {
    channel: 'WHATSAPP',
    async send({ phone, code, locale, logger }: { phone: string; code: string; locale: 'en' | 'ar'; logger: FastifyBaseLogger }) {
      const template = config.templates[locale];
      const body = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: toWhatsAppNumber(phone),
        type: 'template',
        template: {
          name: template.name,
          language: { code: template.language },
          components: [
            { type: 'body', parameters: [{ type: 'text', text: code }] },
            { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] },
          ],
        },
      };

      // A hung request must not hold a customer's sign-in open.
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        let response: Response;
        let text: string;
        try {
          response = await fetchImpl(url, {
            method: 'POST',
            headers: { Authorization: `Bearer ${config.accessToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: controller.signal,
          });
          text = await response.text();
        } catch (cause) {
          // No answer at all: DNS, a dropped connection, the 8 s timeout.
          throw new WhatsAppSendError('UNREACHABLE', `WhatsApp Cloud API unreachable: ${cause instanceof Error ? cause.message : String(cause)}`);
        }
        // fetch RESOLVES on a 4xx/5xx. Checked explicitly: a revoked token, an unapproved template or a
        // wrong phone-number id all come back as a resolved 400/401, never as a rejected promise.
        if (!response.ok) {
          throw new WhatsAppSendError(
            classifyMetaFailure(response.status, metaErrorCode(text)),
            `WhatsApp Cloud API returned ${response.status}: ${describeMetaError(text)}`,
          );
        }
        // A 200 without a message id is not an accepted message.
        let messageId: unknown;
        try {
          messageId = (JSON.parse(text) as { messages?: Array<{ id?: unknown }> }).messages?.[0]?.id;
        } catch {
          messageId = undefined;
        }
        if (typeof messageId !== 'string' || messageId.length === 0) {
          throw new WhatsAppSendError('UNREACHABLE', `WhatsApp Cloud API answered ${response.status} without a message id: ${text.slice(0, 200)}`);
        }
        logger.info({ phone, messageId, language: template.language }, 'OTP accepted by WhatsApp Cloud API');
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}

// Meta's error envelope is {"error":{"message","type","code","error_subcode","fbtrace_id"}}. Only those
// fields are kept — the response never echoes the access token, and the request (which holds the code)
// is never included.
function metaErrorCode(text: string): number | null {
  try {
    const code = (JSON.parse(text) as { error?: { code?: unknown } }).error?.code;
    return typeof code === 'number' ? code : null;
  } catch {
    return null;
  }
}

function describeMetaError(text: string): string {
  try {
    const error = (JSON.parse(text) as { error?: Record<string, unknown> }).error;
    if (error) {
      const parts = [error.message, error.code !== undefined ? `code ${String(error.code)}` : null];
      if (error.error_subcode !== undefined) parts.push(`subcode ${String(error.error_subcode)}`);
      if (error.fbtrace_id !== undefined) parts.push(`fbtrace ${String(error.fbtrace_id)}`);
      return parts.filter(Boolean).join(', ');
    }
  } catch {
    // not JSON — fall through
  }
  return text.slice(0, 200);
}
