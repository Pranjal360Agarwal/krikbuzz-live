import { query } from './db'
import {
  buildPublicMatch,
  toScorecard,
  type LiveState,
  type PublicMatch,
  type ScorecardInnings,
  type SummaryRecord,
} from './domain'
import type { LeaderboardRow, OverTotal, RecentBall } from './insights'

export type MatchRow = {
  id: string
  name: string
  status: string
  cycle: number
  next_seq: number
  state: LiveState
}

const DEFAULT_META = { name: 'Krikbuzz Demo Smash', venue: 'Harbour Oval, Mumbai' }

export function matchMeta(id: string): { name: string; venue: string } {
  if (id === 'demo') return DEFAULT_META
  return { name: `Match ${id}`, venue: 'Krikbuzz Arena' }
}

export async function getMatchRow(matchId: string): Promise<MatchRow | null> {
  const rows = await query<MatchRow>(
    'SELECT id, name, status, cycle, next_seq, state FROM matches WHERE id = $1',
    [matchId],
  )
  const row = rows[0]
  if (!row || !row.state || typeof row.state !== 'object' || !('current' in row.state)) return null
  return row
}

export async function getSummaries(matchId: string, cycle: number): Promise<SummaryRecord[]> {
  const rows = await query<{ innings: number; summary: string; highlights: unknown; source: string }>(
    'SELECT innings, summary, highlights, source FROM innings_summaries WHERE match_id = $1 AND cycle = $2 ORDER BY innings ASC',
    [matchId, cycle],
  )
  return rows.map((row) => ({
    innings: row.innings,
    summary: row.summary,
    highlights: Array.isArray(row.highlights) ? (row.highlights as unknown[]).map(String) : [],
    source: row.source,
  }))
}

export async function buildMatchPayload(row: MatchRow): Promise<PublicMatch> {
  const meta = matchMeta(row.id)
  const summaries = await getSummaries(row.id, row.state.cycle)
  return buildPublicMatch({
    id: row.id,
    name: meta.name,
    venue: meta.venue,
    state: row.state,
    latestSeq: row.next_seq,
    summaries,
    now: Date.now(),
  })
}

export async function getLeaderboard(matchId: string): Promise<LeaderboardRow[]> {
  const rows = await query<{
    user_id: string
    name: string
    points: number
    exact_hits: number
    near_hits: number
    predictions: number
  }>(
    `SELECT p.user_id, u.name,
            COALESCE(SUM(COALESCE(p.points, 0)), 0)::int AS points,
            COUNT(*) FILTER (WHERE p.settled AND p.points = 10)::int AS exact_hits,
            COUNT(*) FILTER (WHERE p.settled AND p.points = 3)::int AS near_hits,
            COUNT(*)::int AS predictions
     FROM predictions p
     JOIN users u ON u.id = p.user_id
     WHERE p.match_id = $1
     GROUP BY p.user_id, u.name
     ORDER BY points DESC, exact_hits DESC, near_hits DESC, predictions DESC, u.name ASC`,
    [matchId],
  )
  let lastKey = ''
  let lastRank = 0
  return rows.map((row, index) => {
    const key = `${row.points}:${row.exact_hits}:${row.near_hits}`
    const rank = key === lastKey ? lastRank : index + 1
    lastKey = key
    lastRank = rank
    return {
      rank,
      userId: row.user_id,
      name: row.name,
      points: row.points,
      exact: row.exact_hits,
      near: row.near_hits,
      predictions: row.predictions,
    }
  })
}

export async function getRecentBalls(matchId: string, cycle: number, limit = 8): Promise<RecentBall[]> {
  const rows = await query<{
    seq: number
    payload: { over: number; ballInOver: number; label: string; text: string; wicket: unknown }
    commentary: string | null
    wicket: boolean
  }>(
    `SELECT seq, payload, commentary, wicket FROM balls
     WHERE match_id = $1 AND cycle = $2 ORDER BY seq DESC LIMIT $3`,
    [matchId, cycle, limit],
  )
  return rows.map((row) => ({
    seq: row.seq,
    over: `${row.payload.over}.${row.payload.ballInOver}`,
    label: row.payload.label,
    text: row.payload.text,
    commentary: row.commentary,
    wicket: row.wicket,
  }))
}

export async function getOverTotals(matchId: string, cycle: number): Promise<OverTotal[]> {
  const rows = await query<{ innings: number; over: number; runs: number }>(
    `SELECT innings, over, SUM(runs)::int AS runs FROM balls
     WHERE match_id = $1 AND cycle = $2 GROUP BY innings, over ORDER BY innings ASC, over ASC`,
    [matchId, cycle],
  )
  return rows.map((row) => ({ innings: row.innings, over: row.over, runs: row.runs }))
}

export function scorecardOfInnings(state: LiveState, inningsNumber: number): ScorecardInnings | null {
  const inn = state.completed.find((i) => i.number === inningsNumber)
  if (!inn) return null
  return toScorecard(inn, state.teams)
}
