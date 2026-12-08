import { useState } from 'react';
import { checkPinArea, EGYPT_BOUNDS, pinAreaSchema, type PinArea, type PinAreas } from '@fokak/shared';
import { adminApiPatch } from '../../lib/adminApiClient';
import { Button, Panel } from '../../components/admin/AdminUI';
import { useConfirm } from '../../components/admin/ConfirmDialog';
import { useAdminToast } from '../../components/admin/Toast';

// DELIVERY PIN AREAS (owner, 2026-12-01; migration 0021): one box per governorate a zone delivers to — where a customer
// may drop a pin, where the map starts, and what the server accepts (shared lib/location.ts pinAreaFor). HARD TO GET
// WRONG, on purpose:
//   - the same pinAreaSchema the API enforces runs as you type: four numbers, inside Egypt, west < east, south < north,
//     no side over 2 degrees — Save stays off until it passes, and each problem names its edge;
//   - KNOWN PLACES (PIN_LANDMARKS) are checked live: a box that leaves any of them out shows which, and saving it needs a
//     confirmation naming them — a transposed digit is visible here, not when a customer cannot drop a pin;
//   - A governorate with no saved box says plainly that no pin is offered there — none is built in (owner, 2026-12-08).

type Zone = { id: string; nameEn: string; governorates: string[]; pinAreas: PinAreas | null };
const EDGES = [
  { key: 'west', label: 'West (longitude)' },
  { key: 'south', label: 'South (latitude)' },
  { key: 'east', label: 'East (longitude)' },
  { key: 'north', label: 'North (latitude)' },
] as const;

export default function PinAreasEditor({ zones, onSaved }: { zones: Zone[]; onSaved: (zone: Zone) => void }) {
  return (
    <Panel>
      <h2 className="text-base font-semibold">Delivery pin areas</h2>
      <p className="mt-1 text-sm text-gray-600">
        One box per governorate: a customer can drop a delivery pin only inside the box of the governorate they chose, and
        the map opens on it. Decimal degrees. Egypt is longitude {EGYPT_BOUNDS.west}–{EGYPT_BOUNDS.east}, latitude{' '}
        {EGYPT_BOUNDS.south}–{EGYPT_BOUNDS.north}. A governorate with no box offers no pin.
      </p>
      <div className="mt-4 space-y-5">
        {zones.flatMap((zone) =>
          zone.governorates.map((governorate) => (
            <AreaRow key={`${zone.id}:${governorate}`} zone={zone} governorate={governorate} onSaved={onSaved} />
          )),
        )}
      </div>
    </Panel>
  );
}

function AreaRow({ zone, governorate, onSaved }: { zone: Zone; governorate: string; onSaved: (zone: Zone) => void }) {
  const confirm = useConfirm();
  const toast = useAdminToast();
  const key = Object.keys(zone.pinAreas ?? {}).find((k) => k.trim().toLowerCase() === governorate.trim().toLowerCase());
  const saved = key ? zone.pinAreas![key]! : null;
  const [draft, setDraft] = useState<Record<keyof PinArea, string>>(() => toDraft(saved));
  const [saving, setSaving] = useState(false);

  const numbers = Object.fromEntries(EDGES.map(({ key: edge }) => [edge, draft[edge].trim() === '' ? Number.NaN : Number(draft[edge])])) as PinArea;
  const filledIn = EDGES.every(({ key: edge }) => draft[edge].trim() !== '');
  const parsed = filledIn ? pinAreaSchema.safeParse(numbers) : null;
  const problems = parsed && !parsed.success ? parsed.error.issues.map((issue) => issue.message) : [];
  const valid = Boolean(parsed?.success);
  const checks = valid ? checkPinArea(governorate, numbers) : [];
  const outside = checks.filter((check) => !check.inside).map((check) => check.name);
  const changed = JSON.stringify(numbers) !== JSON.stringify(saved ?? {});

  async function save(next: PinArea | null) {
    if (next && outside.length > 0) {
      const ok = await confirm({
        title: `Save the ${governorate} box anyway?`,
        description: `These known places are OUTSIDE it: ${outside.join(', ')}. A customer there could not drop a pin. Check the numbers — a swapped or mistyped digit usually shows up here.`,
        confirmLabel: 'Save anyway',
        tone: 'danger',
      });
      if (!ok) return;
    }
    setSaving(true);
    try {
      // ONLY THIS GOVERNORATE (owner, 2026-12-08): the server changes this one box and keeps every other box on the zone
      // as stored at that moment. Sending the whole map from this page's copy let a near-simultaneous save (or a second
      // tab) remove another governorate's box — production lost Cairo's that way.
      const updated = await adminApiPatch<Zone>(`/admin/shipping-zones/${zone.id}/pin-area`, { governorate, area: next });
      onSaved(updated);
      if (!next) setDraft(toDraft(null));
      toast.success(next ? `${governorate}: pin area saved` : `${governorate}: pin area cleared`);
    } catch {
      // The API client reports a failed write itself (setWriteFailureHandler); nothing more to do here.
    } finally {
      setSaving(false);
    }
  }

  return (
    <div data-pin-area={governorate} className="rounded border border-gray-200 p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-medium">
          {governorate} <span className="text-sm font-normal text-gray-500">— {zone.nameEn}</span>
        </h3>
        <span className="text-xs text-gray-600">
          {saved ? 'Saved box in use' : 'No box saved — no pin offered here'}
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-end gap-2 text-sm">
        {EDGES.map(({ key: edge, label }) => (
          <label key={edge} className="flex flex-col">
            <span className="text-xs text-gray-600">{label}</span>
            <input
              type="number"
              inputMode="decimal"
              step="0.00001"
              value={draft[edge]}
              aria-invalid={problems.some((p) => p.startsWith(edge)) || undefined}
              onChange={(event) => setDraft((previous) => ({ ...previous, [edge]: event.target.value }))}
              className="w-32 rounded border px-2 py-1"
            />
          </label>
        ))}
        <Button type="button" disabled={!valid || !changed || saving} onClick={() => save(numbers)}>
          Save
        </Button>
        {saved && (
          <Button type="button" variant="secondary" disabled={saving} onClick={() => save(null)}>
            Clear
          </Button>
        )}
      </div>
      {problems.length > 0 && (
        <ul data-pin-area-problems className="mt-2 list-disc ps-5 text-sm text-red-700">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
      {checks.length > 0 && (
        <p data-pin-area-landmarks className="mt-2 text-sm">
          Known places:{' '}
          {checks.map((check, index) => (
            <span key={check.name} className={check.inside ? 'text-green-700' : 'font-semibold text-red-700'}>
              {index > 0 && ', '}
              {check.name} {check.inside ? '✓ inside' : '✗ OUTSIDE'}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

function toDraft(area: PinArea | null): Record<keyof PinArea, string> {
  return { west: area ? String(area.west) : '', south: area ? String(area.south) : '', east: area ? String(area.east) : '', north: area ? String(area.north) : '' };
}
