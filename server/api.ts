import express, { type NextFunction, type Request, type Response } from 'express'
import { z } from 'zod'
import type { AiService } from './ai'
import {
  attachUser,
  bearerToken,
  createUser,
  loginUser,
  requireAdmin,
  requireAuth,
  revokeSession,
} from './auth'
import { config } from './config'
import { query, withTransaction } from './db'
import {
  BUCKETS,
  checkPredictionAllowed,
  type BallEvent,
  type Bucket,
  type LiveState,
} from './domain'
import type { MatchEngine } from './engine'
import { ApiError, asyncHandler, clientIp, createRateLimiter } from './http'
import type { Hub } from './hub'
import {
  answerFromFacts,
  buildFacts,
  moderationMessage,
  rulesModeration,
} from './insights'
import {
  buildMatchPayload,
  getLeaderboard,
  getMatchRow,
  getOverTotals,
  getRecentBalls,
  type MatchRow,
} from './store'

type Deps = {
  engine: Pick<MatchEngine, 'simulatorActive' | 'simulate'>
  hub: Pick<Hub, 'clientCount' | 'broadcast'>
  ai: AiService
}

const emailSchema = z
  .string()
  .trim()
  .min(3, 'Enter a valid email address.')
  .max(254, 'Email is too long.')
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email address.')

const signupSchema = z.object({
  email: emailSchema,
  name: z.string().trim().min(1, 'Name is required.').max(60, 'Name is too long (60 characters max).'),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(200, 'Password is too long.'),
})

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required.').max(200),
})

const predictionSchema = z.object({
  innings: z.number().int('Innings must be a whole number.'),
  over: z.number().int('Over must be a whole number.'),
  bucket: z.enum(BUCKETS, 'Bucket must be one of 0-5, 6-10 or 11+.'),
})

const chatSchema = z.object({
  text: z.string().trim().min(1, 'Message cannot be empty.').max(280, 'Message is too long (280 characters max).'),
})

const askSchema = z.object({
  question: z
    .string()
    .trim()
    .min(2, 'Ask a slightly longer question.')
    .max(500, 'Question is too long (500 characters max).'),
})

const simulateSchema = z.object({ count: z.number().int().min(1).max(25).optional() })

function parseBody<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data ?? {})
  if (!result.success) {
    const issue = result.error.issues[0]
    throw new ApiError(400, issue?.message ?? 'Invalid request body.', {
      code: 'validation_error',
      extra: { issues: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) },
    })
  }
  return result.data
}

function parseSince(raw: unknown): number {
  const value = Number(raw ?? 0)
  if (!Number.isFinite(value) || value < 0) return 0
  return Math.floor(value)
}

export function createApiRouter(deps: Deps): express.Router {
  const { engine, hub, ai } = deps
  const router = express.Router()

  router.use(express.json({ limit: '32kb' }))
  router.use(attachUser)

  const authLimiter = createRateLimiter({
    max: 60,
    windowMs: 60_000,
    key: (req) => `auth:${clientIp(req)}`,
  })
  const askLimiter = createRateLimiter({
    max: 60,
    windowMs: 60_000,
    key: (req) => `ask:${req.user?.id ?? clientIp(req)}`,
  })

  // Chat: sliding window per user (5 accepted messages per 10 seconds)
  const chatHits = new Map<string, number[]>()
  function checkChatRate(userId: string): { ok: true } | { ok: false; retryAfterMs: number } {
    const now = Date.now()
    const windowMs = config.chatRateLimit.windowMs
    const recent = (chatHits.get(userId) ?? []).filter((t) => now - t < windowMs)
    if (recent.length >= config.chatRateLimit.max) {
      chatHits.set(userId, recent)
      return { ok: false, retryAfterMs: Math.max(100, recent[0] + windowMs - now) }
    }
    recent.push(now)
    chatHits.set(userId, recent)
    if (chatHits.size > 5000) {
      for (const [key, hits] of chatHits) {
        if (hits.every((t) => now - t > windowMs)) chatHits.delete(key)
      }
    }
    return { ok: true }
  }

  async function requireMatch(matchId: string): Promise<MatchRow> {
    const row = await getMatchRow(matchId)
    if (!row) throw new ApiError(404, 'Match not found.', { code: 'match_not_found' })
    return row
  }

  // -------------------------------------------------------------------------
  // Health
  // -------------------------------------------------------------------------

  router.get(
    '/health',
    asyncHandler(async (_req, res) => {
      const lease = await query<{ active: boolean }>(
        'SELECT lease_owner IS NOT NULL AND lease_until > now() AS active FROM matches WHERE id = $1',
        [config.demoMatchId],
      )
      res.json({
        status: 'ok',
        time: new Date().toISOString(),
        simulator: lease[0]?.active ?? engine.simulatorActive,
        ai: ai.available() ? 'gateway' : 'rule-fallback',
        connections: hub.clientCount(),
      })
    }),
  )

  // -------------------------------------------------------------------------
  // Auth
  // -------------------------------------------------------------------------

  router.post(
    '/auth/signup',
    authLimiter,
    asyncHandler(async (req, res) => {
      const body = parseBody(signupSchema, req.body)
      const result = await createUser({ email: body.email, name: body.name, password: body.password, role: 'fan' })
      res.status(201).json(result)
    }),
  )

  router.post(
    '/auth/login',
    authLimiter,
    asyncHandler(async (req, res) => {
      const body = parseBody(loginSchema, req.body)
      const result = await loginUser(body.email, body.password)
      res.json(result)
    }),
  )

  router.post(
    '/auth/logout',
    asyncHandler(async (req, res) => {
      const token = bearerToken(req)
      if (token) await revokeSession(token)
      res.status(204).end()
    }),
  )

  router.get('/auth/me', (req: Request, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Not signed in.', code: 'unauthorized' })
      return
    }
    res.json({ user: req.user })
  })

  // -------------------------------------------------------------------------
  // Matches
  // -------------------------------------------------------------------------

  router.get(
    '/matches',
    asyncHandler(async (_req, res) => {
      const rows = await query<MatchRow>('SELECT id, name, status, cycle, next_seq, state FROM matches ORDER BY id ASC')
      const matches = []
      for (const row of rows) {
        if (!row.state || typeof row.state !== 'object' || !('current' in row.state)) continue
        matches.push(await buildMatchPayload(row))
      }
      matches.sort((a, b) => (a.id === config.demoMatchId ? -1 : b.id === config.demoMatchId ? 1 : 0))
      res.json({ matches })
    }),
  )

  router.get(
    '/matches/:id',
    asyncHandler(async (req, res) => {
      const row = await requireMatch(String(req.params.id))
      res.json({ match: await buildMatchPayload(row) })
    }),
  )

  router.get(
    '/matches/:id/balls',
    asyncHandler(async (req, res) => {
      const matchId = String(req.params.id)
      await requireMatch(matchId)
      const since = parseSince(req.query.since)
      const limitRaw = Number(req.query.limit)
      const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(Math.floor(limitRaw), 2000) : null

      const rows = limit
        ? await query<{ payload: BallEvent; commentary: string | null; commentary_source: 'ai' | 'rules' | null }>(
            `SELECT payload, commentary, commentary_source FROM balls
             WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC LIMIT $3`,
            [matchId, since, limit],
          )
        : await query<{ payload: BallEvent; commentary: string | null; commentary_source: 'ai' | 'rules' | null }>(
            `SELECT payload, commentary, commentary_source FROM balls
             WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC`,
            [matchId, since],
          )

      const balls = rows.map((row) => ({
        ...row.payload,
        type: 'ball' as const,
        commentary: row.commentary,
        commentarySource: row.commentary_source,
      }))
      res.json({ balls })
    }),
  )

  // -------------------------------------------------------------------------
  // Predictions
  // -------------------------------------------------------------------------

  router.get(
    '/matches/:id/predictions',
    requireAuth,
    asyncHandler(async (req, res) => {
      const row = await requireMatch(String(req.params.id))
      const user = req.user!
      const rows = await query<{
        id: string
        cycle: number
        innings: number
        over: number
        bucket: string
        points: number | null
        settled: boolean
        actual_runs: number | null
        created_at: Date
      }>(
        `SELECT id, cycle, innings, over, bucket, points, settled, actual_runs, created_at
         FROM predictions WHERE match_id = $1 AND user_id = $2 AND cycle = $3
         ORDER BY innings ASC, over ASC`,
        [row.id, user.id, row.state.cycle],
      )
      res.json({
        cycle: row.state.cycle,
        predictions: rows.map((p) => ({
          id: Number(p.id),
          innings: p.innings,
          over: p.over,
          bucket: p.bucket,
          points: p.points,
          settled: p.settled,
          actualRuns: p.actual_runs,
          createdAt: new Date(p.created_at).toISOString(),
        })),
      })
    }),
  )

  router.post(
    '/matches/:id/predictions',
    requireAuth,
    asyncHandler(async (req, res) => {
      const matchId = String(req.params.id)
      const user = req.user!
      const body = parseBody(predictionSchema, req.body)
      const over = body.over === 0 ? 1 : body.over

      const created = await withTransaction(async (client) => {
        // Lock the match row so a ball commit cannot slip in between the window check and the insert.
        const matchRes = await client.query<{ state: LiveState }>(
          'SELECT state FROM matches WHERE id = $1 FOR SHARE',
          [matchId],
        )
        const row = matchRes.rows[0]
        if (!row) throw new ApiError(404, 'Match not found.', { code: 'match_not_found' })
        const state = row.state
        const check = checkPredictionAllowed(state, body.innings, over)
        if (!check.ok) throw new ApiError(check.status, check.message, { code: check.code })

        const dup = await client.query(
          'SELECT 1 FROM predictions WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4 AND user_id = $5',
          [matchId, state.cycle, body.innings, over, user.id],
        )
        if (dup.rows.length > 0) {
          throw new ApiError(409, 'You already predicted this over.', { code: 'already_predicted' })
        }
        try {
          const inserted = await client.query<{ id: string; created_at: Date }>(
            `INSERT INTO predictions (match_id, cycle, innings, over, user_id, bucket)
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, created_at`,
            [matchId, state.cycle, body.innings, over, user.id, body.bucket],
          )
          return {
            id: Number(inserted.rows[0].id),
            cycle: state.cycle,
            createdAt: new Date(inserted.rows[0].created_at).toISOString(),
          }
        } catch (error) {
          if ((error as { code?: string }).code === '23505') {
            throw new ApiError(409, 'You already predicted this over.', { code: 'already_predicted' })
          }
          throw error
        }
      })

      res.status(201).json({
        prediction: {
          id: created.id,
          matchId,
          cycle: created.cycle,
          innings: body.innings,
          over,
          bucket: body.bucket,
          points: null,
          settled: false,
          actualRuns: null,
          createdAt: created.createdAt,
        },
      })
    }),
  )

  router.get(
    '/matches/:id/leaderboard',
    asyncHandler(async (req, res) => {
      const row = await requireMatch(String(req.params.id))
      const leaderboard = await getLeaderboard(row.id)
      const me = req.user ? leaderboard.find((entry) => entry.userId === req.user!.id) ?? null : null
      res.json({ leaderboard: leaderboard.slice(0, 25), me })
    }),
  )

  // -------------------------------------------------------------------------
  // Chat
  // -------------------------------------------------------------------------

  router.get(
    '/matches/:id/chat',
    asyncHandler(async (req, res) => {
      const matchId = String(req.params.id)
      await requireMatch(matchId)
      const limitRaw = Number(req.query.limit)
      const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(Math.floor(limitRaw), 100) : 50
      const rows = await query<{ id: string; user_id: string; name: string; text: string; created_at: Date }>(
        `SELECT id, user_id, name, text, created_at FROM chat_messages
         WHERE match_id = $1 ORDER BY id DESC LIMIT $2`,
        [matchId, limit],
      )
      const messages = rows
        .slice()
        .reverse()
        .map((row) => ({
          id: Number(row.id),
          matchId,
          userId: row.user_id,
          name: row.name,
          text: row.text,
          createdAt: new Date(row.created_at).toISOString(),
        }))
      res.json({ messages })
    }),
  )

  router.post(
    '/matches/:id/chat',
    requireAuth,
    asyncHandler(async (req, res) => {
      const matchId = String(req.params.id)
      const user = req.user!
      const body = parseBody(chatSchema, req.body)
      await requireMatch(matchId)

      // Layer 1: deterministic rule moderation (always available, zero latency)
      const ruleVerdict = rulesModeration(body.text)
      if (!ruleVerdict.allowed) {
        throw new ApiError(422, moderationMessage(ruleVerdict.category), {
          code: 'moderation_blocked',
          extra: { category: ruleVerdict.category },
        })
      }

      // Rate limit (5 accepted messages / 10s per user)
      const rate = checkChatRate(user.id)
      if (!rate.ok) {
        res.setHeader('Retry-After', Math.ceil(rate.retryAfterMs / 1000))
        res.status(429).json({
          error: 'Slow down — you can send 5 messages every 10 seconds.',
          code: 'rate_limited',
          retryAfterMs: rate.retryAfterMs,
        })
        return
      }

      // Layer 2: LLM moderation when the AI Gateway is reachable
      const aiVerdict = await ai.moderateWithAi(body.text)
      if (aiVerdict?.blocked) {
        throw new ApiError(422, moderationMessage(aiVerdict.category), {
          code: 'moderation_blocked',
          extra: { category: aiVerdict.category },
        })
      }

      const inserted = await query<{ id: string; created_at: Date }>(
        `INSERT INTO chat_messages (match_id, user_id, name, text) VALUES ($1, $2, $3, $4)
         RETURNING id, created_at`,
        [matchId, user.id, user.name, body.text],
      )
      const message = {
        id: Number(inserted[0].id),
        matchId,
        userId: user.id,
        name: user.name,
        text: body.text,
        createdAt: new Date(inserted[0].created_at).toISOString(),
      }
      hub.broadcast(matchId, { type: 'chat', message })
      res.status(201).json({ message })
    }),
  )

  // -------------------------------------------------------------------------
  // Ask the match (grounded Q&A)
  // -------------------------------------------------------------------------

  router.post(
    '/matches/:id/ask',
    askLimiter,
    asyncHandler(async (req, res) => {
      const matchId = String(req.params.id)
      const body = parseBody(askSchema, req.body)
      const row = await requireMatch(matchId)

      const payload = await buildMatchPayload(row)
      const [recentBalls, leaderboard, overTotals] = await Promise.all([
        getRecentBalls(matchId, row.state.cycle, 8),
        getLeaderboard(matchId),
        getOverTotals(matchId, row.state.cycle),
      ])
      const facts = buildFacts({ match: payload, recentBalls, leaderboard, overTotals })

      // Deterministic answers are computed straight from the match facts
      const ruleAnswer = answerFromFacts(body.question, facts)
      if (ruleAnswer) {
        res.json({
          answer: ruleAnswer.answer,
          source: 'rules',
          grounded: true,
          refused: false,
          intent: ruleAnswer.intent,
        })
        return
      }

      // Anything else goes to the LLM with the facts and a strict grounding guard
      const answer = await ai.answer(body.question, facts)
      res.json(answer)
    }),
  )

  // -------------------------------------------------------------------------
  // Admin: force deliveries immediately (demo / test hook)
  // -------------------------------------------------------------------------

  router.post(
    '/matches/:id/simulate',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const matchId = String(req.params.id)
      const body = parseBody(simulateSchema, req.body)
      await requireMatch(matchId)
      const result = await engine.simulate(matchId, body.count ?? 1)
      res.json({ ok: true, balls: result.balls, phase: result.phase })
    }),
  )

  // -------------------------------------------------------------------------
  // Fallbacks
  // -------------------------------------------------------------------------

  router.use((req: Request, res: Response) => {
    res.status(404).json({ error: `No API route for ${req.method} ${req.path}.`, code: 'not_found' })
  })

  router.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return
    if (error instanceof ApiError) {
      res.status(error.status).json({ error: error.message, code: error.code, ...(error.extra ?? {}) })
      return
    }
    const maybeBodyError = error as { type?: string; status?: number }
    if (maybeBodyError?.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Request body is not valid JSON.', code: 'invalid_json' })
      return
    }
    if (maybeBodyError?.type === 'entity.too.large') {
      res.status(413).json({ error: 'Request body is too large.', code: 'too_large' })
      return
    }
    console.error('[Krikbuzz][api] unhandled error:', error)
    res.status(500).json({ error: 'Something went wrong on the server.', code: 'internal_error' })
  })

  return router
}
