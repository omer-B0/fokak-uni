import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import ErrorState from '../../components/ui/ErrorState';
import LoadingBlock from '../../components/ui/LoadingBlock';
import { TextField } from '../../components/ui/Field';
import { useLanguage } from '../../i18n/provider';
import { formatMoney } from '../../lib/formatMoney';
import { StaffApiError, staffApiGet } from '../../lib/staffApiClient';
import { usePosSession } from '../../stores/posSession';

type BoothLocation = { id: string; name: string };

export default function PosSessionPage() {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const { locationId, setLocationId, cashSession, cashSessionLoading, cashSessionError, refreshCashSession, openSession } =
    usePosSession();

  const [locations, setLocations] = useState<BoothLocation[] | null>(null);
  const [locationsError, setLocationsError] = useState(false);
  const [openingFloat, setOpeningFloat] = useState('');
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);

  async function loadLocations() {
    setLocationsError(false);
    setLocations(null);
    try {
      const { items } = await staffApiGet<{ items: BoothLocation[] }>('/pos/locations');
      setLocations(items);
      const onlyLocation = items.length === 1 ? items[0] : undefined;
      if (!locationId && onlyLocation) setLocationId(onlyLocation.id);
    } catch {
      setLocationsError(true);
    }
  }

  useEffect(() => {
    loadLocations();
  }, []);

  useEffect(() => {
    if (cashSession && cashSession.status === 'OPEN') {
      navigate('/pos/sale');
    }
  }, [cashSession, navigate]);

  async function handleOpen() {
    const openingFloatMinor = Math.round(Number(openingFloat) * 100);
    if (!Number.isFinite(openingFloatMinor) || openingFloatMinor < 0) return;
    setOpening(true);
    setOpenError(null);
    try {
      await openSession(openingFloatMinor);
      navigate('/pos/sale');
    } catch (error) {
      setOpenError(
        error instanceof StaffApiError && error.status === 409
          ? t('pos.session.alreadyOpenElsewhere')
          : t('pos.session.openError'),
      );
    } finally {
      setOpening(false);
    }
  }

  if (locations === null && !locationsError) {
    return <LoadingBlock message={t('pos.session.loadingLocations')} />;
  }
  if (locationsError) {
    return (
      <div className="mx-auto max-w-md px-4 py-10">
        <ErrorState message={t('pos.session.locationsError')} onRetry={loadLocations} retryLabel={t('common.retry')} />
      </div>
    );
  }

  if (!locationId) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-10">
        <h1 className="mb-6 text-center font-display text-2xl font-extrabold">{t('pos.session.pickLocation')}</h1>
        <div className="grid grid-cols-2 gap-4">
          {(locations ?? []).map((loc) => (
            <Card key={loc.id} tone="purple">
              <button
                type="button"
                onClick={() => setLocationId(loc.id)}
                className="w-full py-4 text-center font-display text-lg font-extrabold text-fokak-cream"
              >
                {loc.name}
              </button>
            </Card>
          ))}
          {locations && locations.length === 0 && (
            <p className="col-span-2 text-center font-medium text-fokak-navy/60">{t('pos.session.noLocations')}</p>
          )}
        </div>
      </div>
    );
  }

  if (cashSessionLoading) {
    return <LoadingBlock message={t('pos.session.checkingSession')} />;
  }

  // Distinct from "no till is open" (which falls through to the "Open the
  // till" form below) — a failed check must say so, not be silently read
  // as confirmation nothing's open.
  if (cashSessionError) {
    return (
      <div className="mx-auto max-w-md px-4 py-10">
        <ErrorState
          message={t('pos.session.checkError')}
          onRetry={refreshCashSession}
          retryLabel={t('common.retry')}
        />
      </div>
    );
  }

  const activeLocationName = locations?.find((loc) => loc.id === locationId)?.name;

  return (
    <div className="mx-auto max-w-md px-4 py-10">
      <h1 className="mb-2 text-center font-display text-2xl font-extrabold">{t('pos.session.openTitle')}</h1>
      <p className="mb-6 text-center font-medium text-fokak-navy/60">{activeLocationName}</p>
      <Card>
        <TextField
          label={t('pos.session.openingFloatLabel')}
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          value={openingFloat}
          onChange={(event) => setOpeningFloat(event.target.value)}
          error={openError}
        />
        {openingFloat && Number.isFinite(Number(openingFloat)) && (
          <p className="mt-1 text-xs font-medium text-fokak-navy/50">
            {formatMoney(Math.round(Number(openingFloat) * 100), language)}
          </p>
        )}
        <div className="mt-4 flex gap-3">
          <Button type="button" variant="ghost" onClick={() => setLocationId('')}>
            {t('pos.session.changeLocation')}
          </Button>
          <Button
            type="button"
            className="flex-1"
            disabled={opening || openingFloat === ''}
            onClick={handleOpen}
          >
            {opening ? t('pos.session.opening') : t('pos.session.openSubmit')}
          </Button>
        </div>
      </Card>
    </div>
  );
}
