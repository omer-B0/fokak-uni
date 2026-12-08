import type { FastifyInstance } from 'fastify';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { customerAccounts, customers, otpChallenges } from '../../../db/schema/index.js';
import { resetRateLimits } from '../../../lib/rateLimit.js';
import {
  activeOtpChannel,
  OtpSendError,
  registerOtpDeliveryAdapter,
  unregisterOtpDeliveryAdapter,
  type OtpDeliveryAdapter,
} from '../lib/delivery.js';
import { classifyMetaFailure, createWhatsAppCloudAdapter, GRAPH_API_VERSION } from '../lib/whatsappCloud.js';

// Sign-in by WhatsApp (owner, 2026-10-05): the adapter, the switch, and above all — A SEND FAILURE IS
// NEVER SWALLOWED. Sign-in used to fail silently: 202, the page moved to the code screen, and the code
// was only in the server log.

const PHONE = '01019990071';
const TOKEN = 'test-token-never-in-a-message';
const CODE = '481516';
const silentLogger = { info() {}, warn() {}, error() {} } as unknown as Parameters<OtpDeliveryAdapter['send']>[0]['logger'];

function fakeFetch(status: number, body: unknown) {
  return vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));
}

const config = {
  accessToken: TOKEN,
  phoneNumberId: '1234567890',
  templates: {
    en: { name: 'fokak_sign_in', language: 'en' },
    ar: { name: 'fokak_sign_in', language: 'ar' },
  },
};

describe('the WhatsApp Cloud API adapter', () => {
  it('posts an authentication template to Meta with the code in the body AND the copy-code button', async () => {
    const fetchImpl = fakeFetch(200, { messaging_product: 'whatsapp', messages: [{ id: 'wamid.X' }] });
    await createWhatsAppCloudAdapter(config, fetchImpl).send({ phone: PHONE, code: CODE, locale: 'en', logger: silentLogger });

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://graph.facebook.com/${GRAPH_API_VERSION}/1234567890/messages`);
    expect(GRAPH_API_VERSION).toBe('v26.0'); // pinned; moving it is a reviewed change (docs/open-items.md)
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({
      messaging_product: 'whatsapp',
      to: '201019990071',
      type: 'template',
      template: { name: 'fokak_sign_in', language: { code: 'en' } },
    });
    expect(body.template.components).toEqual([
      { type: 'body', parameters: [{ type: 'text', text: CODE }] },
      { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: CODE }] },
    ]);
  });

  it('sends the ARABIC template to a customer signing in in Arabic — its own name when one is configured', async () => {
    const fetchImpl = fakeFetch(200, { messaging_product: 'whatsapp', messages: [{ id: 'wamid.AR' }] });
    const separate = { ...config, templates: { en: config.templates.en, ar: { name: 'fokak_sign_in_ar', language: 'ar' } } };
    await createWhatsAppCloudAdapter(separate, fetchImpl).send({ phone: PHONE, code: CODE, locale: 'ar', logger: silentLogger });
    const body = JSON.parse(String((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.template).toMatchObject({ name: 'fokak_sign_in_ar', language: { code: 'ar' } });
  });

  // fetch RESOLVES on a 4xx. An adapter that only caught rejections would report success here.
  it('throws on a RESOLVED 400 from Meta, naming Meta’s error but never the token or the code', async () => {
    const fetchImpl = fakeFetch(400, {
      error: { message: 'Template name does not exist in the translation', code: 132001, fbtrace_id: 'AbC' },
    });
    const sending = createWhatsAppCloudAdapter(config, fetchImpl).send({ phone: PHONE, code: CODE, locale: 'en', logger: silentLogger });
    await expect(sending).rejects.toThrow(/returned 400: Template name does not exist.*code 132001/);
    const message = await sending.catch((error: Error) => error.message);
    expect(message).not.toContain(TOKEN);
    expect(message).not.toContain(CODE);
  });

  it('throws on a 200 that carries no message id — that is not an accepted message', async () => {
    const fetchImpl = fakeFetch(200, { messaging_product: 'whatsapp', messages: [] });
    await expect(
      createWhatsAppCloudAdapter(config, fetchImpl).send({ phone: PHONE, code: CODE, locale: 'en', logger: silentLogger }),
    ).rejects.toThrow(/without a message id/);
  });

  it('is preferred over CONSOLE once registered', () => {
    registerOtpDeliveryAdapter({ channel: 'WHATSAPP', async send() {} });
    try {
      expect(activeOtpChannel()).toBe('WHATSAPP');
    } finally {
      unregisterOtpDeliveryAdapter('WHATSAPP');
    }
  });

  // Owner, 2026-10-05: "a second OTP path that could be switched on by accident" — gone, code and config.
  it('has no second delivery path: no SMS adapter, no SMS configuration', () => {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
    expect(existsSync(resolve(root, 'src/modules/accounts/lib/smsMisr.ts'))).toBe(false);
    for (const file of ['src/config/env.ts', 'src/app.ts', 'src/modules/accounts/lib/delivery.ts', '../../.env.example']) {
      expect(readFileSync(resolve(root, file), 'utf-8'), file).not.toMatch(/OTP_SMS_|smsMisr|SmsMisr/);
    }
    // An old Railway variable left behind is simply ignored — it registers nothing.
    expect(Object.keys(loadEnv({ ...process.env, OTP_SMS_USERNAME: 'leftover' }))).not.toContain('OTP_SMS_USERNAME');
  });
});

// WHY IT FAILED decides what the customer is told (owner, 2026-10-05).
describe('a Meta failure is classified from its documented error code', () => {
  it('our setup: token, permission, template, sender number, development-mode allow-list', () => {
    expect(classifyMetaFailure(401, 190)).toBe('MISCONFIGURED');
    expect(classifyMetaFailure(400, 132001)).toBe('MISCONFIGURED'); // template does not exist
    expect(classifyMetaFailure(400, 100)).toBe('MISCONFIGURED'); // e.g. an unknown phone-number id
    expect(classifyMetaFailure(403, 200)).toBe('MISCONFIGURED'); // permission
    expect(classifyMetaFailure(400, 131030)).toBe('MISCONFIGURED'); // not in the test allow-list
    // Review #8: a template parameter problem is OUR fault — never "your number was refused".
    expect(classifyMetaFailure(400, 131008)).toBe('MISCONFIGURED'); // required parameter missing
    expect(classifyMetaFailure(400, 131009)).toBe('MISCONFIGURED'); // parameter value invalid
    expect(classifyMetaFailure(400, 131051)).toBe('MISCONFIGURED'); // unsupported message type
  });

  it('this message refused: undeliverable to the number, or a rate limit', () => {
    expect(classifyMetaFailure(400, 131026)).toBe('REFUSED');
    expect(classifyMetaFailure(429, 130429)).toBe('REFUSED');
    expect(classifyMetaFailure(400, 131056)).toBe('REFUSED');
  });

  it('Meta not answering usefully: 5xx, its own "try later" codes', () => {
    expect(classifyMetaFailure(503, null)).toBe('UNREACHABLE');
    expect(classifyMetaFailure(400, 131016)).toBe('UNREACHABLE');
    expect(classifyMetaFailure(500, 131000)).toBe('UNREACHABLE');
  });

  it('no answer at all (DNS, dropped connection, timeout) is UNREACHABLE', async () => {
    const dead = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    await expect(
      createWhatsAppCloudAdapter(config, dead as unknown as typeof fetch).send({ phone: PHONE, code: CODE, locale: 'en', logger: silentLogger }),
    ).rejects.toMatchObject({ kind: 'UNREACHABLE' });
  });
});

describe('a send failure is VISIBLE to the customer and REACHES the error reporter', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    // Meta refusing the message: a resolved 401, as a revoked token produces.
    registerOtpDeliveryAdapter(
      createWhatsAppCloudAdapter(config, fakeFetch(401, { error: { message: 'Invalid OAuth access token', code: 190 } })),
    );
  });

  afterAll(async () => {
    unregisterOtpDeliveryAdapter('WHATSAPP');
    await app.db.delete(otpChallenges).where(inArray(otpChallenges.phone, [PHONE]));
    await app.close();
  });

  beforeEach(() => resetRateLimits());

  it('answers 502 OTP_SEND_FAILED — never the 202 that moved the page to a code that was not coming', async () => {
    const reported = vi.spyOn(app, 'reportError');
    const response = await app.inject({ method: 'POST', url: '/account/otp/request', payload: { phone: PHONE } });

    expect(response.statusCode).toBe(502);
    expect(response.json().error.code).toBe('OTP_SEND_FAILED');
    // A revoked token (Meta code 190) is OUR setup, not the customer's number or connection.
    expect(response.json().error.details).toEqual({ reason: 'MISCONFIGURED' });
    expect(response.body).not.toContain(TOKEN);

    expect(reported).toHaveBeenCalledTimes(1);
    const [error, context] = reported.mock.calls[0]!;
    expect(error).toBeInstanceOf(OtpSendError);
    expect((error as Error).message).toMatch(/WHATSAPP.*401.*Invalid OAuth access token/);
    expect(context).toMatchObject({ channel: 'WHATSAPP', url: '/account/otp/request' });
    reported.mockRestore();
  });
});

// THE LANGUAGE CHOICE REACHES META'S CALL (owner, 2026-10-05): the sign-in page sends the language it is showing,
// and that — through the route, the service and the adapter — is the template language WhatsApp receives.
describe('the customer’s language picks the WhatsApp template', () => {
  let app: FastifyInstance;
  const fetchImpl = fakeFetch(200, { messaging_product: 'whatsapp', messages: [{ id: 'wamid.L' }] });

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    registerOtpDeliveryAdapter(createWhatsAppCloudAdapter(config, fetchImpl));
  });
  afterAll(async () => {
    unregisterOtpDeliveryAdapter('WHATSAPP');
    await app.db.delete(otpChallenges).where(inArray(otpChallenges.phone, ['01019990074', '01019990075', '01019990076']));
    await app.close();
  });
  beforeEach(() => {
    resetRateLimits();
    fetchImpl.mockClear();
  });

  const sentLanguage = () =>
    JSON.parse(String((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body)).template.language.code;

  it('Arabic page → the Arabic template', async () => {
    const response = await app.inject({ method: 'POST', url: '/account/otp/request', payload: { phone: '01019990074', locale: 'ar' } });
    expect(response.statusCode).toBe(202);
    expect(sentLanguage()).toBe('ar');
  });

  it('English page → the English template', async () => {
    await app.inject({ method: 'POST', url: '/account/otp/request', payload: { phone: '01019990075', locale: 'en' } });
    expect(sentLanguage()).toBe('en');
  });

  it('no language sent (e.g. a future app) → Arabic, FOKAK’s default', async () => {
    await app.inject({ method: 'POST', url: '/account/otp/request', payload: { phone: '01019990076' } });
    expect(sentLanguage()).toBe('ar');
  });
});

// Review #7 (2026-10-07): only failures on OUR side page; a refusal for one recipient is logged, not reported.
describe('which send failures page the owner', () => {
  let app: FastifyInstance;
  let kind: 'REFUSED' | 'UNREACHABLE' = 'REFUSED';
  const failing: OtpDeliveryAdapter = {
    channel: 'WHATSAPP',
    async send() {
      throw Object.assign(new Error('provider said no'), { kind });
    },
  };
  beforeAll(async () => {
    app = await buildApp(loadEnv());
    registerOtpDeliveryAdapter(failing);
  });
  afterAll(async () => {
    unregisterOtpDeliveryAdapter('WHATSAPP');
    await app.db.delete(otpChallenges).where(inArray(otpChallenges.phone, ['01019990078']));
    await app.close();
  });

  it('REFUSED (anyone can cause it) is not reported; UNREACHABLE is', async () => {
    const reported = vi.spyOn(app, 'reportError');
    resetRateLimits();
    kind = 'REFUSED';
    const refused = await app.inject({ method: 'POST', url: '/account/otp/request', payload: { phone: '01019990078' } });
    expect(refused.json().error.details).toEqual({ reason: 'REFUSED' });
    expect(reported).not.toHaveBeenCalled();
    kind = 'UNREACHABLE';
    await app.inject({ method: 'POST', url: '/account/otp/request', payload: { phone: '01019990078' } });
    expect(reported).toHaveBeenCalledTimes(1);
    reported.mockRestore();
  });
});

describe('the switch: OTP_SIGN_IN_ENABLED', () => {
  const base = { ...process.env, NODE_ENV: 'production', SESSION_SECRET: '0'.repeat(64) };
  const withoutWhatsApp = Object.fromEntries(Object.entries(base).filter(([key]) => !key.startsWith('WHATSAPP_')));

  // Review #10 (2026-10-07): TRUE / 1 / yes on Railway crashed the whole API at boot. The accepted spellings:
  const configured = { WHATSAPP_ACCESS_TOKEN: 'x', WHATSAPP_PHONE_NUMBER_ID: '1', WHATSAPP_OTP_TEMPLATE_NAME: 't' };
  it.each(['true', 'TRUE', 'True', ' true ', '1', 'yes', 'YES', 'on', 'On'])('"%s" turns it ON', (value) => {
    expect(loadEnv({ ...withoutWhatsApp, ...configured, OTP_SIGN_IN_ENABLED: value }).OTP_SIGN_IN_ENABLED).toBe(true);
  });
  it.each(['false', 'FALSE', '0', 'no', 'off', 'OFF', ''])('"%s" leaves it OFF', (value) => {
    expect(loadEnv({ ...withoutWhatsApp, OTP_SIGN_IN_ENABLED: value }).OTP_SIGN_IN_ENABLED).toBe(false);
  });
  it.each(['ture', 'enabled', 'y', '2'])('an unrecognised "%s" is OFF and does NOT stop the API', async (value) => {
    const env = loadEnv({ ...withoutWhatsApp, OTP_SIGN_IN_ENABLED: value });
    expect(env.OTP_SIGN_IN_ENABLED).toBe(false);
    const app = await buildApp({ ...env, NODE_ENV: 'test' } as typeof env);
    try {
      expect((await app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });

  it('is OFF by default', () => {
    expect(loadEnv(withoutWhatsApp).OTP_SIGN_IN_ENABLED).toBe(false);
  });

  it('ON without WhatsApp configured REFUSES TO START, naming every missing variable', () => {
    expect(() => loadEnv({ ...withoutWhatsApp, OTP_SIGN_IN_ENABLED: 'true' })).toThrow(
      /will not start[\s\S]*OTP_SIGN_IN_ENABLED is true but WhatsApp is not configured — missing WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_OTP_TEMPLATE_NAME/,
    );
    expect(() =>
      loadEnv({ ...withoutWhatsApp, OTP_SIGN_IN_ENABLED: 'true', WHATSAPP_ACCESS_TOKEN: 'x', WHATSAPP_PHONE_NUMBER_ID: '1' }),
    ).toThrow(/missing WHATSAPP_OTP_TEMPLATE_NAME/);
  });

  it('ON with WhatsApp configured starts', () => {
    const env = loadEnv({
      ...withoutWhatsApp,
      OTP_SIGN_IN_ENABLED: 'true',
      WHATSAPP_ACCESS_TOKEN: 'x',
      WHATSAPP_PHONE_NUMBER_ID: '1',
      WHATSAPP_OTP_TEMPLATE_NAME: 'fokak_sign_in',
    });
    expect(env.OTP_SIGN_IN_ENABLED).toBe(true);
    // Pinned in code, not configurable: a stray Railway variable changes nothing.
    expect(Object.keys(loadEnv({ ...process.env, WHATSAPP_GRAPH_API_VERSION: 'v1.0' }))).not.toContain('WHATSAPP_GRAPH_API_VERSION');
  });
});

describe('.env.example copied as-is', () => {
  it('starts with sign-in off: a blank credential line means "not set"', () => {
    const env = loadEnv({
      ...process.env,
      OTP_SIGN_IN_ENABLED: '',
      WHATSAPP_ACCESS_TOKEN: '',
      WHATSAPP_PHONE_NUMBER_ID: '',
      WHATSAPP_OTP_TEMPLATE_NAME: '',
      WHATSAPP_OTP_TEMPLATE_LANGUAGE_EN: '',
      WHATSAPP_OTP_TEMPLATE_LANGUAGE_AR: '',
      WHATSAPP_OTP_TEMPLATE_NAME_AR: '',
    });
    expect(env.OTP_SIGN_IN_ENABLED).toBe(false);
    expect(env.WHATSAPP_ACCESS_TOKEN).toBeUndefined();
    expect(env.WHATSAPP_OTP_TEMPLATE_LANGUAGE_EN).toBe('en');
    expect(env.WHATSAPP_OTP_TEMPLATE_LANGUAGE_AR).toBe('ar');
    expect(env.WHATSAPP_OTP_TEMPLATE_NAME_AR).toBeUndefined();
  });
});

// Review #2 (2026-10-07): a send that FAILED used to leave its challenge behind as "the newest", so the code the
// customer actually held stopped working, and each failure used up the caps. A failed send now leaves no trace.
describe('a failed resend does not break the code the customer already has', () => {
  let app: FastifyInstance;
  const PHONE_2 = '01019990077';
  const received: string[] = [];
  let failing = false;
  const flaky: OtpDeliveryAdapter = {
    channel: 'WHATSAPP',
    async send({ code }) {
      if (failing) throw Object.assign(new Error('Meta 503'), { kind: 'UNREACHABLE' });
      received.push(code);
    },
  };

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    registerOtpDeliveryAdapter(flaky);
  });
  afterAll(async () => {
    unregisterOtpDeliveryAdapter('WHATSAPP');
    await app.db.delete(otpChallenges).where(inArray(otpChallenges.phone, [PHONE_2]));
    const [customer] = await app.db.select().from(customers).where(eq(customers.phone, PHONE_2));
    if (customer) {
      await app.db.delete(customerAccounts).where(eq(customerAccounts.customerId, customer.id));
      await app.db.delete(customers).where(eq(customers.id, customer.id));
    }
    await app.close();
  });

  it('code A still signs in after four failed resends, and no undelivered challenge is left', async () => {
    resetRateLimits();
    const request = () => app.inject({ method: 'POST', url: '/account/otp/request', payload: { phone: PHONE_2, locale: 'en' } });
    expect((await request()).statusCode).toBe(202);
    const codeA = received.at(-1)!;

    failing = true;
    for (let i = 0; i < 4; i += 1) {
      // More than the per-phone burst (3): a WhatsApp outage must not turn into "too many requests".
      expect((await request()).statusCode).toBe(502);
    }
    failing = false;

    const rows = await app.db.select().from(otpChallenges).where(eq(otpChallenges.phone, PHONE_2));
    expect(rows).toHaveLength(1); // only code A's — the four undelivered ones are gone
    const verify = await app.inject({ method: 'POST', url: '/account/otp/verify', payload: { phone: PHONE_2, code: codeA } });
    expect(verify.statusCode).toBe(200);
  });
});
