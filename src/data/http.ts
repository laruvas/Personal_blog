// Shared HTTP layer for the REST API.
// - Holds the current JWT in a module-level var (set by AuthContext).
// - Wraps fetch so every request automatically sends Authorization: Bearer <token>.
// - On 401, clears the token and dispatches `auth:expired` so AuthContext can
//   force a logout + redirect. UI code never has to handle this case manually.

export const BASE_URL = 'http://localhost:3001'

/** Auth-expired browser event name — listened to by AuthContext. */
export const AUTH_EXPIRED_EVENT = 'slottr:auth-expired'

let currentToken: string | null = null

/** Called by AuthContext whenever the session changes. */
export function setAuthToken(token: string | null): void {
  currentToken = token
}

/** Read-only accessor — useful for debugging / tests. */
export function getAuthToken(): string | null {
  return currentToken
}

/** Thrown by apiFetch when the server returns a non-2xx response. */
export class HttpError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message)
    this.name = 'HttpError'
  }
}

interface ApiFetchOptions extends Omit<RequestInit, 'body' | 'headers'> {
  /** Plain object will be JSON.stringified and Content-Type set automatically. */
  json?: unknown
  /** Extra headers to merge. */
  headers?: Record<string, string>
  /** If true, skip global 401 handling (used by /login and /register). */
  skipAuthRedirect?: boolean
}

/** Best-effort error message extraction. Server may return plain text or JSON. */
async function readErrorMessage(res: Response): Promise<string> {
  try {
    const body = await res.text()
    if (!body) return `Request failed (${res.status})`
    // Strip surrounding quotes from json-server-auth string responses.
    const stripped = body.replace(/^"|"$/g, '')
    // Try to surface .message from a JSON error body.
    try {
      const parsed = JSON.parse(body) as { message?: string; error?: string }
      return parsed.message || parsed.error || stripped || `Request failed (${res.status})`
    } catch {
      return stripped || `Request failed (${res.status})`
    }
  } catch {
    return `Request failed (${res.status})`
  }
}

/**
 * Core fetch wrapper. Attaches Bearer token, JSON body, and centralised error handling.
 * Returns parsed JSON for 2xx responses; throws HttpError otherwise.
 */
export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const { json, headers: extraHeaders, skipAuthRedirect, ...rest } = options

  const headers: Record<string, string> = { ...(extraHeaders || {}) }
  let body: BodyInit | undefined
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(json)
  }
  if (currentToken) {
    headers['Authorization'] = `Bearer ${currentToken}`
  }

  const res = await fetch(`${BASE_URL}${path}`, { ...rest, headers, body })

  if (res.status === 401 && !skipAuthRedirect) {
    // Token rejected by server — wipe local state and let AuthContext react.
    // hadToken distinguishes "session expired" (show toast) from "no token at all"
    // (silent — user just hasn't logged in yet).
    const hadToken = currentToken !== null
    currentToken = null
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT, { detail: { hadToken } }))
    }
  }

  if (!res.ok) {
    throw new HttpError(await readErrorMessage(res), res.status)
  }

  // 204 No Content — nothing to parse.
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}
