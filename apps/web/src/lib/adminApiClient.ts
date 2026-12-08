import { AdminApiError } from './adminApiError';
import { describeAdminError } from './adminErrors';

const API_URL = import.meta.env.VITE_API_URL;

// Re-exported so the many pages that already import it from here keep working.
export { AdminApiError };

// The admin session lives entirely in the httpOnly cookie the API sets on
// login — this client never reads, stores, or forwards a token itself
// (nothing admin-related ever touches localStorage). `credentials: 'include'`
// is what makes the browser send/receive that cookie across the
// api:3000 / web:5173 origin split in dev.

async function parseErrorBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

// Registered by AdminAuthProvider so ANY admin API call that comes back
// 401 — not just the initial GET /admin/me on mount — immediately flips
// the shared auth state to unauthenticated. Mirrors the identical hook in
// staffApiClient.ts (added first for the POS, where the shorter 16-hour
// session made the gap show up sooner) — an admin session being revoked
// or expiring mid-use has the same problem: without this, nothing
// re-checks auth state after the initial load, so every open admin page
// would just show its own generic "couldn't load" error with no way back
// to /admin/login.
let onUnauthorized: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorized = handler;
}

// EVERY FAILED WRITE REPORTS ITSELF, whether or not the calling page remembered to handle it.
//
// This exists because a refused save used to be able to look exactly like a successful one: some
// pages showed a banner at the top that an admin editing a field far down the page never saw, and a
// CORS preflight refusal makes `fetch` reject with no response at all, which every per-page
// `catch` treated as a generic shrug. The image-URL pass in September 2026 "succeeded" that way and
// production kept the old values.
//
// Registered once by AdminLayout. Pages keep their own error handling — this is the floor beneath
// it, not a replacement, and it deliberately fires for writes only: a failed GET has a visible
// consequence (the page does not render) while a failed write does not.
let onWriteFailure: ((message: string) => void) | null = null;

export function setWriteFailureHandler(handler: ((message: string) => void) | null): void {
  onWriteFailure = handler;
}

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const isWrite = WRITE_METHODS.has((options.method ?? 'GET').toUpperCase());

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      credentials: 'include',
      // JSON Content-Type ONLY WITH A BODY (2026-09-29). Sent on a bodiless DELETE, Fastify refuses the request
      // with 400 before authentication or the route runs — so every admin delete (product, variant, box size,
      // shipping zone, setting) failed with "The request could not be understood", whatever it was deleting.
      headers: { ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
    });
  } catch (networkError) {
    // fetch rejected: offline, DNS, or a CORS preflight the browser refused. There is no response
    // to read, so nothing downstream can tell this from any other failure — report it here.
    if (isWrite) onWriteFailure?.(describeAdminError(networkError, 'Could not reach the API. Nothing was saved.'));
    throw networkError;
  }

  if (!response.ok) {
    if (response.status === 401) {
      onUnauthorized?.();
    }
    const error = new AdminApiError(
      response.status,
      `Request to ${path} failed with ${response.status}`,
      await parseErrorBody(response),
    );
    if (isWrite) onWriteFailure?.(describeAdminError(error, 'That did not save.'));
    throw error;
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export const adminApiGet = <T,>(path: string): Promise<T> => request<T>(path);

export const adminApiPost = <T,>(path: string, body?: unknown): Promise<T> =>
  request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });

export const adminApiPatch = <T,>(path: string, body: unknown): Promise<T> =>
  request<T>(path, { method: 'PATCH', body: JSON.stringify(body) });

export const adminApiPut = <T,>(path: string, body: unknown): Promise<T> =>
  request<T>(path, { method: 'PUT', body: JSON.stringify(body) });

export const adminApiDelete = <T,>(path: string): Promise<T> => request<T>(path, { method: 'DELETE' });
