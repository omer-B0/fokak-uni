import { act, fireEvent, render, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { AdminConfirmProvider } from '../../../components/admin/ConfirmDialog';
import { AdminToastProvider } from '../../../components/admin/Toast';
import { adminApiPatch } from '../../../lib/adminApiClient';
import PinAreasEditor from '../PinAreasEditor';

vi.mock('../../../lib/adminApiClient', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/adminApiClient')>('../../../lib/adminApiClient');
  return { ...actual, adminApiPatch: vi.fn() };
});

// TWO GOVERNORATES ON ONE ZONE (found 2026-12-08: the owner saved Cairo, Giza and Alexandria in production and Cairo's
// box was gone). Saving one governorate's box must never remove another's on the same zone — however close the saves.
const CAIRO = { west: '31.15', south: '29.8', east: '31.85', north: '30.2' };
const GIZA = { west: '30.55', south: '29.55', east: '31.55', north: '30.4' };
type Zone = { id: string; nameEn: string; governorates: string[]; pinAreas: Record<string, unknown> | null };

function Page() {
  // The same state handling as ShippingZonesPage: a save replaces that zone's pinAreas with what the API returned.
  const [zones, setZones] = useState<Zone[]>([{ id: 'z1', nameEn: 'Cairo & Giza', governorates: ['Cairo', 'Giza'], pinAreas: null }]);
  return (
    <AdminToastProvider>
      <AdminConfirmProvider>
        <PinAreasEditor zones={zones as never} onSaved={(updated) => setZones((all) => all.map((z) => (z.id === updated.id ? { ...z, pinAreas: updated.pinAreas as never } : z)))} />
      </AdminConfirmProvider>
    </AdminToastProvider>
  );
}
const row = (g: string) => within(document.querySelector(`[data-pin-area="${g}"]`) as HTMLElement);
const type = (g: string, box: Record<string, string>) => {
  for (const [edge, value] of Object.entries(box)) fireEvent.change(row(g).getByLabelText(new RegExp(`^${edge}`, 'i')), { target: { value } });
};

// The API as it really answers both routes: PATCH /admin/shipping-zones/:id stores EXACTLY the map it is sent (the old
// editor's Save); PATCH …/:id/pin-area changes one governorate in what is stored at that moment (the editor's Save since
// 2026-12-08). The test fails against the old editor and passes against the new one.
function fakeServer(delayMs: number) {
  let stored: Record<string, unknown> | null = null;
  vi.mocked(adminApiPatch).mockReset().mockImplementation(async (url: string, body: unknown) => {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    if (url.endsWith('/pin-area')) {
      const { governorate, area } = body as { governorate: string; area: unknown };
      const next: Record<string, unknown> = { ...(stored ?? {}) };
      delete next[governorate];
      if (area) next[governorate] = area;
      stored = Object.keys(next).length > 0 ? next : null;
    } else {
      stored = (body as { pinAreas: Record<string, unknown> | null }).pinAreas;
    }
    return { id: 'z1', nameEn: 'Cairo & Giza', governorates: ['Cairo', 'Giza'], pinAreas: stored } as never;
  });
  return () => stored;
}

describe('saving one governorate never removes another on the same zone', () => {
  it('Cairo saved, then Giza saved after it finished: both kept', async () => {
    const stored = fakeServer(5);
    render(<Page />);
    type('Cairo', CAIRO);
    fireEvent.click(row('Cairo').getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(Object.keys(stored() ?? {})).toEqual(['Cairo']));
    type('Giza', GIZA);
    fireEvent.click(row('Giza').getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(Object.keys(stored() ?? {}).sort()).toEqual(['Cairo', 'Giza']));
  });

  it('Giza saved while Cairo\'s save is still on its way: both kept', async () => {
    const stored = fakeServer(50);
    render(<Page />);
    type('Cairo', CAIRO);
    type('Giza', GIZA);
    fireEvent.click(row('Cairo').getByRole('button', { name: 'Save' }));
    fireEvent.click(row('Giza').getByRole('button', { name: 'Save' }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
    expect(Object.keys(stored() ?? {}).sort()).toEqual(['Cairo', 'Giza']);
  });
});
