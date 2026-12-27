import { randomUUID } from 'node:crypto'
import type { AiService } from './ai'
import { config } from './config'
import { query, withTransaction } from './db'
import {
  createInningsState,
  createMatchState,
  playDelivery,
  pointsFor,
  runsToBucket,
  toScorecard,
  type BallEvent,
  type Bucket,
  type LiveState,
  type ScorecardInnings,
} from './domain'
import { ApiError } from './http'
import type { EventPublisher, OutboundEvent } from './hub'
import { getLeaderboard, getMatchRow, matchMeta, type MatchRow } from './store'

export type SettledPrediction = {
  predictionId: number
  userId: string
  bucket: string
  points: number
  exact: boolean
}

export type SimulateResult = { balls: BallEvent[]; phase: string }

const LEASE_TTL_MS = 8000
const HEARTBEAT_MS = 2500

/**
 * Simulates the demo match, one delivery per tick.
 *
 * Scaling note: only the instance holding the row lease on `matches` (renewed every
 * heartbeat and inside every ball transaction) simulates. A second instance stands by
 * and takes over automatically when the lease expires. Fans scale horizontally because
 * every instance serves reads, the API and the WebSocket hub from the same scorebook.
 */
export class MatchEngine {
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private queue: Promise<unknown> = Promise.resolve()
  private heartbeat: ReturnType<typeof setInterval> | null = null
  private hasLease = false
  private stopped = false
  private readonly instanceId = `sim-${randomUUID().slice(0, 8)}`

  constructor(
    private hub: EventPublisher,
    private ai: AiService,
  ) {}

  get simulatorActive(): boolean {
    return this.hasLease
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  async init(): Promise<void> {
    await this.runExclusive(() => this.heartbeatOnce()).catch((error) => {
      console.error('[Krikbuzz][engine] initial heartbeat failed:', (error as Error).message)
    })
    this.heartbeat = setInterval(() => {
      void this.runExclusive(() => this.heartbeatOnce()).catch((error) => {
        console.error('[Krikbuzz][engine] heartbeat failed:', (error as Error).message)
      })
    }, HEARTBEAT_MS)
    this.heartbeat.unref?.()
  }

  async close(): Promise<void> {
    this.stopped = true
    if (this.heartbeat) clearInterval(this.heartbeat)
    for (const timer of this.timers.values()) clearTimeout(timer)
    this.timers.clear()
    try {
      await query('UPDATE matches SET lease_owner = NULL, lease_until = NULL WHERE id = $1 AND lease_owner = $2', [
        config.demoMatchId,
        this.instanceId,
      ])
    } catch {
      // the lease expires on its own within LEASE_TTL_MS
    }
  }

  private loseLease(): void {
    if (this.hasLease) console.warn('[Krikbuzz][engine] simulator lease lost — standing by')
    this.hasLease = false
    for (const timer of this.timers.values()) clearTimeout(timer)
    this.timers.clear()
  }

  private async heartbeatOnce(): Promise<void> {
    if (this.stopped) return
    try {
      await this.ensureDemoMatch()
      const claimed = await this.claimLease()
      if (claimed) {
        if (!this.hasLease) {
          this.hasLease = true
          console.log(`[Krikbuzz][engine] simulator lease acquired by ${this.instanceId}`)
          this.schedule(config.demoMatchId, config.ballIntervalMs)
        }
      } else if (this.hasLease) {
        this.loseLease()
      }
    } catch (error) {
      console.error('[Krikbuzz][engine] heartbeat error:', (error as Error).message)
    }
  }

  private async claimLease(): Promise<boolean> {
    const rows = await query<{ id: string }>(
      `UPDATE matches
       SET lease_owner = $2, lease_until = now() + ($3::int * interval '1 millisecond')
       WHERE id = $1 AND (lease_owner = $2 OR lease_owner IS NULL OR lease_until < now())
       RETURNING id`,
      [config.demoMatchId, this.instanceId, LEASE_TTL_MS],
    )
    return rows.length > 0
  }

  private async ensureDemoMatch(): Promise<void> {
    const existing = await getMatchRow(config.demoMatchId)
    if (existing) return
    const fresh = createMatchState(1, Math.random)
    const meta = matchMeta(config.demoMatchId)
    const seqRows = await query<{ max: number | null }>(
      'SELECT MAX(seq)::int AS max FROM balls WHERE match_id = $1',
      [config.demoMatchId],
    )
    const nextSeq = seqRows[0]?.max ?? 0
    await query(
      `INSERT INTO matches (id, name, status, cycle, next_seq, state)
       VALUES ($1, $2, 'live', $3, $4, $5)
       ON CONFLICT (id) DO UPDATE
       SET name = EXCLUDED.name, status = 'live', cycle = EXCLUDED.cycle, next_seq = EXCLUDED.next_seq,
           state = EXCLUDED.state, updated_at = now()`,
      [config.demoMatchId, meta.name, fresh.cycle, nextSeq, JSON.stringify(fresh)],
    )
    console.log('[Krikbuzz][engine] demo match initialised')
  }

  // -------------------------------------------------------------------------
  // Loop
  // -------------------------------------------------------------------------

  private runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn)
    this.queue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  private schedule(matchId: string, delayMs: number): void {
    if (this.stopped || !this.hasLease) return
    const existing = this.timers.get(matchId)
    if (existing) clearTimeout(existing)
    const timer = setTimeout(() => {
      this.timers.delete(matchId)
      void this.runExclusive(() => this.stepOnce(matchId)).catch((error) => {
        console.error('[Krikbuzz][engine] tick failed:', error)
        if (this.hasLease) this.schedule(matchId, 1500)
      })
    }, Math.max(10, delayMs))
    this.timers.set(matchId, timer)
  }

  private nextDelay(state: LiveState, now: number): number {
    if (state.phase === 'live') return config.ballIntervalMs
    if (state.phase === 'innings_break' && state.breakUntil) return Math.max(50, state.breakUntil - now)
    if (state.phase === 'match_end' && state.endUntil) return Math.max(50, state.endUntil - now)
    return 1000
  }

  /** Admin / test hook: force `count` deliveries immediately (still lease-fenced). */
  async simulate(matchId: string, count = 1): Promise<SimulateResult> {
    if (!this.hasLease) throw new ApiError(503, 'The match simulator is not active on this instance.')
    return this.runExclusive(async () => {
      const balls: BallEvent[] = []
      for (let i = 0; i < count; i += 1) {
        const row = await getMatchRow(matchId)
        if (!row) throw new ApiError(404, 'Match not found.')
        if (row.state.phase !== 'live') break
        const ball = await this.stepOnce(matchId)
        if (ball) balls.push(ball)
      }
      const row = await getMatchRow(matchId)
      return { balls, phase: row?.state.phase ?? 'unknown' }
    })
  }

  private async stepOnce(matchId: string): Promise<BallEvent | null> {
    if (!this.hasLease) return null
    const row = await getMatchRow(matchId)
    if (!row) return null
    if (row.state.phase !== 'live') {
      await this.advancePhase(matchId)
      return null
    }

    const committed = await withTransaction(async (client) => {
      const res = await client.query<{
        state: LiveState
        next_seq: number
        lease_owner: string | null
        expired: boolean
      }>(
        `SELECT state, next_seq, lease_owner, (lease_until IS NULL OR lease_until < now()) AS expired
         FROM matches WHERE id = $1 FOR UPDATE`,
        [matchId],
      )
      const locked = res.rows[0]
      if (!locked) throw new ApiError(404, 'Match not found.')
      const ownsLease = locked.lease_owner === this.instanceId || locked.lease_owner === null || locked.expired
      if (!ownsLease) return { lostLease: true as const }
      if (locked.state.phase !== 'live') return { lostLease: false as const, skipped: true as const }

      const now = Date.now()
      const result = playDelivery(locked.state, Math.random, now, {
        inningsBreakMs: config.inningsBreakMs,
        matchEndMs: config.matchEndMs,
      })
      const seq = locked.next_seq + 1
      const payload: BallEvent = {
        type: 'ball',
        seq,
        matchId,
        cycle: result.next.cycle,
        ...result.ball,
        commentary: null,
        commentarySource: null,
        createdAt: new Date(now).toISOString(),
      }

      await client.query(
        `INSERT INTO balls
          (match_id, seq, cycle, innings, over, ball_in_over, legal, runs, bat_runs, extra, wicket, wicket_kind,
           batter, non_striker, bowler, batting_team, payload, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [
          matchId,
          seq,
          result.next.cycle,
          result.ball.innings,
          result.ball.over,
          result.ball.ballInOver,
          result.ball.legal,
          result.ball.runs,
          result.ball.batRuns,
          result.ball.extra,
          Boolean(result.ball.wicket),
          result.ball.wicket?.kind ?? null,
          result.ball.batter,
          result.ball.nonStriker,
          result.ball.bowler,
          result.ball.battingTeam,
          JSON.stringify(payload),
          payload.createdAt,
        ],
      )

      const settled: SettledPrediction[] = []
      if (result.settle) {
        const actualBucket = runsToBucket(result.settle.runs)
        const preds = await client.query<{ id: string; user_id: string; bucket: Bucket }>(
          `SELECT id, user_id, bucket FROM predictions
           WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4 AND settled = false
           FOR UPDATE`,
          [matchId, result.next.cycle, result.settle.innings, result.settle.over],
        )
        for (const p of preds.rows) {
          const points = pointsFor(p.bucket, actualBucket)
          await client.query(
            'UPDATE predictions SET points = $2, settled = true, actual_runs = $3, settled_at = now() WHERE id = $1',
            [p.id, points, result.settle.runs],
          )
          settled.push({
            predictionId: Number(p.id),
            userId: p.user_id,
            bucket: p.bucket,
            points,
            exact: points === 10,
          })
        }
      }

      await client.query(
        `UPDATE matches
         SET next_seq = $2, status = $3, cycle = $4, state = $5, lease_owner = $6,
             lease_until = now() + ($7::int * interval '1 millisecond'), updated_at = now()
         WHERE id = $1`,
        [
          matchId,
          seq,
          result.next.phase,
          result.next.cycle,
          JSON.stringify(result.next),
          this.instanceId,
          LEASE_TTL_MS,
        ],
      )
      return { lostLease: false as const, skipped: false as const, payload, settled, settle: result.settle, next: result.next, inningsEnded: result.inningsEnded }
    })

    if (committed.lostLease) {
      this.loseLease()
      return null
    }
    if (committed.skipped) {
      this.schedule(matchId, 100)
      return null
    }

    // Broadcast the ball immediately after the durable commit.
    this.hub.broadcast(matchId, committed.payload)

    if (committed.settle && committed.settled.length > 0) {
      try {
        const leaderboard = await getLeaderboard(matchId)
        this.hub.broadcast(matchId, {
          type: 'predictions_settled',
          matchId,
          cycle: committed.next.cycle,
          innings: committed.settle.innings,
          over: committed.settle.over,
          actualRuns: committed.settle.runs,
          actualBucket: runsToBucket(committed.settle.runs),
          settled: committed.settled,
          leaderboard: leaderboard.slice(0, 10),
        })
      } catch (error) {
        console.error('[Krikbuzz][engine] leaderboard broadcast failed:', (error as Error).message)
      }
    }

    // Commentary never blocks the ball broadcast.
    void this.generateCommentary(matchId, committed.payload)

    if (committed.inningsEnded) {
      const inn = committed.next.completed[committed.next.completed.length - 1]
      if (inn) void this.generateInningsSummary(matchId, committed.next.cycle, toScorecard(inn, committed.next.teams))
    }

    this.schedule(matchId, this.nextDelay(committed.next, Date.now()))
    return committed.payload
  }

  /** Handles innings break → chase and match end → next cycle transitions. */
  private async advancePhase(matchId: string): Promise<void> {
    const outcome = await withTransaction(async (client) => {
      const res = await client.query<{
        state: LiveState
        lease_owner: string | null
        expired: boolean
      }>(
        `SELECT state, lease_owner, (lease_until IS NULL OR lease_until < now()) AS expired
         FROM matches WHERE id = $1 FOR UPDATE`,
        [matchId],
      )
      const locked = res.rows[0]
      if (!locked) return { leaseLost: true as const }
      const ownsLease = locked.lease_owner === this.instanceId || locked.lease_owner === null || locked.expired
      if (!ownsLease) return { leaseLost: true as const }

      const state = locked.state
      const now = Date.now()
      const refreshLease = `lease_owner = $2, lease_until = now() + ($3::int * interval '1 millisecond')`

      if (state.phase === 'innings_break') {
        if (state.breakUntil == null) return { leaseLost: false as const, delayMs: 500, event: undefined }
        if (now < state.breakUntil) {
          // keep the lease warm while waiting for the break timer
          await client.query(`UPDATE matches SET ${refreshLease} WHERE id = $1`, [matchId, this.instanceId, LEASE_TTL_MS])
          return { leaseLost: false as const, delayMs: Math.max(50, state.breakUntil - now), event: undefined }
        }
        const next: LiveState = structuredClone(state)
        const chase = createInningsState(1 - next.current.battingTeam, Math.random)
        chase.number = 2
        next.current = chase
        next.phase = 'live'
        next.breakUntil = null
        await client.query(
          `UPDATE matches SET status = 'live', state = $4, ${refreshLease}, updated_at = now() WHERE id = $1`,
          [matchId, this.instanceId, LEASE_TTL_MS, JSON.stringify(next)],
        )
        const event: OutboundEvent = {
          type: 'innings_start',
          matchId,
          cycle: next.cycle,
          innings: 2,
          target: next.target,
        }
        return { leaseLost: false as const, delayMs: config.ballIntervalMs, event }
      }

      if (state.phase === 'match_end') {
        if (state.endUntil == null) return { leaseLost: false as const, delayMs: 500, event: undefined }
        if (now < state.endUntil) {
          await client.query(`UPDATE matches SET ${refreshLease} WHERE id = $1`, [matchId, this.instanceId, LEASE_TTL_MS])
          return { leaseLost: false as const, delayMs: Math.max(50, state.endUntil - now), event: undefined }
        }
        const next = createMatchState(state.cycle + 1, Math.random)
        await client.query(
          `UPDATE matches SET status = 'live', cycle = $4, state = $5, ${refreshLease}, updated_at = now() WHERE id = $1`,
          [matchId, this.instanceId, LEASE_TTL_MS, next.cycle, JSON.stringify(next)],
        )
        console.log(`[Krikbuzz][engine] new demo cycle started (cycle ${next.cycle})`)
        const event: OutboundEvent = { type: 'match_reset', matchId, cycle: next.cycle }
        return { leaseLost: false as const, delayMs: config.ballIntervalMs, event }
      }

      // Phase already moved on (e.g. another instance finished a transition)
      return { leaseLost: false as const, delayMs: 120, event: undefined }
    })

    if (outcome.leaseLost) {
      this.loseLease()
      return
    }
    if (outcome.event) this.hub.broadcast(matchId, outcome.event)
    this.schedule(matchId, outcome.delayMs)
  }

  // -------------------------------------------------------------------------
  // AI side effects (fire-and-forget, each with a deterministic fallback)
  // -------------------------------------------------------------------------

  private async generateCommentary(matchId: string, ball: BallEvent): Promise<void> {
    try {
      const result = await this.ai.commentary(ball)
      await query('UPDATE balls SET commentary = $3, commentary_source = $4 WHERE match_id = $1 AND seq = $2', [
        matchId,
        ball.seq,
        result.text,
        result.source,
      ])
      this.hub.broadcast(matchId, {
        type: 'commentary',
        matchId,
        seq: ball.seq,
        text: result.text,
        source: result.source,
      })
    } catch (error) {
      console.error('[Krikbuzz][engine] commentary generation failed:', (error as Error).message)
    }
  }

  private async generateInningsSummary(matchId: string, cycle: number, inn: ScorecardInnings): Promise<void> {
    try {
      const result = await this.ai.inningsSummary(inn)
      await query(
        `INSERT INTO innings_summaries (match_id, cycle, innings, summary, highlights, source)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (match_id, cycle, innings)
         DO UPDATE SET summary = EXCLUDED.summary, highlights = EXCLUDED.highlights, source = EXCLUDED.source`,
        [matchId, cycle, inn.innings, result.summary, JSON.stringify(result.highlights), result.source],
      )
      this.hub.broadcast(matchId, {
        type: 'innings_summary',
        matchId,
        cycle,
        innings: inn.innings,
        summary: result.summary,
        highlights: result.highlights,
        source: result.source,
      })
    } catch (error) {
      console.error('[Krikbuzz][engine] innings summary failed:', (error as Error).message)
    }
  }
}
