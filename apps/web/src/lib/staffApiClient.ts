const API_URL = import.meta.env.VITE_API_URL;

// Mirrors adminApiClient.ts exactly, but structurally separate — a staff
// session lives in the fokak_staff_session cookie, never the same cookie
// admin uses (see modules/staff/hooks.ts). This client never reads,
// stores, or forwards a token itself.
export class StaffApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, message: string, body?: unknown) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function parseErrorBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

// Registered by StaffAuthProvider so ANY staff API call that comes back
// 401 — not just the initial GET /staff/me on mount — immediately flips
// the shared auth state to unauthenticated. Matters specifically for a
// session that expires mid-shift (the 16-hour TTL): without this, nothing
// re-checks auth state after the initial load, so the POS UI would keep
// showing whatever screen was open — with every subsequent action failing
// with a raw error — until the device happened to be reloaded.
let onUnauthorized: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorized = handler;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    credentials: 'include',
    // JSON Content-Type ONLY WITH A BODY (2026-09-29). Sent on a bodiless DELETE, Fastify refuses the request
      // with 400 before authentication or the route runs — so every admin delete (product, variant, box size,
      // shipping zone, setting) failed with "The request could not be understood", whatever it was deleting.
      headers: { ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
  });

  if (!response.ok) {
    if (response.status === 401) {
      onUnauthorized?.();
    }
    throw new StaffApiError(
      response.status,
      `Request to ${path} failed with ${response.status}`,
      await parseErrorBody(response),
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export const staffApiGet = <T,>(path: string): Promise<T> => request<T>(path);

export const staffApiPost = <T,>(path: string, body?: unknown): Promise<T> =>
  request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });
