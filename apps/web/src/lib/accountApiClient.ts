const API_URL = import.meta.env.VITE_API_URL;

// The customer session lives entirely in the HttpOnly cookie the API sets at sign-in. This client
// never reads, stores or forwards a token, and nothing customer-auth-related ever touches
// localStorage — the same rule the admin and staff clients follow. `credentials: 'include'` is what
// makes the browser send that cookie across the api / web origin split in development.
//
// The API also accepts `Authorization: Bearer` for a future native app. A BROWSER MUST NOT USE THAT
// PATH: a token JavaScript can read is a token a script on the page can steal, which is the whole
// reason the cookie is HttpOnly. The bearer transport exists for a client that has a keychain.
export class AccountApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly body: unknown;

  constructor(status: number, message: string, body?: unknown) {
    super(message);
    this.status = status;
    this.body = body;
    const envelope = body as { error?: { code?: unknown } } | undefined;
    this.code = typeof envelope?.error?.code === 'string' ? envelope.error.code : null;
  }
}

async function parseErrorBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

// Registered by CustomerAuthProvider so ANY account call that comes back 401 — not only the initial
// check on mount — flips the shared auth state, the same hook the admin and staff clients carry.
// Without it a session that expires while an account page is open shows that page's generic error
// with no way back to sign-in.
let onUnauthorized: (() => void) | null = null;

export function setAccountUnauthorizedHandler(handler: (() => void) | null): void {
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
    if (response.status === 401) onUnauthorized?.();
    throw new AccountApiError(
      response.status,
      `Request to ${path} failed with ${response.status}`,
      await parseErrorBody(response),
    );
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const accountApiGet = <T,>(path: string): Promise<T> => request<T>(path);

export const accountApiPost = <T,>(path: string, body?: unknown): Promise<T> =>
  request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });

export const accountApiPatch = <T,>(path: string, body: unknown): Promise<T> =>
  request<T>(path, { method: 'PATCH', body: JSON.stringify(body) });

export const accountApiDelete = <T,>(path: string): Promise<T> => request<T>(path, { method: 'DELETE' });
