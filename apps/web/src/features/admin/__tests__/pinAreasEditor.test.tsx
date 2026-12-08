import { fireEvent, render, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AdminConfirmProvider } from '../../../components/admin/ConfirmDialog';
import { AdminToastProvider } from '../../../components/admin/Toast';
import PinAreasEditor from '../PinAreasEditor';

vi.mock('../../../lib/adminApiClient', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/adminApiClient')>('../../../lib/adminApiClient');
  return { ...actual, adminApiPatch: vi.fn() };
});

// THE PIN-BOX FIELD, HARD TO GET WRONG (owner, 2026-12-01): the API's own rules run as you type, and the known places
// show which the box contains — a transposed digit is visible before a customer meets it.
const ZONE = { id: 'z1', nameEn: 'Cairo & Giza', governorates: ['Cairo', 'Giza'], pinAreas: null };
function renderEditor() {
  render(
    <AdminToastProvider>
      <AdminConfirmProvider>
        <PinAreasEditor zones={[ZONE]} onSaved={() => undefined} />
      </AdminConfirmProvider>
    </AdminToastProvider>,
  );
  return within(document.querySelector('[data-pin-area="Cairo"]') as HTMLElement);
}
const type = (row: ReturnType<typeof renderEditor>, box: Record<string, number | string>) => {
  for (const [edge, value] of Object.entries(box)) {
    fireEvent.change(row.getByLabelText(new RegExp(`^${edge}`, 'i')), { target: { value: String(value) } });
  }
};

describe('Admin → Shipping zones: delivery pin areas', () => {
  it('a governorate with no saved box says no pin is offered — Giza exactly like Cairo, nothing built in', () => {
    renderEditor();
    expect(within(document.querySelector('[data-pin-area="Giza"]') as HTMLElement).getByText(/no pin offered here/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/built-in/i);
    expect(within(document.querySelector('[data-pin-area="Cairo"]') as HTMLElement).getByText(/no pin offered here/)).toBeTruthy();
  });

  it('a good box: every known place inside, Save on', () => {
    const row = renderEditor();
    type(row, { west: 31.15, south: 29.8, east: 31.85, north: 30.2 });
    expect(row.getByText(/Madinaty ✓ inside/)).toBeTruthy();
    expect(row.getByText(/Shorouk ✓ inside/)).toBeTruthy();
    expect(row.getByText(/New Cairo ✓ inside/)).toBeTruthy();
    expect(row.getByRole('button', { name: 'Save' })).not.toBeDisabled();
  });

  it('a transposed digit (east 31.58 for 31.85) names the places it leaves OUT', () => {
    const row = renderEditor();
    type(row, { west: 31.15, south: 29.8, east: 31.58, north: 30.2 });
    expect(row.getByText(/Madinaty ✗ OUTSIDE/)).toBeTruthy();
    expect(row.getByText(/Shorouk ✗ OUTSIDE/)).toBeTruthy();
  });

  it.each([
    ['west and east swapped', { west: 31.85, south: 29.8, east: 31.15, north: 30.2 }, /east must be greater than west/],
    ['south and north swapped', { west: 31.15, south: 30.2, east: 31.85, north: 29.8 }, /north must be greater than south/],
    ['outside Egypt', { west: 31.15, south: 29.8, east: 38.5, north: 30.2 }, /inside Egypt/],
  ])('%s: says why, and Save stays off', (_, box, message) => {
    const row = renderEditor();
    type(row, box);
    expect(row.getByText(message)).toBeTruthy();
    expect(row.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});
