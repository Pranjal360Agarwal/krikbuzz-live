import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import { config } from './config'
import { query } from './db'
import { ApiError } from './http'

export type UserRole = 'fan' | 'admin'
export type PublicUser = { id: string; email: string; name: string; role: UserRole; createdAt: string }

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: PublicUser
    }
  }
}

type UserRow = {
  id: string
  email: string
  name: string
  role: UserRole
  password_hash: string
  created_at: Date
}

function toPublicUser(row: Pick<UserRow, 'id' | 'email' | 'name' | 'role' | 'created_at'>): PublicUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    createdAt: new Date(row.created_at).toISOString(),
  }
}

function hashPassword(password: string): string {
  const salt = randomBytes(16)
  const derived = scryptSync(password, salt, 64)
  return `scrypt:${salt.toString('hex')}:${derived.toString('hex')}`
}

function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':')
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false
  try {
    const salt = Buffer.from(parts[1], 'hex')
    const expected = Buffer.from(parts[2], 'hex')
    const actual = scryptSync(password, salt, expected.length)
    return expected.length === actual.length && timingSafeEqual(expected, actual)
  } catch {
    return false
  }
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

async function createSession(userId: string): Promise<string> {
  const token = `kb_${randomBytes(32).toString('base64url')}`
  const expiresAt = new Date(Date.now() + config.sessionTtlMs)
  await query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [
    hashToken(token),
    userId,
    expiresAt,
  ])
  return token
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export async function createUser(input: {
  email: string
  name: string
  password: string
  role?: UserRole
}): Promise<{ token: string; user: PublicUser }> {
  const email = normalizeEmail(input.email)
  const existing = await query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email])
  if (existing.length > 0) {
    throw new ApiError(409, 'An account with this email already exists.', { code: 'email_taken' })
  }
  const id = randomUUID()
  try {
    const rows = await query<UserRow>(
      `INSERT INTO users (id, email, name, password_hash, role) VALUES ($1, $2, $3, $4, $5)
       RETURNING id, email, name, role, password_hash, created_at`,
      [id, email, input.name.trim(), hashPassword(input.password), input.role ?? 'fan'],
    )
    const token = await createSession(id)
    return { token, user: toPublicUser(rows[0]) }
  } catch (error) {
    if (typeof error === 'object' && error && 'code' in error && (error as { code?: string }).code === '23505') {
      throw new ApiError(409, 'An account with this email already exists.', { code: 'email_taken' })
    }
    throw error
  }
}

export async function loginUser(emailInput: string, password: string): Promise<{ token: string; user: PublicUser }> {
  const email = normalizeEmail(emailInput)
  const rows = await query<UserRow>(
    'SELECT id, email, name, role, password_hash, created_at FROM users WHERE email = $1',
    [email],
  )
  const row = rows[0]
  if (!row || !verifyPassword(password, row.password_hash)) {
    throw new ApiError(401, 'Invalid email or password.', { code: 'invalid_credentials' })
  }
  const token = await createSession(row.id)
  return { token, user: toPublicUser(row) }
}

export async function revokeSession(token: string): Promise<void> {
  await query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)])
}

export async function userFromToken(token: string): Promise<PublicUser | null> {
  if (!token) return null
  const rows = await query<UserRow & { expires_at: Date }>(
    `SELECT u.id, u.email, u.name, u.role, u.created_at, s.expires_at
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1`,
    [hashToken(token)],
  )
  const row = rows[0]
  if (!row) return null
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)])
    return null
  }
  return toPublicUser(row)
}

export function bearerToken(req: Request): string | null {
  const header = req.headers.authorization
  if (!header) return null
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  return match ? match[1].trim() : null
}

export async function attachUser(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = bearerToken(req)
    if (token) {
      req.user = (await userFromToken(token)) ?? undefined
    }
  } catch (error) {
    console.error('[Krikbuzz][auth] attachUser failed:', (error as Error).message)
  }
  next()
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Sign in to continue.', code: 'unauthorized' })
    return
  }
  next()
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Sign in to continue.', code: 'unauthorized' })
    return
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({ error: 'Admin role required.', code: 'forbidden' })
    return
  }
  next()
}

export async function seedUsers(): Promise<void> {
  for (const seed of [
    { ...config.admin, role: 'admin' as const },
    { ...config.demoFan, role: 'fan' as const },
  ]) {
    const email = normalizeEmail(seed.email)
    const existing = await query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email])
    if (existing.length > 0) continue
    await query(
      `INSERT INTO users (id, email, name, password_hash, role) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO NOTHING`,
      [randomUUID(), email, seed.name, hashPassword(seed.password), seed.role],
    )
  }
}
