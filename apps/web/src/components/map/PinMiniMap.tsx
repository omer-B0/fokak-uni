import { useEffect, useRef, useState } from 'react';
import type { Pin, PinArea } from '@fokak/shared';
import Button, { buttonClassName } from '../ui/Button';
import { useLanguage } from '../../i18n/provider';
import { useMapProvider } from './provider';
import LocationMap, { type MapState } from './LocationMap';

// THE MINI-MAP (maps stage 1, owner 2026-11-28): a small READ-ONLY map of an address's pin that EXPANDS, when clicked,
// into a larger map where the customer can tap or drag the pin and save it. Used wherever a saved address is shown
// (the account page) and in checkout beside the address they type.
//
//   - THE PIN IS OPTIONAL. With none, the preview says so and offers to add one — it never blocks anything.
//   - `onSave` decides what saving does (checkout: keep it for the order; account: PATCH the saved address). Without it the
//     map is view-only.
//   - NO TOKEN (or no WebGL): the address text and a clear "map unavailable" state — no map, no expansion, no error.
//   - The dialog: Escape and Cancel close it without changing anything; focus returns to the preview; the page behind it
//     does not scroll. Mirrors in Arabic (logical spacing; the map itself is the same in both directions).
//
// THE CURRENT DESIGN RULES (rebased onto the redesign, 2026-11-30; docs/brand.md):
//   - No ink, no black: NAVY #241F3A for words (13.57 on cream; 4.68 on teal, where it is always solid) and for the dimming
//     layer behind the dialog (navy at 50%). Secondary words on cream are navy at 80% (7.51) — 60% would be 4.03, too low.
//   - The DIALOG is CREAM with a purple outline and a hard purple shadow (the depth rule) — never white (white is for form
//     fields and Build a Box rows only).
//   - THE MAP FRAME is a purple outline with a hard purple shadow; whatever has no map in it (loading, "map unavailable",
//     "add a pin") is a SOLID TEAL surface with navy words — never cream on the cream page.
//   - Every control is the shared Button, so rest, hover and press each resolve against the surface (rule 10).
export const MAP_FRAME = 'rounded-xl border-[3px] border-fokak-purple shadow-[4px_4px_0_#241F3A] rtl:shadow-[-4px_4px_0_#241F3A]';
export default function PinMiniMap({
  pin,
  area,
  addressText,
  onSave,
  className = '',
}: {
  pin: Pin | null;
  /** The chosen governorate's pin box (shared pinAreaFor): where the map starts and the only place a pin can go. */
  area: PinArea;
  /** The address as typed — shown when there is no map, and as the dialog's subtitle. */
  addressText: string;
  onSave?: (pin: Pin | null) => Promise<void> | void;
  className?: string;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const openerRef = useRef<HTMLButtonElement>(null);
  const available = useMapProvider().available();

  const unavailable = (
    <div data-map-unavailable className={`flex h-full w-full flex-col items-start justify-center gap-1 bg-fokak-teal p-3 text-fokak-navy ${MAP_FRAME}`}>
      <p className="text-sm font-bold">{t('maps.unavailable')}</p>
      {addressText && <p className="text-sm latin:font-medium">{addressText}</p>}
      <p className="text-xs font-semibold latin:font-medium">{t('maps.unavailableHint')}</p>
    </div>
  );

  if (!available) return <div className={className}>{unavailable}</div>;

  return (
    <div className={className} data-pin-mini-map={pin ? 'set' : 'empty'}>
      <button
        ref={openerRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-label={pin ? t('maps.openMap') : t('maps.addPin')}
        className={`group relative block h-32 w-full overflow-hidden text-start ${MAP_FRAME}`}
      >
        {pin ? (
          // A preview only: the map underneath takes no input; the button is the thing you press.
          <span className="pointer-events-none absolute inset-0">
            <LocationMap pin={pin} area={area} fallback={unavailable} className="h-full w-full" />
          </span>
        ) : (
          <span className="flex h-full w-full flex-col items-center justify-center gap-1 bg-fokak-teal p-3 text-center text-fokak-navy">
            <span aria-hidden="true" className="fokak-map-pin-wrap relative">
              <span className="fokak-map-pin" />
            </span>
            <span className="text-sm font-bold">{onSave ? t('maps.addPin') : t('maps.noPin')}</span>
            {onSave && <span className="text-xs font-semibold latin:font-medium">{t('maps.optional')}</span>}
          </span>
        )}
        {/* TOP corner, never the bottom: Mapbox pins its attribution ("i", bottom-RIGHT) and its wordmark (bottom-LEFT)
            to PHYSICAL corners in both languages, and both are licence requirements — never moved, hidden or covered.
            At the bottom this label covered the attribution in English and (via `end`) the wordmark in Arabic. */}
        {pin && (
          <span data-open-map-label className="absolute top-2 end-2 rounded-full bg-fokak-purple px-2.5 py-1 text-[11px] font-bold text-fokak-cream">
            {t('maps.openMap')}
          </span>
        )}
      </button>
      {open && (
        <PinDialog
          initial={pin}
          area={area}
          addressText={addressText}
          onSave={onSave}
          onClose={() => {
            setOpen(false);
            openerRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}

function PinDialog({
  initial,
  area,
  addressText,
  onSave,
  onClose,
}: {
  initial: Pin | null;
  area: PinArea;
  addressText: string;
  onSave?: (pin: Pin | null) => Promise<void> | void;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const [draft, setDraft] = useState<Pin | null>(initial);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [mapState, setMapState] = useState<MapState>('loading');
  const [retryMap, setRetryMap] = useState<(() => void) | null>(null);
  const mapReady = mapState === 'ready';
  const closeRef = useRef<HTMLButtonElement>(null);
  // WHY SAVE IS DISABLED, said in words, never silent (owner, 2026-12-01). None while it can be pressed or a save runs.
  const saveHint = !onSave || saving ? null : mapState === 'loading' ? t('maps.saveHintLoading') : mapState === 'unavailable' ? t('maps.saveHintUnavailable') : !draft ? t('maps.saveHintNoPin') : null;

  useEffect(() => {
    closeRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const save = async (next: Pin | null) => {
    if (!onSave) return;
    setSaving(true);
    setFailed(false);
    try {
      await onSave(next);
      onClose();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-fokak-navy/50 p-0 sm:items-center sm:p-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pin-dialog-title"
        data-pin-dialog
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[95vh] w-full max-w-3xl flex-col gap-3 rounded-t-3xl border-[3px] border-fokak-purple bg-fokak-cream p-4 text-fokak-navy shadow-[6px_6px_0_#241F3A] rtl:shadow-[-6px_6px_0_#241F3A] sm:rounded-3xl sm:p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="pin-dialog-title" className="font-display text-xl font-extrabold text-fokak-purple">
              {t('maps.dialogTitle')}
            </h2>
            {addressText && <p className="truncate text-sm latin:font-medium text-fokak-navy/80">{addressText}</p>}
          </div>
          {/* The shared Button's own classes on a plain button: it needs a ref (focus lands here when the dialog opens),
              and the Button component does not forward one. */}
          <button ref={closeRef} type="button" onClick={onClose} className={`${buttonClassName('secondary', 'sm', 'shrink-0', true)} hover-pop`}>
            {t('common.close')}
          </button>
        </div>
        {onSave && <p className="text-sm latin:font-medium text-fokak-navy/80">{t('maps.tapToPlace')}</p>}
        <LocationMap
          pin={draft}
          area={area}
          editable={Boolean(onSave)}
          onPick={setDraft}
          onState={(state, retry) => {
            setMapState(state);
            setRetryMap(() => retry);
          }}
          // The fallback keeps the MAP'S SIZE, so the dialog does not collapse to a strip when the map cannot be drawn.
          fallback={
            <p className={`flex h-[55vh] min-h-[16rem] w-full items-center justify-center bg-fokak-teal p-4 text-center text-sm font-bold text-fokak-navy ${MAP_FRAME}`}>
              {t('maps.unavailable')}
            </p>
          }
          className={`h-[55vh] min-h-[16rem] w-full overflow-hidden ${MAP_FRAME}`}
        />
        {failed && (
          <p role="alert" className="text-sm font-bold text-red-700">
            {t('maps.saveFailed')}
          </p>
        )}
        {/* Polite, so a screen reader hears why Save is off — and hears it change when the map loads or gives up. */}
        {onSave && (
          <p id="pin-save-hint" aria-live="polite" data-pin-save-hint className="min-h-[1.25rem] text-sm latin:font-medium text-fokak-navy/80">
            {saveHint}
          </p>
        )}
        {onSave && (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {/* RETRY builds a NEW map (LocationMap's next attempt): a new connection, not a wait on the stalled one. On the
                cream dialog, never inside the teal "map unavailable" box — every button presses to teal. */}
            {mapState === 'unavailable' && retryMap && (
              <Button type="button" variant="secondary" sharp data-pin-retry onClick={() => retryMap()}>
                {t('maps.retry')}
              </Button>
            )}
            {initial && (
              <Button type="button" variant="secondary" sharp disabled={saving} onClick={() => save(null)}>
                {t('maps.remove')}
              </Button>
            )}
            <Button type="button" variant="secondary" sharp disabled={saving} onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="primary"
              sharp
              data-pin-save
              disabled={saving || !draft || !mapReady}
              aria-describedby={saveHint ? 'pin-save-hint' : undefined}
              onClick={() => save(draft)}
            >
              {t('maps.save')}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
