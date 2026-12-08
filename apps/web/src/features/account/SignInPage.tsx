import { useEffect, useRef, useState } from 'react';
import { useFooterSeam } from '../../components/layout/footerSeam';
import Band from '../../components/ui/Band';
import PageHero, { StickerPanel } from '../../components/ui/PageHero';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Button from '../../components/ui/Button';
import ErrorState from '../../components/ui/ErrorState';
import { TextField } from '../../components/ui/Field';
import Spinner from '../../components/ui/Spinner';
import { useLanguage, type TranslationKey } from '../../i18n/provider';
import { AccountApiError, accountApiPost } from '../../lib/accountApiClient';
import { busyKeyFromCode } from '../../lib/busyError';
import { validatePhone, type FieldError } from '../../lib/checkoutValidation';
import { focusFirstInvalid } from '../../lib/focusFirstInvalid';
import { deviceId } from '../../lib/deviceId';
import { useCustomerAuth } from '../../stores/customerAuth';
import { useAccountsAvailable } from '../../lib/useAccountsAvailable';
import NotFoundPage from '../misc/NotFoundPage';
import LoadingBlock from '../../components/ui/LoadingBlock';

// Sign in with a phone number and a one-time code. THERE IS NO PASSWORD ANYWHERE, and no sign-up
// form: asking for a code on a number that has never ordered creates the account, so "sign in" and
// "sign up" are one screen and one flow. A second form would only be a second way to mistype.
//
// The page never says whether a number already has an account. The API deliberately answers
// identically either way, because a different message here would make a phone number an oracle for
// "does this person shop at FOKAK" (docs/accounts-foundation-plan.md §5).
//
// AN ACCOUNT IS NEVER REQUIRED. Nothing redirects here; this page is only reached by choosing it.
const CODE_LENGTH = 6;
const RESEND_SECONDS = 30;

type Step = { name: 'phone' } | { name: 'code'; phone: string };

// WHY THE CODE DID NOT GO, TOLD TRUTHFULLY (owner, 2026-10-05: "never tell someone to check their connection
// when Meta refused"). Only a request that never reached FOKAK is the customer's connection; the API names the
// rest (accounts/lib/whatsappCloud.ts classifies Meta's error codes).
export function sendFailureKey(error: unknown): TranslationKey {
  if (!(error instanceof AccountApiError)) return 'account.errors.sendNetwork'; // fetch itself failed: no response
  if (error.status === 429) return 'account.errors.tooMany';
  const reason = (error.body as { error?: { details?: { reason?: string } } } | undefined)?.error?.details?.reason;
  if (error.code === 'OTP_SEND_FAILED') {
    if (reason === 'MISCONFIGURED') return 'account.errors.sendMisconfigured';
    if (reason === 'REFUSED') return 'account.errors.sendRefused';
    return 'account.errors.sendUnavailable';
  }
  // Sign-in switched off: nothing the customer can fix.
  if (error.code === 'OTP_DELIVERY_UNAVAILABLE') return 'account.errors.sendMisconfigured';
  return busyKeyFromCode(error.code) ?? 'account.errors.signInFailed';
}

export default function SignInPage() {
  const { t, language } = useLanguage();
  // SIGN-IN IS HIDDEN ENTIRELY while the API has no way to deliver a one-time code: the form would
  // take a phone number, be told 202, and leave someone waiting for a message nobody sent
  // (lib/useAccountsAvailable.ts). It comes back on its own once a provider is configured.
  //
  // A 404 rather than a new "unavailable" screen, deliberately, and for the same reason the four
  // /legal/* routes were removed outright: every string on these pages is still the OWNER'S to write
  // (i18n/placeholderCopy.ts), and inventing an apology here would be inventing copy. The 404 page
  // already has real translated words.
  const accountsAvailable = useAccountsAvailable();
  // The page ends on this band, so the footer's drip is drawn in its colour (no cream strip between).
  useFooterSeam('yellow');
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { refresh } = useCustomerAuth();
  const formRef = useRef<HTMLFormElement>(null);

  const [step, setStep] = useState<Step>({ name: 'phone' });
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [phoneError, setPhoneError] = useState<FieldError>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);

  // Where to go once signed in. Only ever an in-app path — `next` comes from the URL, and sending a
  // visitor to an arbitrary absolute URL because a query string said so is an open redirect.
  const rawNext = params.get('next') ?? '/account';
  const next = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/account';

  useEffect(() => {
    if (secondsLeft <= 0) return undefined;
    const timer = setTimeout(() => setSecondsLeft((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft]);

  async function sendCode(target: string) {
    setBusy(true);
    setFormError(null);
    try {
      // The language on screen picks the WhatsApp template's language (Arabic or English).
      await accountApiPost('/account/otp/request', { phone: target, deviceId: deviceId(), locale: language });
      setStep({ name: 'code', phone: target });
      setSecondsLeft(RESEND_SECONDS);
    } catch (error) {
      setFormError(t(sendFailureKey(error)));
    } finally {
      setBusy(false);
    }
  }

  async function handlePhoneSubmit(event: React.FormEvent) {
    event.preventDefault();
    requestAnimationFrame(() => focusFirstInvalid(formRef.current));
    const error = validatePhone(phone);
    setPhoneError(error);
    if (error) return;
    await sendCode(phone.trim());
  }

  async function handleCodeSubmit(event: React.FormEvent) {
    event.preventDefault();
    requestAnimationFrame(() => focusFirstInvalid(formRef.current));
    if (step.name !== 'code') return;
    if (!/^[0-9]{6}$/.test(code.trim())) {
      setCodeError(t('account.errors.codeFormat'));
      return;
    }
    setCodeError(null);
    setBusy(true);
    setFormError(null);
    try {
      await accountApiPost('/account/otp/verify', { phone: step.phone, code: code.trim(), locale: language });
      // The session is now an HttpOnly cookie. Re-ask the server who we are rather than trusting
      // the response body — the cookie is the only source of truth.
      await refresh();
      navigate(next, { replace: true });
    } catch (error) {
      if (error instanceof AccountApiError && error.code === 'OTP_TOO_MANY_ATTEMPTS') {
        setCodeError(t('account.errors.codeAttempts'));
      } else if (error instanceof AccountApiError && error.status === 401) {
        setCodeError(t('account.errors.codeWrong'));
      } else {
        setFormError(t('account.errors.signInFailed'));
      }
    } finally {
      setBusy(false);
    }
  }

  if (accountsAvailable === 'loading') {
    return (
      <Band tone="yellow" inner="max-w-2xl">
        <StickerPanel>
          <LoadingBlock message={t('common.loading')} />
        </StickerPanel>
      </Band>
    );
  }
  if (accountsAvailable === 'unavailable') return <NotFoundPage />;

  return (
    <>
      <PageHero tone="purple" next="yellow" title={t('account.signIn.title')} />
      <Band tone="yellow" inner="max-w-2xl">
      <StickerPanel>
        {step.name === 'phone' ? (
          <form ref={formRef} onSubmit={handlePhoneSubmit} className="space-y-4" noValidate>
            <p className="text-sm font-medium text-fokak-purple/75">{t('account.signIn.intro')}</p>
            <TextField
              type="tel"
              dir="ltr"
              inputMode="tel"
              autoComplete="tel"
              placeholder="01012345678"
              label={t('account.signIn.phoneLabel')}
              value={phone}
              onChange={(event) => {
                setPhone(event.target.value);
                setPhoneError(null);
              }}
              error={phoneError && t(phoneError)}
            />
            <p className="text-xs font-medium text-fokak-purple/70">{t('account.signIn.phoneHint')}</p>
            <Button type="submit" sharp disabled={busy} className="w-full">
              {busy && <Spinner className="h-4 w-4" />}
              {t('account.signIn.sendCode')}
            </Button>
          </form>
        ) : (
          <form ref={formRef} onSubmit={handleCodeSubmit} className="space-y-4" noValidate>
            <h2 className="font-display text-2xl font-extrabold text-fokak-purple">{t('account.code.title')}</h2>
            {/* The number is isolated so an Arabic sentence cannot pull its digits into the
                surrounding right-to-left run — the same bidi trap the box-builder pill hit. */}
            <p className="text-sm font-medium text-fokak-purple/75">
              {t('account.code.sentTo')} <bdi dir="ltr" className="font-bold">{step.phone}</bdi>
            </p>
            <TextField
              dir="ltr"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={CODE_LENGTH}
              placeholder="000000"
              label={t('account.code.label')}
              value={code}
              onChange={(event) => {
                setCode(event.target.value.replace(/[^0-9]/g, ''));
                setCodeError(null);
              }}
              error={codeError}
            />
            <Button type="submit" sharp disabled={busy} className="w-full">
              {busy && <Spinner className="h-4 w-4" />}
              {t('account.code.submit')}
            </Button>
            <div className="flex items-center justify-between gap-3 text-sm latin:font-medium">
              <button
                type="button"
                className="link-pop font-semibold latin:font-bold text-fokak-purple underline disabled:opacity-50 disabled:no-underline [--link-hover:#471E87]"
                disabled={busy || secondsLeft > 0}
                onClick={() => sendCode(step.phone)}
              >
                {secondsLeft > 0 ? `${t('account.code.resendIn')} ${secondsLeft}` : t('account.code.resend')}
              </button>
              <button
                type="button"
                className="link-pop font-semibold latin:font-bold text-fokak-purple/70 underline [--link-hover:#471E87]"
                onClick={() => {
                  setStep({ name: 'phone' });
                  setCode('');
                  setCodeError(null);
                  setFormError(null);
                }}
              >
                {t('account.code.changeNumber')}
              </button>
            </div>
          </form>
        )}

        {formError && (
          <div className="mt-6">
            <ErrorState message={formError} />
          </div>
        )}

        <p className="mt-8 border-t-2 border-fokak-purple/10 pt-6 text-sm font-medium text-fokak-purple/70">
          {t('account.signIn.guestNote')}
        </p>
      </StickerPanel>
      </Band>
    </>
  );
}
