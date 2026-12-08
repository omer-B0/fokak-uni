import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import ErrorState from '../../components/ui/ErrorState';
import LoadingBlock from '../../components/ui/LoadingBlock';
import { useLanguage } from '../../i18n/provider';
import { StaffApiError, staffApiGet, staffApiPost } from '../../lib/staffApiClient';
import { useStaffAuth } from '../../stores/staffAuth';

type RosterEntry = { id: string; name: string };

const PIN_DIGITS = '0123456789';

// Laptop-appropriate login: click a staff tile (mouse-first, no need to
// type a name), then either type a PIN on the physical keyboard or click
// the on-screen keypad — both write into the same field, so whichever is
// faster for the person at the counter works.
export default function PosLoginPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { refresh } = useStaffAuth();

  const [roster, setRoster] = useState<RosterEntry[] | null>(null);
  const [rosterError, setRosterError] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  async function loadRoster() {
    setRosterError(false);
    setRoster(null);
    try {
      const { items } = await staffApiGet<{ items: RosterEntry[] }>('/staff/roster');
      setRoster(items);
    } catch {
      setRosterError(true);
    }
  }

  useEffect(() => {
    loadRoster();
  }, []);

  async function submitPin(pinValue: string) {
    if (!selectedId || pinValue.length < 4) return;
    setSubmitting(true);
    setLoginError(null);
    try {
      await staffApiPost('/staff/login', { staffUserId: selectedId, pin: pinValue });
      await refresh();
      navigate('/pos/session');
    } catch (error) {
      setLoginError(error instanceof StaffApiError ? t('pos.login.wrongPin') : t('pos.login.genericError'));
      setPin('');
    } finally {
      setSubmitting(false);
    }
  }

  function pressDigit(digit: string) {
    if (pin.length >= 6) return;
    const next = pin + digit;
    setPin(next);
    setLoginError(null);
  }

  if (selectedId) {
    const staffMember = roster?.find((entry) => entry.id === selectedId);
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center gap-6 px-4 py-10">
        <h1 className="font-display text-2xl font-extrabold text-fokak-navy">
          {t('pos.login.hello')} {staffMember?.name}
        </h1>
        <div
          className="flex gap-3"
          aria-label={t('pos.login.pinLabel')}
          role="status"
        >
          {Array.from({ length: 6 }).map((_, index) => (
            <span
              key={index}
              className={`h-4 w-4 rounded-full border-2 border-fokak-purple ${
                index < pin.length ? 'bg-fokak-purple' : 'bg-white'
              }`}
            />
          ))}
        </div>
        <input
          autoFocus
          type="password"
          inputMode="numeric"
          value={pin}
          aria-label={t('pos.login.pinLabel')}
          onChange={(event) => {
            const digits = event.target.value.replace(/\D/g, '').slice(0, 6);
            setPin(digits);
            setLoginError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submitPin(pin);
          }}
          className="sr-only"
        />
        {loginError && (
          <p role="alert" className="text-sm font-semibold text-red-700">
            {loginError}
          </p>
        )}
        <div className="grid grid-cols-3 gap-3">
          {PIN_DIGITS.split('').map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => pressDigit(digit)}
              disabled={submitting}
              className="h-16 w-16 rounded-2xl border-2 border-fokak-navy/15 bg-white font-display text-2xl font-extrabold text-fokak-navy transition-colors hover:bg-fokak-purple/10 disabled:opacity-50"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setPin((current) => current.slice(0, -1))}
            disabled={submitting}
            className="h-16 w-16 rounded-2xl border-2 border-fokak-navy/15 bg-white font-sans text-sm font-bold text-fokak-navy transition-colors hover:bg-fokak-navy/5 disabled:opacity-50"
          >
            {t('pos.login.backspace')}
          </button>
        </div>
        <div className="flex w-full gap-3">
          <Button
            type="button"
            variant="secondary"
            className="flex-1"
            onClick={() => {
              setSelectedId(null);
              setPin('');
              setLoginError(null);
            }}
          >
            {t('pos.login.changeStaff')}
          </Button>
          <Button
            type="button"
            className="flex-1"
            disabled={pin.length < 4 || submitting}
            onClick={() => submitPin(pin)}
          >
            {submitting ? t('pos.login.submitting') : t('pos.login.submit')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="mb-6 text-center font-display text-2xl font-extrabold text-fokak-navy">
        {t('pos.login.title')}
      </h1>
      {roster === null && !rosterError && <LoadingBlock message={t('pos.login.loadingRoster')} />}
      {rosterError && <ErrorState message={t('pos.login.rosterError')} onRetry={loadRoster} retryLabel={t('common.retry')} />}
      {roster && roster.length === 0 && (
        <p className="text-center font-medium text-fokak-navy/60">{t('pos.login.noStaff')}</p>
      )}
      {roster && roster.length > 0 && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          {roster.map((entry) => (
            <Card
              key={entry.id}
              className="cursor-pointer text-center transition-transform hover:scale-[1.02]"
              tone="yellow"
            >
              <button
                type="button"
                onClick={() => setSelectedId(entry.id)}
                className="flex w-full flex-col items-center gap-2 py-4 font-display text-lg font-extrabold text-fokak-navy"
              >
                {entry.name}
              </button>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
