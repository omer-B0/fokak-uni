import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminToastProvider, useAdminToast } from '../../../components/admin/Toast';
import { adminApiPatch } from '../../../lib/adminApiClient';

// A REFUSED ADMIN WRITE MUST NEVER LOOK LIKE A SUCCESSFUL ONE.
//
// This is not hypothetical. The admin image-URL pass in September 2026 appeared to go through and
// production kept the old values: the write was refused because of the hostname the admin panel was
// being served from, and nothing on screen said so in a way the person could act on.
//
// Two things make that impossible now, and both are asserted here:
//   1. the API CLIENT reports every failed write itself, so a page that forgets to handle one
//      cannot swallow it — including the case where `fetch` rejects outright (a refused CORS
//      preflight), where there is no response for a page to inspect;
//   2. an error toast does NOT disappear on its own. One that vanishes after three seconds is one
//      nobody read.

function Harness() {
  const toast = useAdminToast();
  return (
    <div>
      <button
        type="button"
        onClick={() => {
          // Deliberately NOT handled: this is a page that forgot.
          void adminApiPatch('/admin/products/x', { imageUrl: '/products/new.webp' }).catch(() => {});
        }}
      >
        save
      </button>
      <button type="button" onClick={() => toast.success('Saved.')}>
        succeed
      </button>
    </div>
  );
}

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a refused admin write is never silent', () => {
  it('names the CAUSE and says nothing was saved when the origin is refused', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    fetchMock.mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ error: { code: 'FORBIDDEN_ORIGIN', message: 'This origin is not allowed to make this request' } }),
    });
    render(
      <AdminToastProvider>
        <Harness />
      </AdminToastProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'save' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('refused this save');
    expect(alert.textContent).toContain('fokak.net/admin');
    expect(alert.textContent).toContain('nothing was saved');
  });

  it('reports a CORS/network rejection, where there is no response at all to read', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    render(
      <AdminToastProvider>
        <Harness />
      </AdminToastProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'save' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Could not reach the API');
    // It cannot know whether the request reached the server, so it never claims nothing was saved.
    expect(alert.textContent).not.toMatch(/nothing was saved/i);
    expect(alert.textContent).toContain('reload the page and check');
  });

  it('keeps the error on screen, while a success toast still clears itself', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    fetchMock.mockResolvedValue({ ok: false, status: 403, json: async () => ({ error: { code: 'FORBIDDEN_ORIGIN' } }) });
    render(
      <AdminToastProvider>
        <Harness />
      </AdminToastProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'save' }));
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'succeed' }));
    expect(screen.getByRole('status').textContent).toContain('Saved.');

    vi.advanceTimersByTime(10_000);
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    // The error is still there. That is the point.
    expect(screen.getByRole('alert')).toBeTruthy();
  });
});
