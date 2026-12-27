import type {
  AskResponse,
  BallEvent,
  Bucket,
  ChatMessage,
  LeaderboardRow,
  PublicMatch,
  User,
  UserPrediction,
} from './types'

const TOKEN_KEY = 'krikbuzz_token'

let authToken: string | null = null

export function setAuthToken(token: string | null): void {
  authToken = token
  if (typeof window === 'undefined') return
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token)
    else window.localStorage.removeItem(TOKEN_KEY)
  } catch {
    // storage can be blocked (private mode); the in-memory token still works
  }
}

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export class ApiClientError extends Error {
  status: number
  code?: string
  retryAfterMs?: number
  category?: string

  constructor(message: string, status: number, code?: string, retryAfterMs?: number, category?: string) {
    super(message)
    this.name = 'ApiClientError'
    this.status = status
    this.code = code
    this.retryAfterMs = retryAfterMs
    this.category = category
  }
}

type RequestOptions = { method?: 'GET' | 'POST'; body?: unknown; auth?: boolean; signal?: AbortSignal }

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' }
  if (options.body !== undefined) headers['content-type'] = 'application/json'
  const token = options.auth === false ? null : authToken
  if (token) headers.authorization = `Bearer ${token}`

  let response: Response
  try {
    response = await fetch(path, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: 'no-store',
      signal: options.signal,
    })
  } catch {
    throw new ApiClientError('Network request failed — check your connection and try again.', 0, 'network')
  }

  const text = await response.text()
  let data: unknown = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = null
    }
  }

  if (!response.ok) {
    const body = data as { error?: string; code?: string; retryAfterMs?: number; category?: string } | null
    throw new ApiClientError(
      body?.error ?? `Request failed with status ${response.status}.`,
      response.status,
      body?.code,
      body?.retryAfterMs,
      body?.category,
    )
  }
  return data as T
}

const matchPath = (id: string) => `/api/matches/${encodeURIComponent(id)}`

export const api = {
  health: () => apiFetch<{ status: string }>('/api/health', { auth: false }),

  matches: () => apiFetch<{ matches: PublicMatch[] }>('/api/matches', { auth: false }),
  match: (id: string) => apiFetch<{ match: PublicMatch }>(matchPath(id), { auth: false }),
  ballsSince: (id: string, since: number) =>
    apiFetch<{ balls: BallEvent[] }>(`${matchPath(id)}/balls?since=${Math.max(0, Math.floor(since))}`, {
      auth: false,
    }),

  signup: (body: { email: string; name: string; password: string }) =>
    apiFetch<{ token: string; user: User }>('/api/auth/signup', { method: 'POST', body, auth: false }),
  login: (body: { email: string; password: string }) =>
    apiFetch<{ token: string; user: User }>('/api/auth/login', { method: 'POST', body, auth: false }),
  logout: () => apiFetch<null>('/api/auth/logout', { method: 'POST' }),
  me: () => apiFetch<{ user: User }>('/api/auth/me'),

  chat: (id: string, limit = 60) =>
    apiFetch<{ messages: ChatMessage[] }>(`${matchPath(id)}/chat?limit=${limit}`, { auth: false }),
  sendChat: (id: string, text: string) =>
    apiFetch<{ message: ChatMessage }>(`${matchPath(id)}/chat`, { method: 'POST', body: { text } }),

  ask: (id: string, question: string) =>
    apiFetch<AskResponse>(`${matchPath(id)}/ask`, { method: 'POST', body: { question }, auth: false }),

  leaderboard: (id: string) =>
    apiFetch<{ leaderboard: LeaderboardRow[]; me: LeaderboardRow | null }>(`${matchPath(id)}/leaderboard`, {
      auth: true,
    }),

  myPredictions: (id: string) =>
    apiFetch<{ cycle: number; predictions: UserPrediction[] }>(`${matchPath(id)}/predictions`),

  predict: (id: string, body: { innings: number; over: number; bucket: Bucket }) =>
    apiFetch<{ prediction: UserPrediction & { matchId: string; cycle: number } }>(`${matchPath(id)}/predictions`, {
      method: 'POST',
      body,
    }),

  simulate: (id: string, count = 1) =>
    apiFetch<{ ok: boolean; balls: BallEvent[]; phase: string }>(`${matchPath(id)}/simulate`, {
      method: 'POST',
      body: { count },
    }),
}

/**
 * Fetch the match snapshot; when the network is down, fall back to the copy the
 * service worker cached so the last scorecard stays readable offline.
 */
export async function fetchMatchWithOfflineFallback(
  id: string,
): Promise<{ match: PublicMatch; fromCache: boolean }> {
  try {
    const data = await api.match(id)
    return { match: data.match, fromCache: false }
  } catch (error) {
    if (error instanceof ApiClientError && error.code === 'network' && typeof caches !== 'undefined') {
      try {
        const cached = await caches.match(matchPath(id))
        if (cached) {
          const data = (await cached.json()) as { match: PublicMatch }
          return { match: data.match, fromCache: true }
        }
      } catch {
        // cache unavailable — fall through to the original error
      }
    }
    throw error
  }
}
